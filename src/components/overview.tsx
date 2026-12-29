import { useRenewalModel } from "@/lib/renewal-context";
import { AttentionButton } from "./attention-list";
import { KIND_ICON } from "./asset-icons";
import { pageIntent } from "./page-intent";
import "./overview.css";
import { useDashboardLayout } from "./dashboard-layout";
import { OperationsCenter } from "./operations-center";
import { ForecastPanel } from "./forecast-panel";
import { operationalStatus } from "@/lib/ops-health";

import { combinedInCny } from "../../electron/services/renewals.mjs";
import { formatMoney } from "@/lib/billing";
import { useSettings } from "@/lib/settings";
import { lazy, Suspense, useMemo } from "react";
import {
  Plus,
  ArrowRight,
  ListChecks,
  Server,
  Globe,
  Radio,
  CalendarClock,
  CircleCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useAppStore } from "@/lib/store";
import { useAttention } from "@/lib/use-attention";
import { t } from "@/lib/i18n";
import type { ViewId } from "@/lib/types";
import { ActivityJournal } from "./activity-journal";
import { QuickStart, UpcomingRenewals } from "./overview-guides";
import { Button } from "./ui/button";
import { PageSection } from "./ui/page";
import { createAsset } from "@/lib/create-asset";
import { isWeb } from "@/lib/web";
import { PageHelp } from "./ui/page-help";

const HostPulse = lazy(() =>
  import("./host-monitor").then((module) => ({ default: module.HostPulse })),
);

