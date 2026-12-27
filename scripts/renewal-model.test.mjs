import assert from "node:assert/strict";
import test from "node:test";
import { renewalCalendar, renewalTimeline, spendSummary } from "../electron/services/renewals.mjs";
import { forecast } from "../src/lib/forecast.ts";
import { dueAgenda } from "../src/lib/due-agenda.ts";
import { createRenewalModel } from "../src/lib/renewal-model.ts";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";

const snapshot = {
  ...EMPTY_SNAPSHOT,
  domains: [
    {
      id: "a",
      name: "renew.example",
      expiresAt: "2028-01-31",
      billing: { amount: 12.01, cycle: "month", currency: "CNY" },
    },
    {
      id: "b",
      name: "other.example",
      expiresAt: "2028-03-01",
      billing: { amount: 7, cycle: "once", currency: "USD" },
    },
    {
      id: "c",
      name: "third.example",
      expiresAt: "2028-04-21",
      billing: { amount: 80, cycle: "year", currency: "USD" },
    },
    { id: "invalid", name: "nodate.example", expiresAt: "2028-02-30" },
  ],
  aiAssets: [{ id: "d", name: "QA", monthlyUsd: 5, renewsAt: "2028-02-10" }],
  phoneNumbers: [
    {
      id: "phone",
      number: "+10000000000",
      expiresAt: "2028-02-11",
      card: {},
      billing: { amount: 10, cycle: "month", currency: "USD" },
    },
  ],
};

test("总览和续费页复用同一批规范化数据，日历、提醒、币种、月底、闰年与原单次 API 一致", () => {
  const today = "2028-02-01";
  const now = new Date(today + "T12:00:00");
  const model = createRenewalModel(snapshot, today);
  assert.deepEqual(model.summary(), spendSummary(snapshot));
  for (const withinDays of [30, 90]) {
    assert.deepEqual(model.timeline(withinDays), renewalTimeline(snapshot, { withinDays, now }));
    assert.equal(model.timeline(withinDays), model.timeline(withinDays));
  }
  const to = "2028-05-01";
  assert.deepEqual(model.calendar(today, to), renewalCalendar(snapshot, { from: today, to, now }));
  assert.deepEqual(
    model.due().map((entry) => entry.id),
    ["d", "phone", "b"],
  );
  for (const currency of ["CNY", "USD"])
    assert.deepEqual(model.forecasts()[currency], forecast(snapshot, today, currency));
  assert.equal(model.forecasts().CNY.plan[0].items[0].date, "2028-02-29");
  assert.equal(model.forecasts().USD.plan[0].amount, 5);
  assert.equal(model.forecasts(), model.forecasts());
  assert.equal(model.summary(), model.summary());
  const reminders = [{ done: false, id: "memo", dueAt: "2028-02-07" }];
  assert.deepEqual(model.agenda(reminders), dueAgenda(snapshot, reminders, today));
  assert.deepEqual(model.agenda([]), dueAgenda(snapshot, [], today));
  assert.equal(model.agenda(reminders).length, model.agenda([]).length + 1);
});

test("延迟计算且单次整理，切换日期、修改资料不会复用过期结果", () => {
  let reads = 0;
  const source = {
    ...snapshot,
    get domains() {
      reads++;
      return snapshot.domains;
    },
  };
  const model = createRenewalModel(source, "2028-02-01");
  assert.equal(reads, 0);
  model.summary();
  model.timeline(30);
  model.timeline(90);
  model.agenda([]);
  model.forecasts();
  model.calendar("2028-01-01", "2028-01-31");
  assert.equal(reads, 1);
  const tomorrow = createRenewalModel(source, "2028-02-02");
  assert.equal(model.timeline(30)[0].days, -1);
  assert.equal(tomorrow.timeline(30)[0].days, -2);
  const removed = createRenewalModel({ ...snapshot, domains: [] }, "2028-02-02");
  assert.equal(removed.summary().byCurrency.CNY.count, 0);
  assert.equal(removed.forecasts().CNY.plan[0].items.length, 0);
  assert.equal(model.summary().byCurrency.CNY.count, 1);
});
