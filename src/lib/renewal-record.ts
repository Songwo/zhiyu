import {
  calendarDay,
  renewableAssets,
  shortMonthDay,
  type RenewalEntry,
} from "../../electron/services/renewals.mjs";
import { retainActivity } from "./activity-history.mjs";
import { t } from "./i18n.ts";
import { addCycle, renewalStep } from "./renewal-step.ts";
import { expiryStatus } from "./status.ts";
import type { ActivityItem, Billing, RenewalChange, Snapshot } from "./types.ts";

type Ledger = Snapshot & { activity: ActivityItem[] };
type Target = Pick<RenewalChange, "kind" | "assetId">;

function currentDate(state: Snapshot, { kind, assetId }: Target) {
  const matches = (x: { id: string }) => x.id === assetId;
  switch (kind) {
    case "server":
      return state.servers.find(matches)?.expiresAt;
    case "domain":
      return state.domains.find(matches)?.expiresAt;
    case "phone":
      return state.phoneNumbers?.find(matches)?.expiresAt;
    case "service": {
      const asset = state.services?.find(matches);
      return asset?.card ? undefined : asset?.expiresAt;
    }
    case "ai": {
      const asset = state.aiAssets.find(matches);
      return asset?.oauthAccountId ? undefined : asset?.renewsAt;
    }
  }
}

function keepLocalTime(previous: string, day: string) {
  if (!previous.includes("T")) return day;
  const date = new Date(previous);
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  date.setFullYear(year, month - 1, dayOfMonth);
  return date.toISOString();
}

// 只更新当前记录的日期和短月扣费日。保留后来编辑的资料、采集结果和关联。
function datePatch(state: Ledger, change: RenewalChange, undo: boolean, now: Date) {
  const { kind, assetId, domainStatus } = change;
  const expiresAt = undo ? change.previous : change.next;
  const cycleDay = shortMonthDay(calendarDay(expiresAt), change.cycleDay);
  const adjustBilling = (value?: Billing): { billing?: Billing } => {
    if (!value || value.cycle !== change.cycle || value.cycleDay === cycleDay) return {};
    const { cycleDay: _day, ...billing } = value;
    return { billing: cycleDay ? { ...billing, cycleDay } : billing };
  };
  const matches = (x: { id: string }) => x.id === assetId;
  switch (kind) {
    case "server":
      return {
        servers: state.servers.map((x) =>
          matches(x) ? { ...x, ...adjustBilling(x.billing), expiresAt } : x,
        ),
      };
    case "domain":
      return {
        domains: state.domains.map((x) => {
          if (!matches(x)) return x;
          const restoreStatus =
            domainStatus &&
            ["online", "warning", "offline"].includes(domainStatus.before) &&
            x.status === domainStatus.after &&
            x.probedAt === domainStatus.probedAt;
          return {
            ...x,
            ...adjustBilling(x.billing),
            expiresAt,
            status: !undo
              ? expiryStatus(expiresAt, now)
              : restoreStatus
                ? domainStatus.before
                : x.status,
          };
        }),
      };
    case "phone":
      return {
        phoneNumbers: (state.phoneNumbers ?? []).map((x) =>
          matches(x)
            ? { ...x, ...adjustBilling(x.billing), expiresAt, updatedAt: now.toISOString() }
            : x,
        ),
      };
    case "service":
      return {
        services: (state.services ?? []).map((x) =>
          matches(x) ? { ...x, ...adjustBilling(x.billing), expiresAt } : x,
        ),
      };
    case "ai":
      return {
        aiAssets: state.aiAssets.map((x) =>
          matches(x) ? { ...x, cycleDay, renewsAt: expiresAt } : x,
        ),
      };
  }
}

/** 校验点击时的真实日期、费用和归属。只返回一次状态更新，日期和支出一起写入。 */
export function recordRenewal(
  state: Ledger,
  entry: RenewalEntry & { projected?: boolean },
  id: string,
  now = new Date(),
) {
  const step = renewalStep(entry);
  if (!step || entry.kind === "cert" || !entry.billing || !id) return;
  if (state.activity.some((item) => item.id === id || item.renewal?.id === id)) return;
  const target = { kind: entry.kind, assetId: entry.id };
  const previous = currentDate(state, target);
  if (!previous || calendarDay(previous) !== entry.date) return;
  const current = renewableAssets(state).find((x) => x.kind === entry.kind && x.id === entry.id);
  const billing = current?.billing;
  if (
    !current ||
    current.fixedExpiry ||
    !billing ||
    billing.cycle === "once" ||
    billing.cycle !== entry.billing.cycle ||
    billing.cycleDay !== entry.billing.cycleDay ||
    billing.amount !== entry.billing.amount ||
    billing.currency !== entry.billing.currency
  )
    return;
  const next = keepLocalTime(previous, step.next);
  const change: RenewalChange = { ...target, previous, next, cycle: billing.cycle };
  const preferred = shortMonthDay(entry.date, billing.cycleDay) ?? Number(entry.date.slice(8));
  if (preferred >= 29) change.cycleDay = preferred;
  const domain = target.kind === "domain" && state.domains.find((x) => x.id === target.assetId);
  if (domain)
    change.domainStatus = {
      before: domain.status,
      after: expiryStatus(next, now),
      probedAt: domain.probedAt,
    };
  const record: ActivityItem = {
    id,
    at: now.toISOString(),
    kind: entry.kind === "phone" ? "system" : entry.kind,
    text: t("已标记「{0}」续费，下次到期 {1}", current.name, step.next),
    renewal: { id, amount: billing.amount, currency: billing.currency, change },
  };
  return {
    ...datePatch(state, change, false, now),
    activity: retainActivity([record, ...state.activity], now),
  };
}

/** 旧版只有金额的日志仍可统计。没有准确目标或日期已被覆盖的标记不可撤销。 */
export function undoableChange(state: Ledger, id: string) {
  const payment = state.activity.find((item) => item.renewal?.id === id)?.renewal;
  const change = payment?.change;
  if (
    !change ||
    !change.assetId ||
    (change.cycle !== "month" && change.cycle !== "year") ||
    !calendarDay(change.previous) ||
    addCycle(calendarDay(change.previous), change.cycle, change.cycleDay) !==
      calendarDay(change.next) ||
    currentDate(state, change) !== change.next
  )
    return;
  const latest = state.activity.find(
    ({ renewal }) =>
      renewal?.change?.assetId === change.assetId && renewal.change.kind === change.kind,
  );
  if (latest?.renewal !== payment) return;
  return change;
}

export function undoRenewal(state: Ledger, id: string, now = new Date()) {
  const change = undoableChange(state, id);
  if (!change) return;
  const current = renewableAssets(state).find(
    (x) => x.kind === change.kind && x.id === change.assetId,
  );
  if (!current) return;
  const record: ActivityItem = {
    id: "undo-" + id,
    at: now.toISOString(),
    text: t("撤销了「{0}」的续费标记", current.name),
    kind: change.kind === "phone" ? "system" : change.kind,
  };
  const activity = state.activity.map((item) =>
    item.renewal?.id === id ? { ...item, renewal: undefined } : item,
  );
  return {
    ...datePatch(state, change, true, now),
    activity: retainActivity([record, ...activity], now),
  };
}
