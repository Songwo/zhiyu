import assert from "node:assert/strict";
import { journalKeyboardNavigation } from "./navigation-helper.mjs";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const sample = () => ({
  ...EMPTY_SNAPSHOT,
  domains: [
    {
      id: "keyboard-domain",
      name: "qa.keyboard.example.test",
      registrar: "QA",
      dns: "QA",
      nameservers: [],
      tags: [],
      notes: "",
      status: "warning",
      autoRenew: false,
      expiresAt: "2026-01-01",
      demo: true,
    },
  ],
});

async function checkWidths(page) {
  const bar = page.locator(".web-topbar-bar");
  const attention = page.locator(".overview-attention");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await attention.waitFor();
  const journal = page.locator(".activity-chart-scroll");
  await journal.locator("button.activity-day").last().waitFor();
  const todayInBounds = await journal.evaluate((el) => {
    const original = el.style.width;
    el.style.width = "260px";
    const right = el.getBoundingClientRect().right;
    const dates = el.querySelectorAll("button.activity-day");
    const inBounds =
      dates.length === 14 &&
      dates[13].getBoundingClientRect().right <= right + 1 &&
      dates[0].getBoundingClientRect().left < dates[6].getBoundingClientRect().left;
    el.style.width = original;
    return inBounds;
  });
  assert.ok(todayInBounds, "缩窄到 260px 的第一帧应能看到今天，日期按时间顺序排列");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await journalKeyboardNavigation(page), "Web 顶栏和日期应在窄屏键盘定位后保持可见");
  let cases = 0;
  for (const language of ["zh", "en"]) {
    for (const zoomPercent of [100, 125, 150]) {
      await page.evaluate(
        ({ language, zoomPercent }) => {
          localStorage.setItem(
            "sinan-settings-v1",
            JSON.stringify({ version: 0, state: { language, zoomPercent } }),
          );
        },
        { language, zoomPercent },
      );
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator('[data-app-ready="true"]').waitFor();
      await page.waitForFunction(
        ({ language, zoomPercent }) =>
          document.documentElement.lang.startsWith(language) &&
          Number(document.documentElement.style.zoom) === zoomPercent / 100,
        { language, zoomPercent },
      );
      await attention.waitFor();
      for (const width of [
        320, 360, 390, 480, 640, 768, 844, 1000, 1099, 1100, 1180, 1280, 1366, 1440, 1540,
      ]) {
        await page.setViewportSize({ width, height: 780 });
        const fit = await bar.evaluate((node) => {
          const bounds = (selector) => node.querySelector(selector).getBoundingClientRect();
          const nav = node.querySelector(".web-nav");
          const menu = bounds(".web-menu-button");
          const bottom = document.querySelector(".web-bottom");
          const actions = document.querySelector(".overview-attention");
          const overview = document.querySelector(".overview-home");
          return {
            overflow: node.scrollWidth > node.clientWidth + 1,
            bottomClipped: bottom.scrollHeight > bottom.clientHeight + 1,
            actionClipped:
              overview.scrollWidth > overview.clientWidth + 1 ||
              Array.from(overview.querySelectorAll("button")).some(
                (button) => button.getBoundingClientRect().right > innerWidth + 1,
              ) ||
              actions.scrollWidth > actions.clientWidth + 1 ||
              actions.getBoundingClientRect().right > innerWidth + 1,
            overlaps:
              !!nav.clientWidth &&
              (nav.firstElementChild.getBoundingClientRect().left <
                bounds(".web-brand").right - 1 ||
                nav.lastElementChild.getBoundingClientRect().right >
                  bounds(".web-actions").left + 1),
            unreachable: Boolean(nav.clientWidth) === Boolean(menu.width),
          };
        });
        assert.deepEqual(
          fit,
          {
            overflow: false,
            bottomClipped: false,
            actionClipped: false,
            overlaps: false,
            unreachable: false,
          },
          JSON.stringify({ language, zoomPercent, width, fit }),
        );
        if (width === 320) {
          await attention.locator('[aria-haspopup="dialog"]').press("Enter");
          const panel = page.locator(".attention-browser");
          await panel.locator("li > button").waitFor();
          const fits = await panel.evaluate((el) => {
            const controls = Array.from(el.querySelectorAll('[role="combobox"]'));
            return (
              el.scrollWidth <= el.clientWidth + 1 &&
              controls.length === 2 &&
              controls.every((item) => item.offsetHeight <= 65)
            );
          });
          assert.ok(fits, language + " " + zoomPercent);
          await page.keyboard.press("Escape");
          await panel.waitFor({ state: "detached" });
        }
        cases++;
      }
    }
  }
  return cases;
}

