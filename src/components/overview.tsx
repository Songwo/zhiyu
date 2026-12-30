import { lazy, Suspense, useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, Bell, ChevronDown, CircleCheck, Plus, Sparkles } from "lucide-react";
import { combinedInCny } from "../../electron/services/renewals.mjs";
import { formatMoney } from "@/lib/billing";
import { createAsset } from "@/lib/create-asset";
import { intlLocale, t } from "@/lib/i18n";
import { useRenewalModel } from "@/lib/renewal-context";
import { hostSummary } from "@/lib/server-line";
import { useSettings } from "@/lib/settings";
import { useAppStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { useAttention } from "@/lib/use-attention";
import { isWeb } from "@/lib/web";
import { ActivityJournal } from "./activity-journal";
import { AttentionButton } from "./attention-list";
import { useDashboardLayout } from "./dashboard-layout";
import { ForecastPanel } from "./forecast-panel";
import { OperationsCenter } from "./operations-center";
import { QuickStart, UpcomingRenewals } from "./overview-guides";
import { pageIntent } from "./page-intent";
import { Button } from "./ui/button";
import { PageHelp } from "./ui/page-help";
import "./overview.css";

const HostPulse = lazy(() =>
  import("./host-monitor").then((module) => ({ default: module.HostPulse })),
);

// Only the clock ticks. Never render a server-local time into the initial document.
function OverviewClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: number;
    function tick() {
      clearTimeout(timer);
      const value = new Date();
      setNow(value);
      if (document.hidden) return;
      timer = window.setTimeout(tick, 1000 - value.getMilliseconds());
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const locale = intlLocale();
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    [locale],
  );
  return (
    <time className="overview-clock" dateTime={now?.toISOString()}>
      {now ? clock.format(now) : "–:–:–"}
    </time>
  );
}

function SummaryLine() {
  const model = useRenewalModel();
  const { servers, domains } = model.snapshot;
  const usdToCny = useSettings((s) => s.usdToCny);
  const counts = useAttention();
  const setView = useAppStore((s) => s.setView);
  const hosts = useMemo(() => hostSummary(servers), [servers]);
  const spend = useMemo(() => {
    const summary = model.summary();
    const combined = combinedInCny(summary, usdToCny);
    const parts = (["CNY", "USD"] as const)
      .filter((currency) => summary.byCurrency[currency].count > 0)
      .map((currency) => formatMoney(summary.byCurrency[currency].monthly, currency));
    return {
      parts: combined && parts.length > 1 ? [formatMoney(combined.monthly, "CNY")] : parts,
      due: model.due().length,
    };
  }, [model, usdToCny]);
  const connectionInfo = [
    t("{0} 在线", hosts.online),
    hosts.offline && t("{0} 离线", hosts.offline),
    hosts.paused && t("{0} 暂停", hosts.paused),
    hosts.pending && t("{0} 未采集", hosts.pending),
  ]
    .filter(Boolean)
    .join(" · ");
  const fields = [
    { label: t("服务器"), value: servers.length, detail: connectionInfo, view: "servers" },
    {
      label: t("域名"),
      value: domains.length,
      detail: counts.domains ? t("{0} 项需要留意", counts.domains) : t("查看域名"),
      view: "domains",
    },
    {
      label: t("自建节点"),
      value: hosts.nodes,
      detail: hosts.nodes ? t("查看节点配置") : t("尚未添加节点"),
      view: "nodes",
    },
    {
      label: t("每月支出"),
      value: spend.parts.length
        ? spend.parts.map((part, i) => (
            <span key={part}>
              {i > 0 && <small> + </small>}
              {part}
            </span>
          ))
        : t("未填写费用"),
      detail: t("30 天内 {0} 项到期", spend.due),
      view: "renewals",
    },
  ] as const;
  return (
    <section className="overview-summary-line" aria-label={t("资产摘要")}>
      {fields.map(({ label, value, detail, view }) => (
        <button
          type="button"
          key={view}
          data-stat={view}
          {...pageIntent(view)}
          onClick={() => setView(view)}
        >
          <span className="summary-label">{label}</span>
          <strong>
            {value}
            {view === "servers" && servers.length > 0 && (
              <span aria-hidden="true" className="summary-online">
                {t("{0} 在线", hosts.online)}
              </span>
            )}
          </strong>
          <span className="summary-detail">{detail}</span>
        </button>
      ))}
    </section>
  );
}

