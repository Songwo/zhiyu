import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { demoSnapshot } from "../electron/services/demo.mjs";
import { completeOnboarding } from "./onboarding-helper.mjs";
import { openDesktopDirectory } from "./navigation-helper.mjs";

const directory = await mkdtemp(join(tmpdir(), "zhiyu-sidebar-groups-"));
let instance;
try {
  await writeFile(
    join(directory, "preferences.json"),
    JSON.stringify({ notifications: false, backgroundUpdateDownload: false, closeToTray: false }),
  );
  await writeFile(
    join(directory, "assets.json"),
    JSON.stringify({ state: demoSnapshot(), version: 0 }),
  );
  const env = { ...process.env, NANPAD_TEST_DATA_DIR: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.SINAN_DEV_URL;
  delete env.NODE_PATH;
  const executablePath = process.argv[2] ? resolve(process.argv[2]) : undefined;
  instance = await electron.launch({
    cwd: process.env.NANPAD_QA_APP_CWD ?? process.cwd(),
    ...(executablePath ? { executablePath } : {}),
    args: [
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
      ...(executablePath ? [] : [resolve("electron/main.mjs")]),
      `--user-data-dir=${directory}`,
    ],
    env,
    locale: "zh-CN",
  });
  assert.equal(await instance.evaluate(({ app }) => app.getPath("userData")), directory);
  const page = await instance.firstWindow();
  await instance.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.setBackgroundThrottling(false);
    // Xvfb needs a mapped window to deliver animation frames for pointer input.
    if (process.env.ZHIYU_QA_VIRTUAL_DISPLAY === "1") win.showInactive();
    win.setSize(1440, 960);
  });
  // Electron 的原生截图接口保持窗口在捕获期间唤醒；CI 遮挡窗口的 CDP 截图
  // 可能在字体加载后仍然超时。仍须生成真正的截图，且所有交互断言照常执行。
  async function nativeScreenshot(path) {
    const screenshot = await instance.evaluate(async ({ BrowserWindow }) => {
      const image = await BrowserWindow.getAllWindows()[0].capturePage(undefined, {
        stayHidden: true,
        stayAwake: true,
      });
      const { width, height } = image.getSize();
      return { width, height, data: image.toPNG().toString("base64") };
    });
    assert.ok(screenshot.width > 0 && screenshot.height > 0);
    const bytes = Buffer.from(screenshot.data, "base64");
    assert.ok(bytes.length > 1000, "实际窗口截图不能是空文件");
    await writeFile(path, bytes);
  }
  async function screenshot(options) {
    try {
      await page.screenshot(options);
    } catch (error) {
      if (process.platform !== "win32" || error.name !== "TimeoutError") throw error;
      await nativeScreenshot(options.path);
    }
  }
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await completeOnboarding(page);
  await page.locator('[data-app-ready="true"]').waitFor();
  const sidebar = page.locator("#primary-navigation");
  const nav = sidebar.getByRole("navigation", { name: "主导航", exact: true });
  const button = (label) => nav.getByRole("button", { name: label, exact: true });
  const trigger = button("全部功能");
  const main = page.getByRole("main");
  const ready = (label) =>
    main.getByRole("heading", { name: label, exact: true }).first().waitFor();
  assert.deepEqual(
    await nav
      .locator("button")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label"))),
    ["资产总览", "费用与续费", "邮箱", "文档资产", "全部功能"],
  );
  assert.equal(await button("资产总览").getAttribute("aria-current"), "page");
  assert.equal(await button("服务器").count(), 0);
  await mkdir("screenshots", { recursive: true });

  const priority = main.getByRole("region", { name: "待处理事项" });
  const renewals = main.getByRole("region", { name: "近期续费" });
  const summary = main.getByRole("region", { name: "资产摘要" });
  const activity = main.getByRole("region", { name: "每日活动" });
  // The four summary indicators lead into the fixed attention row, then the ordered panels.
  assert.ok((await summary.boundingBox()).y < (await priority.boundingBox()).y);
  assert.ok((await priority.boundingBox()).y < (await renewals.boundingBox()).y);
  assert.ok((await renewals.boundingBox()).y < (await activity.boundingBox()).y);
  await page.mouse.move(1120, 90);
  await screenshot({ path: "screenshots/ui-layout-v1-overview.png" });

  await button("文档资产").click();
  await ready("文档资产");
  await button("资产总览").click();
  await ready("资产总览");

  await trigger.focus();
  await page.keyboard.press("Enter");
  const catalog = page.getByRole("dialog", { name: "全部功能", exact: true });
  await catalog.waitFor();
  assert.equal(await catalog.locator(".sidebar-directory-page").count(), 19);
  assert.equal(await catalog.getByRole("region").count(), 5);
  await screenshot({ path: "screenshots/ui-layout-v1-directory.png" });
  const findPage = catalog.getByRole("textbox", { name: "搜索功能" });
  await findPage.fill("不存在的页面");
  await catalog.getByText(/没有找到功能/).waitFor();
  await page.keyboard.press("Enter");
  await findPage.fill("账单");
  assert.equal(await catalog.locator(".sidebar-directory-page").count(), 1);
  await catalog.getByRole("button", { name: "费用与续费", exact: true }).waitFor();
  for (const key of ["Enter", "Escape", "ArrowDown"]) {
    await findPage.dispatchEvent("keydown", {
      key,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    assert.ok(await findPage.evaluate((el) => el === document.activeElement));
  }
  await page.keyboard.press("Control+2");
  await catalog.waitFor();
  await findPage.fill("FWQ");
  await page.keyboard.press("ArrowDown");
  assert.ok(
    await catalog
      .getByRole("button", { name: "服务器", exact: true })
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("ArrowUp");
  assert.ok(await findPage.evaluate((el) => el === document.activeElement));
  await screenshot({ path: "screenshots/ux-directory-search.png", animations: "disabled" });
  await page.keyboard.press("Enter");
  await ready("服务器");
  const crumb = page.getByRole("navigation", { name: "当前位置" });
  const pinPage = crumb.getByRole("button", { name: "添加「服务器」到常用入口" });
  await pinPage.press("Enter");
  const unpinPage = crumb.getByRole("button", { name: "从常用入口移除「服务器」" });
  assert.equal(await unpinPage.getAttribute("aria-pressed"), "true");
  await page.getByText(/已固定「服务器」.*Ctrl.*5/).waitFor();
  assert.equal(await nav.locator(".sidebar-nav-list > button").count(), 5);
  await unpinPage.press("Space");
  await pinPage.waitFor();
  assert.equal(await nav.locator(".sidebar-nav-list > button").count(), 4);
  await page.keyboard.press("Control+1");
  await ready("资产总览");
  await page.keyboard.press("Control+k");
  const command = page.locator(".workspace-command");
  const commandInput = command.locator("[cmdk-input]");
  await commandInput.fill("fwq");
  const addResult = command.getByRole("button", { name: "添加「服务器」到常用入口" });
  const removeResult = command.getByRole("button", { name: "从常用入口移除「服务器」" });
  await addResult.waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await addResult.evaluate((node) => document.activeElement === node));
  await page.keyboard.press("Enter");
  assert.equal(await removeResult.getAttribute("aria-pressed"), "true");
  assert.match(await command.locator("[cmdk-item] .command-pin-shortcut").innerText(), /Ctrl\s*5/);
  assert.equal(await commandInput.inputValue(), "fwq");
  await screenshot({ path: "screenshots/ux-pin-keyboard.png", animations: "disabled" });
  await page.keyboard.press("Escape");
  await command.waitFor({ state: "detached" });
  await ready("资产总览");
  await button("服务器").waitFor();
  await page.keyboard.press("Control+k");
  await commandInput.fill("服务器");
  await command.getByRole("option", { name: "添加服务器", exact: true }).hover();
  await removeResult.click();
  await addResult.waitFor();
  assert.ok(await commandInput.evaluate((node) => document.activeElement === node));
  await page.keyboard.press("Escape");
  await command.waitFor({ state: "detached" });
  await ready("资产总览");
  assert.equal(await button("服务器").count(), 0);
  for (let round = 0; round < 4; round++) {
    await trigger.press("Enter");
    assert.equal(await findPage.inputValue(), "");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "搜索功能",
    );
    await page.keyboard.press("Escape");
    await catalog.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "全部功能",
    );
  }
  const add = sidebar.getByRole("button", { name: "添加常用入口" });
  const favoriteNames = () =>
    nav
      .locator(".sidebar-nav-list > button")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
  const original = ["资产总览", "费用与续费", "邮箱", "文档资产"];
  const pin = (name) =>
    catalog.getByRole("button", { name: "添加「" + name + "」到常用入口", exact: true });
  const unpin = (name) =>
    catalog.getByRole("button", { name: "从常用入口移除「" + name + "」", exact: true });
  const ordering = page.getByRole("dialog", { name: "常用入口排序" });
  await add.press("Enter");
  await findPage.fill("fuwuqi");
  await pin("服务器").click();
  await unpin("服务器").waitFor();
  await catalog.getByRole("button", { name: "清除搜索" }).press("Enter");
  await pin("域名").press("Space");
  assert.equal(await unpin("域名").getAttribute("aria-pressed"), "true");
  await catalog.getByText("已固定 6 项").waitFor();
  await catalog.getByRole("button", { name: "调整顺序" }).click();
  const handle = (name) =>
    ordering.getByRole("button", { name: "调整「" + name + "」的位置", exact: true });
  const orderedNames = () => ordering.locator("li > span").allTextContents();
  const domainGrip = handle("域名");
  await domainGrip.press("Home");
  await ordering.getByText("「域名」已移至第 1 位").waitFor();
  assert.deepEqual(await orderedNames(), ["域名", ...original, "服务器"]);
  await domainGrip.press("ArrowDown");
  await domainGrip.press("End");
  assert.deepEqual(await orderedNames(), [...original, "服务器", "域名"]);
  const startDrag = async (from, to) => {
    const source = await handle(from).boundingBox();
    const target = await handle(to).boundingBox();
    assert.ok(source && target);
    await page.mouse.move(source.x + 16, source.y + 16);
    await page.mouse.down();
    await page.mouse.move(target.x + 16, target.y + 16, { steps: 8 });
    await ordering.locator("li[data-lifted]").waitFor();
  };
  await startDrag("域名", "邮箱");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await ordering.locator("li[data-lifted]").waitFor({ state: "detached" });
  assert.ok(await ordering.isVisible());
  assert.deepEqual(await orderedNames(), [...original, "服务器", "域名"]);
  await startDrag("域名", "费用与续费");
  await page.mouse.up();
  await ordering.getByText("「域名」已移至第 2 位").waitFor();
  assert.deepEqual(await orderedNames(), [
    "资产总览",
    "域名",
    "费用与续费",
    "邮箱",
    "文档资产",
    "服务器",
  ]);
  await domainGrip.press("End");
  await ordering.getByRole("button", { name: "上移「域名」" }).press("Enter");
  await screenshot({
    path: "screenshots/sidebar-favorites-order.png",
    animations: "disabled",
  });
  await ordering.getByRole("button", { name: "完成" }).click();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "添加常用入口",
  );
  assert.deepEqual(await favoriteNames(), [...original, "域名", "服务器"]);
  assert.equal(await button("资产总览").getAttribute("aria-current"), "page");
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  assert.deepEqual(await favoriteNames(), [...original, "域名", "服务器"]);
  const visibleKeys = nav.locator(".sidebar-slot-key:visible");
  assert.equal(await visibleKeys.count(), 0);
  const fullButton = await button("域名").boundingBox();
  await page.keyboard.down("Control");
  await visibleKeys.first().waitFor();
  assert.deepEqual(
    await visibleKeys.allTextContents(),
    [1, 2, 3, 4, 5, 6].map((n) => "Ctrl " + n),
  );
  assert.deepEqual(await button("域名").boundingBox(), fullButton);
  await screenshot({ path: "screenshots/ux-hold-ctrl.png", animations: "disabled" });
  await page.keyboard.press("5");
  await page.keyboard.up("Control");
  assert.equal(await visibleKeys.count(), 0);
  await ready("域名");
  const filter = page.getByRole("textbox", { name: "筛选当前列表" });
  await filter.focus();
  await page.keyboard.down("Control");
  await page.waitForTimeout(350);
  assert.equal(await visibleKeys.count(), 0);
  await page.keyboard.press("1");
  await page.keyboard.up("Control");
  await ready("域名");
  await trigger.focus();
  await page.keyboard.press("Control+6");
  await ready("服务器");
  await page.keyboard.press("Control+1");
  await ready("资产总览");
  await button("服务器").click();
  await ready("服务器");
  await page.waitForFunction(() => {
    let row = document.querySelector('[data-asset-id="demo-server-0"]');
    if (!row) return false;
    while (row) {
      if (Number(getComputedStyle(row).opacity) < 0.99) return false;
      row = row.parentElement;
    }
    return true;
  });
  await nativeScreenshot("screenshots/sidebar-favorites.png");
  await trigger.click();
  await unpin("服务器").click();
  await page.keyboard.press("Escape");
  assert.deepEqual(await favoriteNames(), [...original, "域名"]);
  assert.equal(
    await nav.locator(".sidebar-current").getByRole("button", { name: "服务器" }).count(),
    1,
  );
  await button("资产总览").click();
  assert.equal(await button("服务器").count(), 0);
  await trigger.click();
  await catalog.getByRole("button", { name: "调整顺序" }).click();
  await ordering.getByRole("button", { name: "恢复默认" }).click();
  await ordering.getByText("已固定 4 项").waitFor();
  await ordering.getByRole("button", { name: "撤销恢复" }).click();
  await ordering.getByText("已固定 5 项").waitFor();
  await ordering.getByRole("button", { name: "恢复默认" }).click();
  await ordering.getByRole("button", { name: "返回全部功能" }).click();
  await catalog.waitFor();
  await page.keyboard.press("Escape");
  assert.deepEqual(await favoriteNames(), original);
  await (
    await openDesktopDirectory(page)
  )
    .getByRole("region", { name: "基础设施" })
    .getByRole("button", { name: "安全证书", exact: true })
    .click();
  await ready("安全证书");
  assert.equal(await button("安全证书").getAttribute("aria-current"), "page");
  assert.equal(await button("服务器").count(), 0);

  await openDesktopDirectory(page);
  await page.keyboard.press("Control+k");
  await catalog.waitFor({ state: "detached" });
  const search = page.getByRole("combobox", { name: "搜索资产与操作" });
  await search.waitFor();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "搜索资产与操作",
  );
  await page.getByText("最近访问", { exact: true }).waitFor();
  await screenshot({ path: "screenshots/ux-command.png", animations: "disabled" });
  const scopes = page.getByRole("group", { name: "搜索范围" });
  await scopes.getByRole("button", { name: "页面", exact: true }).press("Enter");
  await search.fill("yuming");
  await page.getByRole("option", { name: "域名", exact: true }).click();
  await ready("域名");
  assert.equal(await button("域名").getAttribute("aria-current"), "page");
  const active = await button("域名").boundingBox();
  const pill = await nav.locator('.sidebar-active-pill[data-visible="true"]').boundingBox();
  assert.ok(active && pill && Math.abs(active.y - pill.y) < 2);
  await screenshot({ path: "screenshots/ui-layout-v1-current.png" });

  await page.getByRole("button", { name: "收起主导航", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector("#primary-navigation").dataset.collapsed === "true",
  );
  assert.equal(await button("域名").getAttribute("aria-current"), "page");
  assert.equal(await button("服务器").count(), 0);
  await trigger.focus();
  await page.getByRole("tooltip").filter({ hasText: "全部功能" }).waitFor();
  await page.keyboard.down("Control");
  await visibleKeys.first().waitFor();
  assert.deepEqual(await visibleKeys.allTextContents(), ["1", "2", "3", "4"]);
  await page.keyboard.up("Control");
  await visibleKeys.first().waitFor({ state: "hidden" });
  await trigger.click();
  await pin("服务器").click();
  await page.keyboard.press("Escape");
  await button("服务器").waitFor();
  await trigger.click();
  await unpin("服务器").click();
  await page.keyboard.press("Escape");
  await (
    await openDesktopDirectory(page)
  )
    .getByRole("button", { name: "服务器", exact: true })
    .click();
  await ready("服务器");
  assert.equal(await button("服务器").getAttribute("aria-current"), "page");
  await page.getByRole("button", { name: "展开主导航", exact: true }).click();
  await button("资产总览").click();
  const theme = page.getByRole("button", { name: "切换主题外观", exact: true });
  if ((await page.locator("html").getAttribute("data-theme")) !== "dark") await theme.click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await screenshot({ path: "screenshots/ui-layout-v1-dark.png" });
  await theme.click();

  // Windows 的窗口控制区会占据额外空间，预览渲染层无法覆盖这个边界。
  for (const width of [320, 767, 768, 820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.locator(".app-titlebar").evaluate((bar) => {
      const box = bar.getBoundingClientRect();
      const controls = Array.from(
        bar.querySelectorAll(
          "button, .titlebar-compact-mark, .titlebar-crumb-current, .titlebar-crumb-root, .titlebar-crumb-sep",
        ),
      )
        .map((item) => item.getBoundingClientRect())
        .filter((rect) => rect.width > 0);
      return {
        overlap: controls.some(
          (rect, i) =>
            rect.left < box.left - 1 ||
            rect.right > box.right + 1 ||
            (i > 0 && controls[i - 1].right > rect.left + 1),
        ),
        clipped: Array.from(bar.querySelectorAll(".titlebar-crumb-current")).some(
          (el) => el.clientWidth > 0 && el.clientWidth < 24,
        ),
        menus: Array.from(
          bar.querySelectorAll(".mobile-menu-button, .desktop-sidebar-toggle"),
        ).filter((el) => el.getClientRects().length > 0).length,
      };
    });
    assert.deepEqual(layout, { overlap: false, clipped: false, menus: 1 }, "标题栏 " + width);
  }
  await ready("资产总览");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
  );
  await screenshot({ path: "screenshots/ui-layout-v1-mobile.png" });
  const mobileCatalog = await openDesktopDirectory(page);
  const dialogBounds = await mobileCatalog.boundingBox();
  assert.ok(dialogBounds.x >= 0 && dialogBounds.x + dialogBounds.width <= 390);
  await screenshot({ path: "screenshots/ui-layout-v1-directory-mobile.png" });
  await pin("eSIM 卡").click();
  await unpin("eSIM 卡").waitFor();
  assert.ok(await mobileCatalog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await mobileCatalog.getByRole("button", { name: "eSIM 卡", exact: true }).click();
  await mobileCatalog.waitFor({ state: "detached" });
  await page.locator(".app-sidebar.anim-drawer").waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1024, height: 620 });
  await button("eSIM 卡").waitFor();
  assert.equal(await button("eSIM 卡").count(), 1);
  await trigger.click();
  for (const star of await catalog.locator(".sidebar-star").all()) {
    if ((await star.getAttribute("aria-pressed")) === "false") await star.press("Space");
  }
  await catalog.getByText("已固定 19 项").waitFor();
  await page.keyboard.press("Escape");
  assert.equal((await favoriteNames()).length, 19);
  const list = nav.locator(".sidebar-nav-list");
  assert.ok(await list.evaluate((el) => el.scrollHeight > el.clientHeight));
  await button("终端").scrollIntoViewIfNeeded();
  assert.ok(await trigger.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
  await trigger.click();
  for (const star of await catalog.locator(".sidebar-star").all()) await star.press("Space");
  await catalog.getByText("已固定 0 项").waitFor();
  await page.keyboard.press("Escape");
  assert.deepEqual(await favoriteNames(), []);
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  assert.deepEqual(await favoriteNames(), []);
  await trigger.click();
  await pin("域名").click();
  await page.keyboard.press("Escape");
  assert.deepEqual(await favoriteNames(), ["域名"]);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      ok: true,
      checks: [
        "quick access",
        "pin, reorder, reset, undo, reload and unpin active page",
        "empty and full quick access",
        "overview priority",
        "complete directory",
        "keyboard focus restoration",
        "aliases, pinyin, IME, scopes, recent pages and pinned keyboard slots",
        "search",
        "active page",
        "collapsed sidebar",
        "dark theme",
        "390px drawer",
      ],
      errors,
    }),
  );
} catch (error) {
  const page = instance?.windows()[0];
  if (page)
    await page
      .screenshot({ path: "screenshots/sidebar-favorites-error.png", animations: "disabled" })
      .catch(() => {});
  throw error;
} finally {
  if (instance) await instance.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await instance?.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
