import {
  ArrowUpRight,
  ChevronDown,
  Columns2,
  History,
  List,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/lib/store";
import { t, intlLocale } from "@/lib/i18n";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/status";
import {
  defaultOpsFilter,
  createOperationsFilter,
  incidentTarget,
  operationsIndex,
  type OpsFilter,
} from "@/lib/operations-index";
import { openFromEvent } from "@/lib/open-asset";
import { useLocalDay } from "@/lib/use-local-day";
import { useLive } from "@/lib/live";
import { useSettings } from "@/lib/settings";
import { sortReadings, type HostOrder } from "@/lib/server-line";
import { ServerLine, RenewalCell, StateDot } from "./server-line";
import { KIND_ICON } from "./asset-icons";
import { ListOrder } from "./list-order";
import "./operations-center.css";

const pageSize = 8;
type Entry = ReturnType<typeof operationsIndex>[number];

function MonitorItem({ row }: { row: Entry }) {
  const Icon = KIND_ICON[row.kind];
  const label =
    row.status === "paused"
      ? t("已暂停")
      : row.status === "pending"
        ? t("未采集")
        : t(STATUS_LABEL[row.status]);
  return (
    <article className="reading-row monitor-item" data-asset-id={row.id} data-state={row.status}>
      <div className="reading-identity">
        <StateDot label={label} status={row.status} />
        <Icon className="reading-icon" aria-hidden="true" />
        <div className="reading-name">
          <button
            type="button"
            className="reading-open"
            title={row.name}
            onClick={(event) => openFromEvent(event, row.kind, row.id)}
          >
            {row.name}
          </button>
          <span>{row.detail || t(KIND_LABEL[row.kind])}</span>
        </div>
      </div>
      <span className="reading-cell monitor-check">
        <span className="reading-key">{t("更新于")}</span>
        <b>
          {row.probedAt
            ? new Date(row.probedAt).toLocaleDateString(intlLocale(), {
                month: "short",
                day: "numeric",
              })
            : "—"}
        </b>
      </span>
      <span className="reading-cell monitor-health">
        <span className="reading-key">{t("状态")}</span>
        <b>{row.failed ? t("采集失败") : label}</b>
      </span>
      <RenewalCell date={row.date} days={row.days} />
    </article>
  );
}

export function OperationsCenter() {
  const assets = useAppStore(
    useShallow(({ servers, domains, certs }) => ({ servers, domains, certs })),
  );
  const activity = useAppStore((s) => s.activity);
  const hydrated = useAppStore((s) => s.hydrated);
  const single = useSettings((s) => s.overviewSingleColumn);
  const setSingle = useSettings((s) => s.setOverviewSingleColumn);
  const [resources, setResources] = useState<OpsFilter>(defaultOpsFilter);
  const [events, setEvents] = useState<OpsFilter>(defaultOpsFilter);
  const [selectedKind, setSelectedKind] = useState<OpsFilter["kind"] | null>(null);
  const [log, setLog] = useState(false);
  const searchId = useId();
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [limit, show] = useState(pageSize);
  const [order, sort] = useState<HostOrder>("default");
  const today = useLocalDay();
  const index = useMemo(() => operationsIndex(assets, today), [assets, today]);
  const filter = log ? events : resources;
  const kind = log ? events.kind : (selectedKind ?? (assets.servers.length ? "server" : "all"));
  const selectRows = useMemo(() => createOperationsFilter(index), [index]);
  const { rows, history, health, kinds } = useMemo(
    () =>
      selectRows(activity, {
        ...filter,
        kind,
        byExpiry: order === "expiry",
        originalOrder: order !== "expiry" && order !== "status",
      }),
    [selectRows, activity, filter, kind, order],
  );
  const serverMap = useMemo(() => new Map(assets.servers.map((s) => [s.id, s])), [assets.servers]);
  const live = useLive((s) =>
    order === "cpu" ? s.cpu : order === "memory" ? s.memory : undefined,
  );
  const locale = intlLocale();
  const visible = useMemo(() => {
    if (order === "name") {
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
      return [...rows].sort((a, b) => collator.compare(a.name, b.name));
    }
    if (order === "cpu" || order === "memory" || order === "disk")
      return sortReadings(rows, serverMap, order, live);
    return rows;
  }, [rows, serverMap, order, live, locale]);

  const count = log ? history.length : visible.length;
  const groups = [
    ["online", t("正常")],
    ["alerts", t("需处理")],
    ["unobserved", t("未采集或暂停")],
  ] as const;
  function change(patch: Partial<OpsFilter>) {
    const apply = log ? setEvents : setResources;
    apply((previous) => ({ ...previous, ...patch }));
    show(pageSize);
  }
  function reorder(next: HostOrder) {
    sort(next);
    show(pageSize);
  }
  const searching = searchOpen || !!filter.search;
  const filtered = filter.health !== "all" || !!filter.search;
  const closeSearch = () => {
    change({ search: "" });
    setSearchOpen(false);
    toggle.current?.focus();
  };
  if (!hydrated) return null;
  return (
    <section className="overview-operations" aria-label={t("运维中心")}>
      <div className="monitor-toolbar">
        <h2>{t("运维中心")}</h2>
        <div className="monitor-tools">
          <button
            className="monitor-action monitor-search-toggle"
            type="button"
            ref={toggle}
            aria-expanded={searching}
            aria-controls={searchId}
            aria-label={searching ? t("关闭搜索") : t("搜索资产或记录")}
            onClick={() => {
              if (searching) return closeSearch();
              flushSync(() => setSearchOpen(true));
              searchBox.current?.focus();
            }}
          >
            {searching ? <X aria-hidden="true" /> : <Search aria-hidden="true" />}
          </button>
          <label className="monitor-search" data-open={searching}>
            <Search aria-hidden="true" />
            <input
              type="search"
              id={searchId}
              ref={searchBox}
              onKeyDown={(e) => {
                if (
                  e.key === "Escape" &&
                  !e.nativeEvent.isComposing &&
                  toggle.current?.offsetWidth
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  closeSearch();
                }
              }}
              aria-label={t("搜索资产或记录")}
              placeholder={log ? t("搜索异常记录") : t("搜索资产")}
              title={log ? t("搜索异常记录") : t("搜索名称、标签或主机")}
              value={filter.search}
              onChange={(e) => change({ search: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="monitor-action"
            aria-label={log ? t("返回资产列表") : t("异常记录")}
            aria-pressed={log}
            title={log ? t("返回资产列表") : t("异常记录")}
            onClick={() => {
              setLog(!log);
              show(pageSize);
            }}
          >
            {log ? <List aria-hidden="true" /> : <History aria-hidden="true" />}
          </button>
          {!log && (
            <>
              <button
                className="monitor-action monitor-density"
                type="button"
                aria-label={single ? t("切换为双列") : t("切换为单列")}
                title={single ? t("切换为双列") : t("切换为单列")}
                onClick={() => setSingle(!single)}
              >
                {single ? <Columns2 aria-hidden="true" /> : <List aria-hidden="true" />}
              </button>
              <ListOrder
                className="monitor-order"
                label={t("运维排序")}
                value={order}
                onChange={reorder}
                server={kind === "server"}
              />
            </>
          )}
        </div>
      </div>
      <div className="monitor-switches">
        <div className="monitor-tabs" role="group" aria-label={t("运维筛选")}>
          {(["server", "domain", "cert", "all"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              onClick={() => {
                if (log) change({ kind: id });
                else {
                  setSelectedKind(id);
                  show(pageSize);
                  if (id !== "server" && ["cpu", "memory", "disk"].includes(order))
                    reorder("default");
                }
              }}
            >
              {id === "all" ? t("全部") : t(KIND_LABEL[id])}
              {!log && <span>{kinds[id]}</span>}
            </button>
          ))}
        </div>
        {!log && (
          <div className="monitor-health-filters" role="group" aria-label={t("按状态筛选")}>
            {groups.map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-health={id}
                aria-pressed={filter.health === id}
                onClick={() => change({ health: filter.health === id ? "all" : id })}
              >
                {label} <b>{health[id]}</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {filtered && (
        <div className="monitor-matches">
          <span role="status">{t("共 {0} 项", count)}</span>
          <button type="button" onClick={() => change({ health: "all", search: "" })}>
            <RotateCcw aria-hidden="true" />
            {t("重置筛选")}
          </button>
        </div>
      )}
      {log ? (
        <div className="monitor-events">
          {history.slice(0, limit).map((item) => {
            const target = incidentTarget(index, item);
            const description = (
              <>
                <span>{item.text}</span>
                <time dateTime={item.at}>{new Date(item.at).toLocaleString(intlLocale())}</time>
              </>
            );
            return target ? (
              <button
                key={item.id}
                type="button"
                className="ops-event"
                title={t("打开资产 {0}", target.name)}
                onClick={(e) => openFromEvent(e, target.kind, target.id)}
              >
                {description}
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                <span className="sr-only">{t("打开资产 {0}", target.name)}</span>
              </button>
            ) : (
              <div key={item.id} className="ops-event">
                {description}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="reading-grid" data-columns={single ? "one" : "auto"}>
          {visible.slice(0, limit).map((row) => {
            const server = row.kind === "server" ? serverMap.get(row.id) : undefined;
            const key = row.kind + ":" + row.id;
            return server ? (
              <ServerLine key={key} server={server} days={row.days} />
            ) : (
              <MonitorItem key={key} row={row} />
            );
          })}
        </div>
      )}
      {!count && (
        <p className="monitor-empty">
          {log
            ? t("暂无匹配的异常或恢复记录。")
            : index.length
              ? t("没有匹配的资产")
              : t("添加服务器、域名或证书后，可在这里查看状态。")}
        </p>
      )}
      {count > pageSize && (
        <button
          className="monitor-more"
          type="button"
          onClick={() => show(limit < count ? limit + 16 : pageSize)}
        >
          {limit < count ? t("加载更多") : t("收起")} <ChevronDown aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
