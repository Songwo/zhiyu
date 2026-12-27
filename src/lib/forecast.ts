import {
  calendarFromAssets,
  renewableAssets,
  recurringCharge,
  type BillingCurrency,
  type RenewableAsset,
} from "../../electron/services/renewals.mjs";
import { localDay } from "../../electron/services/reminders.mjs";
import type { ActivityItem, Snapshot } from "./types";

export type CostSnapshot = Pick<
  Snapshot,
  "servers" | "domains" | "phoneNumbers" | "aiAssets" | "certs" | "services"
>;
export function forecast(snapshot: CostSnapshot, today: string, currency: BillingCurrency) {
  return prepareForecast(renewableAssets(snapshot), today)(currency);
}

/** 两种币种共用一次日历投影，之后分别以分为单位累计。 */
export function prepareForecast(assets: RenewableAsset[], today: string) {
  const now = new Date(today + "T12:00:00");
  const start = now.getMonth();
  const year = now.getFullYear();
  const months = Array.from({ length: 6 }, (_, i) =>
    localDay(new Date(year, start + i, 1)).slice(0, 7),
  );
  const entries = calendarFromAssets(assets, {
    from: today,
    to: localDay(new Date(year, start + 6, 0)),
    now,
  });
  return (currency: BillingCurrency) => {
    const events = entries.filter((e) => recurringCharge(e)?.currency === currency);
    const plan = months.map((month) => {
      const items = events.filter((e) => e.date.startsWith(month));
      return {
        month,
        items,
        amount: items.reduce((sum, e) => sum + Math.round(e.billing!.amount * 100), 0) / 100,
      };
    });
    const subscriptions = assets
      .flatMap((e) => {
        if (!e.billing || e.billing.currency !== currency || e.billing.cycle === "once") return [];
        return [
          {
            ...e,
            billing: e.billing,
            annual:
              (Math.round(e.billing.amount * 100) * (e.billing.cycle === "month" ? 12 : 1)) / 100,
          },
        ];
      })
      .sort((a, b) => b.annual - a.annual);
    const annual =
      Math.round(subscriptions.reduce((sum, item) => sum + item.annual, 0) * 100) / 100;
    return {
      plan,
      subscriptions,
      annual,
      undated: subscriptions.filter((e) => !e.date || e.fixedExpiry).length,
    };
  };
}

/** 一个标记只计一次。汇总和展开明细复用相同的金额、币种和本地月份。 */
export function renewalRecords(activity: ActivityItem[], currency: BillingCurrency) {
  const seen = new Set<string>();
  return activity.flatMap((record) => {
    const payment = record.renewal;
    if (
      !payment ||
      payment.currency !== currency ||
      !Number.isFinite(payment.amount) ||
      payment.amount < 0 ||
      !payment.id ||
      seen.has(payment.id)
    )
      return [];
    const date = new Date(record.at);
    if (!Number.isFinite(date.getTime())) return [];
    seen.add(payment.id);
    return [{ ...record, renewal: payment, day: localDay(date) }];
  });
}

/** 仅汇总有金额的续费标记。空月份没有可用记录，不代表没有消费。 */
export function recordedSpending(
  activity: ActivityItem[],
  today: string,
  currency: BillingCurrency,
) {
  const now = new Date(today + "T12:00:00");
  const months = Array.from({ length: 3 }, (_, i) => ({
    month: localDay(new Date(now.getFullYear(), now.getMonth() - 2 + i, 1)).slice(0, 7),
    amount: 0,
    count: 0,
  }));
  for (const { renewal: payment, day } of renewalRecords(activity, currency)) {
    const month = day.slice(0, 7);
    const bucket = months.find((m) => m.month === month);
    if (bucket) {
      bucket.amount += Math.round(payment.amount * 100);
      bucket.count++;
    }
  }
  return months.map((m) => ({ ...m, amount: m.amount / 100 }));
}
