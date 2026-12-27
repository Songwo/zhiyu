import { attentionOf, createAttentionSelector, healthScore } from "./status.ts";
import { attentionRows, createAttentionFilter } from "./attention-list.ts";
import { isAppleKeyboard } from "./shortcut-labels.ts";
import type { AppState } from "./store.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  selectResourceSnapshot,
  assetRows,
  createAssetFilter,
  filterAssetRows,
  assetGraph,
  type AssetExpiry,
} from "./asset-view.ts";
import { daysUntil } from "./utils.ts";
import type { Snapshot } from "./types.ts";

const snapshot: Snapshot = {
  servers: [
    {
      id: "shared",
      name: "Host 10",
      host: "127.0.0.1",
      username: "qa",
      port: 22,
      label: "Production",
      os: "Linux",
      region: "Local",
      cpu: 9,
      memory: 30,
      disk: 40,
      tags: ["prod", "web"],
      status: "online",
      uptime: "1d",
      notes: "private-note",
      lastSeen: "2026-09-07",
    },
  ],
  domains: [
    {
      id: "shared",
      name: "example.test",
      registrar: "QA",
      expiresAt: "2026-09-10",
      dns: "dns.test",
      nameservers: [],
      autoRenew: false,
      tags: ["prod"],
      status: "warning",
      notes: "private-note",
    },
  ],
  secrets: [
    {
      id: "secret",
      name: "Token",
      kind: "api",
      hint: "hidden",
      value: "do-not-leak",
      lastRotated: "2026-09-07",
      tags: [],
      status: "online",
      notes: "private-note",
    },
  ],
  mailboxes: [],
  aiAssets: [],
  certs: [],
  links: [{ from: { kind: "domain", id: "shared" }, to: { kind: "server", id: "shared" } }],
};

test("表格跨类型保留同 ID 资产，数字保留数值，不读取密钥内容", () => {
  const rows = assetRows(snapshot);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].cpu, 9);
  assert.ok(!JSON.stringify(rows).includes("do-not-leak"));
  assert.ok(!JSON.stringify(rows).includes("private-note"));
});
test("类型、搜索、状态与多个标签共同筛选", () => {
  const rows = assetRows(snapshot);
  assert.equal(filterAssetRows(rows, "servers", "linux", false, ["prod", "web"]).length, 1);
  assert.equal(filterAssetRows(rows, "overview", "", true, ["prod"])[0].kind, "domain");
  assert.equal(filterAssetRows(rows, "servers", "", true, []).length, 0);
  assert.equal(filterAssetRows(rows, "domains", "HOST", false, []).length, 0);
});
test("关系图只连接可见的已保存关联，节点 ID 和位置不冲突", () => {
  const rows = assetRows(snapshot);
  const graph = assetGraph(rows, snapshot.links);
  assert.equal(new Set(graph.nodes.map((node) => node.id)).size, 3);
  assert.equal(new Set(graph.nodes.map((node) => JSON.stringify(node.position))).size, 3);
  assert.equal(graph.edges.length, 1);
  assert.equal(
    assetGraph(
      rows.filter((row) => row.kind === "server"),
      snapshot.links,
    ).edges.length,
    0,
  );
  assert.equal(assetGraph(rows, []).edges.length, 0);
  const vertical = assetGraph(rows, snapshot.links, true);
  assert.equal(vertical.nodes[0].position.x, vertical.nodes[1].position.x);
  assert.notEqual(vertical.nodes[0].position.y, vertical.nodes[1].position.y);
});

test("未采集主机在表格保留为资产，不虚构指标且不进入异常筛选", () => {
  const pending: Snapshot = {
    ...snapshot,
    servers: [{ ...snapshot.servers[0], status: "warning", lastSeen: "", probedAt: undefined }],
  };
  const rows = assetRows(pending);
  const server = rows.find((row) => row.kind === "server");
  assert.ok(server);
  assert.equal(server.pending, true);
  assert.equal(server.cpu, undefined);
  assert.equal(server.memory, undefined);
  assert.equal(filterAssetRows(rows, "servers", "", false, []).length, 1);
  assert.equal(filterAssetRows(rows, "servers", "", true, []).length, 0);
});

