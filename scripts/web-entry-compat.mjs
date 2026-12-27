import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { Vault } from "../electron/services/vault.mjs";
import { createWebServer } from "../selfhost/server.mjs";
import { createNextRenderer } from "../selfhost/next-renderer.mjs";
import { EMPTY_SNAPSHOT, SEED_DOMAINS } from "../src/lib/seed.ts";

// Reuse a single temporary workspace and browser session across three sequential boots.
const root = await mkdtemp(join(tmpdir(), "zhiyu-web-entry-"));
let browser;
try {
  const master = randomUUID();
  const secret = randomUUID();
  const fixture = join(root, "fixture.enc");
  const vault = new Vault(fixture);
  await vault.create(master);
  await vault.set("account:fixture", { username: "qa", password: secret });
  vault.lock();
  const encrypted = JSON.parse(await readFile(fixture, "utf8"));
  const timestamp = new Date().toISOString();
  let domain = {
    ...SEED_DOMAINS[0],
    id: "qa-domain",
    name: "managed.example.test",
    demo: true,
    nameservers: ["ns1.example.test", "ns2.example.test"],
    autoRenew: true,
    probedAt: timestamp,
    statuses: ["clientTransferProhibited"],
  };
  let doc = {
    id: "doc-entry-test",
    title: "切换入口",
    markdown: "# 旧版记录",
    bindings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  browser = await chromium.launch({ channel: process.env.ZHIYU_QA_CHANNEL || undefined });
  const context = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  const errors = [];
  for (const step of ["vite", "next", "rollback"]) {
    const next = step === "next";
    const web = await createWebServer({
      root,
      schedulePush: false,
      renderer: next ? await createNextRenderer() : undefined,
      log: { log() {}, error: console.error },
      fetchImpl: async () => {
        throw new Error("Network disabled for QA");
      },
    });
    await new Promise((resolve) => web.server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + web.server.address().port;
    const api = async (path, data, method = data ? "PUT" : "GET") => {
      const res = await context.request.fetch(origin + "/api/web/" + path, {
        method,
        data,
        headers: { "x-zhiyu": "1" },
      });
      assert.equal(res.status(), 200, step + " " + path);
      return res.json();
    };
    const page = await context.newPage();
    try {
      if (step === "vite") {
        await api(
          "setup",
          { token: web.setupToken, username: "qa", password: randomUUID() },
          "POST",
        );
        await api("store", {
          revision: null,
          data: { version: 0, state: { ...EMPTY_SNAPSHOT, domains: [domain] } },
        });
        await api("vault", { revision: null, doc: encrypted });
        doc = await api("documents/doc-entry-test", doc);
        await api("dashboard", { hidden: ["activity"], revision: 0 });
      }
      assert.equal((await api("session")).username, "qa");
      const snapshot = await api("store");
      assert.deepEqual(snapshot.data.state.domains, [domain]);
      assert.deepEqual((await api("vault")).doc, encrypted);
      assert.equal((await api("documents/doc-entry-test")).markdown, doc.markdown);
      const layout = await api("dashboard");
      assert.deepEqual(layout.hidden, step === "rollback" ? ["forecast"] : ["activity"]);
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      );
      page.on("pageerror", (error) => errors.push(error.message));
      const assetWrites = [];
      page.on("request", (request) => {
        if (request.method() === "PUT" && request.url() === origin + "/api/web/store") {
          const state = request.postDataJSON().data.state;
          assetWrites.push(
            Object.keys(state).filter(
              (key) => JSON.stringify(state[key]) !== JSON.stringify(snapshot.data.state[key]),
            ),
          );
        }
      });
      page.setDefaultTimeout(12000);
      await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
      await page.locator("[data-app-ready=true]").waitFor();
      assert.equal(await page.locator("html[data-zhiyu-web]").count(), next ? 1 : 0);
      await page
        .getByRole("region", { name: "运维中心" })
        .getByText(domain.name, { exact: false })
        .first()
        .waitFor();
      await page.getByRole("button", { name: "自定义总览" }).click();
      const hidden = step === "rollback" ? "续费预测" : "每日活动";
      await page.getByRole("checkbox", { name: hidden, checked: false }).waitFor();
      // Observe a full 400 ms save debounce interval after hydration.
      await page.waitForTimeout(650);
      assert.deepEqual(
        assetWrites,
        [],
        step + " should not rewrite assets when opening the dashboard",
      );
      assert.equal((await api("store")).revision, snapshot.revision);
      if (next) {
        await page.getByRole("button", { name: "恢复默认" }).click();
        await page.getByRole("checkbox", { name: "续费预测" }).uncheck();
        await page.getByRole("button", { name: "保存", exact: true }).click();
        await page.locator(".dashboard-options").waitFor({ state: "detached" });
        const ops = page.getByRole("region", { name: "运维中心" });
        await ops.getByText(domain.name, { exact: false }).first().click();
        await page
          .getByRole("region", { name: "资产详情" })
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        const editor = page.getByRole("dialog", { name: "域名", exact: true });
        await editor.getByLabel("说明", { exact: true }).fill("Next.js 修改过的说明");
        const saved = page.waitForResponse(
          (r) => r.url() === origin + "/api/web/store" && r.request().method() === "PUT",
        );
        await editor.getByRole("button", { name: "保存", exact: true }).click();
        assert.equal((await saved).status(), 200);
        await editor.waitFor({ state: "detached" });
        const edited = (await api("store")).data.state.domains[0];
        assert.equal(edited.notes, "Next.js 修改过的说明");
        for (const key of [
          "id",
          "name",
          "nameservers",
          "autoRenew",
          "statuses",
          "probedAt",
          "demo",
          "billing",
        ]) {
          assert.deepEqual(edited[key], domain[key], key);
        }
        domain = edited;
        doc = await api("documents/doc-entry-test", {
          ...doc,
          expectedRevision: doc.revision,
          markdown: "# 新版记录",
        });
        assert.equal(doc.markdown, "# 新版记录");
      }
    } finally {
      await page.close();
      web.server.closeAllConnections();
      await new Promise((resolve) => web.server.close(resolve));
    }
  }
  const restored = new Vault(join(root, "workspace", "vault.enc"));
  await restored.unlock(master);
  assert.equal((await restored.get("account:fixture")).password, secret);
  restored.lock();
  assert.deepEqual(errors, []);
  console.log("Vite -> Next.js -> Vite passed: session, assets, documents, dashboard, vault");
} catch (error) {
  process.exitCode = 1;
  throw error;
} finally {
  await browser?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 4 });
}
