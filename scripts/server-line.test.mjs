import { strict as assert } from "node:assert";
import { test } from "node:test";
import { access } from "node:fs/promises";
import {
  canShowReadings,
  hostSummary,
  readPercent,
  regionFlag,
  sortReadings,
} from "../src/lib/server-line.ts";
import {
  defaultOpsFilter,
  filterOperations,
  operationsIndex,
} from "../src/lib/operations-index.ts";

const server = (id, patch = {}) => ({
  id,
  name: id,
  username: "test",
  host: "host.example.test",
  region: "",
  os: "Linux",
  status: "online",
  cpu: 12,
  memory: 34,
  disk: 45,
  lastSeen: "2026-01-02T03:04:05Z",
  ...patch,
});

test("主机汇总区分在线、资源告警、不可达、未采集和暂停", () => {
  const rows = [
    server("a", { nodes: [{}, {}] }),
    server("b", { status: "warning" }),
    server("c", { status: "offline" }),
    server("d", { probeError: "synthetic failure", lastSeen: "" }),
    server("e", { collect: false, status: "offline" }),
    server("f", { lastSeen: "" }),
  ];
  assert.deepEqual(hostSummary(rows), { online: 2, offline: 2, pending: 1, paused: 1, nodes: 2 });
  assert.ok(canShowReadings(rows[1]));
  for (const s of rows.slice(2)) {
    assert.equal(canShowReadings(s), false);
    assert.equal(readPercent(s, "cpu", 92), null);
  }
});
test("读数排序保留零值和相同值顺序，未采集项目置底，原数组不变", () => {
  const servers = [
    server("zero", { cpu: 0 }),
    server("offline", { status: "offline" }),
    server("a"),
    server("b"),
    server("legacy", { cpu: NaN }),
    server("idle", { lastSeen: "" }),
  ];
  const map = new Map(servers.map((s) => [s.id, s]));
  const order = (rows) => rows.map((s) => s.id);
  const sort = (live) => order(sortReadings(servers, map, "cpu", live));
  assert.deepEqual(sort(), ["a", "b", "zero", "offline", "legacy", "idle"]);
  assert.deepEqual(sort({ b: 76.5, idle: 89 }), ["b", "a", "zero", "offline", "legacy", "idle"]);
  assert.deepEqual(order(servers), ["zero", "offline", "a", "b", "legacy", "idle"]);
  for (const value of [NaN, Infinity, -1, 101, "83"])
    assert.equal(readPercent(server("x", { disk: value }), "disk"), null);
  assert.equal(readPercent(servers[0], "cpu"), 0);
});
test("默认顺序与到期、异常排序互不影响，凭据不进入行对象", () => {
  const list = [
    server("prod-02", { customSecrets: [{ value: "hiddenKey" }], expiresAt: "2027-01-05" }),
    server("prod-01", { status: "offline", expiresAt: "2027-01-12" }),
  ];
  const idx = operationsIndex({ servers: list, domains: [], certs: [] }, "2027-01-01");
  const ids = (patch) =>
    filterOperations(idx, [], { ...defaultOpsFilter, ...patch }).rows.map((s) => s.id);
  assert.deepEqual(ids({ originalOrder: true }), ["prod-02", "prod-01"]);
  assert.deepEqual(ids({}), ["prod-01", "prod-02"]);
  assert.deepEqual(ids({ byExpiry: true }), ["prod-02", "prod-01"]);
  assert.deepEqual(ids({ originalOrder: true, search: "prod 01" }), ["prod-01"]);
  assert.equal(JSON.stringify(idx).includes("hiddenKey"), false);
});
test("地区标记仅查本地已知位置，缺少明确位置时回退为主机图标", async () => {
  assert.equal(regionFlag("ap-southeast-1 · 新加坡"), "SG");
  assert.equal(regionFlag("cn-hangzhou · 杭州"), "CN");
  assert.equal(regionFlag("Oregon / US"), "US");
  assert.equal(regionFlag("东京"), "JP");
  for (const name of ["", "US-unknown", "singapore.example", "10.0.0.3", "../CN.svg", "unknown"])
    assert.equal(regionFlag(name), undefined);
  for (const code of "CN JP HK SG KR US DE GB FR NL AU CA TW IN RU BR FI CH IE SE TH ID MY".split(
    " ",
  )) {
    assert.equal(regionFlag(code), code);
    await access(new URL("../public/brand/regions/" + code + ".svg", import.meta.url));
  }
});
