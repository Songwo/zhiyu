// 只测共享的检索逻辑。使用合成数据和固定日期，不启动窗口、不读写工作区。
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { assetRows, createAssetFilter, selectResourceSnapshot } from "../src/lib/asset-view.ts";
import { createCommandSearch } from "../src/lib/command-results.mjs";
import {
  defaultOpsFilter,
  createOperationsFilter,
  operationsIndex,
} from "../src/lib/operations-index.ts";
import { largeWorkspace } from "./large-workspace-fixture.mjs";
import { createAttentionSelector } from "../src/lib/status.ts";
import { attentionRows, createAttentionFilter } from "../src/lib/attention-list.ts";

const today = "2026-10-01";
const now = new Date(today + "T12:00:00");
const snapshot = largeWorkspace();
const groups = [
  ...[snapshot.domains, snapshot.services].map((assets, i) => ({
    heading: ["域名", "服务"][i],
    entries: assets.map(({ id, name, tags }) => ({ id, label: name, search: tags.join(" ") })),
  })),
  {
    heading: "号码",
    entries: snapshot.phoneNumbers.map(({ id, number }) => ({ id, label: number, search: "" })),
  },
];

function bench(label, prepare, queries, repeat = 1) {
  const run = (search) => queries.map((query) => search(query));
  const start = performance.now();
  const search = prepare();
  const expected = search(queries[0]);
  const cold = performance.now() - start;
  const totals = run(search);
  assert.equal(totals[0], expected);
  assert.ok(totals.every((n) => n > 0));
  const ms = [];
  for (let i = 0; i < 13; i++) {
    const before = performance.now();
    let counts;
    for (let j = 0; j < repeat; j++) counts = run(search);
    if (i >= 4) ms.push((performance.now() - before) / (repeat * queries.length));
    assert.deepEqual(counts, totals);
  }
  const median = ms.sort((a, b) => a - b)[4];
  console.log(
    `${label}   first=${cold.toFixed(3)} ms   warm=${median.toFixed(4)} ms/op   hits=${totals}`,
  );
  return totals;
}

console.log(
  `Node ${process.version}, 10,000 assets, first query includes preparation, warm = median of 9 batches`,
);
const counts = bench(
  "attention",
  () => {
    const select = createAttentionSelector();
    return () => select(snapshot, now).total;
  },
  [""],
  50,
);
assert.equal(counts[0], 3250);
const pending = bench(
  "pending  ",
  () => {
    const filter = createAttentionFilter(attentionRows(snapshot, now));
    return (query) => filter(query).length;
  },
  ["ＥＤ", "edge 4996", "域名", "应用 3996", "号码", ""],
);
assert.deepEqual(pending, [1250, 1, 1250, 1, 1000, 3250]);
const commands = bench(
  "commands ",
  () => {
    const search = createCommandSearch(groups);
    return (query) => search(query).total;
  },
  ["ＥＤ", "edge", "edge east", "应用 west", "0000", "0000999", ""],
);
assert.deepEqual(commands, [5000, 5000, 2500, 2000, 1000, 1, 10000]);
const services = bench(
  "services ",
  () => {
    const rows = assetRows(selectResourceSnapshot(snapshot, "service"));
    const options = { expiry: "month", now, services: snapshot.services };
    const search = createAssetFilter(rows, "services", false, ["QA"], options);
    return (query) => search(query).length;
  },
  ["应用", "应用 区域", "pro 39", "区域 3999", ""],
);
assert.deepEqual(services, [4000, 4000, 179, 1, 4000]);
const operations = bench(
  "operations",
  () => {
    const index = operationsIndex(snapshot, today);
    const select = createOperationsFilter(index);
    return (search) => select([], { ...defaultOpsFilter, search }).rows.length;
  },
  ["", "edge", "qa east", "edge-49", "edge-4999"],
);
assert.deepEqual(operations, [5000, 5000, 2500, 111, 1]);
