import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesFilter,
  filterCriteria,
  readSavedFilters,
  SAVED_FILTER_LIMIT,
} from "../src/lib/saved-filters.ts";

const saved = {
  id: "week",
  name: "本周生产域名",
  view: "domains",
  filter: "attention",
  expiryFilter: "week",
  tagFilter: ["prod", "east"],
  serviceTypeFilter: "",
};
test("保存视图仅提取结构条件，不保留输入过的检索、备注或资产对象", () => {
  const raw = {
    ...saved,
    query: "private",
    note: "private",
    token: "private",
    domains: [{ name: "private" }],
  };
  const entries = readSavedFilters([raw]);
  assert.deepEqual(entries, [{ ...saved, tagFilter: ["east", "prod"] }]);
  assert.equal(JSON.stringify(entries).includes("private"), false);
  assert.deepEqual(filterCriteria(raw).tagFilter, ["east", "prod"]);
  assert.deepEqual(raw.tagFilter, ["prod", "east"]);
  assert.equal(matchesFilter(raw, entries[0]), true);
});
test("校验本机缓存，拒绝不完整或错误类型的条件，不意外放宽筛选范围", () => {
  for (const patch of [
    { tagFilter: "prod" },
    { tagFilter: [null] },
    { tagFilter: ["  "] },
    { name: "" },
    { name: "n".repeat(49) },
    { view: "vault" },
    { view: "host" },
    { id: "" },
    { id: "x\n" },
    { filter: "online" },
    { serviceTypeFilter: "id" },
    { expiryFilter: "nextyear" },
    { filter: "all", expiryFilter: "all", tagFilter: [] },
  ])
    assert.deepEqual(readSavedFilters([{ ...saved, ...patch }]), [], JSON.stringify(patch));
  assert.deepEqual(readSavedFilters({}), []);
  assert.deepEqual(readSavedFilters([null, 6, "bad", {}, ...Array(3).fill(saved)]).length, 1);
  assert.equal(
    readSavedFilters([{ ...saved, view: "services", serviceTypeFilter: "storage" }]).length,
    1,
  );
});
test("同一页不重复保存同名或同条件的预设，各页分别有容量上限", () => {
  const duplicateName = { ...saved, id: "1", filter: "all" };
  const duplicate = { ...saved, id: "2", name: "同条件", tagFilter: ["east", "prod"] };
  const elsewhere = { ...saved, id: "3", view: "certs" };
  assert.equal(readSavedFilters([saved, duplicateName, duplicate, elsewhere]).length, 2);
  const many = Array.from({ length: 15 }, (_, i) => ({
    ...saved,
    id: "n" + i,
    name: "n" + i,
    tagFilter: ["tag-" + i],
  }));
  assert.equal(readSavedFilters([...many, elsewhere]).length, SAVED_FILTER_LIMIT + 1);
});
