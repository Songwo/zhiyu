import { DateTile } from "./ui/date-tile";
import { PagedItems } from "./ui/paged-items";
import { useRenewalModel } from "@/lib/renewal-context";
import { ForecastPanel } from "./forecast-panel";
import { useId, useMemo, useState } from "react";
import {
  CalendarArrowDown,
  CalendarCheck2,
  Sparkles,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  combinedInCny,
  addMonths,
  daysUntilDay,
  recurringCharge,
  renewalCosts,
  type SpendSummary,
  type BillingCurrency,
  type RenewalEntry,
  type RenewalKind,
} from "../../electron/services/renewals.mjs";
import { createCalendar } from "@/lib/operations";
import { formatBilling, formatMoney } from "@/lib/billing";
import { expiryReminderLabel } from "@/lib/reminder-labels";
import { useAppStore } from "@/lib/store";
import {
  allRenewals,
  filterRenewals,
  renewalCategory,
  type RenewalFilter,
} from "@/lib/renewal-filter";
import { useSettings } from "@/lib/settings";
import { t, intlLocale } from "@/lib/i18n";
import { KIND_LABEL } from "@/lib/status";
import { cn, downloadText } from "@/lib/utils";
import { Button } from "./ui/button";
import { MarkRenewedButton } from "./mark-renewed";
import { RemindersSection } from "./reminders-section";
import { PageSection } from "./ui/page";
import { WorkspaceControls, WorkspaceHeader, WorkspaceSearch } from "./ui/workspace-layout";
import { Input, Select } from "./ui/input";

const WINDOWS = [30, 90] as const;
const CURRENCY_LABEL: Record<BillingCurrency, string> = { CNY: "人民币", USD: "美元" };

const kindLabel = (kind: RenewalKind) => t(kind === "phone" ? "号码" : KIND_LABEL[kind]);

export function RenewalsWorkspace() {
  const model = useRenewalModel();
  const [withinDays, setWithinDays] = useState<(typeof WINDOWS)[number]>(30);
  const summary = model.summary();
  const timeline = model.timeline(withinDays);
  const due = useMemo(() => timeline.filter((entry) => entry.days >= 0), [timeline]);
  const [filter, setFilter] = useState(allRenewals);
  const updateFilter = (next: RenewalFilter) => {
    setFilter(
      !next.query && next.date === "all" && next.kind === "all" && next.charge === "all"
        ? allRenewals
        : next,
    );
  };
  const visible = useMemo(() => filterRenewals(timeline, filter), [timeline, filter]);
  const hydrated = useAppStore((state) => state.hydrated);
  const sectionId = useId();
  const forecastId = sectionId + "-forecast";
  const calendarId = `${sectionId}-calendar`;
  const timelineId = `${sectionId}-timeline`;
  const remindersId = `${sectionId}-reminders`;
  return (
    <div className="overview-layout renewals-workspace">
      <SpendHero summary={summary} due={due} withinDays={withinDays} />
      <nav className="renewals-section-links" aria-label={t("费用与续费版块")}>
        {(
          [
            [forecastId, "续费预测"],
            [calendarId, "续费日历"],
            [timelineId, "到期时间线"],
            ...(hydrated ? [[remindersId, "备忘提醒"]] : []),
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            variant="ghost"
            size="sm"
            aria-controls={id}
            onClick={() => {
              const target = document.getElementById(id);
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: "start" });
            }}
          >
            {t(label)}
          </Button>
        ))}
      </nav>
      <div id={forecastId} tabIndex={-1}>
        <ForecastPanel />
      </div>
      <RenewalCalendar sectionId={calendarId} />
      <RemindersSection sectionId={remindersId} />
      <PageSection
        id={timelineId}
        tabIndex={-1}
        title={t("到期时间线")}
        description={t("未来 {0} 天内到期的资产，以及近 30 天已过期的。", withinDays)}
        aria-label={t("到期时间线")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="segmented" role="group" aria-label={t("时间范围")}>
              {WINDOWS.map((days) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={withinDays === days}
                  onClick={() => setWithinDays(days)}
                  className="segmented-item"
                >
                  {t("{0} 天", days)}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                useAppStore
                  .getState()
                  .askAgent(
                    t(
                      "未来 {0} 天要续费哪些？合计多少钱？按紧急程度排出处理顺序；缺少费用或到期日的资产也一并指出。",
                      withinDays,
                    ),
                  )
              }
            >
              <Sparkles className="size-4" />
              {t("让 AI 规划")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!visible.length}
              onClick={() => exportTimeline(visible)}
            >
              <CalendarArrowDown className="size-4" />
              {t("导出日历")}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <TimelineFilters
            filter={filter}
            update={updateFilter}
            total={timeline.length}
            visible={visible.length}
          />
          <div className="timeline-surface">
            <Timeline
              key={JSON.stringify([withinDays, filter])}
              entries={visible}
              filtered={filter !== allRenewals}
            />
          </div>
        </div>
      </PageSection>
    </div>
  );
}