await runIsolatedWorkspaces("keyboard", sample, async ({ page, which, stage }) => {
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const dialog = (name) => page.getByRole("dialog", { name, exact: true });
  const menu = dialog("全部页面");
  const menuButton = button(page, "打开菜单");
  const bottom = button(page.locator(".web-bottom"), "全部");
  const close = button(menu, "关闭菜单");
  const searchBox = page.getByRole("combobox", { name: "搜索资产与操作", exact: true });
  const closeSearch = button(page, "关闭搜索");
  const main = page.locator("main.workspace-main");
  const key = (chord) => page.keyboard.press(chord);
  const focus = (node) => node.and(page.locator(":focus")).waitFor();
  const open = async (trigger) => {
    await trigger.focus();
    await key("Enter");
    await focus(close);
    assert.equal(await page.getByRole("dialog").count(), 1);
  };
  const soleDialog = async () => {
    assert.equal(await page.getByRole("dialog").count(), 1);
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')));
  };
  stage("跳过导航和双入口菜单");
  await page.setViewportSize({ width: 320, height: 568 });
  await key("Tab");
  await focus(button(page, "跳到主内容"));
  await key("Enter");
  await focus(main);
  await open(menuButton);
  assert.equal(await menu.locator('.web-sheet-item[aria-current="page"]').count(), 1);
  assert.equal(await menu.locator(".web-sheet-item").count(), 20);
  const terminal = button(menu, "终端");
  await key("Shift+Tab");
  await focus(terminal);
  await key("Tab");
  await focus(close);
  await key("Escape");
  await focus(menuButton);
  await open(bottom);
  await key("ArrowDown");
  await focus(button(menu, "资产总览"));
  await key("ArrowRight");
  await focus(button(menu, "主机监控"));
  await key("ArrowDown");
  await focus(button(menu, "费用与续费"));
  await key("End");
  await focus(terminal);
  assert.ok((await terminal.boundingBox()).y > (await close.boundingBox()).y);
  assert.ok((await terminal.boundingBox()).y + (await terminal.boundingBox()).height <= 568);
  await key("Home");
  await focus(button(menu, "资产总览"));
  await key("Control+,");
  await soleDialog();
  await key("Escape");
  await focus(bottom);

  stage("方向键跨组与窄屏横向");
  await page.setViewportSize({ width: 844, height: 390 });
  await open(menuButton);
  await key("Home");
  await key("ArrowDown");
  await focus(button(menu, "费用与续费"));
  await key("ArrowDown");
  await focus(button(menu, "服务器"));
  await key("ArrowRight");
  await key("ArrowRight");
  await focus(button(menu, "域名"));
  await key("ArrowDown");
  await focus(button(menu, "服务资产"));
  await key("ArrowUp");
  await focus(button(menu, "自建节点"));
  await key("ArrowRight");
  await key("Enter");
  await page.locator('[data-workspace-view="domains"]').waitFor();
  await focus(main);

  stage("菜单向搜索转交焦点，查询框退出后返回触发器");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const action of ["Control+k", "/", "button"]) {
    await open(bottom);
    assert.equal(await button(menu, "域名").getAttribute("aria-current"), "page");
    if (action === "/") {
      await key("Home");
      await key("ArrowDown");
      await page.screenshot({
        path: "screenshots/" + which + "-pages-mobile.png",
        animations: "disabled",
      });
    }
    if (action === "button") await button(menu, "搜索资产").click();
    else await key(action);
    await focus(searchBox);
    await soleDialog();
    await key("Shift+Tab");
    // 分类工具栏排在输入框与关闭按钮之后，反向 Tab 应到最后一个可用分类。
    await focus(
      page
        .getByRole("group", { name: "搜索范围" })
        .getByRole("button", { name: "操作", exact: true }),
    );
    await key("Tab");
    await focus(searchBox);
    await key(action === "button" ? "Control+k" : "Escape");
    await focus(bottom);
  }

  stage("缩放切换时撤掉不可用菜单，输入框内保留普通按键");
  await open(menuButton);
  await page.setViewportSize({ width: 1440, height: 900 });
  await menu.waitFor({ state: "detached" });
  await focus(main);
  const filter = page.getByRole("textbox", { name: "筛选当前列表" });
  await filter.fill("qa");
  await key("/");
  await key("?");
  assert.equal(await filter.inputValue(), "qa/?");
  assert.equal(await page.getByRole("dialog").count(), 0);
  await key("Control+k");
  await focus(searchBox);
  await searchBox.fill("费用与续费");
  await page.getByRole("option", { name: "费用与续费", exact: true }).waitFor();
  await key("Tab");
  await focus(closeSearch);
  await key("Enter");
  await focus(filter);
  assert.equal(await filter.inputValue(), "qa/?");
  await filter.fill("");
  stage("跨语言别名、范围切换与最近页面");
  await key("Control+k");
  await focus(searchBox);
  const scope = page.getByRole("group", { name: "搜索范围" });
  const pagesOnly = scope.getByRole("button", { name: "页面", exact: true });
  await pagesOnly.press("Enter");
  await focus(searchBox);
  await searchBox.fill("qa.keyboard.example.test");
  await page.getByText("没有匹配项").waitFor();
  await page.getByRole("button", { name: "在全部范围搜索" }).press("Enter");
  await page.getByRole("option", { name: /qa\.keyboard\.example\.test/ }).waitFor();
  await searchBox.fill("域名");
  await scope.getByRole("button", { name: "资产", exact: true }).click();
  await focus(searchBox);
  await page.getByRole("option", { name: "域名", exact: true }).waitFor({ state: "detached" });
  await page.getByRole("option", { name: /qa\.keyboard\.example\.test/ }).waitFor();
  await pagesOnly.click();
  await searchBox.fill("ＸＦ");
  await page.getByRole("option", { name: "费用与续费", exact: true }).waitFor();
  assert.equal(await page.locator(".command-page-pin").count(), 0, "Web 保留自己的导航");
  await page.getByRole("button", { name: "清除搜索", exact: true }).click();
  await focus(searchBox);
  assert.equal(await searchBox.inputValue(), "");
  await key("Escape");
  await focus(filter);

  stage("模拟软键盘压缩可视高度、输入法和键盘打开详情");
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "搜索资产").click();
  await focus(searchBox);
  await page.evaluate(() => {
    Object.defineProperties(window.visualViewport, {
      height: { configurable: true, value: 330 },
      offsetTop: { configurable: true, value: 50 },
    });
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  const bounds = await dialog("搜索资产与操作").boundingBox();
  assert.ok(bounds.y >= 50 && bounds.y + bounds.height <= 380, JSON.stringify(bounds));
  await page.evaluate(() => {
    delete window.visualViewport.height;
    delete window.visualViewport.offsetTop;
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  await searchBox.fill("keyboard.example.test");
  await page.getByRole("option", { name: /qa\.keyboard\.example\.test/ }).waitFor();
  const selected = () =>
    searchBox.evaluate((input) => {
      const id = input.getAttribute("aria-activedescendant");
      const node = id && document.getElementById(id);
      return node?.getAttribute("aria-selected") === "true" ? node.textContent : null;
    });
  assert.match(await selected(), /qa\.keyboard\.example\.test/);
  await searchBox.fill("no-match-0000");
  await page.getByText("没有匹配项").waitFor();
  assert.equal(await searchBox.getAttribute("aria-activedescendant"), null);
  await key("Enter");
  await focus(searchBox);
  await searchBox.fill("域名");
  await page.getByRole("option", { name: "域名", exact: true }).waitFor();
  await page.screenshot({
    path: "screenshots/" + which + "-command-mobile.png",
    animations: "disabled",
  });
  assert.equal(await selected(), "域名");
  await key("ArrowDown");
  assert.match(await selected(), /qa\.keyboard\.example\.test/);
  await key("ArrowUp");
  assert.equal(await selected(), "域名");
  await searchBox.fill("keyboard.example.test");
  await page.getByRole("option", { name: "域名", exact: true }).waitFor({ state: "detached" });
  assert.match(await selected(), /qa\.keyboard\.example\.test/);
  await searchBox.dispatchEvent("keydown", {
    key: "Escape",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  await focus(searchBox);
  await key("Enter");
  const detail = page.locator('[data-workspace-view="detail"]');
  await detail.waitFor();
  await page.getByRole("region", { name: "资产详情" }).waitFor();
  await open(menuButton);
  await key("Escape");
  await focus(menuButton);
  await detail.waitFor();
  await key("/");
  await focus(searchBox);
  await key("Escape");
  await focus(menuButton);
  await detail.waitFor();
  await key("Escape");
  await detail.waitFor({ state: "detached" });

  stage("弹窗互斥、输入法与英文缩放");
  await key("?");
  await dialog("键盘快捷键").waitFor();
  for (const chord of ["Control+k", "/", "Control+,"]) {
    await key(chord);
    await soleDialog();
    await dialog("键盘快捷键").waitFor();
  }
  await key("Escape");
  await dialog("键盘快捷键").waitFor({ state: "detached" });
  await main.focus();
  await main.dispatchEvent("keydown", {
    key: "/",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  assert.equal(await page.getByRole("dialog").count(), 0);
  const cases = await checkWidths(page);
  console.log(
    which,
    "navigation and search passed: focus, keyboard, dialog handoff, IME, visual viewport and",
    cases,
    "navigation and attention layouts",
  );
});