test("号码30天到期计入待处理，但不扭曲其它资产健康分", () => {
  const now = new Date(2026, 8, 30, 0, 30);
  const state = {
    ...snapshot,
    phoneNumbers: [
      { id: "due", expiresAt: "2026-10-30" },
      { id: "past", expiresAt: "2026-09-29" },
      { id: "later", expiresAt: "2026-10-31" },
      { id: "unknown", expiresAt: "" },
    ],
  } as AppState;
  const count = attentionOf(state, now);
  assert.equal(count.phones, 2);
  assert.equal(count.total, 3);
  assert.equal(healthScore(state), healthScore({ ...state, phoneNumbers: [] }));
});

test("导航计数跨组件复用，未变列表不重扫，本地跨日和替换记录即时生效", () => {
  let reads = 0;
  const state = {
    ...snapshot,
    domains: [
      {
        ...snapshot.domains[0],
        get status() {
          reads++;
          return "online" as const;
        },
      },
    ],
    phoneNumbers: [{ id: "next", expiresAt: "2027-01-31" }],
  } as Snapshot;
  const select = createAttentionSelector();
  const night = new Date(2026, 11, 31, 23, 59);
  const morning = new Date(2027, 0, 1, 0, 1);
  assert.equal(select(state, night).total, 0);
  assert.equal(select({ ...state, servers: [] }, night).total, 0);
  assert.equal(select(state, morning).phones, 1);
  assert.equal(select(state, night).phones, 0);
  assert.equal(reads, 1);
  const failed = { ...state, domains: [{ ...state.domains[0], probeError: "offline" }] };
  assert.equal(select(failed, morning).total, 2);
  assert.deepEqual(select(failed, morning), attentionOf(failed, morning));
  assert.equal(select(state, morning).total, 1);
  failed.domains[0].probeError = "";
  assert.equal(attentionOf(failed, morning).total, 1);
});

test("待处理清单覆盖八类资产，数量与总览一致，优先保留已确认的告警", () => {
  const today = new Date(2026, 8, 30, 15);
  const server = { ...snapshot.servers[0], status: "warning" };
  const state = {
    ...snapshot,
    servers: [
      server,
      { ...server, id: "paused", collect: false },
      { ...server, id: "pending", lastSeen: "" },
      { ...server, id: "failure", status: "online", lastSeen: "", probeError: "private-error" },
    ],
    domains: [
      ...snapshot.domains,
      { ...snapshot.domains[0], id: "failed", status: "online", probeError: "private-error" },
    ],
    certs: [{ id: "cert", cn: "example.test", trusted: false, status: "online" }],
    phoneNumbers: [
      { id: "today", label: "Mock", number: "private-number", expiresAt: "2026-09-30" },
      { id: "soon", number: "001", expiresAt: "2026-10-30" },
      { id: "later", number: "002", expiresAt: "2026-10-31" },
      { id: "none", number: "003", expiresAt: "" },
    ],
    mailboxes: [{ id: "inbox", address: "a@example.test", status: "offline" }],
    services: [{ id: "service", name: "测试", status: "warning" }],
    aiAssets: [{ id: "ai", name: "AI", status: "warning", usageAvailable: false }],
    secrets: [{ ...snapshot.secrets[0], status: "warning" }],
  } as Snapshot;
  const rows = attentionRows(state, today);
  assert.equal(rows.length, attentionOf(state, today).total);
  assert.equal(new Set(rows.map((row) => row.kind)).size, 8);
  assert.deepEqual(
    rows.map((row) => row.id),
    [
      "failure",
      "cert",
      "failed",
      "inbox",
      "today",
      "shared",
      "shared",
      "ai",
      "service",
      "secret",
      "soon",
    ],
  );
  for (let limit = 0; limit <= rows.length + 1; limit++) {
    assert.deepEqual(attentionRows(state, today, limit), rows.slice(0, limit));
  }
  assert.doesNotMatch(JSON.stringify(rows), /private-|do-not-leak|hidden|CPU|NaN|undefined|%/);
  const filter = createAttentionFilter(rows);
  assert.equal(filter("private-").length, 0);
  assert.equal(filter("ＴＥＳＴ  采集", "domain", "offline")[0].id, "failed");
  assert.equal(filter("example", "domain", "warning").length, 1);
  assert.equal(filter("30 天后", "phone", "warning")[0].id, "soon");
  assert.equal(filter("采集", "", "warning").length, 0);
});

