import {
  useResourceInventory,
  connectedRefs,
  openResource,
  resourceKindLabel,
} from "@/lib/resource-inventory";
import { refKey } from "@/lib/operations";
import { t } from "@/lib/i18n";
import { formatBilling, formatMoney } from "@/lib/billing";
import { StatusBadge } from "./ui/status-badge";
import { toast } from "sonner";
import type { AssetRef } from "@/lib/operations";
import { calendarDay } from "../../electron/services/renewals.mjs";
import { useAppStore } from "@/lib/store";
import { Link2 } from "lucide-react";

export function AssetBrief({ asset }: { asset: AssetRef }) {
  const { resources, relations } = useResourceInventory();
  const entries = new Map(resources.map((r) => [refKey(r), r]));
  const current = entries.get(refKey(asset));
  if (!current) return null;
  const related = connectedRefs(asset, relations)
    .flatMap((ref) => {
      const item = entries.get(refKey(ref));
      return item ? [item] : [];
    })
    .sort(
      (a, b) =>
        Number(!b.pending && b.status !== "online") - Number(!a.pending && a.status !== "online"),
    );
  return (
    <section className="asset-brief" aria-label={t("资产速览")}>
      <b>{t(resourceKindLabel(current))}</b>
      <StatusBadge status={current.status} pending={current.pending} />
      {current.expires && (
        <span>
          {t("到期")} {calendarDay(current.expires)}
        </span>
      )}
      {current.billing ? (
        <span>{formatBilling(current.billing)}</span>
      ) : (
        current.monthlyUsd != null && (
          <span>{t("{0}/月", formatMoney(current.monthlyUsd, "USD"))}</span>
        )
      )}
      <button
        type="button"
        className="flex items-center gap-1"
        onClick={() => {
          useAppStore.getState().setView("relations");
          useAppStore.setState({ relationFocus: { kind: asset.kind, id: asset.id } });
        }}
      >
        <Link2 className="size-4" />
        {t("关联图")} · {related.length}
      </button>
      {related.slice(0, 3).map((item) => (
        <button
          type="button"
          key={refKey(item)}
          title={t(resourceKindLabel(item)) + " · " + item.name}
          onClick={() => void openResource(item).catch((e) => toast.error(String(e)))}
        >
          {!item.pending && item.status !== "online" && (
            <span className="text-crit">{t("注意")} · </span>
          )}
          {item.name}
        </button>
      ))}
    </section>
  );
}
