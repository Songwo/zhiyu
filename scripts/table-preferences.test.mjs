import test from "node:test";
import assert from "node:assert/strict";
import {
  compactHiddenColumns,
  defaultTable,
  readTablePreferences,
} from "../src/lib/table-preferences.ts";

test("按资产类别保存显示偏好，保留多列排序，但不保存选中行、页码或检索内容", () => {
  const input = {
    server: {
      pageSize: 100,
      sorting: [
        { id: "cpu", desc: true, detail: "private" },
        { id: "name", desc: false },
      ],
      pageIndex: 3,
      rowSelection: { foo: true },
      query: "internal",
    },
    domain: { pageSize: 50, sorting: [] },
  };
  const stored = readTablePreferences(input);
  assert.deepEqual(stored, {
    server: {
      pageSize: 100,
      sorting: [
        { id: "cpu", desc: true },
        { id: "name", desc: false },
      ],
    },
    domain: { pageSize: 50, sorting: [] },
  });
  assert.deepEqual(readTablePreferences(stored), stored);
});
test("兼容旧设置，忽略未知视图、重复排序列和不合法的每页大小", () => {
  assert.deepEqual(readTablePreferences(null), {});
  assert.deepEqual(
    readTablePreferences({
      other: {},
      all: 42,
      mail: { pageSize: -10, sorting: [{ id: "subject", desc: true }] },
      ai: { pageSize: "100", sorting: ["name", null, { id: "cost", desc: "true" }] },
      domain: {
        pageSize: 25,
        sorting: [
          { id: "dns", desc: true },
          { id: "dns", desc: false },
        ],
      },
    }),
    {
      mail: defaultTable,
      ai: defaultTable,
      domain: { pageSize: 25, sorting: [{ id: "dns", desc: true }] },
    },
  );
});

test("列设置按类型校验。名称与操作不可隐藏，隐藏的排序列自动让位给可见列", () => {
  const result = readTablePreferences({
    domain: {
      hiddenColumns: ["tags", "dns", "cpu", "name", "dns", "actions", "internal", null],
      sorting: [
        { id: "dns", desc: true },
        { id: "expires", desc: false },
      ],
    },
    server: { hiddenColumns: ["memory"], sorting: [{ id: "memory", desc: true }] },
    cert: { hiddenColumns: "issuer", sorting: [{ id: "tags", desc: false }] },
  });
  assert.deepEqual(result.domain, {
    pageSize: 25,
    sorting: [{ id: "expires", desc: false }],
    hiddenColumns: ["dns", "tags"],
  });
  assert.deepEqual(result.server, { ...defaultTable, hiddenColumns: ["memory"] });
  assert.deepEqual(result.cert, defaultTable);
  assert.deepEqual(readTablePreferences(result), result);
});
test("重点列保留每类资产的关键数据，可一次恢复全部列", () => {
  assert.deepEqual(compactHiddenColumns("domain"), [
    "registrar",
    "dns",
    "autoRenew",
    "cost",
    "tags",
  ]);
  assert.deepEqual(compactHiddenColumns("secret"), ["tags"]);
  assert.ok(!compactHiddenColumns("server").includes("cpu"));
  assert.ok(!compactHiddenColumns("ai").includes("monthlyUsd"));
  assert.deepEqual(readTablePreferences({ mail: { ...defaultTable, hiddenColumns: [] } }), {
    mail: defaultTable,
  });
});
