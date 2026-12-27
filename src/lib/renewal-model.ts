import {
  calendarFromAssets,
  renewableAssets,
  spendFromAssets,
  timelineFromAssets,
} from "../../electron/services/renewals.mjs";
import { prepareForecast, type CostSnapshot } from "./forecast.ts";
import { agendaFromAssets } from "./due-agenda.ts";
import type { Reminder } from "./types.ts";
import { lazyValue } from "./lazy-value.ts";

/** 按工作区的资料版本和本地日期构造。未展示的面板不预计算，切页后可复用。 */
export function createRenewalModel(snapshot: CostSnapshot, today: string) {
  const now = new Date(today + "T12:00:00");
  const assets = lazyValue(() => renewableAssets(snapshot));
  const summary = lazyValue(() => spendFromAssets(assets()));
  const horizon = lazyValue(() => timelineFromAssets(assets(), { withinDays: 90, now }));
  const month = lazyValue(() => horizon().filter((x) => x.days <= 30));
  const due = lazyValue(() => month().filter((x) => x.days >= 0));
  const forecasts = lazyValue(() => {
    const currency = prepareForecast(assets(), today);
    return { CNY: currency("CNY"), USD: currency("USD") };
  });
  return {
    snapshot,
    today,
    summary,
    forecasts,
    due,
    timeline: (days: 30 | 90) => (days === 30 ? month() : horizon()),
    calendar: (from: string, to: string) => calendarFromAssets(assets(), { from, to, now }),
    agenda: (reminders: Reminder[]) =>
      agendaFromAssets(
        assets(),
        month().filter((x) => x.days < 0),
        reminders,
        today,
      ),
  };
}
