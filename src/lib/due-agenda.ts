import { daysUntil, localDay } from "../../electron/services/reminders.mjs";
import {
  calendarFromAssets,
  renewableAssets,
  renewalCosts,
  timelineFromAssets,
  type RenewableAsset,
  type RenewalEntry,
} from "../../electron/services/renewals.mjs";
import type { Reminder } from "./types";

/** Only add known recurring payments. A card's validity date does not renew a subscription. */
export function agendaCosts(items: ReturnType<typeof dueAgenda>) {
  return renewalCosts(items.flatMap((item) => ("entry" in item ? [item.entry] : [])));
}

export function dueAgenda(
  snapshot: Parameters<typeof renewableAssets>[0],
  reminders: Reminder[],
  today: string,
) {
  const assets = renewableAssets(snapshot);
  const overdue = timelineFromAssets(assets, {
    withinDays: -1,
    now: new Date(today + "T12:00:00"),
  });
  return agendaFromAssets(assets, overdue, reminders, today);
}

export function agendaFromAssets(
  records: RenewableAsset[],
  overdue: RenewalEntry[],
  reminders: Reminder[],
  today: string,
) {
  const now = new Date(today + "T12:00:00");
  const end = new Date(now);
  end.setDate(end.getDate() + 14);
  const assets = [
    ...overdue.map((entry) => ({ ...entry, projected: false })),
    ...calendarFromAssets(records, { from: today, to: localDay(end), now }),
  ];
  const memos = reminders
    .filter((r) => !r.done)
    .map((r) => ({ r, days: daysUntil(r.dueAt, now) }))
    .filter((item) => item.days <= 14);
  return [...memos, ...assets.map((entry) => ({ entry, days: entry.days }))].sort(
    (a, b) => a.days - b.days,
  );
}
