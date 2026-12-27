import { markRenewed } from "@/lib/renewal-actions";
import { CalendarCheck } from "lucide-react";
import type { RenewalEntry } from "../../electron/services/renewals.mjs";
import { t } from "@/lib/i18n";
import { renewalStep } from "@/lib/renewal-step";
import { useAppStore } from "@/lib/store";

/**
 * 「已续费」：续费完成后把到期日按周期顺延一期，日历和提醒随之更新；toast 里可以撤销。
 * 只对实际记录的到期日、月付或年付的资产显示；网页授权同步的 AI 订阅由服务商日期决定，不显示。
 */
export function MarkRenewedButton({
  entry,
  projected = false,
}: {
  entry: RenewalEntry;
  projected?: boolean;
}) {
  const step = renewalStep({ ...entry, projected });
  if (entry.kind === "service" && entry.fixedExpiry)
    return projected ? null : (
      <button
        type="button"
        className="renewed-action"
        onClick={() => useAppStore.getState().openComposer("service", entry.id)}
      >
        <CalendarCheck aria-hidden="true" />
        <span>{t("更新期限")}</span>
      </button>
    );
  if (!step) return null;
  return (
    <button
      type="button"
      className="renewed-action"
      title={t("续费完成后，到期日顺延到 {0}", step.next)}
      aria-label={t("标记 {0} 已续费", entry.name)}
      onClick={(e) => {
        if (e.detail <= 1) void markRenewed(entry, step.next);
      }}
    >
      <CalendarCheck aria-hidden="true" />
      <span>{t("已续费")}</span>
    </button>
  );
}
