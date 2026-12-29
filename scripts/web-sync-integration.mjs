import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createWebServer } from "../selfhost/server.mjs";
import { createNextRenderer } from "../selfhost/next-renderer.mjs";

// Both builds share the same storage adapter. Exercise it through real UI edits and HTTP.
async function exercise(browser, next) {
  const root = await mkdtemp(join(tmpdir(), "zhiyu-web-sync-"));
  const web = await createWebServer({
    root,
    renderer: next ? await createNextRenderer() : undefined,
    log: { log() {}, error: console.error },
    schedulePush: false,
    fetchImpl: async () => {
      throw new Error("Network disabled for QA");
    },
  });
  await new Promise((resolve) => web.server.listen(0, "127.0.0.1", resolve));
  const baseURL = "http://127.0.0.1:" + web.server.address().port;
  const context = await browser.newContext({
    baseURL,
    locale: "zh-CN",
    reducedMotion: "reduce",
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const headers = { "x-zhiyu": "1" };
  const store = "/api/web/store";
  const read = async () => (await context.request.get(store)).json();
  const failures = [];
  const resume = Promise.withResolvers();
  try {
    const setup = await context.request.post("/api/web/setup", {
      headers,
      data: { token: web.setupToken, username: "qa", password: randomUUID() },
    });
    assert.equal(setup.status(), 200);
    let unavailable = true;
    let blocked = false;
    let hold = false;
    let writes = 0;
    let reads = 0;
    page.on("pageerror", (error) => failures.push(error.message));
    await page.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== baseURL) return route.abort();
      if (url.pathname !== store) return route.continue();
      if (req.method() === "GET") {
        reads++;
        if (unavailable) return route.fulfill({ status: 503, json: { error: "Temporary outage" } });
      } else if (req.method() === "PUT") {
        writes++;
        if (blocked) return route.abort("internetdisconnected");
        if (hold) {
          await resume.promise;
        }
      }
      await route.continue();
    });
    await page.goto(baseURL + (next ? "/renewals" : "/"), { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "暂时无法读取工作区" }).waitFor();
    await page.keyboard.press("Control+n");
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(writes, 0);
    unavailable = false;
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await page.locator('[data-app-ready="true"]').waitFor();
    if (!next)
      await page
        .getByRole("navigation", { name: "主导航" })
        .getByRole("button", { name: "续费", exact: true })
        .click();
    const add = async (name) => {
      await page.getByRole("button", { name: "新建提醒" }).click();
      await page.getByRole("textbox", { name: "提醒什么" }).fill(name);
      await page.getByRole("button", { name: "保存", exact: true }).click();
      await page.getByRole("article", { name: "提醒 " + name }).waitFor();
    };
    const beforeUnloadBlocked = () =>
      page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    const retry = page.getByRole("button", { name: "重试保存" });
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByRole("button", { name: "新建提醒" }).waitFor();
    const version = page.waitForResponse((r) => r.url() === baseURL + store + "/revision");
    await focus();
    assert.deepEqual(await (await version).json(), { revision: null });
    assert.equal(reads, 2);
    assert.equal(writes, 0);

    blocked = true;
    await add("宽带");
    await retry.waitFor();
    assert.equal(await page.getByText("已保存提醒「宽带」").count(), 0);
    assert.equal(await beforeUnloadBlocked(), true);
    assert.equal((await read()).data, null);
    await page.setViewportSize({ width: 390, height: 844 });
    const alert = page.getByRole("alert").filter({ has: retry });
    await alert.waitFor();
    assert.ok(await alert.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await mkdir("screenshots", { recursive: true });
    await page.screenshot({ path: "screenshots/sync-retry-" + (next ? "next" : "vite") + ".png" });
    blocked = false;
    await retry.click();
    await retry.waitFor({ state: "detached" });
    assert.equal(await beforeUnloadBlocked(), false);
    assert.equal((await read()).data.state.reminders[0].title, "宽带");
    await page.setViewportSize({ width: 1280, height: 900 });

    blocked = true;
    await add("主机");
    await retry.waitFor();
    blocked = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await retry.waitFor({ state: "detached" });
    assert.equal((await read()).data.state.reminders.length, 2);

    // Hold the first write. A second edit queues locally while another device wins the revision.
    const remote = await read();
    remote.data.state.reminders[0].title = "另一台设备";
    const before = writes;
    hold = true;
    const firstWrite = page.waitForRequest(
      (r) => r.url() === baseURL + store && r.method() === "PUT",
    );
    await add("冲突一");
    await firstWrite;
    await add("冲突二");
    assert.equal((await context.request.put(store, { headers, data: remote })).status(), 200);
    const conflict = page.waitForResponse((r) => r.url() === baseURL + store && r.status() === 409);
    hold = false;
    resume.resolve();
    await conflict;
    await page.getByRole("article", { name: "提醒 另一台设备" }).waitFor();
    // Cover the debounce to detect accidental replay of the second queued snapshot.
    await page.waitForTimeout(650);
    assert.equal(writes, before + 1);
    assert.deepEqual((await read()).data.state.reminders, remote.data.state.reminders);
    assert.equal(await beforeUnloadBlocked(), false);
    // A new page may only restore a confirmed local draft against its original server revision.
    const persisted = page.getByText(/修改已加密暂存到本机/);
    const recovery = page.getByRole("heading", { name: "发现未同步的资产修改" });
    blocked = true;
    await add("关页恢复测试");
    await persisted.waitFor();
    const previous = await read();
    assert.equal(previous.data.state.reminders.length, 2);
    const disk = await page.evaluate(async () => {
      const request = indexedDB.open("zhiyu-pending-assets");
      return new Promise((resolve, reject) => {
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const get = request.result.transaction("drafts").objectStore("drafts").getAll();
          get.onsuccess = () => {
            const row = get.result[0];
            resolve([get.result.length, Object.keys(row).sort(), row.sealed.byteLength]);
            request.result.close();
          };
        };
      });
    });
    assert.equal(disk[0], 1);
    assert.deepEqual(disk[1], ["id", "iv", "saved", "sealed"]);
    assert.ok(disk[2] > 16);
    blocked = false;
    const review = async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await recovery.waitFor();
    };
    await review();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: "screenshots/draft-recovery-" + (next ? "next" : "vite") + ".png",
    });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.deepEqual(await read(), previous);
    await page.getByRole("button", { name: "恢复并保存" }).click();
    await page.locator('[data-app-ready="true"]').waitFor();
    assert.ok((await read()).data.state.reminders.some((r) => r.title === "关页恢复测试"));
    if (!next)
      await page
        .getByRole("navigation", { name: "主导航" })
        .getByRole("button", { name: "续费", exact: true })
        .click();
    blocked = true;
    await add("旧版草稿");
    await persisted.waitFor();
    const updated = await read();
    updated.data.state.reminders[0].title = "另一台设备已保存";
    assert.equal((await context.request.put(store, { headers, data: updated })).status(), 200);
    blocked = false;
    await review();
    assert.equal(await page.getByRole("button", { name: "恢复并保存" }).count(), 0);
    await page.getByRole("button", { name: "删除本机草稿" }).click();
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await page.getByRole("button", { name: "删除本机草稿" }).click();
    await page.getByRole("button", { name: "确认删除", exact: true }).click();
    await page.locator('[data-app-ready="true"]').waitFor();
    assert.deepEqual((await read()).data, updated.data);
    assert.deepEqual(failures, []);
    console.log(
      next ? "Next" : "Vite",
      "sync passed: initial retry, focus, manual/online retry, conflict, encrypted reload and stale draft",
    );
  } finally {
    resume.resolve();
    await context.close();
    web.server.closeAllConnections();
    await new Promise((resolve) => web.server.close(resolve));
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  }
}
const browser = await chromium.launch({ channel: process.env.ZHIYU_QA_CHANNEL || undefined });
try {
  await exercise(browser, false);
  await exercise(browser, true);
} catch (error) {
  process.exitCode = 1;
  throw error;
} finally {
  await browser.close();
}
