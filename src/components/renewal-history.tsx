import { useMemo, useState } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { calendarDay } from "../../electron/services/renewals.mjs";
import { formatMoney } from "@/lib/billing";
import { recordedSpending, renewalRecords } from "@/lib/forecast";
import { t } from "@/lib/i18n";
import { revertRenewal } from "@/lib/renewal-actions";
import { undoableChange } from "@/lib/renewal-record";
import { useAppStore } from "@/lib/store";
import type { BillingCurrency } from "@/lib/types";
import { Button } from "./ui/button";

export function RenewalHistory({
  today,
  currency,
  compact,
}: {
  today: string;
  currency: BillingCurrency;
  compact: boolean;
}) {
  const activity = useAppStore((s) => s.activity);
  const history = useMemo(
    () => recordedSpending(activity, today, currency),
    [activity, today, currency],
  );
  const [selected, setSelected] = useState("");
  const [limit, setLimit] = useState(10);
  const active = history.find((m) => m.month === selected && m.count > 0);
  const records = useMemo(
    () =>
      active
        ? renewalRecords(activity, currency).filter((item) => item.day.startsWith(active.month))
        : [],
    [activity, active, currency],
  );
  if (compact && !history.some((m) => m.count)) return null;
  return (
    <section className="mt-3 border-t border-line pt-3" aria-label={t("续费明细")}>
      <h3>{t("支出趋势 · 已标记续费")}</h3>
      <div className="my-2 grid grid-cols-3 gap-1">
        {history.map(({ month, amount, count }) => (
          <button
            key={month}
            type="button"
            disabled={!count}
            className="min-w-0 rounded-lg px-2 py-2 text-left tabular-nums enabled:hover:bg-surface aria-expanded:bg-selected"
            aria-expanded={active?.month === month}
            aria-label={t(
              "{0} 已标记续费 {1}，共 {2} 项",
              month,
              count ? formatMoney(amount, currency) : "—",
              count,
            )}
            onClick={() => {
              setSelected(active?.month === month ? "" : month);
              setLimit(10);
            }}
          >
            <span className="insight-caption">{month}</span>
            <strong
              className="block truncate"
              title={count ? formatMoney(amount, currency) : undefined}
            >
              {count ? formatMoney(amount, currency) : "—"}
            </strong>
          </button>
        ))}
      </div>
      <p className="insight-caption">
        {t("点月份查看仍在活动记录中的标记。横线表示没有金额记录。")}
      </p>
      {active && (
        <ul className="mt-2 divide-y divide-line">
          {records.slice(0, limit).map(({ id, day, text, renewal }) => (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-meta">
              <div className="min-w-0 flex-1 basis-48">
                <time className="insight-caption">{day}</time>
                <p className="break-words">{text}</p>
              </div>
              <strong className="tabular-nums">{formatMoney(renewal.amount, currency)}</strong>
              {renewal.change && (
                <UndoButton
                  id={renewal.id}
                  amount={formatMoney(renewal.amount, currency)}
                  text={text}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {records.length > limit && (
        <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + 10)}>
          {t("加载更多")}
        </Button>
      )}
    </section>
  );
}

function UndoButton({ id, text, amount }: { id: string; text: string; amount: string }) {
  const change = useAppStore((state) => undoableChange(state, id));
  if (!change) return null;
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>
        <Button size="sm" variant="outline" aria-label={t("撤销标记 {0}", text)}>
          {t("撤销")}
        </Button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-ink/30" />
        <AlertDialog.Content className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-md -translate-y-1/2 overflow-y-auto rounded-xl bg-card p-5 text-ink shadow-float">
          <AlertDialog.Title className="text-lg font-semibold">
            {t("撤销这笔续费标记？")}
          </AlertDialog.Title>
          <AlertDialog.Description className="my-3 break-words text-body text-muted">
            {text}{" "}
            {t(
              "到期日将恢复为 {0}，支出记录将扣除 {1}。此操作不会向服务商申请退款。",
              calendarDay(change.previous),
              amount,
            )}
          </AlertDialog.Description>
          <div className="flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="outline">{t("取消")}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button onClick={() => void revertRenewal(id)}>{t("确认撤销")}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
