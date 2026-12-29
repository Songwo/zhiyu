import assert from "node:assert/strict";
import { largeWorkspace } from "./large-workspace-fixture.mjs";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

async function checkAttention(page, which, stage) {
  const trigger = page.getByRole("button", { name: "查看全部待处理事项" });
  const dialog = page.getByRole("dialog", { name: "待处理事项" });
  const rows = dialog.locator("li > button");
  const search = dialog.getByRole("searchbox");
  const count = (n) => dialog.getByText("共 " + n + " 项", { exact: true }).waitFor();
  const select = async (name, value) => {
    await dialog.getByRole("combobox", { name }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
  };
  const focused = (target) => target.evaluate((el) => document.activeElement === el);
  stage("总览打开完整待处理清单，按严重程度排序并分页");
  await page.clock.setFixedTime(new Date(2026, 11, 27, 12));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await trigger.press("Enter");
  await count(3250);
  assert.equal(await rows.count(), 20);
  assert.match(await rows.first().innerText(), /000-0000/);
  await dialog.getByRole("button", { name: "下一页" }).press("Enter");
  await dialog.getByText("第 2 / 163 页").waitFor();
  assert.ok(await focused(rows.first()));
  assert.match(await rows.first().innerText(), /000-0020/);
  await page.keyboard.press("PageUp");
  await dialog.getByText("第 1 / 163 页").waitFor();
  assert.ok(await focused(rows.first()));
  await page.keyboard.press("End");
  assert.ok(await focused(rows.last()));
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  assert.ok(await focused(search));
  await search.dispatchEvent("keydown", { key: "ArrowDown", isComposing: true, bubbles: true });
  assert.ok(await focused(search));
  await page.keyboard.press("ArrowDown");
  assert.ok(await focused(rows.first()));
  await page.keyboard.press("PageDown");
  await dialog.getByText("第 2 / 163 页").waitFor();
  await select("资产类型", "域名");
  await count(1250);
  await dialog.getByText("第 1 / 63 页").waitFor();
  await select("按状态筛选", "告警");
  await count(0);
  await select("按状态筛选", "注意");
  await search.fill("ＥＤＧＥ 4996");
  await count(1);
  assert.match(await rows.first().innerText(), /edge-4996\.example/);
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator("[cmdk-root]").count(), 0);
  await dialog.getByRole("button", { name: "重置筛选" }).click();
  await count(3250);
  assert.ok(await focused(search));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "查看全部待处理事项",
  );

  stage("320 像素待处理清单筛选，返回总览");
  await page.setViewportSize({ width: 320, height: 680 });
  await trigger.click();
  await count(3250);
  await page.screenshot({ path: "screenshots/" + which + "-attention-list.png" });
  await select("资产类型", "服务资产");
  await count(1000);
  await search.fill("应用 3996");
  await count(1);
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.screenshot({ path: "screenshots/" + which + "-attention-mobile.png" });
  await rows.first().click();
  await page.locator(".detail-body").filter({ hasText: "应用 3996" }).waitFor();
  await page.getByRole("button", { name: "返回列表" }).click();
  await trigger.waitFor();
  await page.setViewportSize({ width: 1440, height: 960 });
}

