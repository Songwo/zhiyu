import { Copy, Pencil } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { t } from "@/lib/i18n";
import type { AiAsset, Certificate, Domain, Server, ServiceAsset } from "@/lib/types";
import { openFromEvent } from "@/lib/open-asset";
import { calendarDay, daysUntilDay } from "../../electron/services/renewals.mjs";
import { operationalStatus } from "@/lib/ops-health";
import { STATUS_LABEL } from "@/lib/status";
import { tagsOf } from "@/lib/tags";
import { formatBilling } from "@/lib/billing";
import { formatUsd } from "@/lib/utils";
import { typeOf } from "@/lib/asset-types";
import { SERVICE_LABELS } from "@/lib/services";
import { KIND_ICON } from "./asset-icons";
import { StateDot, ServerLine } from "./server-line";
import { AssetImage } from "./image-picker";
import { CardTag } from "./tag-bar";
import { CollectSwitch } from "./asset-card";
import { copyWithFeedback } from "@/lib/copy-with-feedback";
import "./asset-line.css";

type Entry =
  | { kind: "server"; data: Server }
  | { kind: "domain"; data: Domain }
  | { kind: "cert"; data: Certificate }
  | { kind: "ai"; data: AiAsset }
  | { kind: "service"; data: ServiceAsset };

function fields(entry: Exclude<Entry, { kind: "server" }>, customType?: string) {
  switch (entry.kind) {
    case "domain": {
      const x = entry.data;
      return {
        name: x.name,
        detail: x.registrar,
        status: operationalStatus(x),
        first: [t("DNS 服务商"), x.dns],
        second: [t("续费方式"), x.autoRenew ? t("自动续费") : t("手动续费")],
        date: x.expiresAt,
        error: x.probeError,
      };
    }
    case "cert": {
      const x = entry.data;
      return {
        name: x.cn,
        detail: x.issuer,
        status: operationalStatus(x),
        first: [t("覆盖域名"), String(new Set([x.cn, ...(x.sans ?? [])]).size)],
        second: [t("协议"), x.protocol],
        date: x.expiresAt,
        error: x.probeError || x.untrustedReason,
      };
    }
    case "service": {
      const x = entry.data;
      return {
        name: x.name,
        detail: x.provider || x.url,
        status: x.status,
        first: [t("类型"), customType || t(SERVICE_LABELS[x.category])],
        second: [t("费用"), x.billing ? formatBilling(x.billing) : undefined],
        date: x.expiresAt,
      };
    }
    case "ai": {
      const x = entry.data;
      return {
        name: x.name,
        detail: [x.provider, x.plan].filter(Boolean).join(" · "),
        status: x.status,
        first: [
          t("额度 / 用量"),
          x.usageSummary || (x.usagePct > 0 ? Math.round(x.usagePct) + "%" : undefined),
        ],
        second: [t("月费"), x.monthlyUsdKnown === false ? undefined : formatUsd(x.monthlyUsd)],
        date: x.oauthAccountId ? x.subscriptionExpiresAt : x.renewsAt,
      };
    }
  }
}

function expiry(date: string | null | undefined, now: Date) {
  const day = calendarDay(date);
  return day ? daysUntilDay(day, now) : null;
}

function EditButton({ entry, name }: { entry: Entry; name: string }) {
  return (
    <button
      type="button"
      className="line-action"
      aria-label={entry.kind === "server" ? t("编辑服务器「{0}」", name) : t("编辑 {0}", name)}
      title={t("编辑")}
      onClick={() => useAppStore.getState().openComposer(entry.kind, entry.data.id)}
    >
      <Pencil aria-hidden="true" />
    </button>
  );
}

export function AssetLine({ entry, now }: { entry: Entry; now: Date }) {
  const customType = useAppStore((s) =>
    entry.kind === "service" ? typeOf(s.assetTypes, entry.data)?.name : undefined,
  );
  if (entry.kind === "server") {
    const server = entry.data;
    return (
      <ServerLine
        server={server}
        days={expiry(server.expiresAt, now)}
        actions={
          <div className="line-actions">
            {server.host && (
              <button
                type="button"
                className="line-action copy-host"
                title={t("复制主机地址")}
                aria-label={t("复制「{0}」的主机地址", server.name)}
                onClick={() => void copyWithFeedback(server.host)}
              >
                <Copy aria-hidden="true" />
              </button>
            )}
            <CollectSwitch server={server} />
            <EditButton entry={entry} name={server.name} />
          </div>
        }
      />
    );
  }
  const { kind, data } = entry;
  const meta = fields(entry, customType);
  const days = expiry(meta.date, now);
  const Icon = KIND_ICON[kind];
  const tags = tagsOf(data);
  const stateLabel =
    meta.status === "paused"
      ? t("已暂停")
      : meta.status === "pending"
        ? t("未采集")
        : t(STATUS_LABEL[meta.status]);
  const error = "error" in meta ? meta.error : undefined;
  return (
    <article
      className="reading-row asset-line"
      data-asset-id={data.id}
      data-state={meta.status}
      aria-label={meta.name}
    >
      <div className="reading-identity">
        <StateDot status={meta.status} label={stateLabel} />
        <span className="line-symbol">
          <AssetImage
            brand={data}
            value={data.imageDataUrl}
            fallback={<Icon className="reading-icon" aria-hidden="true" />}
          />
        </span>
        <div className="reading-name">
          <button
            type="button"
            className="reading-open"
            title={meta.name}
            aria-label={
              kind === "service" ? t("查看服务 {0}", meta.name) : t("查看资产「{0}」", meta.name)
            }
            onClick={(e) => openFromEvent(e, kind, data.id)}
          >
            {meta.name}
          </button>
          {error ? (
            <span className="asset-line-error" title={error}>
              {error}
            </span>
          ) : (
            <span title={meta.detail}>{meta.detail}</span>
          )}
        </div>
      </div>
      <div className="line-facts">
        {[meta.first, meta.second].map(([label, value]) => (
          <span className="reading-cell" key={label}>
            <span className="reading-key">{label}</span>
            <b title={value}>{value || "—"}</b>
          </span>
        ))}
        <span className="reading-cell line-tags">
          <span className="reading-key">{t("标签")}</span>
          {tags.length ? (
            <span className="line-tags-list">
              <CardTag tag={tags[0]} />
              {tags.length > 1 && (
                <small title={tags.slice(1).join(" · ")}>+{tags.length - 1}</small>
              )}
            </span>
          ) : (
            <b>—</b>
          )}
        </span>
        <span className="reading-cell line-due">
          <span className="reading-key">{calendarDay(meta.date) || t("到期")}</span>
          <b data-urgent={days !== null && days <= 7}>
            {days === null
              ? t("未填到期日")
              : days < 0
                ? t("已过期")
                : days === 0
                  ? t("今天到期")
                  : t("{0} 天后", days)}
          </b>
        </span>
        <span className="reading-cell line-status">
          <span className="reading-key">{t("最近状态")}</span>
          <b>{stateLabel}</b>
        </span>
      </div>
      <div className="line-actions">
        <EditButton entry={entry} name={meta.name} />
      </div>
    </article>
  );
}
