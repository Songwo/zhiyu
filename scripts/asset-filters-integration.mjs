import assert from "node:assert/strict";
import { localDay } from "../electron/services/reminders.mjs";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

function sample() {
  const today = new Date();
  const day = (offset) => {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    return localDay(date);
  };
  return {
    ...EMPTY_SNAPSHOT,
    domains: Array.from({ length: 612 }, (_, i) => ({
      id: "zone-" + i,
      name: "zone-" + i + ".example.test",
      registrar: i < 6 ? "Orbit" : "Cloud",
      expiresAt: [day(0), day(7), day(30), day(-1), "", day(8)][i] ?? day(100),
      tags: [i === 5 ? "staging" : "production"],
      nameservers: ["ns.example.test"],
      autoRenew: false,
      dns: "Demo",
      status: "online",
      probeError: i === 1 ? "Synthetic DNS error" : undefined,
      demo: true,
      notes: "",
    })),
    assetTypes: ["database", "cloud"].map((id) => ({
      id,
      name: id === "database" ? "数据库" : "云资源",
      icon: id,
      fields: [{ id: "region", label: "地区", kind: "text" }],
    })),
    services: ["database", "database", "cloud"].map((typeId, i) => ({
      id: "resource-" + i,
      typeId,
      name: "Demo " + i,
      tags: ["production"],
      provider: "Synthetic",
      notes: "",
      fields: { region: i === 0 ? "North" : "South" },
      expiresAt: day(7),
      category: "custom",
      status: "online",
      url: "",
      demo: true,
    })),
  };
}

