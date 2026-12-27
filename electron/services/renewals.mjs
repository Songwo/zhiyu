// 费用与续费的纯计算：渲染进程的续费视图、托盘通知和 ICS 导出共用这一份口径。

export const BILLING_CURRENCIES = /** @type {const} */ (["CNY", "USD"]);
export const BILLING_CYCLES = /** @type {const} */ (["month", "year", "once"]);
/** 已过期多久之内仍列在时间线上；更早的大多已经弃用，不再打扰。 */
export const OVERDUE_DAYS = 30;

/**
 * @typedef {"CNY" | "USD"} BillingCurrency
 * @typedef {"month" | "year" | "once"} BillingCycle
 * @typedef {{ amount: number, currency: BillingCurrency, cycle: BillingCycle, cycleDay?: number }} Billing
 * @typedef {"server" | "domain" | "cert" | "ai" | "service" | "phone"} RenewalKind
 * @typedef {{ kind: RenewalKind, id: string, name: string, date: string, billing?: Billing, demo?: boolean, fixedExpiry?: boolean, providerManaged?: boolean, expiryReminderDays?: number | "off" }} RenewableAsset
 * @typedef {RenewableAsset & { key: string, days: number }} RenewalEntry
 * @typedef {{ kind: RenewalKind, id: string, name: string, billing: Billing }} BilledItem
 * @typedef {{ monthly: number, yearly: number, once: number, count: number }} CurrencyTotals
 * @typedef {{ byCurrency: Record<BillingCurrency, CurrencyTotals>, unpriced: number }} SpendSummary
 */

/**
 * 旧数据没有费用字段，导入的数据也可能残缺；不合法时视为未填写，而不是报错丢弃整条资产。
 * @param {unknown} value
 * @returns {Billing | undefined}
 */
export function normalizeBilling(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const item = /** @type {Record<string, unknown>} */ (value);
  if (typeof item.amount === "string" && !item.amount.trim()) return undefined;
  const amount = typeof item.amount === "string" ? Number(item.amount) : item.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1e9)
    return undefined;
  const currency = BILLING_CURRENCIES.find((x) => x === item.currency);
  const cycle = BILLING_CYCLES.find((x) => x === item.cycle);
  if (!currency || !cycle) return undefined;
  const day = item.cycleDay;
  return {
    amount: Math.round(amount * 100) / 100,
    currency,
    cycle,
    ...(cycle !== "once" &&
    typeof day === "number" &&
    Number.isInteger(day) &&
    day >= 29 &&
    day <= 31
      ? { cycleDay: day }
      : {}),
  };
}

/**
 * 表单里的三个字段转成费用；金额留空表示不记录费用。
 * @param {{ amount?: string, currency?: string, cycle?: string, expiresAt?: string }} form
 * @param {{ billing?: Billing, expiresAt?: string } | null} [previous]
 * @returns {Billing | undefined}
 */
export function billingFromForm(form, previous) {
  const raw = (form.amount ?? "").trim().replace(/[,，]/g, "");
  if (!raw) return undefined;
  const billing = normalizeBilling({
    amount: Number(raw),
    currency: form.currency || "CNY",
    cycle: form.cycle || "year",
    cycleDay:
      previous?.billing?.cycle === form.cycle &&
      calendarDay(previous?.expiresAt) === calendarDay(form.expiresAt)
        ? previous?.billing?.cycleDay
        : undefined,
  });
  if (!billing) throw new Error("费用金额无效，请输入不小于 0 的数字");
  return billing;
}

/**
 * 统一成本地日历日期。纯日期按字面取，带时间的按本地时区换算，避免跨日。
 * @param {unknown} value
 * @returns {string}
 */
export function calendarDay(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const time = Date.parse(text + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text ? text : "";
  }
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return "";
  const date = new Date(time);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

/**
 * 距离某个日历日还有几天；今天为 0，已过期为负数。
 * @param {string} day
 * @param {Date} [now]
 */
export function daysUntilDay(day, now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.parse(day + "T00:00:00Z") - today) / 86_400_000);
}

