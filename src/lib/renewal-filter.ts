import {
  recurringCharge,
  type RenewalEntry,
  type RenewalKind,
} from "../../electron/services/renewals.mjs";
import { searchTerms } from "./search-terms.ts";

export interface RenewalFilter {
  query: string;
  kind: "all" | RenewalKind;
  date: "all" | "overdue" | "upcoming";
  charge: "all" | "CNY" | "USD" | "missing" | "expiry";
}

export const allRenewals: RenewalFilter = { query: "", kind: "all", date: "all", charge: "all" };

export function renewalCategory(entry: RenewalEntry) {
  const charge = recurringCharge(entry);
  if (charge) return charge.currency;
  return entry.kind === "cert" || entry.fixedExpiry || entry.billing?.cycle === "once"
    ? "expiry"
    : "missing";
}

/** 只搜索时间线已展示的名称和日期，号码没有标签时仍使用掩码。 */
export function filterRenewals(entries: RenewalEntry[], filter: RenewalFilter) {
  const matches = searchTerms(filter.query);
  return entries.filter(
    (entry) =>
      (filter.kind === "all" || entry.kind === filter.kind) &&
      (filter.date === "all" || (filter.date === "overdue" ? entry.days < 0 : entry.days >= 0)) &&
      (filter.charge === "all" || renewalCategory(entry) === filter.charge) &&
      matches((entry.name + " " + entry.date).toLowerCase()),
  );
}