function AttentionLine() {
  const [expanded, setExpanded] = useState(false);
  const categoriesId = useId();
  const counts = useAttention();
  const groups = (
    [
      ["servers", "服务器", counts.servers],
      ["services", "服务资产", counts.services],
      ["phones", "号码台账", counts.phones],
      ["domains", "域名", counts.domains],
      ["mail", "邮箱", counts.mail],
      ["ai", "AI 订阅", counts.ai],
      ["vault", "密钥库", counts.vault],
      ["certs", "安全证书", counts.certs],
    ] as const
  ).filter(([, , count]) => count > 0);
  function show(view: ViewId) {
    const state = useAppStore.getState();
    if (view === "phones") state.openPhones({ attention: true });
    else {
      state.setView(view);
      state.setFilter("attention");
    }
  }
  return (
    <section className="overview-attention" aria-label={t("待处理事项")}>
      {!groups.length ? (
        <span className="attention-clear">
          <CircleCheck aria-hidden="true" />
          {t("暂无待处理事项")}
        </span>
      ) : (
        <>
          <h2>
            <AttentionButton>
              <Bell aria-hidden="true" />
              {t("待处理事项")} <b>{counts.total}</b>
              <ArrowRight aria-hidden="true" />
            </AttentionButton>
          </h2>
          <button
            type="button"
            className="attention-toggle"
            aria-controls={categoriesId}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {t("按分类")} <ChevronDown aria-hidden="true" />
          </button>
          <div id={categoriesId} className="overview-categories" data-open={expanded}>
            {groups.map(([view, label, count]) => (
              <button
                type="button"
                key={view}
                className="attention-row"
                {...pageIntent(view)}
                onClick={() => show(view)}
              >
                <span>
                  {t(label)}
                  <span className="sr-only"> · {t("{0} 项需要留意", count)}</span>
                </span>
                <b aria-hidden="true">{count}</b>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="overview-assist"
            aria-label={t("让 AI 逐项分析")}
            onClick={() =>
              useAppStore
                .getState()
                .askAgent(
                  t(
                    "逐项分析需要留意的 {0} 项资产：原因、会影响哪些关联资产、下一步怎么处理。请引用依据。",
                    counts.total,
                  ),
                )
            }
          >
            <Sparkles aria-hidden="true" />
            <span>{t("让 AI 逐项分析")}</span>
          </button>
        </>
      )}
    </section>
  );
}

export function Overview() {
  const { panels, control } = useDashboardLayout();
  const counts = useAttention();
  const assetTotal = useAppStore(
    (s) =>
      s.servers.length +
      s.domains.length +
      s.services.length +
      s.aiAssets.length +
      s.certs.length +
      s.mailboxes.length +
      s.secrets.length +
      s.phoneNumbers.length,
  );
  const web = isWeb();
  const headline = assetTotal
    ? counts.total
      ? t("{0} 项资产，{1} 项需要留意", assetTotal, counts.total)
      : t("{0} 项资产", assetTotal)
    : t("从添加第一项资产开始");

  const modules = {
    host: (
      <Suspense fallback={null}>
        <HostPulse />
      </Suspense>
    ),
    upcoming: <UpcomingRenewals showEmpty />,
    operations: <OperationsCenter />,
    forecast: <ForecastPanel compact />,
    activity: <ActivityJournal />,
    attention: <AttentionLine />,
  };
  // The two financial sections share a row only when adjacent in the user's order.
  const rows: (keyof typeof modules)[][] = [["attention"]];
  const financial = (id: keyof typeof modules) => id === "forecast" || id === "upcoming";
  for (const id of panels) {
    const last = rows[rows.length - 1];
    if (financial(id) && financial(last[0])) last.push(id);
    else rows.push([id]);
  }

  return (
    <div className={web ? "overview-home web-dashboard" : "overview-home overview-layout"}>
      <header className="overview-compact-head">
        <div className="page-heading-summary">
          <h1 className="page-title">{t("资产总览")}</h1>
          <PageHelp>{t("集中管理资产，快速找到需要处理的事项。")}</PageHelp>
        </div>
        <div className="overview-actions-line">
          {control}
          <Button aria-label={t("添加资产")} onClick={() => void createAsset()}>
            <Plus aria-hidden="true" />
            {t("添加资产")}
          </Button>
        </div>
        <div className="overview-headline">
          {headline}
          <span>
            {t("本地时间")} <OverviewClock />
          </span>
        </div>
        <img
          src="./brand/overview-island.webp"
          className="overview-island"
          alt=""
          width={180}
          height={120}
          draggable={false}
        />
      </header>
      <SummaryLine />
      {!assetTotal && <QuickStart />}
      <div className="overview-data-grid">
        {rows.map((row) => (
          <div key={row.join("-")} className="overview-panel-row">
            {row.map((panel) => (
              <div key={panel} className="overview-slot" data-overview-panel={panel}>
                {modules[panel]}
              </div>
            ))}
          </div>
        ))}
      </div>
      {assetTotal > 0 && <QuickStart />}
    </div>
  );
}
