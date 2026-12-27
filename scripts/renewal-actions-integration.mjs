import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { localDay } from "../electron/services/reminders.mjs";
import { addMonths } from "../electron/services/renewals.mjs";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const day = (delta) => {
  const date = new Date();
  date.setDate(date.getDate() + delta);
  return localDay(date);
};
const sample = () => ({
  ...EMPTY_SNAPSHOT,
  domains: [
    ["month", 0, { amount: 12.34, currency: "CNY", cycle: "month" }],
    ["annual", -1, { amount: 88, currency: "USD", cycle: "year" }],
    ["unknown", 1, undefined],
    ["archive", 2, { amount: 599, currency: "CNY", cycle: "once" }],
  ].map(([id, offset, billing]) => ({
    id,
    name: id + ".example.test",
    expiresAt: day(offset),
    billing,
    status: "warning",
    autoRenew: true,
    dns: "Demo",
    registrar: "Demo",
    tags: ["lab"],
    nameservers: ["ns.example.test"],
    notes: "Synthetic",
    demo: true,
  })),
});

await runIsolatedWorkspaces(
  "renewals",
  sample,
  async ({ page, context, headers, which, stage }) => {
    const store = "/api/web/store";
    const read = async () => (await context.request.get(store)).json();
    const remoteSave = async (data) =>
      assert.equal((await context.request.put(store, { headers, data })).status(), 200);
    const button = (parent, name) => parent.getByRole("button", { name, exact: true });
    const region = (name) => page.getByRole("region", { name, exact: true });
    const timeline = region("到期时间线");
    const calendar = region("续费日历");
    const history = region("续费明细");
    const nav = () => button(page.locator(".web-nav"), "续费").click();
    const reload = async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator('[data-app-ready="true"]').waitFor();
      if (!(await page.locator('[data-workspace-view="renewals"]').count())) await nav();
      await timeline.waitFor();
    };
    const choose = async (label, option) => {
      await timeline.getByRole("combobox", { name: label }).click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    const rows = timeline.locator(".renewal-row");
    const mark = button(timeline, "标记 month.example.test 已续费");
    const month = history.getByRole("button", { name: /已标记续费 .*12\.34，共 1 项/ });
    const undo = history.getByRole("button", { name: /^撤销标记/ });
    const undoDialog = page.getByRole("alertdialog");
    const today = day(0);
    const nextDay = addMonths(today, 1);
    stage("calendar and totals");
    await nav();
    await rows.first().waitFor();
    await page.getByText("1 项周期费 · 1 项未填费用", { exact: true }).waitFor();
    assert.equal(await rows.count(), 4);
    const text = await timeline.innerText();
    assert.match(text, /12\.34/);
    assert.match(text, /已逾期项目合计 .*88/);
    assert.doesNotMatch(text, /599/);
    await button(calendar, "下个月").click();
    const selected = calendar.locator('.calendar-day[aria-pressed="true"]');
    assert.ok((await selected.getAttribute("aria-label")).startsWith(nextDay));
    await calendar.getByText("按周期推算", { exact: true }).first().waitFor();
    assert.equal(await button(calendar, "标记 month.example.test 已续费").count(), 0);
    await button(calendar, "今天").click();
    await button(calendar, "标记 month.example.test 已续费").waitFor();
    stage("filters and calendar export");
    await choose("费用范围", "未填费用");
    assert.equal(await rows.count(), 1);
    assert.match(await rows.innerText(), /unknown\.example/);
    await choose("费用范围", "仅到期");
    assert.equal(await rows.count(), 1);
    assert.match(await rows.innerText(), /archive\.example/);
    await choose("到期状态", "已逾期");
    assert.equal(await rows.count(), 0);
    assert.ok(await button(timeline, "导出日历").isDisabled());
    await choose("费用范围", "美元周期费");
    await choose("资产类型", "域名");
    await timeline.getByRole("textbox", { name: "按名称或到期日搜索" }).fill("example Annual");
    assert.equal(await rows.count(), 1);
    const downloading = page.waitForEvent("download");
    await button(timeline, "导出日历").click();
    const download = await downloading;
    const ics = await readFile(await download.path(), "utf8");
    assert.equal(ics.match(/BEGIN:VEVENT/g).length, 1);
    assert.match(ics, /annual\.example\.test/);
    assert.doesNotMatch(ics, /month\.example\.test|Synthetic/);
    await button(timeline, "重置筛选").click();
    await timeline.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: "screenshots/" + which + "-renewal-timeline.png",
      animations: "disabled",
    });
    stage("save interruption");
    let interrupt = true;
    const writes = [];
    await page.route("**/api/web/store", async (route) => {
      const req = route.request();
      if (req.method() === "PUT") {
        writes.push(req.postDataJSON().data.state);
        if (interrupt) return route.abort("internetdisconnected");
      }
      return route.continue();
    });
    await mark.click();
    const retry = button(page, "重试保存");
    await retry.waitFor();
    assert.equal(await page.getByText(/已标记续费：下次到期/).count(), 0);
    assert.equal((await read()).data.state.domains[0].expiresAt, today);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].domains[0].expiresAt, nextDay);
    assert.equal(writes[0].activity.filter((x) => x.renewal).length, 1);
    interrupt = false;
    await retry.click();
    await retry.waitFor({ state: "hidden" });
    const saved = await read();
    assert.equal(saved.data.state.domains[0].expiresAt, nextDay);
    assert.equal(saved.data.state.activity.filter((x) => x.renewal).length, 1);
    stage("newer edit and history undo");
    const changed = saved.data.state.domains[0];
    changed.notes = "Another device";
    changed.probedAt = new Date().toISOString();
    changed.status = "offline";
    await remoteSave(saved);
    await reload();
    await month.click();
    await undo.waitFor();
    assert.match(await history.innerText(), /month\.example\.test/);
    await undo.click();
    await undoDialog.waitFor();
    assert.ok((await undoDialog.innerText()).includes(today));
    await page.keyboard.press("Escape");
    await undoDialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 390, height: 844 });
    await history.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.screenshot({
      path: "screenshots/" + which + "-renewal-history-mobile.png",
      animations: "disabled",
    });
    for (const view of [history, timeline, page.locator(".workspace-scroll")]) {
      assert.ok(await view.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    await undo.click();
    await button(undoDialog, "确认撤销").click();
    await page.getByText("已撤销续费标记", { exact: true }).waitFor();
    const after = await read();
    const restored = after.data.state.domains[0];
    assert.equal(restored.expiresAt, today);
    assert.equal(restored.status, "offline");
    assert.equal(restored.notes, "Another device");
    assert.equal(restored.autoRenew, true);
    assert.equal(after.data.state.activity.filter((x) => x.renewal).length, 0);
    assert.equal(await month.count(), 0);
    stage("stale tab write");
    after.data.state.domains[0].expiresAt = day(6);
    await remoteSave(after);
    const conflict = page.waitForResponse((r) => r.url().endsWith(store) && r.status() === 409);
    await mark.click();
    await conflict;
    await rows
      .filter({ hasText: "month.example.test" })
      .locator('[aria-label="' + day(6) + '"]')
      .waitFor();
    assert.equal((await read()).data.state.domains[0].expiresAt, day(6));
    assert.equal(await page.getByText(/已标记续费：下次到期/).count(), 0);
    assert.equal(await month.count(), 0);
    console.log(
      which,
      "passed: filtered ICS, calendar month shift, interrupted save, undo after reload, newer probe, stale write, 390px",
    );
  },
);
