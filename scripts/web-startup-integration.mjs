import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

// 不可压缩 Vite 尚未替换预加载标记的中间产物。检查每个按需加载的模块，而非只测首页。
const assets = "dist-web/assets";
let compressed = 0;
for (const name of await readdir(assets)) {
  if (!/\.(js|css)$/.test(name)) continue;
  const file = join(assets, name);
  const plain = await readFile(file);
  if (plain.length < 1024) continue;
  assert.ok(brotliDecompressSync(await readFile(file + ".br")).equals(plain), name + ".br");
  assert.ok(gunzipSync(await readFile(file + ".gz")).equals(plain), name + ".gz");
  compressed++;
}
assert.ok(compressed > 0);
console.log("Checked Brotli and gzip output for", compressed, "files");

const fixture = () => ({
  ...EMPTY_SNAPSHOT,
  domains: [
    {
      id: "qa-1",
      name: "qa.example.test",
      status: "online",
      tags: ["demo"],
      notes: "",
      autoRenew: false,
      demo: true,
      dns: "Synthetic",
      registrar: "Sample",
      expiresAt: "2027-01-10",
    },
  ],
});

async function firstScreen(page) {
  await page.locator('[data-app-ready="true"]').waitFor();
  await page.waitForLoadState("networkidle");
  return page.evaluate(() => {
    const resources = performance.getEntriesByType("resource");
    const code = resources.filter((entry) => /\.(js|css)$/.test(new URL(entry.name).pathname));
    const requests = (path) => resources.filter((entry) => new URL(entry.name).pathname === path);
    const reads = requests("/api/web/store");
    return {
      storeReads: reads.length,
      storeStart: reads[0]?.startTime,
      lastScriptStart: Math.max(...code.map((entry) => entry.startTime)),
      dashboardReads: requests("/api/web/dashboard").length,
      files: code.length,
      transfer: code.reduce((n, entry) => n + entry.encodedBodySize, 0),
      decoded: code.reduce((n, entry) => n + entry.decodedBodySize, 0),
      paths: code.map((entry) => new URL(entry.name).pathname),
    };
  });
}

await runIsolatedWorkspaces("startup", fixture, async ({ page, which, next, context, stage }) => {
  stage("中文总览冷启动，脚本加载期间读取一次快照");
  await page.getByRole("heading", { name: "资产总览", exact: true }).waitFor();
  const initial = await firstScreen(page);
  assert.equal(initial.storeReads, 1);
  assert.equal(initial.dashboardReads, 1);
  assert.ok(initial.storeStart < initial.lastScriptStart);
  assert.ok(initial.transfer > 0 && initial.transfer < initial.decoded * 0.5);
  const { paths, ...summary } = initial;
  console.log(which, JSON.stringify(summary));
  assert.ok(!paths.some((url) => /\/(i18n-en|asset-list-cards|markdown-import)-/.test(url)));

  stage("切换语言，英文冷启动与返回中文");
  async function language(label, tab, choice) {
    await page.keyboard.press("Control+,");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: tab, exact: true }).click();
    await dialog.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByRole("option", { name: choice, exact: true }).click();
    await dialog
      .getByRole("combobox", { name: label === "语言" ? "Language" : "语言", exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
  await language("语言", "外观", "English");
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  const english = await firstScreen(page);
  assert.equal(english.storeReads, 1);
  assert.ok(english.decoded > initial.decoded);
  assert.equal(await page.locator("html").getAttribute("lang"), "en");

  stage("仅英文包中断时回退中文，联网刷新仍按偏好打开英文");
  const extra = english.paths.filter((path) => !paths.includes(path) && path.endsWith(".js"));
  assert.ok(extra.length > 0);
  const blockEnglish = (url) => extra.includes(url.pathname);
  await page.route(blockEnglish, (route) => route.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "资产总览", exact: true }).waitFor();
  await page.getByText("English could not be loaded. Refresh to try again.").first().waitFor();
  await page.unroute(blockEnglish);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  await language("Language", "Appearance", "简体中文");
  await page.getByRole("heading", { name: "资产总览", exact: true }).waitFor();

  stage("等待快照时立即应用深色外观，不挂载空工作区");
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("sinan-settings-v1"));
    settings.state.theme = "dark";
    localStorage.setItem("sinan-settings-v1", JSON.stringify(settings));
  });
  const hold = Promise.withResolvers();
  const store = "/api/web/store";
  const before = await (await context.request.get(store)).json();
  await page.route(store, async (route) => {
    await hold.promise;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page
      .locator('html[data-theme="dark"] [role="status"]')
      .filter({ hasText: "正在读取工作区…" })
      .waitFor();
    assert.equal(await page.locator("[data-workspace-view]").count(), 0);
    await page.screenshot({ path: "screenshots/" + which + "-startup.png" });
  } finally {
    hold.resolve();
  }
  await page.getByRole("heading", { name: "资产总览", exact: true }).waitFor();
  await page.unroute(store);
  const after = await (await context.request.get(store)).json();
  assert.equal(before.revision, after.revision);

  stage("直接打开域名，检查没有先挂载总览");
  if (next) {
    await page.addInitScript(() => {
      window.overviewFlashed = false;
      new MutationObserver((records) => {
        if (
          document.querySelector('[data-workspace-view="overview"]') ||
          records.some((record) => record.oldValue === "overview")
        )
          window.overviewFlashed = true;
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ["data-workspace-view"],
      });
    });
    await page.goto("/domains", { waitUntil: "domcontentloaded" });
  } else {
    await page.locator(".web-nav").getByRole("button", { name: /^域名/ }).click();
  }
  await page.locator('article[data-asset-id="qa-1"]').waitFor();
  if (next) {
    const direct = await firstScreen(page);
    assert.equal(direct.storeReads, 1);
    assert.equal(direct.dashboardReads, 0);
    assert.equal(await page.evaluate(() => window.overviewFlashed), false);
  }

  stage("从非文档页导入 Markdown，确认解析与保存");
  const source = "# 演示\n\n**本地合成内容**";
  await page
    .locator('input[accept*=".markdown"]')
    .first()
    .setInputFiles({
      name: "sample.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(source),
    });
  await page.locator('[data-workspace-view="docs"]').waitFor();
  const docs = await (await context.request.get("/api/web/documents")).json();
  assert.equal(docs.length, 1);
  const doc = await (await context.request.get("/api/web/documents/" + docs[0].id)).json();
  assert.match(JSON.stringify(doc.content), /本地合成内容/);
  console.log(which, "passed: language, first view, lazy Markdown import");
});
