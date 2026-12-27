import assert from "node:assert/strict";
import { test } from "node:test";
import {
  billingFromForm,
  calendarDay,
  dueTotals,
  normalizeBilling,
  renewalCalendar,
  renewalCosts,
  renewalTimeline,
} from "../../electron/services/renewals.mjs";
import { forecast, recordedSpending, renewalRecords } from "./forecast.ts";
import { allRenewals, filterRenewals } from "./renewal-filter.ts";
import { recordRenewal, undoableChange, undoRenewal } from "./renewal-record.ts";
import { renewalStep } from "./renewal-step.ts";
import type {
  ActivityItem,
  AiAsset,
  Domain,
  PhoneNumber,
  ServiceAsset,
  Server,
  Snapshot,
} from "./types.ts";

const today = "2028-01-31";
const now = new Date(today + "T12:00:00");
const monthly = { amount: 12.34, currency: "CNY", cycle: "month" } as const;
const common = {
  id: "shared",
  name: "Demo",
  tags: ["test"],
  status: "online" as const,
  notes: "private test",
  expiresAt: today,
  billing: monthly,
};
const domain: Domain = {
  ...common,
  name: "renew.example.test",
  registrar: "QA",
  nameservers: ["ns.example.test"],
  autoRenew: true,
  dns: "QA",
  status: "offline",
};
const service: ServiceAsset = { ...common, category: "custom", url: "", provider: "QA" };
const state: Snapshot & { activity: ActivityItem[] } = {
  domains: [domain],
  servers: [],
  services: [service],
  aiAssets: [],
  mailboxes: [],
  secrets: [],
  certs: [],
  activity: [],
};

const findDomain = (s: Snapshot) => renewalTimeline(s, { now }).find((x) => x.kind === "domain")!;
test("短月后恢复原扣费日，用户主动改期或改为年付则重新计算", () => {
  const first = { ...state, ...recordRenewal(state, findDomain(state), "one", now) };
  const edited = first.domains[0];
  const form = { amount: "13", cycle: "month", currency: "CNY", expiresAt: "2028-02-29" };
  assert.equal(billingFromForm(form, edited)?.cycleDay, 31);
  assert.equal(billingFromForm({ ...form, expiresAt: "2028-02-25" }, edited)?.cycleDay, undefined);
  assert.equal(billingFromForm({ ...form, cycle: "year" }, edited)?.cycleDay, undefined);
  assert.equal(normalizeBilling(JSON.parse(JSON.stringify(edited.billing)))?.cycleDay, 31);
  assert.equal(normalizeBilling({ ...monthly, cycleDay: 55 })?.cycleDay, undefined);
  assert.deepEqual(
    renewalCalendar(first, { from: "2028-02-01", to: "2028-04-30", now })
      .filter((x) => x.kind === "domain")
      .map((x) => x.date),
    ["2028-02-29", "2028-03-31", "2028-04-30"],
  );
  assert.equal(
    renewalStep({ kind: "domain", date: "2028-02-29", billing: monthly })?.next,
    "2028-03-29",
  );
});

test("闰日年付在下个闰年回到二月二十九日", () => {
  let current = {
    ...state,
    domains: [
      { ...domain, expiresAt: "2028-02-29", billing: { ...monthly, cycle: "year" as const } },
    ],
  } as typeof state;
  for (let i = 0; i < 4; i++) {
    const entry = renewalTimeline(current, { now, withinDays: 1600 }).find(
      (x) => x.kind === "domain",
    )!;
    current = { ...current, ...recordRenewal(current, entry, "leap-" + i, now) };
    assert.equal(current.domains[0].expiresAt, 2029 + i + "-02-" + (i === 3 ? "29" : "28"));
  }
});
test("续费按闰年月末顺延。日期、活动与金额一起更新，不接触同 ID 服务", () => {
  const patch = recordRenewal(state, findDomain(state), "payment-1", now);
  assert.ok(patch);
  const updated = { ...state, ...patch };
  assert.equal(updated.domains[0].expiresAt, "2028-02-29");
  assert.equal(updated.domains[0].status, "online");
  assert.equal(updated.domains[0].autoRenew, true);
  assert.strictEqual(updated.services, state.services);
  assert.equal(state.domains[0].expiresAt, today);
  assert.equal(updated.activity[0].renewal?.amount, 12.34);
  assert.doesNotMatch(JSON.stringify(updated.activity), /private test/);
  assert.equal(recordedSpending(updated.activity, today, "CNY")[2].amount, 12.34);
  assert.equal(recordRenewal(updated, findDomain(state), "stale", now), undefined);
  assert.equal(recordRenewal(updated, findDomain(updated), "payment-1", now), undefined);
});