test("待处理清单只在检索对应类型时读取文字，同一列表重复输入复用索引", () => {
  let reads = 0;
  const filter = createAttentionFilter([
    {
      id: "example",
      status: "warning",
      kind: "domain",
      detail: "待检查",
      get title() {
        reads++;
        return "Sample.TEST";
      },
    },
  ]);
  assert.equal(filter("").length, 1);
  assert.equal(filter("Sample", "server").length, 0);
  assert.equal(reads, 0);
  assert.equal(filter("ＳＡＭＰＬＥ").length, 1);
  assert.equal(filter("test 域名").length, 1);
  assert.equal(reads, 1);
});

test("右栏凑足五个告警后跳过后续资产", () => {
  const domains = Array.from({ length: 5 }, (_, index) => ({
    ...snapshot.domains[0],
    id: String(index),
    status: "offline" as const,
  }));
  domains.push({
    ...domains[0],
    get status(): never {
      throw Error("多读了一条");
    },
  });
  assert.equal(attentionRows({ ...snapshot, domains }, new Date(), 5).length, 5);
});

test("桌面与 Web 键盘标注能识别苹果平台", () => {
  for (const platform of ["darwin", "MacIntel", "iPad", "iPhone"])
    assert.ok(isAppleKeyboard(platform));
  for (const platform of ["win32", "Win64", "Linux x86_64", ""])
    assert.ok(!isAppleKeyboard(platform));
});

test("多关键词独立命中跨字段，顺序、大小写和全角空格不影响结果", () => {
  const rows = assetRows(snapshot);
  const matches = (query: string) => filterAssetRows(rows, "servers", query, false, ["web"]);
  assert.deepEqual(matches("  WEB　local  PRODUCTION\t22 "), [rows[0]]);
  assert.equal(matches("local billing").length, 0);
  assert.equal(matches("private-note").length, 0);
  assert.equal(filterAssetRows(rows, "vault", "hidden", false, []).length, 0);
  assert.equal(filterAssetRows(rows, "vault", "do-not-leak", false, []).length, 0);
});

test("单一分类只索引当前类型，支持按域名服务器查询", () => {
  const rows = assetRows(
    selectResourceSnapshot(
      {
        ...snapshot,
        domains: [{ ...snapshot.domains[0], nameservers: ["ns1.example.test"] }],
        get secrets(): never {
          throw Error("不应读取其他类别");
        },
      },
      "domain",
    ),
  );
  assert.equal(rows.length, 1);
  assert.equal(filterAssetRows(rows, "domains", "ns1 PROD", true, []).length, 1);
});

test("到期范围按本地日历准确包含今天、7 天、30 天，空或无效日期单独筛选", () => {
  const days = [
    "2026-12-24",
    "2026-12-25",
    "2027-01-01",
    "2027-01-02",
    "2027-01-24",
    "2027-01-25",
    "",
    "2026-02-30",
  ];
  const domains = days.map((expiresAt, id) => ({
    ...snapshot.domains[0],
    id: String(id),
    expiresAt,
  }));
  const rows = assetRows(selectResourceSnapshot({ ...snapshot, domains }, "domain"));
  for (const hour of [0, 23]) {
    const now = new Date(2026, 11, 25, hour, 59);
    const ids = (expiry: AssetExpiry) =>
      filterAssetRows(rows, "domains", "qa example", true, ["prod"], { now, expiry }).map(
        (x) => x.id,
      );
    assert.deepEqual(ids("overdue"), ["0"]);
    assert.deepEqual(ids("week"), ["1", "2"]);
    assert.deepEqual(ids("month"), ["1", "2", "3", "4"]);
    assert.deepEqual(ids("missing"), ["6", "7"]);
    assert.equal(ids("all").length, days.length);
    assert.equal(daysUntil("2026-12-25", now), 0);
    assert.equal(daysUntil(new Date(2026, 11, 26, 0, 15).toISOString(), now), 1);
    assert.ok(Number.isNaN(daysUntil("", now)));
  }
});

