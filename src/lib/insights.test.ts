import { test } from "node:test";
import assert from "node:assert/strict";
import { forecast, recordedSpending, type CostSnapshot } from "./forecast.ts";
import { incidentChange, operationalStatus } from "./ops-health.ts";
import type { Server, Domain, ActivityItem } from "./types.ts";

test("跨年预测按月底调整，忽略一次性金额，未定日期只计年化，币种独立", () => {
  const servers = [
    {
      id: "monthly",
      expiresAt: "2026-12-31",
      billing: { amount: 10.25, currency: "CNY", cycle: "month" },
    },
    {
      id: "one",
      expiresAt: "2026-12-28",
      billing: { amount: 500, currency: "CNY", cycle: "once" },
    },
    {
      id: "annual",
      expiresAt: "2027-02-10",
      billing: { amount: 70, currency: "CNY", cycle: "year" },
    },
    { id: "no-date", billing: { amount: 10, currency: "CNY", cycle: "year" } },
    {
      id: "usd",
      expiresAt: "2027-06-01",
      billing: { amount: 19, currency: "USD", cycle: "month" },
    },
  ] as Server[];
  const snapshot: CostSnapshot = {
    servers,
    domains: [],
    aiAssets: [],
    certs: [],
    services: [],
    phoneNumbers: [],
  };
  const result = forecast(snapshot, "2026-12-20", "CNY");
  assert.equal(result.annual, 203);
  assert.equal(result.undated, 1);
  assert.deepEqual(
    result.plan.map((x) => x.amount),
    [10.25, 10.25, 80.25, 10.25, 10.25, 10.25],
  );
  assert.equal(result.plan[2].items[1].date, "2027-02-28");
  assert.equal(result.plan[2].items[1].projected, true);
  const usd = forecast(snapshot, "2026-12-20", "USD");
  assert.equal(usd.annual, 228);
  assert.equal(usd.plan.flatMap((m) => m.items).length, 0);
});

test("标记的续费按本地月份分组，无记录与零元可区分", () => {
  const entries = [
    { at: "2026-12-31T23:50:00", renewal: { id: "1", currency: "CNY", amount: 0 } },
    { at: "2027-01-02T00:10:00", renewal: { id: "2", currency: "CNY", amount: 15 } },
    { at: "2027-01-03T18:00:00", renewal: { id: "3", currency: "USD", amount: 20 } },
    { at: "2027-01-05T12:00:00" },
  ] as ActivityItem[];
  assert.deepEqual(recordedSpending(entries, "2027-01-16", "CNY"), [
    { month: "2026-11", amount: 0, count: 0 },
    { month: "2026-12", amount: 0, count: 1 },
    { month: "2027-01", amount: 15, count: 1 },
  ]);
});

test("仅记录新采集带来的状态变化，重复失败不刷屏，恢复可追踪", () => {
  const ok = { status: "online", probedAt: "1" } as Domain;
  const failed = { ...ok, probeError: "timeout", probedAt: "2" };
  assert.equal(incidentChange(ok, failed), "offline");
  assert.equal(incidentChange(failed, { ...failed, probedAt: "3" }), undefined);
  assert.equal(incidentChange(failed, { ...ok, probedAt: "4" }), "recovered");
  assert.equal(incidentChange(ok, { ...ok, status: "warning" }), undefined);
  const pending = { username: "test", lastSeen: "", status: "online" } as Server;
  assert.equal(operationalStatus(pending), "pending");
  assert.equal(operationalStatus({ ...pending, collect: false }), "paused");
});