test("撤销不覆盖后来修改的标签、备注、价格与探测，金额只撤销一次", () => {
  const updated = { ...state, ...recordRenewal(state, findDomain(state), "r", now) };
  const changed = {
    ...updated.domains[0],
    notes: "new note",
    probedAt: "2028-01-31T12:03:00Z",
    probeError: "failed",
    status: "warning" as const,
    tags: ["changed"],
    billing: { ...monthly, amount: 99 },
  };
  const latest = { ...updated, domains: [changed] };
  const patch = undoRenewal(latest, "r", now);
  assert.ok(patch);
  const restored = { ...latest, ...patch };
  assert.deepEqual(restored.domains, [{ ...changed, expiresAt: today }]);
  assert.equal(undoRenewal(restored, "r", now), undefined);
  assert.equal(recordedSpending(restored.activity, today, "CNY")[2].count, 0);
  assert.equal(restored.activity.length, 2);
});

test("资产已删除、到期日已更新或存在新续费时拒绝过时撤销，不复活记录", () => {
  const first = { ...state, ...recordRenewal(state, findDomain(state), "one", now) };
  assert.equal(undoRenewal({ ...first, domains: [] }, "one", now), undefined);
  assert.equal(undoRenewal({ ...first, domains: [domain] }, "one", now), undefined);
  const second = { ...first, ...recordRenewal(first, findDomain(first), "two", now) };
  assert.equal(first.domains[0].billing?.cycleDay, 31);
  assert.equal(second.domains[0].expiresAt, "2028-03-31");
  assert.deepEqual(second.domains[0].billing, monthly);
  assert.equal(undoableChange(second, "one"), undefined);
  assert.equal(undoableChange({ ...second, domains: first.domains }, "one"), undefined);
  const back = { ...second, ...undoRenewal(second, "two", now) };
  assert.deepEqual(back.domains, first.domains);
  const restored = { ...back, ...undoRenewal(back, "one", now) };
  assert.deepEqual(restored.domains, state.domains);
});

test("新价格、投影、无效日期、一次性费用与卡片有效期不允许直接标记", () => {
  const entry = findDomain(state);
  assert.equal(
    recordRenewal(state, { ...entry, billing: { ...monthly, amount: 200 } }, "x", now),
    undefined,
  );
  assert.equal(recordRenewal(state, { ...entry, projected: true }, "x", now), undefined);
  assert.equal(renewalStep({ ...entry, date: "2028-02-30" }), null);
  assert.equal(renewalStep({ ...entry, fixedExpiry: true }), null);
  assert.equal(renewalStep({ ...entry, providerManaged: true }), null);
  const cards = { ...state, services: [{ ...service, card: { kind: "payment" as const } }] };
  assert.equal(recordRenewal(cards, { ...entry, kind: "service" }, "x", now), undefined);
  assert.equal(renewalStep({ ...entry, billing: { cycle: "once" } }), null);
});

test("AI 手工订阅保留本地时刻，切换为平台同步后不能标记或回滚", () => {
  const ai = {
    id: "sub",
    name: "QA",
    monthlyUsd: 15,
    renewsAt: new Date(2028, 0, 31, 23, 50).toISOString(),
  } as AiAsset;
  const before = { ...state, aiAssets: [ai] };
  const entry = renewalTimeline(before, { now }).find((x) => x.kind === "ai")!;
  const updated = { ...before, ...recordRenewal(before, entry, "one", now) };
  const next = updated.aiAssets[0].renewsAt;
  assert.equal(calendarDay(next), "2028-02-29");
  assert.equal(new Date(next).getHours(), 23);
  assert.equal(new Date(next).getMinutes(), 50);
  const feb = renewalTimeline(updated, { now }).find((x) => x.kind === "ai")!;
  assert.equal(renewalStep(feb)?.next, "2028-03-31");
  assert.equal(
    undoRenewal(
      { ...updated, aiAssets: [{ ...updated.aiAssets[0], oauthAccountId: "test" }] },
      "one",
      now,
    ),
    undefined,
  );
  assert.equal(
    recordRenewal(
      { ...before, aiAssets: [{ ...ai, oauthAccountId: "test", subscriptionExpiresAt: today }] },
      entry,
      "two",
      now,
    ),
    undefined,
  );
  const back = { ...updated, ...undoRenewal(updated, "one", now) };
  assert.equal(back.aiAssets[0].renewsAt, ai.renewsAt);
});