test("到期范围跨夏令时切换依旧按日历计数", () => {
  assert.equal(daysUntil("2026-03-10", new Date(2026, 2, 7, 23)), 3);
  assert.equal(daysUntil("2026-11-02", new Date(2026, 9, 31, 0)), 2);
});

test("服务类型与自定义字段可组合筛选，字段值不流入通用搜索和关系图", () => {
  const services = ["db", "cache"].map((typeId) => ({
    id: typeId,
    typeId,
    name: "Aurora",
    status: "online" as const,
    category: "custom" as const,
    provider: "QA",
    url: "",
    notes: "",
    tags: ["blue"],
    fields: { region: "Northwest" },
  }));
  const rows = assetRows({
    ...snapshot,
    services,
    assetTypes: [{ id: "db", icon: "database", name: "数据库", fields: [] }],
  });
  assert.deepEqual(
    filterAssetRows(rows, "services", "blue North", false, [], {
      services,
      serviceType: "db",
    }).map((x) => x.id),
    ["db"],
  );
  assert.equal(filterAssetRows(rows, "services", "数据库 QA", false, []).length, 1);
  assert.equal(filterAssetRows(rows, "tags", "North", false, [], { services }).length, 0);
  assert.doesNotMatch(JSON.stringify(assetGraph(rows, [])), /northwest/i);
});

test("服务页首次搜索才读匹配项的自定义字段，切换条件后不会复用旧值", () => {
  let reads = 0;
  const services = ["QA", "dev"].map((tag) => ({
    id: tag,
    name: "Storage " + tag,
    category: "custom" as const,
    tags: [tag],
    expiresAt: "2026-10-11",
    status: "warning" as const,
    url: "",
    provider: "",
    notes: "",
    fields: {
      get zone() {
        reads++;
        return "Zone-" + tag;
      },
    },
  }));
  const rows = assetRows({ ...snapshot, services });
  const options = { now: new Date(2026, 9, 5), services, expiry: "week" as const };
  const find = createAssetFilter(rows, "services", true, ["QA"], options);
  assert.equal(find("").length, 1);
  assert.equal(reads, 0);
  assert.equal(find("zone-qa")[0], find("")[0]);
  assert.equal(find("ZONE STORAGE").length, 1);
  assert.equal(find("zone-dev").length, 0);
  assert.equal(reads, 1);
  assert.doesNotMatch(JSON.stringify(rows), /zone-qa/i);
  const changed = services.map((entry) => ({ ...entry, fields: { zone: "West" } }));
  const next = createAssetFilter(rows, "services", true, ["QA"], { ...options, services: changed });
  assert.equal(next("zone-qa").length, 0);
  assert.equal(next("west")[0].id, "QA");
  assert.equal(createAssetFilter(rows, "tags", false, [], options)("zone-qa").length, 0);
  assert.equal(reads, 1);
});

test("总览和待处理列表识别失败的探测、不受信任证书，排除暂停或未采集的主机", () => {
  const failed = { ...snapshot.servers[0], probeError: "synthetic error" };
  const state = {
    ...snapshot,
    servers: [
      failed,
      { ...failed, id: "paused", collect: false },
      { ...snapshot.servers[0], id: "pending", lastSeen: "" },
    ],
    domains: [{ ...snapshot.domains[0], status: "online", probeError: "synthetic error" }],
    certs: [
      {
        id: "tls",
        cn: "test",
        issuer: "QA",
        tags: [],
        expiresAt: "",
        sans: [],
        status: "online",
        trusted: false,
        notes: "",
      },
    ],
  } satisfies Snapshot;
  const rows = assetRows(state);
  const matches = filterAssetRows(rows, "tags", "", true, []);
  assert.deepEqual(
    matches.map((x) => x.kind),
    ["server", "domain", "cert"],
  );
  assert.equal(rows.find((x) => x.id === "paused")?.paused, true);
  assert.ok(matches.every((x) => x.status === "offline"));
  assert.equal(attentionOf(state).total, matches.length);
  assert.doesNotMatch(JSON.stringify(rows), /synthetic error/);
});
