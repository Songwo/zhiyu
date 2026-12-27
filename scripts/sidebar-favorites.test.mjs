import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SIDEBAR_FAVORITES,
  DEFAULT_QUICK_NAV,
  quickNavItems,
  setQuickNavSlot,
  moveSidebarFavorite,
  placeSidebarFavorite,
  normalizeSidebarFavorites,
  sidebarPages,
} from "../src/lib/navigation.ts";

test("底栏沿用原始入口，过滤重复与未知项，只允许网页版选择主机监控", () => {
  assert.deepEqual(quickNavItems("web", null), ["overview", "host", "servers", "docs"]);
  assert.deepEqual(quickNavItems("desktop", []), DEFAULT_QUICK_NAV.desktop);
  const invalid = ["host", "mail", "mail", {}, "old", null, "docs"];
  assert.deepEqual(quickNavItems("desktop", invalid), [
    "mail",
    "docs",
    "overview",
    "servers",
    "ai",
  ]);
  assert.deepEqual(quickNavItems("web", invalid), ["host", "mail", "docs", "overview"]);
  assert.equal(quickNavItems("web", ["domains", "cards", "docs", "ai", "mail"]).length, 4);
});

test("底栏选中已有入口时两格交换，不影响用户当前的原数组", () => {
  const items = quickNavItems("desktop", null);
  assert.deepEqual(setQuickNavSlot("desktop", items, 2, "phones"), [
    "overview",
    "servers",
    "phones",
    "ai",
    "docs",
  ]);
  assert.deepEqual(setQuickNavSlot("desktop", items, 4, "renewals"), [
    "overview",
    "servers",
    "docs",
    "ai",
    "renewals",
  ]);
  assert.equal(setQuickNavSlot("desktop", items, 1, "host"), items);
  assert.equal(setQuickNavSlot("desktop", items, -1, "tags"), items);
  assert.equal(setQuickNavSlot("desktop", items, 2.5, "tags"), items);
  assert.deepEqual(items, DEFAULT_QUICK_NAV.desktop);
});

test("常用入口可直接跨行移动，非法位置、未固定的项目和原地放下均不写入", () => {
  const ids = ["overview", "certs", "servers", "docs", "mail"];
  const top = placeSidebarFavorite(ids, "docs", 0);
  assert.deepEqual(top, ["docs", "overview", "certs", "servers", "mail"]);
  assert.deepEqual(placeSidebarFavorite(top, "docs", 3), ids);
  for (const to of [-1, 0, NaN, 1.1, Infinity, ids.length])
    assert.equal(placeSidebarFavorite(ids, "overview", to), ids);
  assert.equal(placeSidebarFavorite(ids, "phones", 2), ids);
});

test("常用入口兼容旧偏好，区分主动清空和无法使用的配置", () => {
  for (const value of [undefined, null, 5, "domains", ["obsolete", "host"]]) {
    assert.deepEqual(normalizeSidebarFavorites(value), ["overview", "renewals", "mail", "docs"]);
  }
  assert.deepEqual(normalizeSidebarFavorites([]), []);
  assert.deepEqual(normalizeSidebarFavorites(["domains", "docs", "domains", 0, "host", "ai"]), [
    "domains",
    "docs",
    "ai",
  ]);
});

test("常用入口保持用户的排序、页面名称与告警类型，移动时不改变原数组", () => {
  const ids = [...DEFAULT_SIDEBAR_FAVORITES, "servers"];
  const next = moveSidebarFavorite(ids, "servers", -1);
  assert.deepEqual(next, ["overview", "renewals", "mail", "servers", "docs"]);
  assert.deepEqual(
    sidebarPages(next).map((page) => page.label),
    ["资产总览", "费用与续费", "邮箱", "服务器", "文档资产"],
  );
  assert.equal(sidebarPages(next)[3].badgeKey, "servers");
  assert.equal(ids.at(-1), "servers");
  assert.deepEqual(moveSidebarFavorite(next, "servers", 1), ids);
  assert.equal(moveSidebarFavorite(ids, "overview", -1), ids);
  assert.equal(moveSidebarFavorite(ids, "servers", 1), ids);
  assert.equal(moveSidebarFavorite(ids, "domains", 1), ids);
});