/** 紧凑费用摘要，保留各币种的月度、年度支出和到期数量。 */
function SpendHero({
  summary,
  due,
  withinDays,
}: {
  summary: SpendSummary;
  due: RenewalEntry[];
  withinDays: number;
}) {
  const usdToCny = useSettings((s) => s.usdToCny);
  const combined = combinedInCny(summary, usdToCny);
  const currencies = (["CNY", "USD"] as const).filter((c) => summary.byCurrency[c].count > 0);
  const monthly =
    combined && usdToCny && currencies.length > 1
      ? formatMoney(combined.monthly, "CNY")
      : currencies.map((c) => formatMoney(summary.byCurrency[c].monthly, c)).join(" + ");
  return (
    <section className="spend-summary">
      <WorkspaceHeader
        title={t("费用与续费")}
        meta={currencies.length ? t("每月支出 {0}", monthly) : t("还没有填写费用")}
        help={t("年付按 12 个月摊到每月，月付乘 12 计入全年；一次性费用单列。")}
        actions={
          <details className="spend-rate-details">
            <summary>
              <span>{t("汇率与折算")}</span>
              <span>{usdToCny ? `1 USD = ${usdToCny} CNY` : t("未启用换算")}</span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <RateInput />
          </details>
        }
      />
      <section className="hero-stats" aria-label={t("费用概览")}>
        {currencies.map((currency) => {
          const totals = summary.byCurrency[currency];
          return (
            <div key={currency} className="hero-stat">
              <span className="hero-stat-label">
                {t("{0} · {1} 项", t(CURRENCY_LABEL[currency]), totals.count)}
              </span>
              <strong className="hero-stat-value">{formatMoney(totals.monthly, currency)}</strong>
              <span className="hero-stat-detail">
                {t("每年")} {formatMoney(totals.yearly, currency)}
                {totals.once > 0 ? ` · ${t("一次性")} ${formatMoney(totals.once, currency)}` : ""}
              </span>
            </div>
          );
        })}
        {combined && usdToCny && currencies.length > 1 && (
          <div className="hero-stat">
            <span className="hero-stat-label">{t("折合人民币（1 USD = {0} CNY）", usdToCny)}</span>
            <strong className="hero-stat-value">{formatMoney(combined.monthly, "CNY")}</strong>
            <span className="hero-stat-detail">
              {t("每年")} {formatMoney(combined.yearly, "CNY")}
            </span>
          </div>
        )}
        <div className="hero-stat">
          <span className="hero-stat-label">{t("{0} 天内到期", withinDays)}</span>
          <strong className="hero-stat-value">{due.length}</strong>
          <span className="hero-stat-detail">
            {t(
              "{0} 项周期费 · {1} 项未填费用",
              renewalCosts(due).priced,
              due.filter((entry) => renewalCategory(entry) === "missing").length,
            )}
          </span>
        </div>
        {currencies.length === 0 && (
          <div className="hero-stat">
            <span className="hero-stat-label">{t("费用概览")}</span>
            <span className="hero-stat-detail">
              {t("还没有填写费用。编辑服务器、域名、服务资产或号码时可以填写续费金额。")}
            </span>
          </div>
        )}
      </section>
    </section>
  );
}

