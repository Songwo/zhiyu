import assert from "node:assert/strict";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const sample = (n = 2) => ({
  ...EMPTY_SNAPSHOT,
  domains: Array.from({ length: n }, (_, i) => ({
    id: "test" + i,
    name: "record-" + i + ".example.test",
    expiresAt: "2031-08-19",
    status: "online",
    dns: "QA",
    registrar: "QA",
    nameservers: [],
    autoRenew: true,
    notes: "",
    tags: [],
  })),
});

await runIsolatedWorkspaces("data-actions", sample, async ({ page, which, context, stage }) => {
  const store = async () => (await context.request.get("/api/web/store")).json();
  const original = await store();
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("alertdialog");
  const account = () => button(page, "账号与设置").click();
  const menu = (name) => page.getByRole("menuitem", { name, exact: true });
  const pick = async (trigger, snapshot) => {
    const choose = page.waitForEvent("filechooser");
    await trigger.click();
    await (
      await choose
    ).setFiles({
      name: "saved-asset-file.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(snapshot)),
    });
  };
  const cancelFocused = async () => {
    await dialog.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === "取消");
  };
  const confirm = async (name, length) => {
    const saved = page.waitForResponse(
      (r) => r.url().endsWith("/api/web/store") && r.request().method() === "PUT" && r.ok(),
    );
    await button(dialog, name).click();
    await saved;
    await dialog.waitFor({ state: "detached" });
    assert.equal((await store()).data.state.domains.length, length);
  };
  stage("Settings from a global alias, local search, IME and focus");
  const command = page.getByRole("combobox", { name: "搜索资产与操作" });
  const checkCatalog = async (expected) => {
    await page.keyboard.press("Control+k");
    await command.fill(".example.test");
    const list = page.locator('.workspace-command [cmdk-list][aria-busy="false"]');
    await list.waitFor();
    assert.deepEqual(
      await list.locator("[cmdk-item] span.truncate:first-of-type").allTextContents(),
      expected,
    );
    await command.press("Escape");
    await command.waitFor({ state: "detached" });
  };
  await checkCatalog(["record-0.example.test", "record-1.example.test"]);
  await page.keyboard.press("Control+k");
  await command.fill("bei fen");
  await page
    .getByRole("option", { name: /数据.*系统设置/ })
    .first()
    .waitFor();
  await command.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  assert.ok(await command.isVisible());
  await command.press("Enter");
  const settings = page.locator(".settings-page");
  await button(settings, "清空").waitFor();
  const input = settings.getByRole("textbox", { name: "查找设置" });
  const activeTab = settings.locator('.settings-tab[aria-current="page"]');
  assert.equal(await activeTab.innerText(), "数据");
  await input.fill("ziti");
  await input.press("ArrowDown");
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === "外观");
  await page.keyboard.press("Enter");
  assert.equal(await activeTab.innerText(), "外观");
  await page.waitForFunction(
    () => document.activeElement?.closest("[data-appearance]")?.dataset.appearance === "zoom",
  );
  await input.fill("不存在的设置");
  await settings.getByText("没有匹配项").waitFor();
  await input.press("Escape");
  assert.equal(await input.inputValue(), "");
  assert.ok(await settings.isVisible());
  await page.screenshot({
    path: "screenshots/" + which + "-settings-directory.png",
    animations: "disabled",
  });
  stage("Theme previews, active state and compact layout");
  const accents = settings.getByRole("group", { name: "界面配色", exact: true });
  const themes = settings.locator(".theme-choices");
  const initial = await themes.locator('[aria-pressed="true"]').innerText();
  const before = page.viewportSize();
  assert.equal(await themes.locator(".theme-sample").count(), 4);
  for (const [name, tone, width] of [
    ["深色", "dark", 1440],
    ["浅色", "light", 390],
    ["深色", "dark", 320],
  ]) {
    await page.setViewportSize({ width, height: 840 });
    const option = button(themes, name);
    await option.click();
    await page.waitForFunction((tone) => document.documentElement.dataset.theme === tone, tone);
    assert.equal(await option.getAttribute("aria-pressed"), "true");
    assert.equal(await themes.locator('[aria-pressed="true"]').count(), 1);
    // 两个 Web 入口共享外观设置。每种强调色的缩略图都要匹配实际链接色。
    const colors = new Set();
    for (const [key, label] of [
      ["stone", "暖灰"],
      ["graphite", "石墨"],
      ["clay", "陶土"],
      ["pine", "松绿"],
    ]) {
      await button(accents, label).click();
      assert.equal(await page.locator("html").getAttribute("data-accent"), key);
      assert.equal(await accents.locator('[aria-pressed="true"]').innerText(), label);
      assert.ok(await accents.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      const [actual, preview] = await themes
        .locator(".theme-option-on .theme-sample")
        .evaluate((el) => {
          const css = getComputedStyle(el);
          return [css.getPropertyValue("--color-link"), css.getPropertyValue("--sample-accent")];
        });
      assert.equal(actual, preview);
      colors.add(actual);
    }
    assert.equal(colors.size, 4);
    await option.scrollIntoViewIfNeeded();
    assert.ok(await themes.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(
      await themes
        .locator("svg[viewBox]")
        .first()
        .evaluate((el) => el.getBoundingClientRect().height > 15),
    );
    await page.screenshot({
      path: "screenshots/" + which + "-themes-" + width + ".png",
      animations: "disabled",
    });
  }
  stage("Custom shortcut bar, menu access and independent local preferences");
  const editor = page.locator(".quick-editor");
  const slots = editor.locator(".quick-editor-preview button");
  const bottom = page.locator(".web-bottom");
  const names = () => bottom.locator("button span").allTextContents();
  assert.equal(await slots.count(), 4);
  const defaults = ["总览", "主机", "服务器", "文档", "全部"];
  assert.deepEqual(await names(), defaults);
  const shortcutMenu = page.locator(".quick-editor-options");
  await slots.nth(1).click();
  await shortcutMenu.waitFor();
  assert.equal(await shortcutMenu.getByRole("menuitem").count(), 20);
  await shortcutMenu.getByText("域名", { exact: true }).click();
  assert.deepEqual(await names(), ["总览", "域名", "服务器", "文档", "全部"]);
  await slots.nth(2).press("Enter");
  await shortcutMenu.getByText("文档资产", { exact: true }).click();
  assert.deepEqual(await names(), ["总览", "域名", "文档", "服务器", "全部"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await editor.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({
    path: "screenshots/" + which + "-quick-nav.png",
    animations: "disabled",
  });
  await button(bottom, "全部").click();
  await page.getByRole("dialog", { name: "全部页面" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "全部页面" }).waitFor({ state: "detached" });
  await button(editor, "恢复默认").click();
  assert.deepEqual(await names(), defaults);
  await page.setViewportSize(before);
  await button(themes, initial).click();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
  stage("Malformed files are rejected before any write");
  await account();
  assert.equal(await menu("清空全部数据").count(), 0);
  await pick(menu("导入 JSON 快照"), { notes: ["invalid"] });
  await page
    .getByText(/无法读取资产快照/)
    .first()
    .waitFor();
  assert.equal(await dialog.count(), 0);
  assert.equal((await store()).revision, original.revision);
  stage("Preview and cancel from account menu");
  await account();
  await pick(menu("导入 JSON 快照"), sample(1));
  await cancelFocused();
  assert.deepEqual(await dialog.locator("tbody tr").first().locator("td").allInnerTexts(), [
    "2",
    "1",
  ]);
  await page.screenshot({
    path: "screenshots/" + which + "-import-preview.png",
    animations: "disabled",
  });
  await page.keyboard.press("Enter");
  await dialog.waitFor({ state: "detached" });
  assert.equal((await store()).revision, original.revision);
  stage("Go to data settings, Esc keeps settings and current records");
  await account();
  await menu("数据与备份").click();
  await button(page, "清空").click();
  await cancelFocused();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await button(page, "清空").waitFor();
  assert.equal((await store()).revision, original.revision);
  stage("Confirm on an isolated store and verify persisted rows");
  const replacement = sample(1);
  replacement.domains[0].name = "renamed.example.test";
  await pick(button(page, "导入"), { version: 0, state: replacement });
  await cancelFocused();
  await confirm("确认替换", 1);
  stage("Same ID renamed, deleted asset removed from search without reload");
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
  await checkCatalog(["renamed.example.test"]);
  await account();
  await menu("数据与备份").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "清空").click();
  await cancelFocused();
  await page.screenshot({
    path: "screenshots/" + which + "-clear-preview.png",
    animations: "disabled",
  });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await confirm("确认清空", 0);
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
  await checkCatalog([]);
  await page.reload();
  await page.locator(".quick-start").waitFor();
  assert.equal((await store()).data.state.domains.length, 0);
  stage("Welcome actions, cancel import and bring back a hidden guide");
  const start = page.locator(".first-asset");
  await page.screenshot({ path: "screenshots/" + which + "-welcome.png", animations: "disabled" });
  for (const [name, title] of [
    ["服务器", "添加服务器"],
    ["域名", "添加域名"],
    ["AI 订阅", "添加 AI 订阅"],
    ["更多类型", "选择资产类型"],
  ]) {
    await button(start, name).click();
    const form = page.getByRole("dialog");
    await form.getByRole("heading", { name: title, exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
  }
  await pick(button(start, "从 JSON 快照导入"), sample(3));
  await cancelFocused();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal((await store()).data.state.domains.length, 0);
  await button(page, "不再显示").click();
  await page.reload();
  await page.locator(".overview-home").waitFor();
  assert.equal(await start.count(), 0);
  await page.setViewportSize(before);
  await page.keyboard.press("Control+k");
  await command.fill("新手");
  await page
    .getByRole("option", { name: /外观.*系统设置/ })
    .first()
    .waitFor();
  await command.press("Enter");
  await settings.getByRole("combobox", { name: "快速开始" }).click();
  await page.getByRole("option", { name: "显示", exact: true }).click();
  await page.keyboard.press("Escape");
  await start.waitFor();
  await pick(button(start, "从 JSON 快照导入"), sample(3));
  await cancelFocused();
  await confirm("确认替换", 3);
  await start.waitFor({ state: "detached" });
  await checkCatalog(["record-0.example.test", "record-1.example.test", "record-2.example.test"]);
  await page.reload();
  await page.locator(".overview-home").waitFor();
  assert.equal((await store()).data.state.domains.length, 3);
  console.log(
    which,
    "themes, invalid file, counts, default cancel, Esc, 390px, isolated reset, welcome, restore guide and reimport passed",
  );
});