await runIsolatedWorkspaces("filters", sample, async ({ page, which, stage }) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const nav = (name) => page.locator(".web-nav").getByRole("button", { name }).click();
  const select = async (name, option) => {
    await page.getByRole("combobox", { name, exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  const expiry = (option) => select("按到期时间筛选", option);
  const cards = page.locator(".asset-batch article");
  const rows = page.locator(".asset-table tbody tr");
  const query = page.getByRole("textbox", { name: "筛选当前列表" });
  const scroll = page.locator(".workspace-scroll");
  const count = async (list, n) => {
    await list.nth(n - 1).waitFor();
    assert.equal(await list.count(), n);
  };
  const bulk = async (n) => {
    await button("批量整理").click();
    const picker = page.getByRole("group", { name: "待整理资产" });
    await picker.waitFor();
    assert.equal(await picker.getByRole("checkbox").count(), n + 1);
    await picker.getByRole("checkbox").first().check();
    await picker.getByText("已选 " + n + " 项", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });
  };
  stage("overview");
  await page.locator(".attention-row").filter({ hasText: "域名" }).first().click();
  await count(cards, 1);
  assert.match(await cards.innerText(), /zone-1\.example/);
  await cards.getByText("Synthetic DNS error", { exact: true }).waitFor();
  const rail = page.locator(".workspace-rail");
  const alert = rail.getByRole("button", { name: /zone-1\.example\.test.*域名 · 采集失败.*告警/ });
  await alert.waitFor();
  assert.doesNotMatch(await alert.innerText(), /Synthetic DNS error/);
  await rail.getByRole("button", { name: "查看全部待处理事项" }).click();
  const attention = page.getByRole("dialog", { name: "待处理事项" });
  await attention.getByRole("searchbox").fill("Synthetic DNS error");
  await attention.getByText("共 0 项").waitFor();
  await attention.getByRole("searchbox").fill("域名 采集失败");
  await attention.getByText("共 1 项").waitFor();
  await page.keyboard.press("Escape");
  await attention.waitFor({ state: "detached" });
  await page.getByText("匹配 1 / 612 项", { exact: true }).waitFor();
  await button("重置筛选").click();
  stage("large lists and detail navigation");
  await count(cards, 48);
  assert.equal(await button("列表视图").getAttribute("aria-pressed"), "true");
  await select("列表排序", "到期优先");
  assert.match(await cards.first().innerText(), /zone-3\.example/);
  await select("列表排序", "名称");
  assert.match(await cards.nth(2).innerText(), /zone-2\.example/);
  await select("列表排序", "默认顺序");
  await button("加载更多").click();
  await count(cards, 96);
  const deep = page.locator('article[data-asset-id="zone-71"]');
  const openDeep = deep.getByRole("button", { name: "查看资产「zone-71.example.test」" });
  await deep.evaluate((el) => {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.addEventListener(
      "click",
      () => {
        const parent = el.closest(".workspace-scroll");
        parent.dataset.qaScroll = String(parent.scrollTop);
      },
      { capture: true, once: true },
    );
  });
  await openDeep.press("Enter");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "返回列表",
  );
  const top = Number(await scroll.getAttribute("data-qa-scroll"));
  assert.ok(top > 0);
  await button("返回列表").click();
  await count(cards, 96);
  assert.ok(await openDeep.evaluate((el) => el === document.activeElement));
  const restored = await scroll.evaluate((el) => el.scrollTop);
  assert.ok(Math.abs(top - restored) < 3, `scroll changed from ${top} to ${restored}`);
  stage("date and keyword intersections");
  await query.fill(" PROD   orbit ");
  await count(cards, 5);
  await expiry("已逾期");
  await count(cards, 1);
  assert.match(await cards.innerText(), /已过期/);
  await expiry("未填到期日");
  await count(cards, 1);
  assert.match(await cards.innerText(), /未填到期日/);
  assert.doesNotMatch(await cards.innerText(), /NaN/);
  await expiry("30 天内");
  await count(cards, 3);
  await expiry("7 天内");
  await count(cards, 2);
  assert.match(await cards.first().innerText(), /今天到期/);
  await cards.first().click();
  await button("返回列表").click();
  await count(cards, 2);
  assert.equal(await query.inputValue(), " PROD   orbit ");
  await bulk(2);
  await page.screenshot({ path: "screenshots/" + which + "-asset-filters.png" });
  stage("table preferences and safe selection");
  await button("表格视图").click();
  await count(rows, 2);
  assert.match(await rows.first().innerText(), /今天到期/);
  const columnPanel = page.getByRole("dialog", { name: "列设置" });
  const columns = button("列设置");
  const headers = page.locator(".asset-table thead th");
  const column = (name) => columnPanel.getByRole("checkbox", { name });
  const openColumns = async () => {
    await columns.press("Enter");
    await columnPanel.waitFor();
  };
  const closeColumns = async () => {
    await page.keyboard.press("Escape");
    await columnPanel.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "列设置",
    );
  };
  stage("隐藏排序列，保留必需列和选择状态");
  const byDns = page.getByRole("columnheader", { name: "DNS 服务商" });
  await byDns.getByRole("button").click();
  assert.equal(await byDns.getAttribute("aria-sort"), "ascending");
  await openColumns();
  assert.equal(await column("操作").count(), 0);
  assert.equal(await column("域名").count(), 0);
  await column("DNS 服务商").uncheck();
  assert.equal(await byDns.count(), 0);
  assert.equal(await headers.nth(1).getAttribute("aria-sort"), "ascending");
  await button("只看重点列").click();
  assert.deepEqual((await headers.allTextContents()).slice(1), [
    "域名",
    "状态",
    "到期时间",
    "操作",
  ]);
  await closeColumns();
  await select("每页条数", "每页 50 项");
  const nameCell = page.locator(".asset-table th").nth(1);
  await nameCell.getByRole("button").click();
  assert.equal(await nameCell.getAttribute("aria-sort"), "descending");
  await rows.first().getByRole("checkbox").check();
  await button("整理所选 1 项").waitFor();
  await query.fill("missingzz");
  await page.getByText("没有匹配的资产", { exact: true }).waitFor();
  await button("重置筛选").click();
  await count(rows, 50);
  assert.equal(await nameCell.getAttribute("aria-sort"), "descending");
  assert.equal(await button("整理所选 1 项").count(), 0);
  await button("下一页").click();
  await page.getByText("第 2 / 13 页", { exact: true }).waitFor();
  const tableScroll = page.locator(".asset-table-scroll");
  await tableScroll.evaluate((el) => {
    el.scrollTop = 310;
  });
  assert.ok(
    await tableScroll.evaluate((el) => {
      const head = el.querySelector("thead th:nth-child(3)").getBoundingClientRect();
      return el.scrollTop > 300 && Math.abs(head.top - el.getBoundingClientRect().top) < 2;
    }),
  );
  await tableScroll.evaluate((el) => {
    el.scrollTop = 0;
  });
  const check = rows.first().getByRole("checkbox");
  await check.check();
  await openColumns();
  await column("注册商").check();
  await page.screenshot({ path: "screenshots/" + which + "-columns.png", animations: "disabled" });
  await closeColumns();
  assert.equal(await check.isChecked(), true);
  assert.equal(await headers.count(), 6);
  await page.getByText("第 2 / 13 页", { exact: true }).waitFor();
  await query.fill("Orbit PROD");
  await expiry("7 天内");
  await count(rows, 2);
  await page.getByText("第 1 / 1 页", { exact: true }).waitFor();
  await bulk(2);
  stage("graph selection");
  await button("关系图").click();
  await count(page.locator(".asset-graph-node"), 2);
  await button("卡片视图").click();
  await count(cards, 2);
  assert.equal(await page.locator(".asset-card-grid article").count(), 2);
  stage("viewport");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "screenshots/" + which + "-asset-filters-mobile.png" });
  assert.ok(
    await page
      .locator(".asset-list-toolbar")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  assert.ok(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1440, height: 960 });
  stage("service type and custom field");
  await nav(/^更多/);
  await page.getByRole("menuitem", { name: "服务资产" }).click();
  await count(cards, 3);
  assert.equal(await query.inputValue(), "");
  await page
    .getByRole("group", { name: "按资产类型筛选" })
    .getByRole("button", { name: "数据库" })
    .click();
  await count(cards, 2);
  await bulk(2);
  await query.fill("south  synthetic");
  await count(cards, 1);
  await button("表格视图").click();
  await count(rows, 1);
  assert.match(await rows.innerText(), /Demo 1/);
  await page.getByRole("columnheader", { name: "费用" }).waitFor();
  await page.getByRole("columnheader", { name: "服务商" }).waitFor();
  await bulk(1);
  await button("重置筛选").click();
  await count(rows, 3);
  stage("按服务类型保存常用筛选，排除临时搜索词");
  const savedMenu = page.getByRole("dialog", { name: "常用筛选" });
  const saveFilter = async (name) => {
    await button("常用筛选").click();
    await savedMenu.getByRole("textbox", { name: "筛选名称" }).fill(name);
    await savedMenu.getByRole("button", { name: "保存当前筛选" }).click();
    await savedMenu.waitFor({ state: "detached" });
  };
  await page
    .getByRole("group", { name: "按资产类型筛选" })
    .getByRole("button", { name: "数据库" })
    .click();
  await query.fill("south");
  await count(rows, 1);
  await saveFilter("数据库服务");
  await button("重置筛选").click();
  await button("常用筛选「数据库服务」").click();
  assert.equal(await query.inputValue(), "");
  await count(rows, 2);
  await nav(/^域名/);
  await count(rows, 50);
  assert.equal(await nameCell.getAttribute("aria-sort"), "descending");
  assert.equal(await button("常用筛选「数据库服务」").count(), 0);
  stage("状态、日期和标签组合，重载后可从命令面板直达");
  await button("标签筛选").click();
  await page
    .getByRole("dialog", { name: "标签筛选" })
    .getByRole("button", { name: "production", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expiry("7 天内");
  await count(rows, 2);
  await page
    .getByRole("group", { name: "筛选", exact: true })
    .getByRole("button", { name: /需处理/ })
    .click();
  await count(rows, 1);
  await query.fill("not-persisted-123");
  await saveFilter("本周生产域名");
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("sinan-settings-v1")).state.savedFilters,
  );
  assert.equal(saved.length, 2);
  assert.equal(JSON.stringify(saved).includes("not-persisted-123"), false);
  assert.deepEqual(saved[1].tagFilter, ["production"]);
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  await page.getByRole("button", { name: "回到总览" }).click();
  await page.locator(".overview-home").waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "搜索资产与操作" }).fill("本周生产");
  await page.getByRole("option", { name: /本周生产域名/ }).waitFor();
  await page.keyboard.press("Enter");
  await count(rows, 1);
  assert.match(await rows.innerText(), /zone-1\.example/);
  assert.equal(await query.inputValue(), "");
  const preset = button("常用筛选「本周生产域名」");
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  await preset.click();
  await count(rows, 50);
  assert.equal(await nameCell.getAttribute("aria-sort"), "descending");
  assert.equal(await rows.first().getByRole("checkbox").isChecked(), false);
  assert.deepEqual((await headers.allTextContents()).slice(1), [
    "域名",
    "状态",
    "到期时间",
    "注册商",
    "操作",
  ]);
  await preset.press("Enter");
  await count(rows, 1);
  await button("常用筛选").click();
  await savedMenu.getByText("已保存为「本周生产域名」").waitFor();
  await page.screenshot({
    path: "screenshots/" + which + "-saved-filters.png",
    animations: "disabled",
  });
  await savedMenu.getByRole("button", { name: "移除筛选「本周生产域名」" }).click();
  await savedMenu.getByRole("button", { name: "撤销移除" }).press("Enter");
  await savedMenu.getByRole("button", { name: "移除筛选「本周生产域名」" }).waitFor();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await preset.waitFor();
  assert.ok(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.screenshot({
    path: "screenshots/" + which + "-saved-mobile.png",
    animations: "disabled",
  });
  const moveLeft = button("向左查看列");
  const moveRight = button("向右查看列");
  await moveRight.waitFor();
  assert.equal(await moveLeft.getAttribute("aria-disabled"), "true");
  await moveRight.press("Enter");
  await page.waitForFunction(() => document.querySelector(".asset-table-scroll").scrollLeft > 10);
  await moveLeft.press("Space");
  await page.waitForFunction(() => document.querySelector(".asset-table-scroll").scrollLeft < 1);
  assert.equal(await moveLeft.getAttribute("aria-disabled"), "true");
  await openColumns();
  assert.ok(
    await columnPanel.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        el.getBoundingClientRect().bottom <= innerHeight + 1,
    ),
  );
  await button("显示全部列").click();
  await closeColumns();
  assert.equal(await headers.count(), 10);
  assert.ok(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  stage("手机工具栏先展示筛选，按需展开视图工具并保留当前筛选");
  const tools = button("列表工具");
  assert.equal(await tools.getAttribute("aria-expanded"), "false");
  assert.equal(await button("表格视图").count(), 0);
  await tools.press("Enter");
  await button("卡片视图").click();
  await count(cards, 1);
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  await tools.click();
  await button("移除标签筛选「production」").click();
  assert.equal(await preset.getAttribute("aria-pressed"), "false");
  await button("重置筛选").click();
  await count(cards, 48);
  const toolbar = page.locator(".asset-list-toolbar");
  assert.ok((await toolbar.locator(".workspace-controls").boundingBox()).height < 148);
  await page.screenshot({
    path: "screenshots/" + which + "-tools-mobile.png",
    animations: "disabled",
  });
  await tools.click();
  await button("常用筛选").click();
  await savedMenu.waitFor();
  assert.ok(
    await savedMenu.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1,
    ),
  );
  await page.keyboard.press("Escape");
  await savedMenu.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1440, height: 960 });
  assert.equal(await tools.count(), 0);
  await button("表格视图").waitFor();
  stage("常用筛选按原顺序撤销、改名、取消与跨页搜索");
  await expiry("7 天内");
  await saveFilter("待续费");
  await button("常用筛选").click();
  await savedMenu.waitFor();
  const savedNames = () => savedMenu.locator(".saved-filter-apply > span").allTextContents();
  const originalOrder = ["本周生产域名", "待续费"];
  assert.deepEqual(await savedNames(), originalOrder);
  await button("移除筛选「本周生产域名」").click();
  await button("撤销移除").press("Enter");
  await button("重命名筛选「本周生产域名」").waitFor();
  assert.deepEqual(await savedNames(), originalOrder);
  const renameFilter = button("重命名筛选「本周生产域名」");
  await renameFilter.press("Enter");
  const field = savedMenu.getByRole("textbox", { name: "筛选名称" });
  const commit = savedMenu.getByRole("button", { name: "保存", exact: true });
  await commit.waitFor();
  assert.equal(await field.inputValue(), "本周生产域名");
  assert.equal(await field.evaluate((el) => document.activeElement === el), true);
  await field.fill("  待续费 ");
  assert.equal(await commit.isDisabled(), true);
  await savedMenu.getByText("这个名称已经用过了").waitFor();
  await field.fill(" ");
  assert.equal(await commit.isDisabled(), true);
  await field.press("Escape");
  await renameFilter.waitFor();
  assert.equal(await renameFilter.evaluate((el) => document.activeElement === el), true);
  assert.deepEqual(await savedNames(), originalOrder);
  await renameFilter.click();
  await commit.waitFor();
  await field.fill("  周内生产  ");
  await page.screenshot({
    path: "screenshots/" + which + "-rename-filter.png",
    animations: "disabled",
  });
  await field.press("Enter");
  await button("重命名筛选「周内生产」").waitFor();
  assert.deepEqual(await savedNames(), ["周内生产", "待续费"]);
  await page.keyboard.press("Escape");
  await savedMenu.waitFor({ state: "detached" });
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  await page.getByRole("button", { name: "回到总览" }).click();
  await page.locator(".overview-home").waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "搜索资产与操作" }).fill("周内生产");
  await page.getByRole("option", { name: /周内生产/ }).waitFor();
  await page.keyboard.press("Enter");
  await button("表格视图").click();
  await count(rows, 1);
  assert.match(await rows.innerText(), /zone-1\.example/);
  assert.equal(await button("常用筛选「周内生产」").getAttribute("aria-pressed"), "true");
  console.log(
    which,
    "passed: 612 domains, dates, detail focus, pagination, column visibility, sticky header, graph, service type, bulk, saved filters, rename, restore order, 390px",
  );
});
