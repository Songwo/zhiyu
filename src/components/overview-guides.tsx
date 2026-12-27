import { DateTile } from "./ui/date-tile";
import { PagedItems } from "./ui/paged-items";
import { useRenewalModel } from "@/lib/renewal-context";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  CalendarDays,
  Check,
  FileInput,
  Globe,
  LayoutGrid,
  Server,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { agendaCosts } from "@/lib/due-agenda";
import { formatBilling, formatMoney } from "@/lib/billing";
import { createAsset } from "@/lib/create-asset";
import { useAssetImport } from "@/lib/asset-files";
import { useDocuments } from "@/lib/documents";
import { t } from "@/lib/i18n";
import { quickStartSteps, type QuickStartStepId } from "@/lib/quick-start";
import { useSettings } from "@/lib/settings";
import { KIND_LABEL } from "@/lib/status";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PageSection } from "./ui/page";
import { Button } from "./ui/button";
import { LogoMark } from "./logo";
import { AssetChangePrompt } from "./asset-data-actions";
import { MarkRenewedButton } from "./mark-renewed";
import { countdown, REPEAT_LABEL } from "@/lib/reminder-labels";

const firstTypes = [
  { target: "server", icon: Server, label: "服务器" },
  { target: "domain", icon: Globe, label: "域名" },
  { target: "ai", icon: Bot, label: "AI 订阅" },
  { target: undefined, icon: LayoutGrid, label: "更多类型" },
] as const;

/** 首次使用直接进入对应的录入表单。导入仍需预览并确认。 */
function FirstAsset() {
  const importer = useAssetImport();
  return (
    <div className="first-asset">
      <div className="first-asset-copy">
        <h3>{t("添加第一项资产")}</h3>
        <p>{t("选一种类型开始记录，填好到期日后就能在续费日历里看到它。")}</p>
        <div className="first-asset-choices">
          {firstTypes.map(({ target, icon: Icon, label }) => (
            <Button
              key={label}
              variant="outline"
              data-type={target ?? "other"}
              onClick={() => void createAsset(target)}
            >
              <Icon aria-hidden="true" />
              {t(label)}
            </Button>
          ))}
        </div>
        <button type="button" className="first-asset-import" onClick={importer.choose}>
          <FileInput aria-hidden="true" />
          {t("从 JSON 快照导入")}
        </button>
      </div>
      <div className="first-asset-map" aria-hidden="true">
        <svg viewBox="0 0 300 168" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M42 34H86Q102 34 102 50V68Q102 84 118 84H190Q206 84 206 68V50Q206 34 222 34H258" />
          <path d="M42 134H86Q102 134 102 118V100Q102 84 118 84H190Q206 84 206 100V118Q206 134 222 134H258" />
          <circle cx="102" cy="64" r="3" fill="currentColor" />
          <circle cx="206" cy="105" r="3" fill="currentColor" />
        </svg>
        <span className="first-asset-mark">
          <LogoMark className="size-11" />
        </span>
        {firstTypes.map(({ icon: Icon, label, target }) => (
          <span key={label} data-node={target ?? "other"}>
            <Icon />
          </span>
        ))}
      </div>
      {importer.pending && <AssetChangePrompt pending={importer.pending} close={importer.close} />}
    </div>
  );
}

