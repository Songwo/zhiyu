import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { createWebServer } from "../selfhost/server.mjs";
import { createNextRenderer } from "../selfhost/next-renderer.mjs";
import { EMPTY_SNAPSHOT, SEED_SERVERS, SEED_DOMAINS, SEED_CERTS } from "../src/lib/seed.ts";

const root = await mkdtemp(join(tmpdir(), "zhiyu-next-"));
const renderer = await createNextRenderer();
const web = await createWebServer({
  root,
  renderer,
  schedulePush: false,
  log: { log() {}, error: console.error },
  fetchImpl: async () => {
    throw new Error("Network disabled for QA");
  },
});
await new Promise((resolve) => web.server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + web.server.address().port;
let browser;
const errors = [];
try {
  assert.equal((await fetch(base + "/domains", { redirect: "manual" })).status, 302);
  browser =
    process.env.ZHIYU_QA_ENGINE === "webkit"
      ? await webkit.launch()
      : await chromium.launch({ channel: process.env.ZHIYU_QA_CHANNEL || undefined });
  const context = await browser.newContext({
    locale: "zh-CN",
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 960 },
    baseURL: base,
  });
  const headers = { "x-zhiyu": "1" };
  const password = randomUUID();
  const setup = await context.request.post("/api/web/setup", {
    headers,
    data: { token: web.setupToken, username: "qa", password },
  });
  assert.equal(setup.status(), 200);
  const snapshot = {
    ...EMPTY_SNAPSHOT,
    activity: [
      {
        id: "alert-domain",
        at: new Date().toISOString(),
        kind: "domain",
        incident: "warning",
        incidentAssetId: SEED_DOMAINS[0].id,
        text: "「old.example.test」状态变为注意",
      },
      {
        id: "alert-legacy",
        at: new Date().toISOString(),
        kind: "domain",
        incident: "offline",
        text: "「legacy.example.test」出现告警",
      },
    ],
    servers: SEED_SERVERS.map((s, index) => ({
      ...s,
      demo: true,
      host: "server-" + index + ".example.test",
      nodes: [],
      sshConfigured: false,
      collect: index !== 1,
      status: index === 0 ? "offline" : "online",
      notes: "",
      docs: "",
    })),
    domains: SEED_DOMAINS.map((d, i) => ({
      ...d,
      name:
        ["ocean.example.test", "docs.example.test", "api.example.test"][i] ??
        "site-" + i + ".example.test",
      status: i === 0 ? "warning" : "online",
      demo: true,
    })),
    certs: SEED_CERTS.map((c, i) => ({ ...c, cn: "cert-" + i + ".example.test", demo: true })),
  };
  const saved = await context.request.put("/api/web/store", {
    headers,
    data: { revision: null, data: { version: 0, state: snapshot } },
  });
  assert.equal(saved.status(), 200);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text().slice(0, 350));
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()]);
  });
  // The domains shell mounts before the profile and integration reads finish. A full
  // navigation at that point cancels the requests in WebKit. Check both responses first.
  async function loadDomains(navigate) {
    await Promise.all([
      ...["profile:get", "integrations:list"].map(async (channel) => {
        const response = await page.waitForResponse(
          (r) =>
            r.url() === base + "/api/web/rpc" && r.request().postDataJSON()?.channel === channel,
        );
        assert.equal(response.status(), 200);
        assert.equal(await response.finished(), null);
      }),
      navigate(),
    ]);
  }
  const visit = async (path) => {
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    assert.match(response.headers()["content-security-policy"], /script-src 'self' 'nonce-/);
    await page.locator("[data-app-ready=true]").waitFor();
    await page.locator('[data-workspace-view="' + (path.slice(1) || "overview") + '"]').waitFor();
  };
  try {
    await context.clearCookies();
    await page.goto("/domains?skip=discarded", { waitUntil: "domcontentloaded" });
    await page.waitForURL(base + "/login#domains");
    await page.locator("#username").fill("qa");
    await page.locator("#password").fill(password);
    await loadDomains(() => page.locator("#submit").click());
    await page.waitForURL(base + "/domains");
    await page.locator('[data-workspace-view="domains"]').waitFor();
    await visit("/");
    const hosts = page.locator(".overview-operations .server-line");
    await hosts.first().waitFor();
    assert.equal(await hosts.count(), 5);
    assert.equal(await hosts.nth(1).getByRole("meter").count(), 0);
    assert.equal(await hosts.nth(2).getByRole("meter").count(), 3);
    assert.equal(await hosts.first().getByRole("meter").count(), 0);
    const reader = page.locator(".overview-reader");
    await reader.evaluate((img) => img.decode());
    assert.ok(await reader.evaluate((img) => img.naturalHeight > 0));
    await page.evaluate(() => document.fonts.ready);
    await mkdir("screenshots", { recursive: true });
    await page.screenshot({ path: "screenshots/next-overview.png" });
    await page.locator(".web-nav").getByRole("button", { name: /^域名/ }).click();
    await page.waitForURL(base + "/domains");
    await page.goBack();
    await page.locator('[data-workspace-view="overview"]').waitFor();
    await page.goForward();
    await page.locator('[data-workspace-view="domains"]').waitFor();
    await loadDomains(() => visit("/domains"));
    await visit("/");
    const ops = page.getByRole("region", { name: "运维中心" });
    const sort = async (label) => {
      await ops.getByRole("combobox", { name: "运维排序" }).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    await sort("CPU 从高到低");
    assert.match(await hosts.first().innerText(), /sg-db-primary/);
    await ops.getByRole("button", { name: "切换为单列" }).click();
    assert.equal(await ops.locator(".reading-grid").getAttribute("data-columns"), "one");
    await ops.getByRole("button", { name: "切换为双列" }).click();
    await ops.getByRole("button", { name: /^需处理/ }).click();
    await ops.getByRole("button", { name: /^域名/ }).click();
    await ops.getByRole("searchbox").fill("OCEAN");
    assert.equal(await ops.locator(".reading-grid .reading-open").count(), 1);
    await ops.getByText("ocean.example.test", { exact: false }).first().waitFor();
    await ops.getByRole("button", { name: "重置筛选" }).click();
    await sort("异常优先");
    assert.equal(await ops.locator(".monitor-item").first().getAttribute("data-state"), "warning");
    await sort("到期优先");
    assert.ok(
      await ops.getByRole("combobox", { name: "运维排序" }).getByText("到期优先").isVisible(),
    );
    await ops.getByRole("button", { name: "异常记录" }).click();
    await ops
      .locator("div.ops-event")
      .getByText(/legacy.example.test/)
      .waitFor();
    await ops.getByRole("button", { name: /打开资产 ocean\.example\.test/ }).click();
    const detail = page.locator('[data-workspace-view="detail"]');
    await detail.getByText("ocean.example.test", { exact: false }).first().waitFor();
    await page.getByRole("button", { name: "返回列表", exact: true }).click();
    await ops.waitFor();
    await visit("/");
    const customize = page.getByRole("button", { name: "自定义总览" });
    const forecast = page.getByRole("region", { name: "续费预测" });
    await customize.click();
    const order = () =>
      page
        .locator("[data-overview-panel]")
        .evaluateAll((panels) => panels.map((el) => el.dataset.overviewPanel));
    const originalOrder = await order();
    const grip = page.getByRole("button", { name: "调整「每日活动」的位置" });
    await grip.press("Home");
    await page.getByRole("button", { name: "下移「每日活动」" }).click();
    await page.getByRole("checkbox", { name: "续费预测" }).uncheck();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await forecast.waitFor({ state: "detached" });
    await visit("/");
    await customize.click();
    const toggle = page.getByRole("checkbox", { name: "续费预测" });
    await toggle.waitFor();
    await page.waitForFunction(() => !document.querySelector(".dashboard-options input")?.disabled);
    assert.deepEqual((await order()).slice(0, 3), ["attention", "operations", "activity"]);
    assert.equal(await toggle.isChecked(), false);
    await page.getByRole("button", { name: "恢复默认" }).click();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await forecast.waitFor();
    assert.deepEqual(await order(), originalOrder);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: "screenshots/next-mobile.png" });
    const categoryButton = page.getByRole("button", { name: "按分类", exact: true });
    await categoryButton.click();
    await page.locator(".overview-categories .attention-row").first().waitFor();
    await categoryButton.click();
    const openSearch = ops.getByRole("button", { name: "搜索资产或记录", exact: true });
    await openSearch.click();
    const hostSearch = ops.getByRole("searchbox");
    assert.ok(await hostSearch.evaluate((el) => el === document.activeElement));
    await hostSearch.fill("sg-db");
    assert.equal(await hosts.count(), 1);
    await hostSearch.press("Escape");
    await openSearch.waitFor();
    assert.ok(await openSearch.evaluate((el) => el === document.activeElement));
    assert.equal(await hosts.count(), 5);
    assert.ok(
      await page.evaluate(() =>
        [...document.querySelectorAll("body,.workspace-scroll,.web-dashboard")].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
    );
    await customize.click();
    await page.locator(".dashboard-options").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".dashboard-options").waitFor({ state: "detached" });
    assert.ok(await customize.evaluate((button) => document.activeElement === button));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator(".agenda-costs").waitFor();
    await page
      .getByRole("button", { name: /^7 天内/ })
      .first()
      .click();
    await page.screenshot({ path: "screenshots/next-dark.png" });
    // Simulate two editors with the same starting revision and different choices.
    const second = await context.newPage();
    second.setDefaultTimeout(10000);
    second.on("pageerror", (e) => errors.push(e.message));
    await second.goto("/", { waitUntil: "domcontentloaded" });
    await second.getByRole("button", { name: "自定义总览" }).click();
    await second.getByRole("checkbox", { name: "运维中心" }).uncheck();
    await customize.click();
    await toggle.uncheck();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await forecast.waitFor({ state: "detached" });
    const conflict = second.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url() === base + "/api/web/dashboard",
    );
    await second.getByRole("button", { name: "保存", exact: true }).click();
    assert.equal((await conflict).status(), 409);
    await second.getByRole("checkbox", { name: "续费预测", checked: false }).waitFor();
    assert.equal(await second.getByRole("checkbox", { name: "续费预测" }).isChecked(), false);
    assert.equal(await second.getByRole("checkbox", { name: "运维中心" }).isChecked(), true);
    await second.getByRole("button", { name: "恢复默认" }).click();
    await second.getByRole("button", { name: "保存", exact: true }).click();
    await second.locator(".dashboard-options").waitFor({ state: "detached" });
    assert.deepEqual((await (await context.request.get("/api/web/dashboard")).json()).hidden, []);
    await second.close();
    assert.deepEqual(errors, []);
    console.log("Next workspace integration passed");
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(0, 550));
    throw error;
  }
} catch (error) {
  process.exitCode = 1;
  throw error;
} finally {
  await browser?.close();
  web.server.closeAllConnections();
  await new Promise((resolve) => web.server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
