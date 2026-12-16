import { daysUntil, localDay } from "../../electron/services/reminders.mjs";
import { renewalCalendar, renewalTimeline } from "../../electron/services/renewals.mjs";
import type { Reminder } from "./types";

export function dueAgenda(
  snapshot: Parameters<typeof renewalCalendar>[0],
  reminders: Reminder[],
  today: string,
) {
  const now = new Date(today + "T12:00:00");
  const end = new Date(now);
  end.setDate(end.getDate() + 14);
  const overdue = renewalTimeline(snapshot, { withinDays: -1, now });
  const assets = [
    ...overdue.map((entry) => ({ ...entry, projected: false })),
    ...renewalCalendar(snapshot, { from: today, to: localDay(end), now }),
  ];
  const memos = reminders
    .filter((r) => !r.done)
    .map((r) => ({ r, days: daysUntil(r.dueAt, now) }))
    .filter((item) => item.days <= 14);
  return [...memos, ...assets.map((entry) => ({ entry, days: entry.days }))].sort(
    (a, b) => a.days - b.days,
  );
}
