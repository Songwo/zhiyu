import { test } from "node:test";
import assert from "node:assert/strict";
import { forecast, recordedSpending, type CostSnapshot } from "./forecast.ts";
import { incidentChange, operationalStatus } from "./ops-health.ts";
import { certificateFromForm, domainFromForm } from "./infrastructure-form.ts";
import {
  operationsIndex,
  createOperationsFilter,
  filterOperations,
  defaultOpsFilter,
  incidentTarget,
} from "./operations-index.ts";
import type { Server, Domain, ActivityItem } from "./types.ts";
import { SEED_SERVERS, SEED_CERTS, SEED_DOMAINS } from "./seed.ts";

test("域名编辑保留真实 NS、注册信息和续费选择，新建和换域名不套用旧探测", () => {
  const existing = {
    ...SEED_DOMAINS[0],
    name: "old.example.test",
    nameservers: ["ns1.example.test"],
    autoRenew: true,
    statuses: ["clientTransferProhibited"],
    createdAt: "2020-06-01",
    probedAt: "2026-12-25T00:00:00Z",
    probeError: "timeout",
    demo: true,
  };
  const form = {
    name: "OLD.example.test.",
    dns: existing.dns,
    registrar: existing.registrar,
    tags: "edge",
    notes: "after",
    expiresAt: existing.expiresAt,
  };
  const saved = domainFromForm(existing.id, form, existing, existing.billing);
  for (const key of [
    "nameservers",
    "autoRenew",
    "statuses",
    "createdAt",
    "probedAt",
    "probeError",
    "billing",
    "demo",
  ] as const) {
    assert.deepEqual(saved[key], existing[key]);
  }
  assert.equal(saved.notes, "after");
  assert.equal(
    domainFromForm(existing.id, { ...form, autoRenew: "false" }, existing).autoRenew,
    false,
  );
  const replacement = domainFromForm(existing.id, { ...form, name: "new.example.test" }, existing);
  assert.equal(replacement.probedAt, undefined);
  assert.equal(replacement.createdAt, undefined);
  assert.equal(replacement.probeError, undefined);
  assert.deepEqual(replacement.nameservers, []);
  assert.deepEqual(domainFromForm("new", form, null).nameservers, []);
});

test("证书修改说明保留信任结果，改变主机或端口则等待重新探测", () => {
  const cert = {
    ...SEED_CERTS[0],
    cn: "a.example.test",
    host: "edge.example.test",
    port: 443,
    probedAt: "2026-12-20T12:00:00Z",
    trusted: false,
    untrustedReason: "expired",
    protocol: "TLSv1.3",
  };
  const form = {
    cn: cert.cn,
    host: cert.host,
    port: "",
    issuer: cert.issuer,
    expiresAt: "2099-04-12",
    notes: "changed",
    sans: "a.example.test，b.example.test",
  };
  const same = certificateFromForm(cert.id, form, cert);
  assert.equal(same.status, "offline");
  assert.equal(same.trusted, false);
  assert.equal(same.protocol, cert.protocol);
  assert.deepEqual(same.sans, ["a.example.test", "b.example.test"]);
  for (const patch of [
    { host: "other.example.test" },
    { port: "8443" },
    { cn: "other.example.test" },
  ]) {
    const changed = certificateFromForm(cert.id, { ...form, ...patch }, cert);
    assert.equal(changed.trusted, undefined);
    assert.equal(changed.untrustedReason, undefined);
    assert.equal(changed.protocol, undefined);
    assert.equal(changed.probedAt, undefined);
  }
});

