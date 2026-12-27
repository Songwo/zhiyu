import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { localDay } from "../electron/services/reminders.mjs";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const sample = () => ({
  ...EMPTY_SNAPSHOT,
  domains: Array.from({ length: 2001 }, (_, i) => ({
    id: "d" + i,
    name: "period-" + String(i).padStart(4, "0") + ".example.test",
    expiresAt: localDay(new Date()),
    billing: { amount: 1, currency: "CNY", cycle: "month" },
    status: "online",
    autoRenew: false,
    dns: "QA",
    registrar: "QA",
    tags: [],
    nameservers: [],
    notes: "",
    demo: true,
  })),
});
await runIsolatedWorkspaces("renewal-scale", sample, async ({ page, which, stage }) => {
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const region = (name) => page.getByRole("region", { name, exact: true });
  const home = region("近期续费");
  const timeline = region("到期时间线");
  const forecast = region("续费预测");
  const agenda = page.locator(".calendar-agenda");
  const count = async (root, n) => {
    const rows = root.locator(".renewal-row");
    await rows.nth(n - 1).waitFor();
    assert.equal(await rows.count(), n);
  };
  const pager = (root) => root.locator(".list-pagination").first();
  const jump = async (root, n) => {
    const field = pager(root).getByRole("textbox");
    await field.fill(String(n));
    await field.press("Enter");
  };
  stage("Only five rows on the dashboard, bounded next/last pages");
  await count(home, 5);
  const total = await home.locator(".agenda-costs").innerText();
  assert.match(total, /2,?001/);
  await button(home, "查看全部 2001 项待办").click();
  await count(home, 15);
  await button(pager(home), "下一页").click();
  await pager(home).getByText("16–30 / 2001").waitFor();
  await jump(home, 134);
  await count(home, 6);
  await pager(home).getByText("1996–2001 / 2001").waitFor();
  assert.equal(await home.locator(".agenda-costs").innerText(), total);
  await jump(home, 0);
  await pager(home).getByText("1996–2001 / 2001").waitFor();
  await button(home, "收起").click();
  await count(home, 5);
  stage("Forecast, calendar and timeline have independent pages");
  await button(page.locator(".web-nav"), "续费").click();
  await count(timeline, 30);
  await count(agenda, 10);
  await button(pager(agenda), "下一页").press("Enter");
  await pager(agenda).getByText("11–20 / 2001").waitFor();
  const subs = forecast.locator(".insight-list").filter({ hasText: "订阅分析" });
  await button(subs, "查看全部").click();
  assert.equal(await subs.locator(":scope > button").count(), 16);
  await forecast.locator(".forecast-bars button").first().click();
  const details = forecast.locator(".insight-list").first();
  await pager(details).getByText("1–12 / 2001").waitFor();
  assert.equal(await details.locator(":scope > button").count(), 12);
  await jump(timeline, 67);
  await count(timeline, 21);
  await pager(timeline).getByText("1981–2001 / 2001").waitFor();
  assert.match(await timeline.innerText(), /续费金额合计.*2,?001/);
  await pager(agenda).getByText("11–20 / 2001").waitFor();
  stage("Full export from the last page, then filter reset");
  const downloading = page.waitForEvent("download");
  await button(timeline, "导出日历").click();
  const data = await readFile(await (await downloading).path(), "utf8");
  assert.equal(data.match(/BEGIN:VEVENT/g)?.length, 2001);
  await timeline.getByRole("textbox", { name: "按名称或到期日搜索" }).fill("period-1919");
  await count(timeline, 1);
  assert.match(await timeline.locator(".renewal-row").innerText(), /period-1919/);
  await button(timeline, "重置筛选").click();
  await pager(timeline).getByText("1–30 / 2001").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await pager(timeline).scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "screenshots/" + which + "-timeline-page.png",
    animations: "disabled",
  });
  assert.ok(
    await page
      .locator(".list-pagination")
      .evaluateAll((els) =>
        els.every(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().right <= innerWidth + 1,
        ),
      ),
  );
  console.log(
    which,
    "2,001 due today, forecast and calendar paging, all 2,001 calendar events exported, filter and 390px passed",
  );
});
