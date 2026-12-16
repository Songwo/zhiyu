import assert from "node:assert/strict";
import { test } from "node:test";
import { dueAgenda } from "./due-agenda.ts";
import type { Reminder } from "./types";

function memo(dueAt: string, done = false): Reminder {
  return { id: dueAt, title: "续费", note: "", dueAt, repeat: "none", leadDays: 3, done };
}

test("合并资产和备忘，按日期排序，排除已完成和超出窗口的项目", () => {
  const servers = ["2026-11-25", "2026-11-26", "2026-12-26", "2027-01-09", "2027-01-10"].map(
    (expiresAt) => ({ id: expiresAt, expiresAt }),
  );
  const reminders = [
    memo("2027-01-02"),
    memo("2026-12-24"),
    memo("2026-12-26", true),
    memo("2027-01-10"),
  ];
  const items = dueAgenda({ servers }, reminders, "2026-12-26");
  assert.deepEqual(
    items.map((item) => item.days),
    [-30, -2, 0, 7, 14],
  );
});

test("保留月末推算标记，历史推算日期不计为逾期", () => {
  const servers = [
    {
      id: "test",
      expiresAt: "2026-12-31",
      billing: { cycle: "month", currency: "CNY", amount: 20 },
    },
  ];
  const items = dueAgenda({ servers }, [], "2027-02-25");
  assert.deepEqual(
    items.map((item) => "entry" in item && [item.days, item.entry.projected]),
    [[3, true]],
  );
});