test("运维中心可组合类型、状态与关键词，未采集和暂停不会计入告警", () => {
  const base: Server = { ...SEED_SERVERS[0], status: "offline", expiresAt: undefined };
  const servers = [
    { ...base, id: "a", name: "Tokyo", host: "edge.test", tags: ["prod"], notes: "private" },
    { ...base, id: "b", name: "B", collect: false },
    { ...base, id: "c", name: "C", lastSeen: "" },
  ];
  const domains = [
    { id: "d", name: "edge.test", status: "warning", expiresAt: "2026-12-31" },
    { id: "e", name: "docs.test", status: "online", expiresAt: "2027-01-01" },
  ] as Domain[];
  const index = operationsIndex({ servers, domains, certs: [] }, "2026-12-31");
  const all = filterOperations(index, [], defaultOpsFilter);
  assert.deepEqual(all.health, { alerts: 2, unobserved: 2, online: 1 });
  assert.equal(all.rows[0].id, "a");
  const match = filterOperations(index, [], {
    ...defaultOpsFilter,
    kind: "server",
    health: "alerts",
    search: "  EDGE  Prod ",
  });
  assert.deepEqual(
    match.rows.map((row) => row.id),
    ["a"],
  );
  assert.equal(
    filterOperations(index, [], { ...defaultOpsFilter, search: "private" }).rows.length,
    0,
  );
  const dated = filterOperations(index, [], { ...defaultOpsFilter, byExpiry: true });
  assert.deepEqual(
    dated.rows.map((row) => row.days),
    [0, 1, null, null, null],
  );
  const history = filterOperations(
    index,
    [
      { kind: "domain", text: "edge", incident: "recovered" },
      { kind: "server", text: "edge", incident: "offline" },
      { kind: "domain", text: "edge" },
    ] as ActivityItem[],
    { ...defaultOpsFilter, kind: "domain", search: "EDGE" },
  );
  assert.deepEqual(
    history.history.map((event) => event.incident),
    ["recovered"],
  );
});

test("运维排序反复切换保留稳定顺序，计数和事件始终跟随当前查询", () => {
  const domains = ["a", "b", "c"].map((id) => ({
    ...SEED_DOMAINS[0],
    id,
    name: "edge.example.test",
    tags: [id === "a" ? "other" : "prod"],
    status: id === "c" ? ("offline" as const) : ("online" as const),
    expiresAt: id === "c" ? "2026-11-01" : "2026-10-01",
  }));
  const index = operationsIndex({ servers: [], domains, certs: [] }, "2026-10-01");
  const select = createOperationsFilter(index);
  const ids = (rows: typeof index) => rows.map((entry) => entry.id);
  assert.deepEqual(ids(select([], defaultOpsFilter).rows), ["c", "a", "b"]);
  const filtered = { ...defaultOpsFilter, search: "prod", byExpiry: true };
  const events = [{ kind: "domain", text: "prod", incident: "offline" }] as ActivityItem[];
  const result = select(events, filtered);
  assert.deepEqual(ids(result.rows), ["b", "c"]);
  assert.deepEqual(result.health, { alerts: 1, online: 1, unobserved: 0 });
  assert.equal(result.history.length, 1);
  assert.equal(select([], filtered).history.length, 0);
  assert.equal(select(events, { ...filtered, search: "other" }).history.length, 0);
  assert.deepEqual(ids(select([], { ...filtered, byExpiry: false }).rows), ["c", "b"]);
  assert.deepEqual(ids(index), ["a", "b", "c"]);
});

test("异常记录只按类型和编号打开资产，改名不影响定位，旧记录和已删除资产不误跳", () => {
  const asset = { ...SEED_SERVERS[0], id: "server-1", name: "new-name" };
  const index = operationsIndex({ servers: [asset], domains: [], certs: [] }, "2026-12-31");
  const event: ActivityItem = {
    id: "activity-1",
    at: "2026-12-31T00:00:00Z",
    incident: "offline",
    incidentAssetId: asset.id,
    text: "「old-name」出现告警",
    kind: "server",
  };
  assert.equal(incidentTarget(index, event)?.name, "new-name");
  assert.equal(incidentTarget(index, { ...event, kind: "domain" }), undefined);
  assert.equal(incidentTarget(index, { ...event, incidentAssetId: undefined }), undefined);
  assert.equal(incidentTarget(index, { ...event, incidentAssetId: "removed" }), undefined);
  assert.equal(incidentTarget(index, { ...event, incident: undefined }), undefined);
});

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
