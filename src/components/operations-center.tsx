import {
  Activity,
  ArrowDownWideNarrow,
  ArrowUpRight,
  ChevronDown,
  History,
  ShieldCheck,
  Server,
  Globe,
  RotateCcw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { t, intlLocale } from "@/lib/i18n";
import { KIND_LABEL } from "@/lib/status";
import {
  defaultOpsFilter,
  createOperationsFilter,
  incidentTarget,
  operationsIndex,
  type OpsFilter,
} from "@/lib/operations-index";
import { openFromEvent } from "@/lib/open-asset";
import { StatusBadge } from "./ui/status-badge";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { countdown } from "@/lib/reminder-labels";
import { useLocalDay } from "@/lib/use-local-day";
import "./insights.css";

const icons = { server: Server, domain: Globe, cert: ShieldCheck };
const pageSize = 5;

export function OperationsCenter() {
  const assets = useAppStore(
    useShallow(({ servers, domains, certs }) => ({ servers, domains, certs })),
  );
  const activity = useAppStore((s) => s.activity);
  const hydrated = useAppStore((s) => s.hydrated);
  const [filter, setFilter] = useState(defaultOpsFilter);
  const [log, setLog] = useState(false);
  const [limit, show] = useState(pageSize);
  const today = useLocalDay();
  const index = useMemo(() => operationsIndex(assets, today), [assets, today]);
  const selectRows = useMemo(() => createOperationsFilter(index), [index]);
  const { rows, history, health, kinds } = useMemo(
    () => selectRows(activity, filter),
    [selectRows, activity, filter],
  );
  const count = log ? history.length : rows.length;
  const groups = [
    ["online", t("正常")],
    ["alerts", t("需处理")],
    ["unobserved", t("未采集或暂停")],
  ] as const;
  const change = (patch: Partial<OpsFilter>) => {
    setFilter((current) => ({ ...current, ...patch }));
    show(pageSize);
  };
  const filtered =
    filter.kind !== "all" || filter.health !== "all" || !!filter.search || filter.byExpiry;
  if (!hydrated) return null;

  return (
    <section className="insight overview-operations" aria-label={t("运维中心")}>
      <div className="insight-head">
        <h2>
          <Activity aria-hidden="true" />
          {t("运维中心")}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={log}
          onClick={() => {
            setLog(!log);
            change({ health: "all", byExpiry: false });
          }}
        >
          <History aria-hidden="true" />
          {log ? t("返回资产列表") : t("异常记录")}
        </Button>
      </div>
      {!log && (
        <>
          <div className="ops-track" aria-hidden="true">
            {groups.map(([id]) => (
              <i key={id} hidden={!health[id]} style={{ flexGrow: health[id] }} />
            ))}
          </div>
          <div className="ops-legend" role="group" aria-label={t("按状态筛选")}>
            {groups.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter.health === id}
                onClick={() => change({ health: filter.health === id ? "all" : id })}
              >
                {label} <b>{health[id]}</b>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="ops-filters" role="group" aria-label={t("运维筛选")}>
        {(["all", "server", "domain", "cert"] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter.kind === id}
            onClick={() => change({ kind: id })}
          >
            {id === "all" ? t("全部") : t(KIND_LABEL[id])}
            {!log && " " + kinds[id]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Input
          type="search"
          className="h-9 min-w-0 flex-1"
          aria-label={t("搜索资产或记录")}
          placeholder={log ? t("搜索异常记录") : t("搜索名称、标签或主机")}
          value={filter.search}
          onChange={(e) => change({ search: e.target.value })}
        />
        {!log && (
          <Button
            variant={filter.byExpiry ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={filter.byExpiry}
            onClick={() => change({ byExpiry: !filter.byExpiry })}
          >
            <ArrowDownWideNarrow aria-hidden="true" />
            {filter.byExpiry ? t("到期优先") : t("异常优先")}
          </Button>
        )}
      </div>
      {filtered && (
        <div className="mt-2 flex items-center justify-between">
          <span className="insight-caption" role="status">
            {t("共 {0} 项", count)}
          </span>
          <Button size="sm" variant="ghost" onClick={() => change(defaultOpsFilter)}>
            <RotateCcw aria-hidden="true" />
            {t("重置筛选")}
          </Button>
        </div>
      )}
      <div className="insight-list">
        {log
          ? history.slice(0, limit).map((item) => {
              const target = incidentTarget(index, item);
              const description = (
                <>
                  <span>{item.text}</span>
                  <time dateTime={item.at}>{new Date(item.at).toLocaleString(intlLocale())}</time>
                </>
              );
              return target ? (
                <button
                  type="button"
                  className="ops-event"
                  key={item.id}
                  title={t("打开资产 {0}", target.name)}
                  onClick={(e) => openFromEvent(e, target.kind, target.id)}
                >
                  {description}
                  <ArrowUpRight className="size-4 shrink-0 text-link" aria-hidden="true" />
                  <span className="sr-only">{t("打开资产 {0}", target.name)}</span>
                </button>
              ) : (
                <div className="ops-event" key={item.id}>
                  {description}
                </div>
              );
            })
          : rows.slice(0, limit).map(({ id, name, kind, status, date, days, probedAt, failed }) => {
              const Icon = icons[kind];
              return (
                <button type="button" key={kind + id} onClick={(e) => openFromEvent(e, kind, id)}>
                  <span className="ops-kind">
                    <Icon aria-hidden="true" />
                  </span>
                  <strong title={name}>
                    {name}
                    <small>
                      {t(KIND_LABEL[kind])}
                      {probedAt ? " · " + new Date(probedAt).toLocaleString(intlLocale()) : ""}
                      {failed ? " · " + t("采集失败") : ""}
                    </small>
                  </strong>
                  {days !== null && (
                    <time className="ops-date" data-urgent={days <= 7} dateTime={date} title={date}>
                      {countdown(days)}
                    </time>
                  )}
                  <StatusBadge
                    status={status === "paused" || status === "pending" ? "online" : status}
                    pending={status === "pending" || status === "paused"}
                    pendingLabel={status === "paused" ? t("已暂停") : undefined}
                  />
                </button>
              );
            })}
        {!count && (
          <p className="insight-caption">
            {log
              ? t("暂无匹配的异常或恢复记录。")
              : index.length
                ? t("没有匹配的资产")
                : t("添加服务器、域名或证书后，可在这里查看状态。")}
          </p>
        )}
        {count > pageSize && (
          <button type="button" onClick={() => show(limit < count ? limit + 10 : pageSize)}>
            {limit < count ? t("加载更多") : t("收起")}
            <ChevronDown className="size-4" />
          </button>
        )}
      </div>
    </section>
  );
}
