import { AlertTriangle, Search, SquareTerminal } from "lucide-react";
import { isWeb } from "@/lib/web";
import { hasServerObservation } from "@/lib/server-observation.mjs";
import { useAttention } from "@/lib/use-attention";
import { shortcut } from "@/lib/shortcut-labels";
import { KIND_ICON } from "./asset-icons";
import { AttentionPreview } from "./attention-list";
import { useMemo, type ReactNode } from "react";
import { CalendarExport } from "./operations-panel";
import { TimeAgo } from "./ui/time-ago";
import { isDesktop } from "@/lib/desktop";
import { useLive } from "@/lib/live";
import { dotClass, KIND_LABEL } from "@/lib/status";
import { tagIndex } from "@/lib/tags";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { getLocale, t } from "@/lib/i18n";

/**
 * The third column. Everything here is ambient — it never changes with the
 * view, so the centre column stays a single list and this stays the standing
 * picture of the estate.
 */
export function RightRail({ className }: { className?: string }) {
  const activity = useAppStore((s) => s.activity);
  const setCommandOpen = useAppStore((s) => s.setCommandOpen);
  const { total } = useAttention();

  return (
    <aside
      aria-label={t("工作区概览")}
      className={cn("workspace-rail shrink-0 px-4 pb-24 pt-3", className)}
    >
      <div className="sticky top-3 space-y-4">
        <button type="button" className="rail-search" onClick={() => setCommandOpen(true)}>
          <Search className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">{t("搜索资产、跳转、连接")}</span>
          <kbd className="shrink-0 whitespace-nowrap rounded-xs bg-card px-1.5 py-0.5 font-mono text-2xs text-muted">
            {shortcut("K")}
          </kbd>
        </button>

        <Panel
          title={t("需要留意")}
          trailing={
            <span className="flex items-center gap-2">
              {total > 0 && (
                <span className="inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-crit px-1.5 text-2xs font-semibold text-card tabular-nums">
                  {total}
                </span>
              )}
              <CalendarExport />
            </span>
          }
        >
          <AttentionPreview key={getLocale()} />
        </Panel>

        <TagPanel />

        <QuickTerminal />

        <Panel title={t("最近动态")}>
          <ul className="space-y-3 px-4 pb-4">
            {activity.slice(0, 5).map((a) => {
              const Icon = KIND_ICON[a.kind] ?? AlertTriangle;
              return (
                <li key={a.id} className="flex gap-2.5">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-subtle" strokeWidth={1.9} />
                  <div className="min-w-0">
                    <p className="text-meta leading-snug">{a.text}</p>
                    <TimeAgo iso={a.at} className="text-2xs text-subtle" />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        <p className="px-1 text-2xs leading-relaxed text-subtle">
          {t("{0} 全局搜索 · {1} 新建资产 · / 打开命令面板", shortcut("K"), shortcut("N"))}
          <br />
          {isDesktop()
            ? t("资产存放在本机数据文件中，凭据单独加密保存。")
            : isWeb()
              ? t("资料保存在自己的服务器上。SSH、邮箱等操作需要服务器处理凭据。")
              : t("数据保存在此浏览器中，可随时导出为 JSON。")}
        </p>
      </div>
    </aside>
  );
}

function Panel({
  title,
  trailing,
  children,
}: {
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl bg-card shadow-card">
      <header className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h2 className="font-semibold tracking-tight">{title}</h2>
        {trailing ? <span className="flex shrink-0 items-center">{trailing}</span> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * Tags across the whole estate, not just the list you happen to be looking at.
 *
 * This is the answer to "what is in 生产" when the answer spans a host, a
 * domain and a certificate — clicking one opens the cross-kind view.
 */
function TagPanel() {
  const servers = useAppStore((s) => s.servers);
  const domains = useAppStore((s) => s.domains);
  const mailboxes = useAppStore((s) => s.mailboxes);
  const aiAssets = useAppStore((s) => s.aiAssets);
  const secrets = useAppStore((s) => s.secrets);
  const certs = useAppStore((s) => s.certs);
  const services = useAppStore((s) => s.services);
  const focusTag = useAppStore((s) => s.focusTag);
  const setView = useAppStore((s) => s.setView);

  const index = useMemo(
    () => tagIndex({ servers, domains, mailboxes, aiAssets, secrets, certs, services }),
    [servers, domains, mailboxes, aiAssets, secrets, certs, services],
  );
  if (index.length === 0) return null;

  return (
    <Panel title={t("分组")}>
      <div className="flex flex-wrap gap-1.5 px-4 pb-4">
        {index.slice(0, 12).map((entry) => (
          <button
            key={entry.tag}
            type="button"
            className="tag-chip max-w-full"
            title={
              entry.tag +
              " · " +
              entry.byKind.map((b) => `${t(KIND_LABEL[b.kind])} ${b.count}`).join(" · ")
            }
            onClick={() => focusTag(entry.tag)}
          >
            <span className="min-w-0 truncate">{entry.tag}</span>
            <span className="shrink-0 tabular-nums opacity-55">{entry.total}</span>
          </button>
        ))}
        {index.length > 12 && (
          <button type="button" className="tag-chip tag-chip-clear" onClick={() => setView("tags")}>
            {t("还有 {0} 个", index.length - 12)}
          </button>
        )}
      </div>
    </Panel>
  );
}

function QuickTerminal() {
  const servers = useAppStore((s) => s.servers);
  const openSsh = useAppStore((s) => s.openSsh);
  const cpuMap = useLive((s) => s.cpu);
  const online = servers
    .filter((s) => hasServerObservation(s) && s.status !== "offline")
    .slice(0, 3);
  if (online.length === 0) return null;

  return (
    <Panel title={t("快捷终端")}>
      <ul className="pb-2">
        {online.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className="row-tap group flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-line"
              onClick={() => openSsh(s.id)}
            >
              <span className={dotClass(s.status)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-meta">
                  {s.username}@{s.name}
                </span>
              </span>
              <span className="text-2xs tabular-nums text-subtle">{cpuMap[s.id] ?? s.cpu}%</span>
              <SquareTerminal className="size-4 shrink-0 text-subtle" strokeWidth={1.9} />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