/**
 * AI 订阅只有美元月费；未知月费（OAuth 平台没给）不算作 0。
 * @param {{ monthlyUsd?: number, monthlyUsdKnown?: boolean, cycleDay?: number, oauthAccountId?: string }} asset
 * @returns {Billing | undefined}
 */
function aiBilling(asset) {
  if (asset.monthlyUsdKnown === false) return undefined;
  if (typeof asset.monthlyUsd !== "number" || (!asset.monthlyUsd && !asset.monthlyUsdKnown))
    return undefined;
  return normalizeBilling({
    amount: asset.monthlyUsd,
    currency: "USD",
    cycle: "month",
    cycleDay: asset.oauthAccountId ? undefined : asset.cycleDay,
  });
}

/**
 * 兼容没有单独设置的旧资产，导入的无效值也沿用全局设置。
 * @param {unknown} value
 * @returns {number | "off" | undefined}
 */
export function normalizeExpiryReminderDays(value) {
  if (value === "off") return "off";
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 90
    ? value
    : undefined;
}

/**
 * 所有带续费或到期日期的资产，以及它们的费用（如果填写了）。
 * @param {any} snapshot
 * @returns {RenewableAsset[]}
 */
export function renewableAssets(snapshot) {
  /** @type {RenewableAsset[]} */
  const out = [];
  /** @param {RenewalKind} kind @param {any} x @param {string} name @param {unknown} date @param {Billing | undefined} billing */
  const add = (kind, x, name, date, billing) => {
    if (!x || typeof x.id !== "string") return;
    out.push({
      kind,
      id: x.id,
      name: name || x.id,
      date: calendarDay(date),
      ...(kind === "server" && x.expiryReminderDays !== undefined
        ? { expiryReminderDays: normalizeExpiryReminderDays(x.expiryReminderDays) }
        : {}),
      ...(billing ? { billing } : {}),
      ...(x.demo ? { demo: true } : {}),
      ...(x.card ? { fixedExpiry: true } : {}),
      ...(kind === "ai" && x.oauthAccountId ? { providerManaged: true } : {}),
    });
  };
  for (const x of snapshot.servers ?? [])
    add("server", x, x.name, x.expiresAt, normalizeBilling(x.billing));
  for (const x of snapshot.domains ?? [])
    add("domain", x, x.name, x.expiresAt, normalizeBilling(x.billing));
  for (const x of snapshot.services ?? [])
    add("service", x, x.name, x.expiresAt, normalizeBilling(x.billing));
  for (const x of snapshot.phoneNumbers ?? [])
    add(
      "phone",
      x,
      x.label ||
        "••••" +
          String(x.number ?? "")
            .replace(/\D/g, "")
            .slice(-4),
      x.expiresAt,
      normalizeBilling(x.billing),
    );
  for (const x of snapshot.aiAssets ?? [])
    add("ai", x, x.name, x.oauthAccountId ? x.subscriptionExpiresAt : x.renewsAt, aiBilling(x));
  for (const x of snapshot.certs ?? []) add("cert", x, x.cn, x.expiresAt, undefined);
  return out;
}

/**
 * 时间线：从 `OVERDUE_DAYS` 天前到未来 `withinDays` 天内到期的资产，按日期排序。
 * @param {any} snapshot
 * @param {{ withinDays?: number, now?: Date }} [options]
 * @returns {RenewalEntry[]}
 */
export function renewalTimeline(snapshot, options = {}) {
  return timelineFromAssets(renewableAssets(snapshot), options);
}

/**
 * 渲染进程可复用已规范化的清单。托盘、导出等单次调用继续走原有入口。
 * @param {RenewableAsset[]} assets
 * @param {{ withinDays?: number, now?: Date }} [options]
 * @returns {RenewalEntry[]}
 */