/** 首页「快速开始」：五步清单，按已有资料自动打勾；全部完成或收起后不再显示。 */
export function QuickStart() {
  // 收起状态存在本机，服务端不知道；资料载入后再渲染，避免首帧与服务端不一致。
  const hydrated = useAppStore((s) => s.hydrated);
  const hidden = useSettings((s) => s.quickStartHidden);
  const setHidden = useSettings((s) => s.setQuickStartHidden);
  const data = useAppStore(
    useShallow((s) => ({
      servers: s.servers,
      domains: s.domains,
      services: s.services,
      phoneNumbers: s.phoneNumbers,
      aiAssets: s.aiAssets,
      certs: s.certs,
      mailboxes: s.mailboxes,
      secrets: s.secrets,
      links: s.links,
    })),
  );
  const documentCount = useDocuments((s) => (s.loaded ? s.list.length : null));
  useEffect(() => {
    if (!hidden)
      void useDocuments
        .getState()
        .load()
        .catch(() => {});
  }, [hidden]);
  const steps = useMemo(() => quickStartSteps({ ...data, documentCount }), [data, documentCount]);
  const done = steps.filter((step) => step.done).length;
  const next = steps.findIndex((step) => !step.done);
  if (!hydrated || hidden || done === steps.length) return null;

  const run = (id: QuickStartStepId) => {
    const state = useAppStore.getState();
    if (id === "asset") void createAsset();
    // 费用一步直接给出订阅模板：选一个就带好金额、周期和下次续费日。
    else if (id === "billing") state.setCreatePickerOpen(true);
    else if (id === "document") state.setView("docs");
    else if (id === "link") state.setView("relations");
    else state.setView("tags");
  };

  return (
    <PageSection
      title={t("快速开始")}
      description={t("已完成 {0} / {1} 步", done, steps.length)}
      className="overview-start"
      aria-label={t("快速开始")}
      action={
        <button type="button" className="section-link" onClick={() => setHidden(true)}>
          {t("不再显示")}
        </button>
      }
    >
      <div className="quick-start" data-first={next === 0}>
        {next === 0 && <FirstAsset />}
        <div
          className="quick-start-progress"
          role="progressbar"
          aria-label={t("快速开始进度")}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
        >
          <span style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
        <ol className="quick-start-steps" start={next === 0 ? 2 : 1}>
          {steps.map((step, index) =>
            next === 0 && index === 0 ? null : (
              <li key={step.id}>
                <button
                  type="button"
                  className="quick-start-step"
                  data-done={step.done}
                  aria-current={index === next ? "step" : undefined}
                  onClick={() => run(step.id)}
                >
                  <span className="quick-start-check" aria-hidden="true">
                    {step.done ? <Check /> : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="quick-start-title">
                      {t(step.title)}
                      {step.done && <span className="sr-only">{t("（已完成）")}</span>}
                    </span>
                    <span className="quick-start-detail">{t(step.detail)}</span>
                  </span>
                  {!step.done && <ArrowUpRight className="quick-start-arrow" aria-hidden="true" />}
                </button>
              </li>
            ),
          )}
        </ol>
      </div>
    </PageSection>
  );
}

export function UpcomingRenewals({ showEmpty = false }: { showEmpty?: boolean }) {
  // 「今天」取浏览器时钟，与服务端可能不是同一天；资料载入后再渲染。
  const hydrated = useAppStore((s) => s.hydrated);
  const model = useRenewalModel();
  const reminders = useAppStore((s) => s.reminders);
  const agenda = useMemo(() => model.agenda(reminders), [model, reminders]);
  const [scope, setScope] = useState(0);
  const total = agenda.length;
  const groups = [
    { label: t("全部"), items: agenda },
    { label: t("已逾期"), items: agenda.filter((x) => x.days < 0) },
    { label: t("7 天内"), items: agenda.filter((x) => x.days >= 0 && x.days <= 7) },
  ];
  const filtered = groups[scope].items;
  const costs = agendaCosts(filtered);
  const amounts = (["CNY", "USD"] as const)
    .filter((currency) => costs[currency] > 0)
    .map((currency) => formatMoney(costs[currency], currency));
  if (!hydrated || (!total && !showEmpty)) return null;
  const state = useAppStore.getState();
  return (
    <PageSection
      className="overview-upcoming"
      title={
        <>
          <CalendarClock aria-hidden="true" />
          {t("近期续费")}
        </>
      }
      description={total > 0 ? t("近 30 天过期的资产、逾期提醒和未来 14 天的待办") : undefined}
      aria-label={t("近期续费")}
      action={
        <button type="button" className="section-link" onClick={() => state.setView("renewals")}>
          <CalendarDays aria-hidden="true" />
          {t("续费日历")}
        </button>
      }
    >
      {total === 0 ? (
        <p className="overview-quiet-state">
          <CalendarDays aria-hidden="true" />
          {t("未来 14 天没有待办续费或提醒")}
        </p>
      ) : (
        <div className="upcoming-list">
          <div className="agenda-filter" role="group" aria-label={t("待办时间范围")}>
            {groups.map(({ label, items }, index) => (
              <button
                key={label}
                type="button"
                aria-pressed={scope === index}
                onClick={() => {
                  setScope(index);
                }}
              >
                {label} <span>{items.length}</span>
              </button>
            ))}
          </div>
          {amounts.length > 0 && (
            <div className="agenda-costs" role="status">
              <span>
                {t("预计续费 · 已标价 {0} 项", costs.priced)}
                {costs.projected > 0 && t("，含推算 {0} 项", costs.projected)}
              </span>
              <strong>{amounts.join(" + ")}</strong>
            </div>
          )}
          {!filtered.length && (
            <p className="overview-quiet-state">{t("这个时间范围内没有待办。")}</p>
          )}
          <PagedItems
            key={scope}
            items={filtered}
            size={15}
            label={t("近期续费")}
            preview={{ count: 5, label: t("查看全部 {0} 项待办", filtered.length) }}
          >
            {(visible) =>
              visible.map((item) => {
                if ("r" in item) {
                  const { r, days } = item;
                  return (
                    <div key={"memo:" + r.id} className="renewal-row">
                      <button
                        type="button"
                        className="upcoming-row"
                        data-kind="reminder"
                        onClick={() => state.setView("renewals")}
                      >
                        <DateTile date={r.dueAt} />
                        <span className="min-w-0 flex-1">
                          <span className="upcoming-name">{r.title}</span>
                          <span className="upcoming-meta">
                            <i aria-hidden="true" />
                            {t("提醒")} · {t(REPEAT_LABEL[r.repeat])}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "due-pill",
                            days <= 3 ? "text-crit" : days <= 7 ? "text-warn" : "text-muted",
                          )}
                        >
                          {countdown(days)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="renewed-action"
                        aria-label={t("完成 {0}", r.title)}
                        onClick={() => state.completeReminder(r.id)}
                      >
                        <Check aria-hidden="true" />
                        <span>{t("完成")}</span>
                      </button>
                    </div>
                  );
                }
                const { entry } = item;
                return (
                  <div key={entry.key} className="renewal-row">
                    <button
                      type="button"
                      className="upcoming-row"
                      data-kind={entry.kind}
                      onClick={(event) => {
                        if (entry.kind === "phone") {
                          state.openPhones({ id: entry.id });
                          return;
                        }
                        const rect = event.currentTarget.getBoundingClientRect();
                        state.setExpanded({
                          kind: entry.kind,
                          id: entry.id,
                          origin: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
                        });
                      }}
                    >
                      <DateTile date={entry.date} />
                      <span className="min-w-0 flex-1">
                        <span className="upcoming-name">{entry.name}</span>
                        <span className="upcoming-meta">
                          <i aria-hidden="true" />
                          {t(entry.kind === "phone" ? "号码" : KIND_LABEL[entry.kind])}
                          {entry.billing ? ` · ${formatBilling(entry.billing)}` : ""}
                          {entry.projected ? ` · ${t("按周期推算")}` : ""}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "due-pill",
                          entry.days <= 3
                            ? "text-crit"
                            : entry.days <= 7
                              ? "text-warn"
                              : "text-muted",
                        )}
                      >
                        {countdown(entry.days)}
                      </span>
                    </button>
                    <MarkRenewedButton entry={entry} projected={entry.projected} />
                  </div>
                );
              })
            }
          </PagedItems>
        </div>
      )}
    </PageSection>
  );
}
