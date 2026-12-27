import test from "node:test";
import assert from "node:assert/strict";
import { demoSnapshot } from "../electron/services/demo.mjs";
import { parseAssetImport, summarizeChange } from "../src/lib/asset-import.ts";

test("拒绝损坏 JSON、未知结构、标识重复和错误的列表项", () => {
  const domain = { id: "a", name: "sample.test" };
  assert.throws(() => parseAssetImport("not json"));
  for (const bad of [
    null,
    42,
    {},
    [],
    { other: [] },
    { state: [] },
    { servers: "bad" },
    { domains: [null] },
    { servers: [{ id: "a" }] },
    { domains: [domain, domain] },
    { domains: [{ ...domain, tags: [null] }] },
    { servers: [{ ...domain, nodes: [null] }] },
    { domains: [{ ...domain, expiresAt: 123 }] },
    { domains: [], reminders: [0] },
  ]) {
    assert.throws(() => parseAssetImport(JSON.stringify(bad)));
  }
});

test("导入导出的快照、带状态的旧文件和带 BOM 的纯文本，不恢复界面状态", () => {
  const original = demoSnapshot();
  const standalone = parseAssetImport(JSON.stringify(original));
  const wrapped = parseAssetImport(
    "\uFEFF" +
      JSON.stringify({ version: 0, state: { ...original, commandOpen: true, activity: [{}] } }),
  );
  assert.deepEqual(standalone, wrapped);
  assert.equal(wrapped.servers[0].id, original.servers[0].id);
  assert.ok(!("commandOpen" in wrapped));
  assert.ok(!("activity" in wrapped));
  const old = parseAssetImport(
    JSON.stringify({ domains: [{ id: "1", name: "old.example.test" }] }),
  );
  assert.deepEqual(old.domains[0].tags, []);
  assert.deepEqual(old.servers, []);
  const rows = summarizeChange(wrapped, old);
  assert.equal(rows.find((c) => c.key === "domains").to, 1);
  assert.equal(rows.find((c) => c.key === "servers").to, 0);
  assert.equal(rows.find((c) => c.key === "servers").from, original.servers.length);
});