export function timelineFromAssets(assets, { withinDays = 90, now = new Date() } = {}) {
  const out = [];
  for (const x of assets) {
    if (!x.date) continue;
    const days = daysUntilDay(x.date, now);
    if (days >= -OVERDUE_DAYS && days <= withinDays)
      out.push({ ...x, key: `${x.kind}:${x.id}`, days });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/**
 * 续费日历：每项资产在 `from`–`to`（含）之间的续费日。到期日本身照常列出；
 * 月付、年付再按周期向后推算之后的续费日，标记为 `projected`。一次性费用和未填费用只列到期日。
 * @param {any} snapshot
 * @param {{ from: string, to: string, now?: Date }} range 日历日 YYYY-MM-DD
 * @returns {(RenewalEntry & { projected: boolean })[]}
 */
export function renewalCalendar(snapshot, range) {
  return calendarFromAssets(renewableAssets(snapshot), range);
}

/**
 * @param {RenewableAsset[]} assets
 * @param {{ from: string, to: string, now?: Date }} range
 */
export function calendarFromAssets(assets, { from, to, now = new Date() }) {
  /** @type {(RenewalEntry & { projected: boolean })[]} */
  const out = [];
  for (const x of assets) {
    if (!x.date || x.date > to) continue;
    const step = x.fixedExpiry
      ? 0
      : x.billing?.cycle === "month"
        ? 1
        : x.billing?.cycle === "year"
          ? 12
          : 0;
    if (!step && x.date < from) continue;
    // 直接跳到窗口所在的周期。仍从原始日期推算，保留月底和闰日规则。
    const months =
      (Number(from.slice(0, 4)) - Number(x.date.slice(0, 4))) * 12 +
      Number(from.slice(5, 7)) -
      Number(x.date.slice(5, 7));
    const first = step && months > 0 ? Math.ceil(months / step) : 0;
    for (let n = first; n <= 600; n++) {
      const date = n === 0 ? x.date : addMonths(x.date, step * n, x.billing?.cycleDay);
      if (date > to) break;
      if (date >= from)
        out.push({
          ...x,
          key: `${x.kind}:${x.id}:${date}`,
          date,
          days: daysUntilDay(date, now),
          projected: n > 0,
        });
      if (!step) break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/**
 * 仅在短月的最后一天记录被截短的原扣费日。手工输入的 2 月 28 日仍按 28 日续费。
 * @param {string} day
 * @param {number} [preferred]
 */
export function shortMonthDay(day, preferred) {
  if (!preferred || !Number.isInteger(preferred) || preferred < 29 || preferred > 31) return;
  const [year, month, date] = day.split("-").map(Number);
  if (date < preferred && new Date(Date.UTC(year, month, 0)).getUTCDate() === date)
    return preferred;
}

/**
 * 按月推算日历日；目标月份没有这一天时取当月最后一天（1 月 31 日 → 2 月 28/29 日）。
 * @param {string} day
 * @param {number} months
 * @param {number} [preferred]
 */
export function addMonths(day, months, preferred) {
  const [year, month, date] = day.split("-").map(Number);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = index % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const due = shortMonthDay(day, preferred) ?? date;
  return [y, String(m + 1).padStart(2, "0"), String(Math.min(due, last)).padStart(2, "0")].join(
    "-",
  );
}

/**
 * 填写了费用的资产，不论有没有日期。
 * @param {any} snapshot
 * @returns {BilledItem[]}
 */
export function billedItems(snapshot) {
  return renewableAssets(snapshot).flatMap((x) =>
    x.billing ? [{ kind: x.kind, id: x.id, name: x.name, billing: x.billing }] : [],
  );
}

const emptyTotals = () => ({ monthly: 0, yearly: 0, once: 0, count: 0 });
const cents = (/** @type {number} */ n) => Math.round(n * 100) / 100;

/**
 * 按币种折算月度与年度支出：年付摊到每月，月付乘 12 计入全年；一次性费用单列，不计入周期支出。
 * 不做汇率换算，人民币和美元分开合计。
 * @param {any} snapshot
 * @returns {SpendSummary}
 */
export function spendSummary(snapshot) {
  return spendFromAssets(renewableAssets(snapshot));
}

/**
 * @param {RenewableAsset[]} assets
 * @returns {SpendSummary}
 */
export function spendFromAssets(assets) {
  /** @type {Record<BillingCurrency, CurrencyTotals>} */
  const byCurrency = { CNY: emptyTotals(), USD: emptyTotals() };
  let unpriced = 0;
  for (const x of assets) {
    if (!x.billing) {
      // 证书大多免费，不算“漏填费用”。
      if (x.kind !== "cert" && !x.fixedExpiry && x.date) unpriced += 1;
      continue;
    }
    const totals = byCurrency[x.billing.currency];
    totals.count += 1;
    if (x.billing.cycle === "month") {
      totals.monthly += x.billing.amount;
      totals.yearly += x.billing.amount * 12;
    } else if (x.billing.cycle === "year") {
      totals.monthly += x.billing.amount / 12;
      totals.yearly += x.billing.amount;
    } else totals.once += x.billing.amount;
  }
  for (const totals of Object.values(byCurrency)) {
    totals.monthly = cents(totals.monthly);
    totals.yearly = cents(totals.yearly);
    totals.once = cents(totals.once);
  }
  return { byCurrency, unpriced };
}

/**
 * 只有用户设置了汇率（1 美元兑多少人民币）时才合并成人民币总额。
 * @param {SpendSummary} summary
 * @param {unknown} usdToCny
 * @returns {{ monthly: number, yearly: number, once: number } | null}
 */
export function combinedInCny(summary, usdToCny) {
  if (typeof usdToCny !== "number" || !Number.isFinite(usdToCny) || usdToCny <= 0) return null;
  const { CNY, USD } = summary.byCurrency;
  return {
    monthly: cents(CNY.monthly + USD.monthly * usdToCny),
    yearly: cents(CNY.yearly + USD.yearly * usdToCny),
    once: cents(CNY.once + USD.once * usdToCny),
  };
}

/**
 * 一次性费用和卡片的有效期仍在日历里展示，但没有对应的周期扣费。
 * @param {Pick<RenewableAsset, "billing" | "fixedExpiry">} entry
 * @returns {Billing | undefined}
 */
export function recurringCharge(entry) {
  return entry.fixedExpiry || entry.billing?.cycle === "once" ? undefined : entry.billing;
}

/**
 * 总览、日历和时间线共用，以分累加。已填写的 0 元也算有价格。
 * @param {(RenewalEntry & {projected?:boolean})[]} entries
 */
export function renewalCosts(entries) {
  const amounts = { CNY: 0, USD: 0 };
  let priced = 0;
  let projected = 0;
  for (const entry of entries) {
    const charge = recurringCharge(entry);
    if (!charge) continue;
    amounts[charge.currency] += Math.round(charge.amount * 100);
    priced++;
    if (entry.projected) projected++;
  }
  return { CNY: amounts.CNY / 100, USD: amounts.USD / 100, priced, projected };
}

/**
 * @param {RenewalEntry[]} entries
 */
export function dueTotals(entries) {
  const { CNY, USD } = renewalCosts(entries);
  return { CNY, USD };
}

/**
 * 托盘通知用：服务器和服务资产新增的到期日（域名、证书、AI、号码沿用原有规则）。
 * @param {any} snapshot
 * @param {Date} [now]
 * @param {number} [withinDays]
 */
export function extraExpiryCandidates(snapshot, now = new Date(), withinDays = 21) {
  return renewableAssets(snapshot)
    .filter((x) => (x.kind === "server" || x.kind === "service") && x.date && !x.demo)
    .map((x) => ({ ...x, days: daysUntilDay(x.date, now) }))
    .filter((x) => x.days <= withinDays);
}