test("号码只记录脱敏名称，撤销保留新关联。主机撤销不会丢失新指标", () => {
  const phone = {
    ...common,
    provider: "Demo",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    label: "",
    number: "15700001111",
    subscriptionIds: ["A"],
  } satisfies PhoneNumber;
  const before = { ...state, phoneNumbers: [phone], servers: [common as Server] };
  for (const kind of ["phone", "server"] as const) {
    const entry = renewalTimeline(before, { now }).find((x) => x.kind === kind)!;
    const updated = { ...before, ...recordRenewal(before, entry, kind, now) };
    assert.doesNotMatch(JSON.stringify(updated.activity), /1570000/);
    const latest = {
      ...updated,
      phoneNumbers: [{ ...updated.phoneNumbers[0], subscriptionIds: ["B"] }],
      servers: [{ ...updated.servers[0], cpu: 95 }],
    };
    const final = { ...latest, ...undoRenewal(latest, kind, now) };
    assert.equal(final.servers[0].cpu, 95);
    assert.equal(final.servers[0].expiresAt, today);
    assert.equal(final.phoneNumbers[0].expiresAt, today);
    assert.deepEqual(final.phoneNumbers[0].subscriptionIds, ["B"]);
  }
});

test("旧记录可查金额但没有目标不可撤销，重复 ID 和无效记录不重复统计", () => {
  const legacy: ActivityItem = {
    id: "old",
    kind: "domain",
    at: now.toISOString(),
    text: "legacy",
    renewal: { id: "old", currency: "CNY", amount: 0 },
  };
  const activity = [
    legacy,
    { ...legacy, id: "another" },
    { ...legacy, at: "invalid", renewal: { ...legacy.renewal!, id: "invalid" } },
  ];
  assert.deepEqual(
    renewalRecords(activity, "CNY").map((x) => x.id),
    ["old"],
  );
  assert.equal(recordedSpending(activity, today, "CNY")[2].count, 1);
  assert.equal(undoableChange({ ...state, activity }, "old"), undefined);
  assert.equal(normalizeBilling({ ...monthly, amount: "  " }), undefined);
});

test("时间线与日历共用周期费，年化保留卡费但卡片有效期没有预测扣款", () => {
  const source = {
    ...state,
    services: [
      { ...service, card: { kind: "esim" as const } },
      { ...service, id: "once", billing: { ...monthly, cycle: "once" as const, amount: 500 } },
      { ...service, id: "missing", billing: undefined },
      {
        ...service,
        id: "past",
        expiresAt: "2028-01-30",
        billing: { ...monthly, currency: "USD" as const, amount: 9 },
      },
    ],
    aiAssets: [{ id: "free", monthlyUsd: 0, monthlyUsdKnown: true, renewsAt: today } as AiAsset],
  };
  const entries = renewalTimeline(source, { now });
  assert.deepEqual(dueTotals(entries), { CNY: 12.34, USD: 9 });
  assert.deepEqual(renewalCosts(entries), { CNY: 12.34, USD: 9, priced: 3, projected: 0 });
  const bill = renewalCalendar(source, { from: today, to: "2028-02-29", now });
  assert.deepEqual(renewalCosts(bill), { CNY: 24.68, USD: 9, priced: 5, projected: 3 });
  const projection = forecast(source, today, "CNY");
  assert.equal(projection.annual, 296.16);
  assert.equal(projection.undated, 1);
  assert.deepEqual(
    projection.plan.map((m) => m.amount),
    Array(6).fill(12.34),
  );
  assert.deepEqual(
    filterRenewals(entries, { ...allRenewals, charge: "expiry" }).map((x) => x.id),
    ["shared", "once"],
  );
  assert.equal(filterRenewals(entries, { ...allRenewals, charge: "missing" })[0].id, "missing");
  assert.equal(
    filterRenewals(entries, { ...allRenewals, charge: "USD", date: "overdue" })[0].id,
    "past",
  );
  assert.equal(
    filterRenewals(entries, { ...allRenewals, kind: "domain", query: "2028 TEST", charge: "CNY" })
      .length,
    1,
  );
});
