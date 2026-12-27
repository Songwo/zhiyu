/**
 * 「标记已续费」：按计费周期把到期日顺延一期。只处理实际记录的到期日
 * （不处理日历里按周期推算出的日期），一次性费用或未填费用的资产需要手动编辑。
 */

import { addMonths, calendarDay } from "../../electron/services/renewals.mjs";

export interface RenewableEntry {
  kind: "server" | "domain" | "cert" | "ai" | "service" | "phone";
  date: string;
  projected?: boolean;
  fixedExpiry?: boolean;
  providerManaged?: boolean;
  billing?: { cycle: "month" | "year" | "once"; cycleDay?: number };
}

export interface RenewalStep {
  /** AI 订阅记录在 renewsAt，其他资产记录在 expiresAt。 */
  field: "expiresAt" | "renewsAt";
  next: string;
}

/** 日历日按月顺延；目标月份没有这一天时取当月最后一天。 */
export function addCycle(day: string, cycle: "month" | "year", preferred?: number): string {
  return addMonths(day, cycle === "month" ? 1 : 12, preferred);
}

export function renewalStep(entry: RenewableEntry): RenewalStep | null {
  if (
    entry.projected ||
    entry.fixedExpiry ||
    entry.providerManaged ||
    !entry.date ||
    calendarDay(entry.date) !== entry.date
  )
    return null;
  const cycle = entry.billing?.cycle;
  if (cycle !== "month" && cycle !== "year") return null;
  if (entry.kind === "cert") return null;
  const next = addCycle(entry.date, cycle, entry.billing?.cycleDay);
  if (calendarDay(next) !== next) return null;
  return {
    field: entry.kind === "ai" ? "renewsAt" : "expiresAt",
    next,
  };
}