await runIsolatedWorkspaces("large", largeWorkspace, async ({ page, which, stage }) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const nav = (name) => page.locator(".web-nav").getByRole("button", { name }).click();
  const cards = page.locator(".asset-lines article");
  const query = page.getByRole("textbox", { name: "筛选当前列表" });
  const summary = page.getByRole("region", { name: "运维中心" });
  const search = summary.getByRole("searchbox");
  stage("5000 条运维记录");
  await search.fill("qa east");
  await summary.getByText("共 2500 项", { exact: true }).waitFor();
  await summary.getByRole("combobox", { name: "运维排序" }).click();
  await page.getByRole("option", { name: "异常优先" }).click();
  await search.fill("edge-4999");
  await summary.getByText("共 1 项", { exact: true }).waitFor();
  await summary.getByTitle("edge-4999.example.test", { exact: true }).waitFor();
  await summary.getByRole("button", { name: "重置筛选" }).click();
  await checkAttention(page, which, stage);

  stage("1 万条资产的跨类型搜索");
  await page.keyboard.press("Control+k");
  const command = page.getByRole("combobox", { name: "搜索资产与操作", exact: true });
  await command.fill("ＥＤＧＥ east");
  await page.getByText(/显示前 60 项，共 2500 项/).waitFor();
  assert.equal(await page.locator("[cmdk-item]").count(), 60);
  await command.fill("0000999");
  await page.locator("[cmdk-item]").filter({ hasText: "+0 (000) 000-0999" }).waitFor();
  await command.fill("应用 3999");
  await page.locator("[cmdk-item]").filter({ hasText: "应用 3999" }).waitFor();
  await command.fill("区域 3999");
  await page.getByText("没有匹配项", { exact: true }).waitFor();
  await page.keyboard.press("Escape");

  stage("4000 个自定义服务的多字段搜索");
  await nav(/^更多/);
  await page.getByRole("menuitem", { name: "服务资产" }).click();
  await cards.nth(47).waitFor();
  assert.equal(await cards.count(), 48);
  await query.fill("区域 Pro 3999");
  await page.getByText("匹配 1 / 4000 项", { exact: true }).waitFor();
  assert.match(await cards.innerText(), /应用 3999/);

  stage("5000 个域名的批量选择");
  await nav(/^域名/);
  await cards.nth(47).waitFor();
  stage("右栏四位计数和五行预览，按号码跳转");
  const rail = page.locator(".workspace-rail");
  const badge = rail.getByText("3250", { exact: true });
  await badge.waitFor();
  assert.ok(await badge.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await rail.locator("section").first().locator("li").count(), 5);
  const modifier = await page.evaluate(() => (/^Mac/.test(navigator.platform) ? "⌘" : "Ctrl"));
  assert.equal(await rail.locator("kbd").innerText(), modifier + " K");
  await page.screenshot({ path: "screenshots/" + which + "-attention-rail.png" });
  await rail.getByRole("button", { name: "查看全部待处理事项" }).click();
  const dialog = page.getByRole("dialog", { name: "待处理事项" });
  await dialog.getByRole("searchbox").fill("0999");
  await dialog.getByText("共 1 项").waitFor();
  await dialog.locator("li > button").click();
  await page.getByText("正在查看指定号码").waitFor();
  await page.getByRole("heading", { name: "+0 (000) 000-0999" }).waitFor();
  await nav(/^域名/);
  await cards.nth(47).waitFor();
  stage("批量选择与分页");
  assert.equal(await query.inputValue(), "");
  await button("批量整理").click();
  const picker = page.getByRole("group", { name: "待整理资产" });
  await picker.waitFor();
  const optionCount = await picker.locator("input[type=checkbox]").count();
  assert.equal(optionCount, 51);
  const all = picker.getByRole("checkbox", { name: /选择搜索结果/ });
  const only = picker.getByRole("button", { name: "只看已选" });
  const labels = picker.locator("div.h-56 > label");
  const chosen = async (n) => picker.getByText("已选 " + n + " 项", { exact: true }).waitFor();
  const narrow = picker.getByRole("textbox", { name: "搜索资产名称或类型" });
  await all.check();
  await chosen(5000);
  assert.ok((await picker.locator("button").count()) < 10);
  await picker.getByRole("button", { name: "下一页" }).press("Enter");
  await picker.getByText("第 2 / 100 页").waitFor();
  assert.ok(
    await labels
      .first()
      .getByRole("checkbox")
      .evaluate((el) => el === document.activeElement),
  );
  assert.match(await labels.first().innerText(), /edge-50\.example/);
  await labels.first().getByRole("checkbox").uncheck();
  await chosen(4999);
  assert.ok(await all.evaluate((checkbox) => checkbox.indeterminate));
  await narrow.fill("edge-4999");
  await labels.first().getByRole("checkbox").uncheck();
  await chosen(4998);
  await only.click();
  await picker.getByText("没有匹配的资产").waitFor();
  await narrow.fill("");
  await picker.getByText("第 1 / 100 页").waitFor();
  await page.setViewportSize({ width: 320, height: 700 });
  await only.scrollIntoViewIfNeeded();
  assert.ok(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.screenshot({ path: "screenshots/" + which + "-large-picker.png" });
  await page.setViewportSize({ width: 1440, height: 960 });

  stage("跨页和跨搜索条件保留选择，核对写入范围");
  await all.press("Space");
  await chosen(0);
  assert.ok(await narrow.evaluate((el) => el === document.activeElement));
  await only.click();
  await narrow.fill("edge-4999");
  await all.check();
  await narrow.fill("域名 edge-49");
  await all.click();
  await chosen(111);
  await narrow.fill("edge-0.");
  await all.check();
  await chosen(112);
  await narrow.fill("edge-49");
  await all.uncheck();
  await chosen(1);
  await narrow.fill("edge-4999");
  await all.check();
  await narrow.fill("");
  await only.click();
  await chosen(2);
  assert.equal(await labels.count(), 2);
  const names = await labels.allTextContents();
  assert.match(names[0], /edge-0\.example/);
  assert.match(names[1], /edge-4999\.example/);
  await page.getByRole("textbox", { name: "批量标签" }).fill("qa-picked");
  await button("应用到所选资产").click();
  await picker.waitFor({ state: "hidden" });
  await query.fill("qa-picked");
  await page.getByText("匹配 2 / 5000 项", { exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-app-ready="true"]').waitFor();
  await nav(/^域名/);
  await query.fill("qa-picked");
  await page.getByText("匹配 2 / 5000 项", { exact: true }).waitFor();
  // 数量在工具栏就绪时已可读，卡片组件在首次进入列表时独立加载。
  await cards.nth(1).waitFor();
  assert.deepEqual(await cards.evaluateAll((list) => list.map((el) => el.dataset.assetId)), [
    "0",
    "4999",
  ]);
  stage("跨本地日期返回窗口，号码待处理计数重新计算");
  await nav(/^总览/);
  const caption = page.locator(".overview-headline");
  await caption.waitFor();
  await page.clock.setFixedTime(new Date(2026, 7, 31, 21));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await caption.filter({ hasText: "2250 项需要留意" }).waitFor();
  await page.clock.setFixedTime(new Date(2026, 8, 1, 7));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await caption.filter({ hasText: "2286 项需要留意" }).waitFor();
  await page
    .locator(".attention-row")
    .filter({ hasText: /号码台账.*36 项需要留意/ })
    .waitFor();
  console.log(
    which,
    "10,000 assets, 51 checkboxes for 5,000 domains, only two tagged after reload",
  );
});
