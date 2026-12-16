import { useMemo, useState } from "react";
import { ChartColumn, ChevronDown, Pencil } from "lucide-react";
import { useSettings } from "@/lib/settings";
import { useAppStore } from "@/lib/store";
import { useLocalDay } from "@/lib/use-local-day";
import { formatMoney, formatBilling } from "@/lib/billing";
import { t, intlLocale } from "@/lib/i18n";
import { forecast, recordedSpending, type CostSnapshot } from "@/lib/forecast";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { BillingCurrency } from "@/lib/types";
import type { RenewalKind } from "../../electron/services/renewals.mjs";
import { openFromEvent } from "./asset-card";
import { toast } from "sonner";
import "./insights.css";

export function ForecastPanel({
  snapshot,
  compact = false,
}: {
  snapshot: CostSnapshot;
  compact?: boolean;
}) {
  const hydrated = useAppStore((s) => s.hydrated);
  const today = useLocalDay();
  const [choice, choose] = useState<BillingCurrency>();
  const budgets = useSettings((s) => s.annualBudgets);
  const forecasts = useMemo(
    () => ({ CNY: forecast(snapshot, today, "CNY"), USD: forecast(snapshot, today, "USD") }),
    [snapshot, today],
  );
  const currency =
    choice ??
    (!forecasts.CNY.subscriptions.length && forecasts.USD.subscriptions.length ? "USD" : "CNY");
  const { plan, subscriptions, annual, undated } = forecasts[currency];
  const [month, setMonth] = useState("");
  const [editing, edit] = useState(false);
  const [more, setMore] = useState(false);
  const activity = useAppStore((s) => s.activity);
  const history = useMemo(
    () => recordedSpending(activity, today, currency),
    [activity, today, currency],
  );
  const budget = budgets[currency];
  const money = (n: number) => formatMoney(n, currency);
  const peak = Math.max(...plan.map((x) => x.amount), 1);
  const selected = plan.find((x) => x.month === month);
  const total = plan.reduce((s, x) => s + Math.round(x.amount * 100), 0) / 100;
  const label = (m: string) =>
    new Intl.DateTimeFormat(intlLocale(), { month: "short" }).format(new Date(m + "-01T12:00:00"));
  const open = (
    event: React.MouseEvent<HTMLButtonElement>,
    item: { kind: RenewalKind; id: string },
  ) => {
    if (item.kind === "phone") useAppStore.getState().openPhones({ id: item.id });
    else openFromEvent(event, item.kind, item.id);
  };
  if (!hydrated) return null;
  return (
    <section className="insight" aria-label={t("续费预测")}>
      <div className="insight-head">
        <h2>
          <ChartColumn />
          {t("续费预测")}
        </h2>
        <div className="segmented" role="group" aria-label={t("预测币种")}>
          {(["CNY", "USD"] as const).map((c) => (
            <button
              type="button"
              className="segmented-item"
              key={c}
              aria-pressed={currency === c}
              onClick={() => {
                choose(c);
                setMonth("");
                edit(false);
                setMore(false);
              }}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="forecast-layout">
        <div className="min-w-0">
          <p className="insight-caption">
            {t("今天至 {0} 月末", plan[5].month)} · <strong>{money(total)}</strong>
          </p>
          {!plan.some((x) => x.items.length) ? (
            <p className="insight-caption py-5">
              {t("暂无可预测的续费。填写金额、周期和到期日后查看月度趋势。")}
            </p>
          ) : (
            <div className="forecast-bars">
              {plan.map(({ month: m, amount, items }) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={month === m}
                  aria-label={t("{0} 预计续费 {1}，共 {2} 项", m, money(amount), items.length)}
                  title={money(amount)}
                  onClick={() => setMonth(month === m ? "" : m)}
                >
                  <span className="truncate">{amount ? money(amount) : "–"}</span>
                  <span className="bar-track">
                    <i
                      style={{ height: amount ? Math.max(4, (amount / peak) * 100) + "%" : "0%" }}
                    />
                  </span>
                  <span>{label(m)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="budget-block">
          <div className="insight-head">
            <h3>{t("年度订阅预算")}</h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => edit(!editing)}
              aria-expanded={editing}
            >
              <Pencil className="size-3.5" />
              {budget ? t("调整预算") : t("设置预算")}
            </Button>
          </div>
          {editing ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const raw = String(new FormData(e.currentTarget).get("budget") ?? "").trim();
                const amount = Number(raw);
                if (raw && (!Number.isFinite(amount) || amount < 0.01 || amount > 1e10)) {
                  toast.error(t("请输入有效预算"));
                  return;
                }
                useSettings.setState((s) => ({
                  annualBudgets: {
                    ...s.annualBudgets,
                    [currency]: raw ? Math.round(amount * 100) / 100 : null,
                  },
                }));
                edit(false);
                toast.success(t("预算已更新"));
              }}
            >
              <Input
                type="number"
                name="budget"
                step="0.01"
                min="0.01"
                max="10000000000"
                className="min-w-24 flex-1"
                aria-label={t("年度预算金额")}
                placeholder={t("留空取消预算")}
                defaultValue={budget ?? ""}
              />
              <span className="text-xs">{currency}</span>
              <Button type="submit" size="sm">
                {t("保存")}
              </Button>
            </form>
          ) : (
            <>
              <div className="budget-value">
                {money(annual)} <small>{budget ? "/ " + money(budget) : t("年化支出")}</small>
              </div>
              {budget && (
                <>
                  <div className="budget-track">
                    <i
                      className={annual > budget ? "bg-crit" : "bg-ok"}
                      style={{ width: Math.min(100, (annual / budget) * 100) + "%" }}
                    />
                  </div>
                  <p className={annual > budget ? "text-crit" : "text-muted"}>
                    {annual > budget
                      ? t("超出预算 {0}", money(annual - budget))
                      : t("预算余量 {0}", money(budget - annual))}
                  </p>
                </>
              )}
            </>
          )}
          <p className="insight-caption">
            {t("共 {0} 项订阅，{1} 项缺少日期", subscriptions.length, undated)}
          </p>
          {compact && (
            <button
              className="section-link"
              onClick={() => useAppStore.getState().setView("renewals")}
            >
              {t("查看订阅分析")}
            </button>
          )}
        </div>
      </div>
      {(!compact || history.some((m) => m.count)) && (
        <div className="insight-list">
          <h3>{t("支出趋势 · 已标记续费")}</h3>
          <div className="grid grid-cols-3 gap-2 px-1 py-2">
            {history.map((m) => (
              <div key={m.month}>
                <span className="insight-caption">{m.month}</span>
                <strong className="block truncate" title={m.count ? money(m.amount) : undefined}>
                  {m.count ? money(m.amount) : "—"}
                </strong>
              </div>
            ))}
          </div>
          <p className="insight-caption">{t("按标记日期统计，横线表示没有可用金额记录。")}</p>
        </div>
      )}
      {selected && (
        <div className="insight-list">
          <h3>
            {selected.month} · {money(selected.amount)}
          </h3>
          {!selected.items.length && <p>{t("本月没有已定价的续费项目。")}</p>}
          {selected.items.map((x) => (
            <button key={x.key} onClick={(e) => open(e, x)}>
              <span>{x.date.slice(5)}</span>
              <strong>{x.name}</strong>
              {x.projected && <small>{t("按周期推算")}</small>}
              <span>{money(x.billing!.amount)}</span>
            </button>
          ))}
        </div>
      )}
      {!compact && subscriptions.length > 0 && (
        <div className="insight-list">
          <h3>{t("订阅分析 · 按年化支出排序")}</h3>
          {subscriptions.slice(0, more ? undefined : 3).map((x) => (
            <button key={x.kind + x.id} onClick={(e) => open(e, x)}>
              <strong>{x.name}</strong>
              <span>{formatBilling(x.billing)}</span>
              <span>{money(x.annual)}</span>
              <small>{annual ? Math.round((x.annual / annual) * 100) : 0}%</small>
            </button>
          ))}
          {subscriptions.length > 3 && (
            <button onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? t("收起") : t("查看全部")}
              <ChevronDown className="size-4" />
            </button>
          )}
        </div>
      )}
      <p className="insight-note">
        {t("按当前月付和年付折算，预算保存在本机。预测仅含有日期的周期费用，未确认实际扣款。")}
      </p>
    </section>
  );
}
