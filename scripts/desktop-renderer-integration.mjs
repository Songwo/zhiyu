import { chromium } from "playwright";
import { preview } from "vite";
import { demoSnapshot } from "../electron/services/demo.mjs";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { largeWorkspace } from "./large-workspace-fixture.mjs";
import {
  navigateDesktop,
  openDesktopDirectory,
  journalKeyboardNavigation,
} from "./navigation-helper.mjs";
import assert from "node:assert/strict";
import { NAV } from "../src/lib/navigation.ts";
import { mkdir } from "node:fs/promises";
import { textContrastIssues } from "./text-contrast.mjs";
await mkdir("screenshots", { recursive: true }); // 测试单独启动桌面渲染层。仅使用浏览器内存中的合成记录，并限制网络为临时本地服务。
const app = await preview({
  configFile: "vite.desktop.config.ts",
  preview: { host: "127.0.0.1", port: 0, strictPort: true },
  logLevel: "error",
});
const url = "http://127.0.0.1:" + app.httpServer.address().port;
const browser = await chromium.launch();
const errors = [];
async function fixture(width = 1440, height = 960, settings = {}, assets = demoSnapshot()) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    reducedMotion: settings.motionMode === "full" ? "no-preference" : "reduce",
    locale: "zh-CN",
  });
  await ctx.route("**/*", (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  );
  await ctx.addInitScript(
    ({ assets, settings }) => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__copied = text;
          },
        },
      });
      if (localStorage.getItem("test-initialized")) return;
      for (const [key, state] of [
        ["sinan-assets-v1", assets],
        [
          "sinan-settings-v1",
          {
            language: "zh",
            theme: "light",
            motionMode: "off",
            sidebarCollapsed: false,
            assetLayout: "cards",
            ...settings,
          },
        ],
      ])
        localStorage.setItem(key, JSON.stringify({ version: 0, state }));
      localStorage.setItem("test-initialized", "1");
    },
    { assets, settings },
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.locator('[data-app-ready="true"]').waitFor();
  await page.locator(".overview-home").waitFor();
  return page;
}
async function snap(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.screenshot({ path: "screenshots/ux-" + name + ".png", animations: "disabled" });
}
const go = async (page, label) => {
  await navigateDesktop(page, label);
  await page.getByRole("main").getByRole("heading", { name: label, exact: true }).first().waitFor();
};
const close = async (page) => page.context().close();
async function checkSearchHint(input) {
  const sizes = await input.evaluate(async (el) => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const style = getComputedStyle(el);
    const canvas = document.createElement("canvas").getContext("2d");
    canvas.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
    return {
      hint: el.placeholder,
      width: Math.ceil(canvas.measureText(el.placeholder).width),
      available: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    };
  });
  assert.ok(sizes.width > 0 && sizes.width <= sizes.available + 1, JSON.stringify(sizes));
}
try {
  const button = (parent, name) => parent.getByRole("button", { name, exact: true });
  {
    // Keyboard return must work even before the lazy details chunk reaches the browser.
    const p = await fixture(1280, 800, { assetLayout: "list" });
    const gate = Promise.withResolvers();
    const detailChunk = /\/expand-layer-[^/]+\.js$/;
    await p.route(detailChunk, async (route) => {
      await gate.promise;
      await route.continue().catch(() => {});
    });
    const source = p.locator(".overview-operations .reading-open").first();
    try {
      const requested = p.waitForRequest(detailChunk);
      await source.press("Enter");
      await requested;
      await p.locator('[data-workspace-view="detail"]').waitFor();
      await p.keyboard.press("Escape");
      await source.waitFor({ timeout: 3000 });
      assert.ok(await source.evaluate((el) => el === document.activeElement));
    } finally {
      gate.resolve();
    }
    await source.press("Enter");
    await p.getByRole("region", { name: "资产详情", exact: true }).waitFor();
    await p.keyboard.press("Escape");
    await source.waitFor();
    await close(p);
    console.log("Escape before and after the first detail load restores the source row");
  }
  {
    const favorites = ["overview", "domains", "renewals", "tags", "docs"];
    const p = await fixture(390, 844, { sidebarFavorites: favorites });
    assert.ok(await journalKeyboardNavigation(p), "标题栏和日期应在窄屏键盘定位后保持可见");
    await p.locator(".activity-journal").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await snap(p, "daily");
    await p.locator(".workspace-scroll").evaluate((el) => (el.scrollTop = 0));
    const nav = p.getByRole("navigation", { name: "快捷导航" });
    const preview = p.locator(".quick-editor-preview");
    const slots = preview.locator("button");
    const menu = p.locator(".quick-editor-options");
    const names = () => nav.locator("button span").allTextContents();
    const initial = ["总览", "服务器", "文档", "AI 订阅", "号码"];
    assert.deepEqual(await names(), initial);
    for (const [query, target] of [
      ["底栏", "bottom"],
      ["动效", "motion"],
      ["字号", "zoom"],
      ["语言", "language"],
      ["新手", "guide"],
      ["主题", "theme"],
      ["配色", "accent"],
      ["di lan", "bottom"],
    ]) {
      await p.keyboard.press("Control+k");
      const input = p.getByRole("combobox", { name: "搜索资产与操作" });
      await input.fill(query);
      await p.getByRole("option", { name: /外观/ }).first().waitFor();
      await input.press("Enter");
      await p.waitForFunction(
        (target) =>
          document.activeElement?.closest("[data-appearance]")?.dataset.appearance === target,
        target,
      );
      assert.ok(
        await p.evaluate(() => {
          const box = document.activeElement.getBoundingClientRect();
          return box.top > 50 && box.bottom < innerHeight - 55;
        }),
      );
    }
    await snap(p, "quick-settings");
    await slots.nth(1).press("Enter");
    await menu.waitFor();
    assert.equal(await menu.getByRole("menuitem").count(), 19);
    await p.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    await p.waitForFunction(() => document.activeElement?.title === "服务器");
    await slots.nth(1).click();
    await snap(p, "quick-picker");
    await menu.getByText("文档资产", { exact: true }).click();
    assert.deepEqual(await names(), ["总览", "文档", "服务器", "AI 订阅", "号码"]);
    await slots.last().click();
    await menu.getByText("终端", { exact: true }).click();
    assert.equal((await names()).at(-1), "终端");
    await button(p.locator(".quick-editor"), "恢复默认").click();
    assert.deepEqual(await names(), initial);
    await button(p, "套用侧栏顺序").click();
    const copied = ["总览", "域名", "续费", "标签", "文档"];
    assert.deepEqual(await names(), copied);
    await p.keyboard.press("Escape");
    await preview.waitFor({ state: "detached" });
    await snap(p, "quick-side");
    await p.reload();
    await p.locator('[data-app-ready="true"]').waitFor();
    assert.deepEqual(await names(), copied);
    await button(nav, "域名").click();
    await p.locator('[data-workspace-view="domains"]').waitFor();
    assert.equal(await button(nav, "域名").getAttribute("aria-current"), "page");
    await close(p);
    console.log(
      "Shortcut bar and focus: 7 settings, swap, replace, reset, copy, persisted navigation",
    );
  }
  for (const language of ["zh", "en"]) {
    for (const zoomPercent of [100, 150]) {
      const p = await fixture(390, 844, {
        language,
        zoomPercent,
        quickNav: { desktop: ["services", "domains", "terminal", "renewals", "servers"] },
      });
      await p.keyboard.press("Control+k");
      const input = p.locator(".workspace-command input").first();
      await input.fill("bottom");
      await p.locator(".workspace-command [role=option]").first().waitFor();
      await input.press("Enter");
      await p.locator(".quick-editor").waitFor();
      for (const width of [390, 320, 540]) {
        await p.setViewportSize({ width, height: 784 });
        const failures = await p.evaluate(async () => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          const issues = [];
          for (const selector of [
            ".quick-nav",
            ".quick-editor",
            ".quick-editor-preview",
            ".settings-page",
            ".settings-content",
          ]) {
            const el = document.querySelector(selector);
            if (
              el.scrollWidth > el.clientWidth + 1 ||
              el.getBoundingClientRect().right > innerWidth + 1
            )
              issues.push(selector);
          }
          const controls = Array.from(
            document.querySelectorAll(".app-titlebar button, .titlebar-compact-mark"),
          )
            .map((el) => el.getBoundingClientRect())
            .filter((box) => box.width > 0);
          if (
            controls.some(
              (box, i) =>
                box.left < -1 ||
                box.right > innerWidth + 1 ||
                (i > 0 && controls[i - 1].right > box.left + 1),
            )
          )
            issues.push("titlebar");
          for (const row of document.querySelectorAll(".settings-option-row")) {
            const text = row.firstElementChild.getBoundingClientRect();
            const field = row.lastElementChild.getBoundingClientRect();
            if (text.right > field.left + 1 && text.bottom > field.top + 1)
              issues.push(row.textContent.slice(0, 30));
          }
          return issues;
        });
        assert.deepEqual(failures, [], language + " / " + width + " / " + zoomPercent);
      }
      await p.keyboard.press("Escape");
      await p.locator(".settings-page").waitFor({ state: "detached" });
      await p.keyboard.press("Control+k");
      await input.waitFor();
      for (const width of [390, 320, 540]) {
        await p.setViewportSize({ width, height: 784 });
        await checkSearchHint(input);
      }
      await input.fill("fwq");
      const pin = p.locator(".command-page-pin");
      await pin.waitFor();
      for (const width of [540, 390, 320]) {
        await p.setViewportSize({ width, height: 784 });
        const checkButton = async () => {
          const visible = await pin.evaluate((button) => {
            const box = button.getBoundingClientRect();
            const label = button.querySelector("span");
            return (
              box.width > 0 &&
              box.height >= 44 &&
              box.left >= 0 &&
              box.right <= innerWidth + 1 &&
              box.bottom <= innerHeight + 1 &&
              label.scrollWidth <= label.clientWidth + 1 &&
              button.contains(
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
              )
            );
          });
          assert.ok(visible, "pin " + [language, width, zoomPercent].join(" / "));
        };
        await checkButton();
        const before = await pin.getAttribute("aria-pressed");
        await pin.click();
        assert.notEqual(await pin.getAttribute("aria-pressed"), before);
        await checkButton();
        await pin.click();
        assert.equal(await pin.getAttribute("aria-pressed"), before);
        assert.equal(await input.inputValue(), "fwq");
      }
      await input.fill("a");
      await p.locator('.workspace-command [aria-busy="false"] [role=option]').nth(1).waitFor();
      assert.equal(await pin.count(), 0);
      await p.keyboard.press("Escape");
      await input.waitFor({ state: "detached" });
      await p.locator(".mobile-menu-button").click();
      await p.locator(".sidebar-drawer .sidebar-directory-trigger").click();
      const searchField = p.locator(".sidebar-directory-search input");
      await searchField.waitFor();
      for (const width of [540, 390, 320]) {
        await p.setViewportSize({ width, height: 784 });
        await checkSearchHint(searchField);
        assert.ok(
          await p
            .locator(".sidebar-directory-grid")
            .evaluate((el) => el.clientHeight >= 135 && el.scrollWidth <= el.clientWidth + 1),
        );
      }
      await p.locator(".sidebar-directory-footer button").first().click();
      await p.locator(".sidebar-order").waitFor();
      assert.ok(
        await p
          .locator(".sidebar-order")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight >= 120),
      );
      await close(p);
    }
  }
  console.log(
    "Settings, titlebar, shortcuts, search pins and both hints: 12 viewport, zoom and language combinations",
  );
  {
    const p = await fixture(390, 844, {
      motionMode: "full",
      sidebarFavorites: ["overview", "domains", "servers", "docs", "mail"],
    });
    const bar = p.locator(".mobile-menu-button");
    const dr = p.locator(".sidebar-drawer");
    const key = (k) => p.keyboard.press(k);
    const drawerButton = (name) => dr.getByRole("button", { name, exact: true });
    const dismissed = () => dr.waitFor({ state: "detached" });
    const focused = (node) => node.and(p.locator(":focus")).waitFor();
    const openDrawer = async () => {
      await bar.press("Enter");
      await dr.waitFor();
      await focused(dr.locator('[aria-current="page"]'));
    };
    await openDrawer();
    for (let i = 0; i < 14; i++) {
      await key("Tab");
      assert.ok(await dr.evaluate((el) => el.contains(document.activeElement)));
    }
    await drawerButton("更多操作").click();
    await key("Escape");
    await focused(drawerButton("更多操作"));
    for (let i = 0; i < 8; i++) {
      const name = i % 2 === 0 ? "全部功能" : "添加常用入口";
      await drawerButton(name).click();
      await p.locator(".sidebar-directory").waitFor();
      await key("Escape");
      await p.locator(".sidebar-directory").waitFor({ state: "detached" });
      await focused(drawerButton(name));
    }
    await key("Escape");
    await dismissed();
    await focused(bar);
    await openDrawer();
    await drawerButton("新建资产").click();
    await dismissed();
    await p.getByRole("dialog", { name: "选择资产类型" }).waitFor();
    await key("Escape");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    await openDrawer();
    await key("Control+k");
    await dismissed();
    await focused(p.locator(".workspace-command input"));
    await key("Escape");
    await p.locator(".workspace-command").waitFor({ state: "detached" });
    await openDrawer();
    await drawerButton("域名").press("Enter");
    await dismissed();
    await p.locator('[data-workspace-view="domains"]').waitFor();
    await focused(p.locator("main.workspace-main"));
    await openDrawer();
    await p.setViewportSize({ width: 1040, height: 784 });
    await dismissed();
    await focused(p.locator("main.workspace-main"));
    assert.equal(await p.evaluate(() => document.body.style.pointerEvents), "");
    await close(p);
    console.log(
      "Drawer: Tab loop, nested Escape, create, search, navigation, resize and restored focus",
    );
  }
  const options = {
    sidebarFavorites: ["overview", "servers", "domains", "phones", "renewals", "docs"],
  };
  {
    const p = await fixture(1440, 960, { ...options, motionMode: "full" });
    const nav = p.locator("#primary-navigation");
    const server = button(nav, "服务器");
    const home = button(nav, "资产总览");
    const pending = p.locator(".workspace-pending");
    const gate = Promise.withResolvers();
    let fetched = 0;
    await p.route(/\/asset-list-cards-[^/]+\.js$/, async (route) => {
      fetched++;
      await gate.promise;
      await route.continue();
    });
    // 移过入口、触屏滚动和开启节流量均不预加载。
    await server.dispatchEvent("pointerenter", { pointerType: "touch" });
    await server.dispatchEvent("pointerdown", { pointerType: "touch" });
    await server.hover();
    await p.mouse.move(2, 2);
    await p.waitForTimeout(180);
    assert.equal(fetched, 0);
    await p.evaluate(() =>
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        value: { saveData: true },
      }),
    );
    await server.hover();
    await p.waitForTimeout(180);
    assert.equal(fetched, 0);
    await p.mouse.move(2, 2);
    await p.evaluate(() => delete navigator.connection);
    const requested = p.waitForRequest(/\/asset-list-cards-[^/]+\.js$/);
    await server.hover();
    await requested;
    await p.locator(".overview-home").waitFor();
    assert.equal(await pending.count(), 0);
    await server.click();
    await pending.waitFor();
    await snap(p, "switching");
    await home.click();
    await p.locator(".overview-home").waitFor();
    const arrived = p.waitForResponse(/\/asset-list-cards-[^/]+\.js$/);
    gate.resolve();
    await arrived;
    await p.waitForTimeout(160);
    assert.equal(await p.locator(".asset-card-grid").count(), 0);
    assert.equal(await pending.count(), 0);
    assert.equal(fetched, 1);
    await server.click();
    const first = p.locator(".server-card").first();
    await first.waitFor();
    assert.equal(fetched, 1);
    assert.equal(await first.getByRole("meter").count(), 3);
    const copy = button(first, "复制「hk-api-01」的主机地址");
    await copy.click();
    assert.equal(await p.evaluate(() => window.__copied), "192.0.2.10");
    await p.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error("test");
      };
    });
    await copy.press("Enter");
    await p.getByText("复制失败，请手动复制", { exact: true }).waitFor();
    assert.ok(await first.isVisible());
    await button(first, "编辑服务器「hk-api-01」").press("Enter");
    await p.getByRole("dialog").first().waitFor();
    await p.keyboard.press("Escape");
    await p.getByRole("dialog").first().waitFor({ state: "hidden" });
    const title = button(first, "查看资产「hk-api-01」");
    await title.press("Space");
    await p.getByRole("region", { name: "资产详情" }).waitFor();
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => document.activeElement?.classList.contains("asset-open"));
    const phone = p.waitForRequest(/\/phone-workspace-[^/]+\.js$/);
    await button(nav, "号码管理").focus();
    await phone;
    await first.waitFor();
    await close(p);
    console.log(
      "Hover, keyboard preload, saveData, interrupted slow route, single request, copy and edit, focus restoration passed",
    );
  }
  for (const [width, height, zoomPercent] of [
    [1440, 960, 100],
    [1024, 720, 125],
    [840, 700, 150],
  ]) {
    const p = await fixture(width, height, { sidebarFavorites: NAV.map((n) => n.id), zoomPercent });
    await openDesktopDirectory(p);
    await button(p, "调整顺序").click();
    const pane = p.locator(".sidebar-order");
    const grips = pane.locator(".sidebar-order-grip");
    assert.equal(await grips.count(), 19);
    const before = await grips.first().getAttribute("aria-label");
    const edgeDrag = async (from, down) => {
      const start = await from.boundingBox();
      const area = await pane.boundingBox();
      await p.mouse.move(start.x + 16, start.y + 16);
      await p.mouse.down();
      await p.mouse.move(start.x + 16, area.y + (down ? area.height - 7 : 7), { steps: 8 });
      await pane.locator("li[data-lifted]").waitFor();
      await p.waitForFunction((down) => {
        const el = document.querySelector(".sidebar-order");
        return down ? el.scrollHeight - el.scrollTop - el.clientHeight < 4 : el.scrollTop < 4;
      }, down);
      assert.ok(await pane.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await p.mouse.up();
    };
    await edgeDrag(grips.first(), true);
    assert.equal(await grips.last().getAttribute("aria-label"), before);
    await edgeDrag(grips.last(), false);
    assert.equal(await grips.first().getAttribute("aria-label"), before);
    await close(p);
  }
  console.log("All 19 favorites can be dragged in both directions at 100%, 125%, 150%");
  {
    const data = largeWorkspace();
    data.domains = data.domains.map((row, i) => ({
      ...row,
      tags: ["team", "zone" + String(i).padStart(4, "0")],
    }));
    const p = await fixture(1440, 960, { sidebarFavorites: ["overview", "domains", "tags"] }, data);
    const jump = async (root, label, to) => {
      const field = root
        .getByRole("group", { name: label + "分页", exact: true })
        .first()
        .getByRole("textbox");
      await field.fill(String(to));
      await field.press("Enter");
    };
    await go(p, "域名");
    const cards = p.locator(".asset-card-grid article");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 48);
    await button(p, "标签筛选").click();
    const panel = p.getByRole("dialog", { name: "标签筛选" });
    await panel.waitFor();
    assert.equal(await panel.locator(".tag-chip").count(), 36);
    await snap(p, "tag-panel");
    const search = panel.getByRole("textbox", { name: "搜索标签" });
    await search.fill("zone4999");
    for (const key of ["Enter", "Escape"])
      await search.dispatchEvent("keydown", {
        key,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      });
    assert.equal(await cards.count(), 48);
    await search.press("ArrowDown");
    assert.ok(await button(panel, "zone4999").evaluate((el) => el === document.activeElement));
    await p.keyboard.press("ArrowUp");
    await search.press("Enter");
    assert.equal(await cards.count(), 1);
    await search.press("Enter");
    await search.clear();
    await button(panel, "按标签分组").click();
    await p.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    const main = p.getByRole("main");
    await main.getByRole("group", { name: "标签分组分页" }).first().waitFor();
    assert.ok((await cards.count()) <= 60);
    await jump(main, "标签分组", 501);
    assert.equal(await cards.count(), 1);
    assert.match(await cards.innerText(), /edge-4999/);
    await go(p, "标签");
    const tiles = main.locator(".asset-card-grid .card-tap");
    await tiles.first().waitFor();
    assert.equal(await tiles.count(), 48);
    await jump(main, "标签分组", 105);
    const last = tiles.filter({ hasText: "zone4999" });
    await last.waitFor();
    await last.press("Enter");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    await button(p, "返回全部分组").click();
    await last.waitFor();
    assert.ok(await last.evaluate((el) => el === document.activeElement));
    await jump(main, "标签分组", 1);
    await tiles.filter({ hasText: "team" }).first().click();
    await cards.first().waitFor();
    assert.equal(await cards.count(), 48);
    await button(p, "加载更多").click();
    assert.equal(await cards.count(), 96);
    await close(p);
    console.log(
      "5000 individual tags: capped picker, exact match, IME, grouped last page, return focus and group expansion",
    );
  }
  // 旧偏好回落到默认强调色。明暗切换、状态颜色和快捷方式互不影响。
  {
    const p = await fixture(390, 844, { theme: "system", accent: "unknown" });
    const root = p.locator("html");
    assert.equal(await root.getAttribute("data-accent"), "stone");
    await p.keyboard.press("Control+k");
    await p.locator("[cmdk-input]").fill("配色");
    await p.getByRole("option", { name: /外观/ }).first().waitFor();
    await p.keyboard.press("Enter");
    const choices = p.locator(".accent-choices");
    const selected = choices.locator('[aria-pressed="true"]');
    await selected.waitFor();
    assert.equal(await selected.innerText(), "暖灰");
    for (const mode of ["light", "dark"]) {
      await p.emulateMedia({ colorScheme: mode });
      await p.waitForFunction((t) => document.documentElement.dataset.theme === t, mode);
      const accents = new Set();
      const statuses = new Set();
      for (const [id, name] of [
        ["stone", "暖灰"],
        ["pine", "松绿"],
        ["graphite", "石墨"],
        ["clay", "陶土"],
      ]) {
        await button(choices, name).press("Enter");
        assert.equal(await root.getAttribute("data-accent"), id);
        assert.equal(await selected.innerText(), name);
        const [link, status] = await root.evaluate((el) => {
          const css = getComputedStyle(el);
          return [
            css.getPropertyValue("--color-link"),
            ["ok", "warn", "crit"].map((key) => css.getPropertyValue("--color-" + key)).join(),
          ];
        });
        accents.add(link);
        statuses.add(status);
        assert.ok(await choices.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        assert.deepEqual(await p.evaluate(textContrastIssues), [], mode + " / " + id);
      }
      assert.equal(accents.size, 4);
      assert.equal(statuses.size, 1);
    }
    await p.reload();
    await p.locator('[data-app-ready="true"]').waitFor();
    assert.equal(await root.getAttribute("data-accent"), "clay");
    assert.equal(await root.getAttribute("data-theme"), "dark");
    await p.keyboard.press("Control+k");
    await p.locator("[cmdk-input]").waitFor();
    const backdrop = await p
      .locator(".bg-scrim")
      .first()
      .evaluate((el) => {
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.fillStyle = getComputedStyle(el).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      });
    assert.ok(backdrop.slice(0, 3).every((n) => n < 60) && backdrop[3] > 95);
    await close(p);
    console.log("Accent keyboard selection, system theme, persistence and dark overlay passed");
  }
  {
    const p = await fixture(
      1440,
      940,
      {
        assetLayout: "list",
        sidebarFavorites: ["overview", "servers", "domains", "certs", "services", "ai"],
      },
      {
        ...demoSnapshot(),
        services: [
          {
            id: "demo-status",
            name: "Example availability",
            category: "custom",
            provider: "Synthetic",
            url: "https://status.example.test",
            tags: ["qa"],
            notes: "",
            demo: true,
            status: "online",
          },
        ],
      },
    );
    await p.locator(".overview-operations .server-line").first().waitFor();
    const summary = p.locator(".overview-summary-line");
    assert.equal(await summary.locator("button").count(), 4);
    assert.ok(
      await summary.evaluate((section) =>
        [...section.querySelectorAll("button")].every(
          (b) => getComputedStyle(b).boxShadow === "none",
        ),
      ),
    );
    const inventory = p.locator(".asset-lines");
    for (const label of ["服务器", "域名", "安全证书", "服务资产", "AI 订阅"]) {
      await go(p, label);
      await inventory.first().waitFor();
      const row = inventory.locator(".reading-row").first();
      await row.waitFor();
      const source = row.locator(".reading-open");
      await source.press("Enter");
      // The shell can switch views before the lazy detail module has registered Escape.
      await p.getByRole("region", { name: "资产详情", exact: true }).waitFor();
      await p.waitForFunction(() => document.activeElement?.classList.contains("detail-back"));
      await p.keyboard.press("Escape");
      await p.waitForFunction(
        (button) => button === document.activeElement,
        await source.elementHandle(),
      );
      for (const width of [1440, 1024, 768, 390, 320]) {
        await p.setViewportSize({ width, height: 844 });
        await p.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        const fit = await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              ".asset-batch,.reading-row,.workspace-scroll,.workspace-controls,.line-actions",
            ),
          ]
            .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        );
        assert.deepEqual(fit, [], label + " / " + width);
      }
      await p.setViewportSize({ width: 1440, height: 940 });
    }
    await go(p, "服务器");
    await p.getByRole("button", { name: "卡片视图", exact: true }).click();
    await p.locator(".server-card").first().waitFor();
    await p.getByRole("button", { name: "列表视图", exact: true }).click();
    await inventory.first().waitFor();
    await p.reload();
    await p.locator('[data-app-ready="true"]').waitFor();
    await go(p, "服务器");
    await inventory.first().waitFor();
    assert.equal(
      await p.getByRole("button", { name: "列表视图", exact: true }).getAttribute("aria-pressed"),
      "true",
    );
    await close(p);
    console.log(
      "Compact inventory: 5 asset types × 5 widths, detail focus, view persistence passed",
    );
  }
  const page = await fixture(1440, 960, {
    sidebarFavorites: ["overview", "renewals", "servers", "domains", "mail", "docs"],
  });
  await snap(page, "dash");
  await openDesktopDirectory(page);
  await snap(page, "directory");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.locator("[cmdk-input]").waitFor();
  await page.locator("[cmdk-input]").fill("fwq");
  await page.getByRole("option", { name: "服务器", exact: true }).waitFor();
  const pinFromSearch = page.locator(".command-page-pin");
  await pinFromSearch.click();
  assert.equal(await pinFromSearch.getAttribute("aria-pressed"), "false");
  await snap(page, "search");
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator(".overview-home").waitFor();
  assert.equal(await page.locator('.sidebar-nav-list button[aria-label="服务器"]').count(), 0);
  await page.keyboard.press("Control+k");
  await page.locator("[cmdk-input]").fill("fwq");
  await pinFromSearch.click();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator(".overview-home").waitFor();
  await page.locator('.sidebar-nav-list button[aria-label="服务器"]').waitFor();
  await go(page, "服务器");
  await page.locator(".asset-card-grid article").first().waitFor();
  await snap(page, "servers");
  await close(page);
  for (const [name, w, h, opts, data] of [
    ["night", 1280, 820, { theme: "dark" }],
    ["phone", 390, 844, {}],
    ["start", 1360, 860, {}, EMPTY_SNAPSHOT],
    ["busy", 1180, 768, {}, largeWorkspace()],
  ]) {
    const p = await fixture(w, h, opts, data);
    await snap(p, name);
    await close(p);
  }
  for (const [name, w, h, options] of [
    ["servers-night", 1280, 900, { theme: "dark" }],
    ["servers-pocket", 390, 844, {}],
  ]) {
    const p = await fixture(w, h, {
      sidebarFavorites: ["overview", "servers", "domains", "renewals", "docs", "mail"],
      ...options,
    });
    await go(p, "服务器");
    await p.locator(".asset-card-grid .server-metrics").first().waitFor();
    await snap(p, name);
    console.log(
      name,
      await p
        .locator(".server-metrics")
        .evaluateAll((list) => list.map((e) => Math.round(e.getBoundingClientRect().top))),
    );
    await close(p);
  }
  console.log("Light, dark, narrow, first-use and 10,000 record previews written");

  for (const theme of ["light", "dark"]) {
    const p = await fixture(1440, 960, { theme, sidebarFavorites: NAV.map((item) => item.id) });
    for (const { label } of NAV) {
      const item = button(p.locator("#primary-navigation"), label);
      await item.click();
      await p.waitForFunction(() => !document.querySelector(".workspace-pending"));
      await p.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.equal(await item.getAttribute("aria-current"), "page");
      assert.equal(await p.getByText("这个页面出错了", { exact: true }).count(), 0);
      assert.deepEqual(await p.evaluate(textContrastIssues), [], theme + " / " + label);
    }
    console.log(theme, NAV.length, "pages checked for solid text contrast");
    await close(p);
  }

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