export function Overview() {
  const model = useRenewalModel();
  const costs = model.snapshot;
  const usdToCny = useSettings((s) => s.usdToCny);
  const counts = useAttention();
  const otherCount = useAppStore(
    (s) => s.mailboxes.length + s.secrets.length + s.phoneNumbers.length,
  );
  const setView = useAppStore((s) => s.setView);
  const { servers, domains } = costs;
  const serverStats = useMemo(() => {
    let healthy = 0,
      pending = 0,
      nodes = 0;
    for (const server of servers) {
      const status = operationalStatus(server);
      if (status === "online") healthy++;
      if (status === "pending" || status === "paused") pending++;
      nodes += server.nodes?.length ?? 0;
    }
    return { healthy, pending, nodes };
  }, [servers]);
  const spend = useMemo(() => {
    const summary = model.summary();
    const combined = combinedInCny(summary, usdToCny);
    const parts = (["CNY", "USD"] as const)
      .filter((currency) => summary.byCurrency[currency].count > 0)
      .map((currency) => formatMoney(summary.byCurrency[currency].monthly, currency));
    return {
      value:
        combined && parts.length > 1 ? formatMoney(combined.monthly, "CNY") : parts.join(" + "),
      due: model.due().length,
    };
  }, [model, usdToCny]);
  const stats: {
    label: string;
    value: number | string;
    detail: string;
    icon: LucideIcon;
    view: ViewId;
  }[] = [
    {
      label: "服务器",
      value: servers.length,
      detail: serverStats.pending
        ? t("正常 {0} · 未采集/暂停 {1}", serverStats.healthy, serverStats.pending)
        : t("{0} 台状态正常", serverStats.healthy),
      icon: Server,
      view: "servers",
    },
    {
      label: "域名",
      value: domains.length,
      detail: t("{0} 项需要留意", counts.domains),
      icon: Globe,
      view: "domains",
    },
    {
      label: "自建节点",
      value: serverStats.nodes,
      detail: serverStats.nodes ? t("查看节点配置") : t("尚未添加节点"),
      icon: Radio,
      view: "nodes",
    },
    {
      label: "每月支出",
      value: spend.value || t("未填写费用"),
      detail: t("30 天内 {0} 项到期", spend.due),
      icon: CalendarClock,
      view: "renewals",
    },
  ];
  const attention = (
    [
      ["servers", "服务器", counts.servers, KIND_ICON.server],
      ["services", "服务资产", counts.services, KIND_ICON.service],
      ["phones", "号码台账", counts.phones, KIND_ICON.phone],
      ["domains", "域名", counts.domains, KIND_ICON.domain],
      ["mail", "邮箱", counts.mail, KIND_ICON.mail],
      ["ai", "AI 订阅", counts.ai, KIND_ICON.ai],
      ["vault", "密钥库", counts.vault, KIND_ICON.secret],
      ["certs", "安全证书", counts.certs, KIND_ICON.cert],
    ] as const
  ).filter(([, , count]) => count > 0);
  const assetTotal =
    servers.length +
    domains.length +
    (costs.services?.length ?? 0) +
    costs.aiAssets.length +
    costs.certs.length +
    otherCount;
  const statStrip = (
    <section className="stat-strip" aria-label={t("资产摘要")}>
      {stats.map(({ label, value, detail, icon: Icon, view }) => (
        <button
          type="button"
          key={view}
          className="hero-stat"
          {...pageIntent(view)}
          onClick={() => setView(view)}
        >
          <span className="hero-stat-label">
            <Icon aria-hidden="true" />
            {t(label)}
          </span>
          <strong className="hero-stat-value">{value}</strong>
          <span className="hero-stat-detail">{detail}</span>
        </button>
      ))}
    </section>
  );
  const attentionSection = attention.length ? (
    <PageSection
      title={
        <>
          <ListChecks aria-hidden="true" />
          {t("待处理事项")}
        </>
      }
      aria-label={t("待处理事项")}
      className="overview-attention"
      action={
        <button
          type="button"
          className="section-link overview-assist"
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
          {t("让 AI 逐项分析")}
        </button>
      }
    >
      <div className="overview-breakdown">
        <AttentionButton>
          <span className="overview-dial" aria-hidden="true">
            <svg viewBox="0 0 100 100" fill="none">
              <circle cx="50" cy="50" r="45" stroke="var(--color-surface-subtle)" strokeWidth="7" />
              <circle
                cx="50"
                cy="50"
                r="45"
                stroke="var(--attention-tone)"
                strokeWidth="7"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={`${(100 * counts.total) / assetTotal} 100`}
                transform="rotate(-90 50 50)"
              />
            </svg>
            <strong data-long={counts.total > 999}>{counts.total}</strong>
            <span>{t("待处理")}</span>
          </span>
          <span>
            {t("查看全部")}
            <ArrowRight aria-hidden="true" />
          </span>
        </AttentionButton>
        <div className="overview-categories">
          {attention.map(([view, label, count, Icon]) => (
            <button
              type="button"
              key={view}
              className="attention-row"
              {...pageIntent(view)}
              onClick={() => {
                if (view === "phones") useAppStore.getState().openPhones({ attention: true });
                else {
                  setView(view);
                  useAppStore.getState().setFilter("attention");
                }
              }}
            >
              <Icon aria-hidden="true" />
              <span>
                {t(label)}
                <span className="sr-only"> · {t("{0} 项需要留意", count)}</span>
              </span>
              <strong aria-hidden="true">{count}</strong>
            </button>
          ))}
        </div>
      </div>
    </PageSection>
  ) : null;
  const { visible, control } = useDashboardLayout();
  const web = isWeb();
  const headline = assetTotal
    ? counts.total
      ? t("{0} 项资产，{1} 项需要留意", assetTotal, counts.total)
      : t("{0} 项资产", assetTotal)
    : t("从添加第一项资产开始");

  return (
    <div className={web ? "overview-home web-dashboard" : "overview-home overview-layout"}>
      <header className="overview-compact-head">
        <div className="page-heading-summary">
          <h1 className="page-title">{t("资产总览")}</h1>
          <span className="overview-headline">{headline}</span>
          <PageHelp>{t("集中管理资产，快速找到需要处理的事项。")}</PageHelp>
        </div>
        <div className="flex items-center gap-2">
          {control}
          <Button onClick={() => void createAsset()}>
            <Plus />
            {t("添加资产")}
          </Button>
        </div>
      </header>
      {!assetTotal && <QuickStart />}
      {web && visible("host") && (
        <Suspense fallback={null}>
          <HostPulse />
        </Suspense>
      )}
      {web && statStrip}
      <div className="overview-data-grid">
        <div className="grid min-w-0 gap-5">
          {attentionSection ?? (
            <PageSection
              className="overview-attention"
              title={
                <>
                  <ListChecks aria-hidden="true" />
                  {t("待处理事项")}
                </>
              }
              aria-label={t("待处理事项")}
            >
              <p className="overview-quiet-state">
                <CircleCheck aria-hidden="true" />
                {t("暂无待处理事项")}
              </p>
            </PageSection>
          )}
          {visible("operations") && <OperationsCenter />}
        </div>
        {(visible("upcoming") || visible("forecast")) && (
          <div className="grid min-w-0 gap-5">
            {visible("upcoming") && <UpcomingRenewals showEmpty />}
            {visible("forecast") && <ForecastPanel compact />}
          </div>
        )}
      </div>
      {!web && (
        <section className="overview-summary-line" aria-label={t("资产摘要")}>
          {stats.map(({ label, value, view, icon: Icon, detail }) => (
            <button type="button" key={view} {...pageIntent(view)} onClick={() => setView(view)}>
              <span>
                <Icon aria-hidden="true" />
                {t(label)}
              </span>
              <strong>{value}</strong>
              <small>{detail}</small>
            </button>
          ))}
        </section>
      )}
      {assetTotal > 0 && <QuickStart />}
      {visible("activity") && <ActivityJournal />}
    </div>
  );
}