function RateInput() {
  const usdToCny = useSettings((s) => s.usdToCny);
  const setUsdToCny = useSettings((s) => s.setUsdToCny);
  const [draft, setDraft] = useState(usdToCny ? String(usdToCny) : "");
  const commit = () => {
    const value = draft.trim();
    if (!value) {
      setUsdToCny(null);
      return;
    }
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate <= 0 || rate >= 1000) {
      toast.error(t("汇率需要是大于 0 的数字"));
      setDraft(usdToCny ? String(usdToCny) : "");
      return;
    }
    setUsdToCny(rate);
  };
  return (
    <form
      className="flex items-center gap-2 text-sm text-muted"
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <label htmlFor="usd-to-cny">1 USD =</label>
      <Input
        id="usd-to-cny"
        inputMode="decimal"
        className="h-8 w-20 text-sm"
        placeholder={t("不换算")}
        aria-label={t("美元兑人民币汇率")}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
      />
      <span>CNY</span>
      {usdToCny && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={t("清除汇率")}
          aria-label={t("清除汇率")}
          onClick={() => {
            setDraft("");
            setUsdToCny(null);
          }}
        >
          <X className="size-4" />
        </Button>
      )}
    </form>
  );
}

function TimelineFilters({
  filter,
  update,
  total,
  visible,
}: {
  filter: RenewalFilter;
  update: (value: RenewalFilter) => void;
  total: number;
  visible: number;
}) {
  return (
    <>
      <WorkspaceControls
        search={
          <WorkspaceSearch
            label={t("按名称或到期日搜索")}
            value={filter.query}
            onChange={(query) => update({ ...filter, query })}
          />
        }
        filters={
          <>
            <Select
              className="w-auto text-meta"
              aria-label={t("资产类型")}
              value={filter.kind}
              onValueChange={(kind) => update({ ...filter, kind: kind as RenewalFilter["kind"] })}
              options={[
                { value: "all", label: t("全部类型") },
                ...(["server", "domain", "cert", "service", "ai", "phone"] as const).map(
                  (kind) => ({ value: kind, label: kindLabel(kind) }),
                ),
              ]}
            />
            <Select
              className="w-auto text-meta"
              aria-label={t("到期状态")}
              value={filter.date}
              onValueChange={(date) => update({ ...filter, date: date as RenewalFilter["date"] })}
              options={[
                { value: "all", label: t("全部日期") },
                { value: "overdue", label: t("已逾期") },
                { value: "upcoming", label: t("今天及以后") },
              ]}
            />
            <Select
              className="w-auto text-meta"
              aria-label={t("费用范围")}
              value={filter.charge}
              onValueChange={(charge) =>
                update({ ...filter, charge: charge as RenewalFilter["charge"] })
              }
              options={[
                { value: "all", label: t("全部费用") },
                { value: "CNY", label: t("人民币周期费") },
                { value: "USD", label: t("美元周期费") },
                { value: "missing", label: t("未填费用") },
                { value: "expiry", label: t("仅到期") },
              ]}
            />
          </>
        }
        actions={
          filter !== allRenewals && (
            <Button size="sm" variant="ghost" onClick={() => update(allRenewals)}>
              <X aria-hidden="true" />
              {t("重置筛选")}
            </Button>
          )
        }
      />
      <p className="text-meta text-muted" role="status">
        {t("匹配 {0} / {1} 项", visible, total)} ·{" "}
        {t("只导出筛选结果。合计只含月付和年付，卡片有效期不计费。")}
      </p>
    </>
  );
}

function costText(entries: RenewalEntry[]) {
  const costs = renewalCosts(entries);
  return (["CNY", "USD"] as const)
    .filter((currency) => entries.some((entry) => recurringCharge(entry)?.currency === currency))
    .map((currency) => formatMoney(costs[currency], currency))
    .join(" + ");
}

