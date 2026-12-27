import assert from "node:assert/strict";
import { test } from "node:test";
import { agendaCosts, dueAgenda } from "./due-agenda.ts";
import type { Reminder } from "./types";

function memo(dueAt: string, done = false): Reminder {
  return { id: dueAt, title: "续费", note: "", dueAt, repeat: "none", leadDays: 3, done };
}

test("续费小计按币种及所选日期计算，排除备忘、一次性消费和卡片有效期", () => {
  const entries = [
    ["2026-12-30", "CNY", "month", 9.99],
    ["2026-12-31", "USD", "year", 12.25],
    ["2026-12-28", "CNY", "once", 9],
    ["2026-10-01", "USD", "month", 0.1],
  ].map(([expiresAt, currency, cycle, amount], i) => ({
    id: String(i),
    name: String(i),
    expiresAt,
    billing: { amount, currency, cycle },
  }));
  const services = [{ ...entries[0], id: "card", card: { kind: "payment" } }];
  const items = dueAgenda({ servers: entries, services }, [memo("2026-12-29")], "2026-12-27");
  assert.deepEqual(agendaCosts(items), { priced: 3, projected: 1, CNY: 9.99, USD: 12.35 });
  assert.deepEqual(agendaCosts(items.filter((item) => item.days <= 3)), {
    priced: 1,
    projected: 0,
    CNY: 9.99,
    USD: 0,
  });
});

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
