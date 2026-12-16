import { Activity, ChevronDown, ShieldCheck, Server, Globe } from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { t, intlLocale } from "@/lib/i18n";
import { KIND_LABEL } from "@/lib/status";
import { operationalStatus } from "@/lib/ops-health";
import { openFromEvent } from "./asset-card";
import { StatusBadge } from "./ui/status-badge";
import { Input } from "./ui/input";
import { calendarDay } from "../../electron/services/renewals.mjs";
import { countdown } from "@/lib/reminder-labels";
import { daysUntil } from "../../electron/services/reminders.mjs";
import { useLocalDay } from "@/lib/use-local-day";

const priority = { offline: 0, warning: 1, pending: 2, paused: 3, online: 4 };
export function OperationsCenter() {
  const { servers, domains, certs, activity, hydrated } = useAppStore(
    useShallow((s) => ({
      servers: s.servers,
      domains: s.domains,
      certs: s.certs,
      activity: s.activity,
      hydrated: s.hydrated,
    })),
  );
  const [filter, select] = useState("all");
  const [search, query] = useState("");
  const [limit, show] = useState(5);
  const today = useLocalDay();
  const rows = useMemo(
    () =>
      [
        ...servers.map((asset) => ({
          asset,
          kind: "server" as const,
          name: asset.name,
          Icon: Server,
        })),
        ...domains.map((asset) => ({
          asset,
          kind: "domain" as const,
          name: asset.name,
          Icon: Globe,
        })),
        ...certs.map((asset) => ({
          asset,
          kind: "cert" as const,
          name: asset.cn,
          Icon: ShieldCheck,
        })),
      ]
        .map((x) => ({
          ...x,
          status: operationalStatus(x.asset),
          date: calendarDay(x.asset.expiresAt),
        }))
        .sort(
          (a, b) =>
            priority[a.status] - priority[b.status] ||
            (a.date || "9999").localeCompare(b.date || "9999") ||
            a.name.localeCompare(b.name),
        ),
    [servers, domains, certs],
  );
  const events = activity.filter((a) => a.incident);
  const alerts = rows.filter((x) => x.status === "warning" || x.status === "offline");
  const good = rows.filter((x) => x.status === "online").length;
  const groups = [
    ["all", t("全部"), rows.length],
    ["alerts", t("需处理"), alerts.length],
    ["server", t("服务器"), servers.length],
    ["domain", t("域名"), domains.length],
    ["cert", t("证书"), certs.length],
    ["history", t("异常记录"), events.length],
  ] as const;
  const match = (text: string) => text.toLowerCase().includes(search.toLowerCase().trim());
  const filtered = (filter === "alerts" ? alerts : rows).filter(
    (x) => (filter === "all" || filter === "alerts" || x.kind === filter) && match(x.name),
  );
  const history = events.filter((item) => match(item.text));
  const count = filter === "history" ? history.length : filtered.length;
  if (!hydrated) return null;
  return (
    <section className="insight" aria-label={t("运维中心")}>
      <div className="insight-head">
        <h2>
          <Activity />
          {t("运维中心")}
        </h2>
        <span className="insight-caption">{t("共 {0} 项", rows.length)}</span>
      </div>
      <div className="ops-track" aria-hidden="true">
        {[good, alerts.length, rows.length - good - alerts.length].map((n, i) => (
          <i key={i} style={{ flexGrow: n }} />
        ))}
      </div>
      <div className="ops-legend">
        {[t("正常"), t("需处理"), t("未采集或暂停")].map((label, i) => (
          <span key={label}>
            {label} <b>{[good, alerts.length, rows.length - good - alerts.length][i]}</b>
          </span>
        ))}
      </div>
      <div className="ops-filters" role="group" aria-label={t("运维筛选")}>
        {groups.map(([key, label, n]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              select(key);
              show(5);
            }}
          >
            {label} {n}
          </button>
        ))}
      </div>
      {(rows.length > 5 || events.length > 5 || search) && (
        <Input
          type="search"
          className="h-9"
          aria-label={t("搜索资产或记录")}
          placeholder={t("搜索资产或记录")}
          value={search}
          onChange={(e) => {
            query(e.target.value);
            show(5);
          }}
        />
      )}
      <div className="insight-list">
        {filter === "history"
          ? history.slice(0, limit).map((item) => (
              <div className="ops-event" key={item.id}>
                <span>{item.text}</span>
                <time dateTime={item.at}>{new Date(item.at).toLocaleString(intlLocale())}</time>
              </div>
            ))
          : filtered.slice(0, limit).map(({ asset, name, kind, status, date, Icon }) => (
              <button key={kind + asset.id} onClick={(e) => openFromEvent(e, kind, asset.id)}>
                <Icon className="size-4 shrink-0 text-muted" />
                <strong>
                  {name}
                  <small>
                    {t(KIND_LABEL[kind])}
                    {asset.probedAt
                      ? " · " + new Date(asset.probedAt).toLocaleString(intlLocale())
                      : ""}
                    {asset.probeError && status !== "paused" ? " · " + t("采集失败") : ""}
                  </small>
                </strong>
                {date && (
                  <small title={date}>
                    {countdown(daysUntil(date, new Date(today + "T12:00:00")))}
                  </small>
                )}
                <StatusBadge
                  status={status === "paused" || status === "pending" ? "online" : status}
                  pending={status === "pending" || status === "paused"}
                  pendingLabel={status === "paused" ? t("已暂停") : undefined}
                />
              </button>
            ))}
        {!count && (
          <p className="insight-caption">
            {filter === "history"
              ? t("暂无匹配的异常或恢复记录。")
              : rows.length
                ? t("没有匹配的资产")
                : t("添加服务器、域名或证书后，可在这里查看状态。")}
          </p>
        )}
        {count > 5 && (
          <button onClick={() => show(limit < count ? limit + 10 : 5)}>
            {limit < count ? t("加载更多") : t("收起")}
            <ChevronDown className="size-4" />
          </button>
        )}
      </div>
    </section>
  );
}