function Timeline({ entries, filtered }: { entries: RenewalEntry[]; filtered: boolean }) {
  if (!entries.length)
    return (
      <div className="workspace-empty">
        <CalendarClock className="mx-auto mb-3 size-6" />
        {filtered ? t("没有匹配的资产，请调整筛选条件。") : t("这段时间没有到期的资产。")}
      </div>
    );
  const dueText = costText(entries.filter((entry) => entry.days >= 0));
  const overdueText = costText(entries.filter((entry) => entry.days < 0));
  return (
    <div>
      {(dueText || overdueText) && (
        <p className="flex flex-wrap gap-x-6 gap-y-2 border-b border-line px-5 py-3 text-sm text-muted">
          {dueText && <span>{t("即将到期项目的续费金额合计：{0}", dueText)}</span>}
          {overdueText && <span className="text-crit">{t("已逾期项目合计 {0}", overdueText)}</span>}
        </p>
      )}
      <PagedItems items={entries} size={30} label={t("到期时间线")}>
        {(page) =>
          groupByMonth(page).map(({ label, items }) => (
            <div key={label}>
              <h3 className="bg-canvas px-5 py-2 text-xs font-medium text-muted">{label}</h3>
              <ul className="divide-y divide-line">
                {items.map((entry) => (
                  <li key={entry.key}>
                    <TimelineRow entry={entry} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        }
      </PagedItems>
    </div>
  );
}

function TimelineRow({ entry, projected = false }: { entry: RenewalEntry; projected?: boolean }) {
  const tone =
    entry.days < 0 || entry.days <= 7 ? "text-crit" : entry.days <= 21 ? "text-warn" : "text-muted";
  return (
    <div className="renewal-row">
      <button
        type="button"
        className="asset-summary-row"
        onClick={(event) => {
          const state = useAppStore.getState();
          if (entry.kind === "phone") {
            state.openPhones({ id: entry.id });
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          state.setExpanded({
            kind: entry.kind,
            id: entry.id,
            origin: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
          });
        }}
      >
        <DateTile date={entry.date} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{entry.name}</span>
          <span className="mt-1 block truncate text-sm text-muted">
            {kindLabel(entry.kind)}
            {" · "}
            {renewalCategory(entry) === "expiry"
              ? t("仅到期")
              : entry.billing
                ? formatBilling(entry.billing)
                : t("未填费用")}
            {entry.kind === "server" &&
              !projected &&
              ` · ${expiryReminderLabel(entry.expiryReminderDays)}`}
            {projected && <span className="calendar-projected">{t("按周期推算")}</span>}
          </span>
        </span>
        <span className={cn("due-pill", tone)}>
          {entry.days < 0
            ? t("已过期 {0} 天", -entry.days)
            : entry.days === 0
              ? t("今天到期")
              : t("{0} 天后", entry.days)}
        </span>
      </button>
      <MarkRenewedButton entry={entry} projected={projected} />
    </div>
  );
}

type CalendarEntry = RenewalEntry & { projected: boolean };

/** 本地日历日 YYYY-MM-DD。 */
function dayKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

/** 月视图的 42 个日历日：从包含 1 号那一周的周一开始。 */
function monthGrid(month: string) {
  const [year, index] = month.split("-").map(Number);
  const first = new Date(year, index - 1, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    return dayKey(date);
  });
}

/**
 * 续费日历：月视图里每天列出到期和按周期推算的续费，右侧是所选日期的事项。
 * 周一开头，固定 6 行，切换月份时整页从切换方向滑入。
 */
function RenewalCalendar({ sectionId }: { sectionId: string }) {
  const model = useRenewalModel();
  const today = model.today;
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [direction, setDirection] = useState<"next" | "prev">("next");
  const [year, monthIndex] = month.split("-").map(Number);
  const first = new Date(year, monthIndex - 1, 1);
  const days = useMemo(() => monthGrid(month), [month]);
  const entries = useMemo(() => model.calendar(days[0], days[41]), [model, days]);
  const byDay = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    const bucket = byDay.get(entry.date);
    if (bucket) bucket.push(entry);
    else byDay.set(entry.date, [entry]);
  }
  const inMonth = entries.filter((entry) => entry.date.startsWith(month));
  const monthText = costText(inMonth);
  const monthDue = renewalCosts(inMonth);
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(intlLocale(), { weekday: "narrow" }).format(new Date(2024, 0, 1 + i)),
  );
  const shift = (delta: number, day?: string) => {
    const next = new Date(year, monthIndex - 1 + delta, 1);
    setDirection(delta > 0 ? "next" : "prev");
    setMonth(dayKey(next).slice(0, 7));
    setSelected(day ?? addMonths(selected, delta));
  };
  const goToday = () => {
    setDirection(today.slice(0, 7) < month ? "prev" : "next");
    setMonth(today.slice(0, 7));
    setSelected(today);
  };
  const agenda = byDay.get(selected) ?? [];
  const selectedDate = new Date(`${selected}T12:00:00`);

  return (
    <PageSection
      id={sectionId}
      tabIndex={-1}
      title={t("续费日历")}
      description={
        monthText
          ? t(
              "本月有 {0} 项周期费用，其中 {1} 项按周期推算，合计 {2}。",
              monthDue.priced,
              monthDue.projected,
              monthText,
            )
          : t("到期日与按月付、年付推算的续费日；点日期查看当天事项。")
      }
      aria-label={t("续费日历")}
      action={
        <div className="calendar-nav">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("上个月")}
            title={t("上个月")}
            onClick={() => shift(-1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="calendar-month" aria-live="polite">
            {new Intl.DateTimeFormat(intlLocale(), { year: "numeric", month: "long" }).format(
              first,
            )}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("下个月")}
            title={t("下个月")}
            onClick={() => shift(1)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={goToday}>
            {t("今天")}
          </Button>
        </div>
      }
    >
      <div className="calendar-surface">
        <div className="calendar-board">
          <div className="calendar-weekdays" aria-hidden="true">
            {weekdays.map((day, i) => (
              <span key={i}>{day}</span>
            ))}
          </div>
          <div key={month} className="calendar-grid" data-direction={direction}>
            {days.map((day) => {
              const items = byDay.get(day) ?? [];
              const overdue = items.some((x) => x.days < 0 && !x.projected);
              const soon = items.some((x) => x.days >= 0 && x.days <= 7);
              return (
                <button
                  key={day}
                  type="button"
                  className="calendar-day"
                  data-outside={!day.startsWith(month)}
                  data-today={day === today}
                  aria-pressed={day === selected}
                  data-tone={overdue ? "overdue" : soon ? "soon" : undefined}
                  aria-label={items.length ? t("{0}，{1} 项到期或续费", day, items.length) : day}
                  onClick={() => {
                    if (!day.startsWith(month)) shift(day < month ? -1 : 1, day);
                    else setSelected(day);
                  }}
                >
                  <span className="calendar-day-number">{Number(day.slice(8))}</span>
                  {items.length > 0 && (
                    <span className="calendar-day-events">
                      {items.slice(0, 2).map((entry) => (
                        <span
                          key={entry.key}
                          className="calendar-event"
                          data-kind={entry.kind}
                          data-projected={entry.projected}
                        >
                          <i aria-hidden="true" />
                          <span>{entry.name}</span>
                        </span>
                      ))}
                      {items.length > 2 && (
                        <span className="calendar-event-more">+{items.length - 2}</span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <aside className="calendar-agenda" aria-label={t("所选日期")}>
          <header>
            <strong>
              {new Intl.DateTimeFormat(intlLocale(), {
                month: "long",
                day: "numeric",
                weekday: "short",
              }).format(selectedDate)}
            </strong>
            <span>
              {selected === today
                ? t("今天")
                : daysUntilDay(selected) > 0
                  ? t("{0} 天后", daysUntilDay(selected))
                  : t("{0} 天前", -daysUntilDay(selected))}
            </span>
          </header>
          {agenda.length ? (
            <PagedItems key={selected} items={agenda} size={10} label={t("所选日期")}>
              {(page) => (
                <ul className="calendar-agenda-list">
                  {page.map((entry) => (
                    <li key={entry.key}>
                      <TimelineRow entry={entry} projected={entry.projected} />
                    </li>
                  ))}
                </ul>
              )}
            </PagedItems>
          ) : (
            <p key={selected} className="calendar-agenda-empty">
              <CalendarCheck2 aria-hidden="true" />
              {t("这一天没有续费。")}
            </p>
          )}
        </aside>
      </div>
    </PageSection>
  );
}

function groupByMonth(entries: RenewalEntry[]) {
  const format = new Intl.DateTimeFormat(intlLocale(), { year: "numeric", month: "long" });
  const groups: { label: string; items: RenewalEntry[] }[] = [];
  for (const entry of entries) {
    const label =
      entry.days < 0
        ? t("已过期")
        : format.format(new Date(`${entry.date.slice(0, 7)}-01T12:00:00`));
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(entry);
    else groups.push({ label, items: [entry] });
  }
  return groups;
}

function exportTimeline(entries: RenewalEntry[]) {
  const items = entries.map((entry) => ({
    id: `renewal:${entry.key}`,
    date: entry.date,
    title:
      renewalCategory(entry) === "expiry" ? t("到期：{0}", entry.name) : t("续费：{0}", entry.name),
    detail: [
      kindLabel(entry.kind),
      recurringCharge(entry) && entry.billing && formatBilling(entry.billing),
    ]
      .filter(Boolean)
      .join(" · "),
  }));
  downloadText("zhiyu-renewals.ics", createCalendar(items), "text/calendar;charset=utf-8");
  toast(t("已导出 {0} 项提醒", items.length));
}
