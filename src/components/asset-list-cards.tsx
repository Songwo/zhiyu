import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Hash, SquareTerminal, X } from "lucide-react";
import { isWeb } from "@/lib/web";
import { isDesktop } from "@/lib/desktop";
import { hasServerMetrics, hasServerObservation } from "@/lib/server-observation.mjs";
import { subscriptionCost } from "@/lib/subscription-cost";
import { useLive } from "@/lib/live";
import { dotClass, KIND_LABEL } from "@/lib/status";
import { useAppStore } from "@/lib/store";
import { useAssetListing, useAssetItems } from "@/lib/use-asset-listing";
import { refKey } from "@/lib/operations";
import { groupByTag, tagIndex, tagsOf } from "@/lib/tags";
import type { AssetKind, Taggable } from "@/lib/types";
import { formatUsd } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { Button } from "./ui/button";
import { PagedItems } from "./ui/paged-items";
import { CountUp } from "./ui/time-ago";
import { GroupHeading } from "./tag-bar";
import { AssetLine } from "./asset-line";
import { useSettings } from "@/lib/settings";
import { ServiceCard } from "./service-card";
import { AiCard, CertCard, DomainCard, MailCard, SecretCard, ServerCard } from "./asset-card";

const lists = {
  servers: ServersView,
  domains: DomainsView,
  services: ServicesView,
  ai: AiView,
  certs: CertsView,
  tags: TagsView,
  terminal: TerminalView,
};

/** 总览、表格及其他独立工作区不需要加载这些卡片。 */
export default function AssetListCards({ view }: { view: keyof typeof lists }) {
  const List = lists[view];
  return <List />;
}

function Empty({ text }: { text: string }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="text-meta text-muted">{text}</p>
    </div>
  );
}

/**
 * One list, two layouts.
 *
 * Flat is a plain grid. Grouped splits into one section per tag — an asset with
 * three tags shows up in all three, because tags are labels rather than
 * folders, and anything untagged collects in a trailing section.
 */
function AssetList<T extends { id: string } & Partial<Taggable>>({
  items,
  empty,
  render,
}: {
  items: T[];
  empty: string;
  render: (item: T) => ReactNode;
}) {
  const grouped = useAppStore((s) => s.groupByTag);
  const groups = useMemo(() => (grouped ? groupByTag(items) : []), [grouped, items]);

  if (items.length === 0) {
    return (
      <div className="mx-4 mt-4">
        <Empty text={empty} />
      </div>
    );
  }

  return (
    <div className="mx-4 mt-4 space-y-6 pb-24">
      {grouped ? (
        <PagedItems label={t("标签分组")} size={10} items={groups}>
          {(visible) =>
            visible.map((group) => (
              <section key={group.tag}>
                <CardBatch
                  label={group.label}
                  items={group.items}
                  render={render}
                  batch={Math.max(6, Math.floor(BATCH_SIZE / visible.length))}
                />
              </section>
            ))
          }
        </PagedItems>
      ) : (
        <CardBatch items={items} render={render} />
      )}
    </div>
  );
}

const BATCH_SIZE = 48;
function CardBatch<T>({
  label,
  batch = BATCH_SIZE,
  items,
  render,
}: {
  label?: string;
  batch?: number;
  items: T[];
  render: (item: T) => ReactNode;
}) {
  const [extra, setExtra] = useState(0);
  const flat = useSettings((s) => s.assetLayout === "list");
  const limit = batch + extra;
  return (
    <>
      <div className={flat ? "asset-batch asset-lines" : "asset-batch asset-card-grid"}>
        {label && <GroupHeading label={label} count={items.length} />}
        {items.slice(0, limit).map(render)}
      </div>
      {items.length > batch && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-meta text-muted">
          <span role="status">
            {t("已显示 {0} / {1} 项", Math.min(limit, items.length), items.length)}
          </span>
          {limit < items.length && (
            <Button variant="outline" onClick={() => setExtra((n) => n + BATCH_SIZE)}>
              {t("加载更多")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function ServersView() {
  const list = useAppStore((s) => s.servers);
  const { items, filterKey, flat, now } = useAssetItems(list);
  return (
    <AssetList
      key={filterKey}
      items={items}
      empty={t("没有匹配的服务器。点击「添加服务器」录入一台。")}
      render={(s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "server", data: s }} now={now} />
        ) : (
          <ServerCard key={s.id} data={s} />
        )
      }
    />
  );
}

function ServicesView() {
  const list = useAppStore((s) => s.services);
  const { items, filterKey, flat, now } = useAssetItems(list);
  return (
    <AssetList
      key={filterKey}
      items={items}
      empty={t("没有匹配的服务。点击「添加服务」记录 Workers、博客或自建服务。")}
      render={(s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "service", data: s }} now={now} />
        ) : (
          <ServiceCard key={s.id} data={s} />
        )
      }
    />
  );
}

function DomainsView() {
  const list = useAppStore((s) => s.domains);
  const { items, filterKey, flat, now } = useAssetItems(list);
  return (
    <AssetList
      key={filterKey}
      items={items}
      empty={t("没有匹配的域名。")}
      render={(s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "domain", data: s }} now={now} />
        ) : (
          <DomainCard key={s.id} data={s} />
        )
      }
    />
  );
}

function AiView() {
  const list = useAppStore((s) => s.aiAssets);
  const cost = subscriptionCost(list);
  const spend = cost.total;
  const missingPrice = cost.missing;
  const { items, filterKey, flat, now } = useAssetItems(list);
  return (
    <div>
      <div className="subscription-spend mx-4 mt-3 flex flex-wrap items-center gap-3 border-b border-line py-3">
        <p className="text-2xs text-muted">{t("本月订阅合计")}</p>
        <p className="text-xl font-semibold tabular-nums">
          {cost.known === 0 && missingPrice > 0 ? (
            t("月费未填写")
          ) : (
            <CountUp value={spend} format={formatUsd} />
          )}
        </p>
        {missingPrice > 0 && (
          <p className="mt-1 text-2xs text-muted">{t("另有 {0} 个订阅未提供月费", missingPrice)}</p>
        )}
      </div>
      <AssetList
        key={filterKey}
        items={items}
        empty={t("没有匹配的 AI 订阅。")}
        render={(s) =>
          flat ? (
            <AssetLine key={s.id} entry={{ kind: "ai", data: s }} now={now} />
          ) : (
            <AiCard key={s.id} data={s} />
          )
        }
      />
    </div>
  );
}

function CertsView() {
  const list = useAppStore((s) => s.certs);
  const { items, filterKey, flat, now } = useAssetItems(list);
  return (
    <AssetList
      key={filterKey}
      items={items}
      empty={t("没有匹配的证书。")}
      render={(s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "cert", data: s }} now={now} />
        ) : (
          <CertCard key={s.id} data={s} />
        )
      }
    />
  );
}

/**
 * The cross-kind lens on tags.
 *
 * Every other view is one collection; this one is one *label* across all six,
 * which is the whole reason tags are shared rather than per-kind. With nothing
 * selected it lists the tags themselves with a per-kind breakdown; pick one and
 * it turns into that tag's assets, sectioned by kind.
 */
function TagsView() {
  const { snapshot, rows, query, filterKey, today } = useAssetListing();
  const flat = useSettings((s) => s.assetLayout === "list");
  const now = useMemo(() => new Date(today + "T12:00:00"), [today]);
  const selected = useAppStore((s) => s.tagFilter);
  const filter = useAppStore((s) => s.filter);
  const toggleTag = useAppStore((s) => s.toggleTag);
  const clearTags = useAppStore((s) => s.clearTags);
  const scope = useMemo(() => {
    const keys = new Set(rows.map(refKey));
    const keep = <T extends { id: string }>(kind: AssetKind, items: T[]) =>
      items.filter(({ id }) => keys.has(refKey({ kind, id })));
    return {
      servers: keep("server", snapshot.servers),
      domains: keep("domain", snapshot.domains),
      mailboxes: keep("mail", snapshot.mailboxes),
      aiAssets: keep("ai", snapshot.aiAssets),
      secrets: keep("secret", snapshot.secrets),
      certs: keep("cert", snapshot.certs),
      services: keep("service", snapshot.services),
    };
  }, [snapshot, rows]);

  // Derived in a memo, not in a selector: a selector runs on every store read
  // and a fresh array never compares equal.
  const index = useMemo(() => (selected.length ? [] : tagIndex(scope)), [scope, selected.length]);
  const [origin, setOrigin] = useState<string | null>(null);
  const source = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (selected.length || origin === null) return;
    const button = source.current;
    if (button) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "center", behavior: "instant" });
    }
    setOrigin(null);
  }, [origin, selected.length]);

  if (!selected.length && index.length === 0) {
    return (
      <div className="mx-4 mt-4">
        <Empty
          text={
            query.trim()
              ? t("没有匹配的标签。")
              : filter === "attention"
                ? t("没有哪个分组里有待处理的资产。")
                : t("还没有任何标签。在资产的「标签」字段里填几个，就能跨类别分组了。")
          }
        />
      </div>
    );
  }

  if (selected.length === 0) {
    return (
      <div className="mx-4 mt-4 pb-24">
        <PagedItems
          key={filterKey}
          label={t("标签分组")}
          items={index}
          size={BATCH_SIZE}
          initialIndex={origin === null ? 0 : index.findIndex((entry) => entry.tag === origin)}
        >
          {(visible) => (
            <div className="asset-card-grid tag-index" data-layout={flat ? "list" : "cards"}>
              {visible.map((entry) => (
                <button
                  key={entry.tag}
                  type="button"
                  className="card-tap tag-index-row"
                  ref={origin === entry.tag ? source : undefined}
                  onClick={() => {
                    setOrigin(entry.tag);
                    toggleTag(entry.tag);
                  }}
                >
                  <Hash className="tag-index-icon" aria-hidden="true" />
                  <div className="tag-index-label">
                    <h3>{entry.tag}</h3>
                    <div className="tag-index-kinds">
                      {entry.byKind.map(({ kind, count }) => (
                        <span key={kind}>
                          {t(KIND_LABEL[kind])} {count}
                        </span>
                      ))}
                    </div>
                  </div>
                  <strong className="tag-index-count">{entry.total}</strong>
                  <ChevronRight className="tag-index-chevron" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </PagedItems>
      </div>
    );
  }

  // 先按类别确定每组首屏条数，展开时再创建对应的卡片。
  const types = Object.values(scope).filter((items) => items.length > 0).length;
  const section = <T,>(kind: AssetKind, items: T[], render: (item: T) => ReactNode) =>
    items.length > 0 ? (
      <section key={kind}>
        <CardBatch
          label={t(KIND_LABEL[kind])}
          batch={Math.floor(BATCH_SIZE / types)}
          items={items}
          render={render}
        />
      </section>
    ) : null;

  return (
    <div key={filterKey} className="mx-4 mt-4 space-y-6 pb-24">
      {/* Which group you are inside, and the way back out. The shared tag
          strip cannot do this job here: it counts one collection, and this
          view spans all six. */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-2xs text-subtle">{t("当前分组")}</span>
        {selected.map((tag) => (
          <button
            key={tag}
            type="button"
            className="tag-chip tag-chip-on"
            title={t("从筛选中移除")}
            onClick={() => toggleTag(tag)}
          >
            {tag}
            <X className="size-3" />
          </button>
        ))}
        <button type="button" className="tag-chip tag-chip-clear" onClick={clearTags}>
          {t("返回全部分组")}
        </button>
      </div>

      {types === 0 && (
        <Empty
          text={
            query.trim() ? t("没有匹配的资产，请调整筛选条件。") : t("没有同时带上这些标签的资产。")
          }
        />
      )}
      {section("server", scope.servers, (s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "server", data: s }} now={now} />
        ) : (
          <ServerCard key={s.id} data={s} />
        ),
      )}
      {section("domain", scope.domains, (s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "domain", data: s }} now={now} />
        ) : (
          <DomainCard key={s.id} data={s} />
        ),
      )}
      {section("mail", scope.mailboxes, (s) => (
        <MailCard key={s.id} data={s} />
      ))}
      {section("ai", scope.aiAssets, (s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "ai", data: s }} now={now} />
        ) : (
          <AiCard key={s.id} data={s} />
        ),
      )}
      {section("secret", scope.secrets, (s) => (
        <SecretCard key={s.id} data={s} />
      ))}
      {section("cert", scope.certs, (s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "cert", data: s }} now={now} />
        ) : (
          <CertCard key={s.id} data={s} />
        ),
      )}
      {section("service", scope.services, (s) =>
        flat ? (
          <AssetLine key={s.id} entry={{ kind: "service", data: s }} now={now} />
        ) : (
          <ServiceCard key={s.id} data={s} />
        ),
      )}
    </div>
  );
}

function TerminalView() {
  const list = useAppStore((s) => s.servers);
  const sessionIds = useAppStore((s) => s.sshSessionIds);
  const openSsh = useAppStore((s) => s.openSsh);
  const cpuMap = useLive((s) => s.cpu);
  const { items } = useAssetItems(list);

  return (
    <div className="mx-4 mt-4 pb-24">
      <button
        type="button"
        className="btn btn-sm mb-4"
        onClick={() => openSsh("__terminal_preview__")}
      >
        <SquareTerminal className="size-4" />
        {t("终端外观预览")}
      </button>
      <p className="mb-3 px-1 text-meta text-muted">
        {isWeb()
          ? t(
              "选择一台主机，由网页版所在的服务器发起真实 SSH 会话。凭据在浏览器里解密后随连接发送，服务器不保存。",
            )
          : isDesktop()
            ? t("选择一台主机，打开真实 SSH 会话。需要先在密钥库中保存该主机的凭据。")
            : t("选择一台主机建立 SSH 连接。监控离线时也可尝试连接，连接结果会在终端中显示。")}
      </p>
      {items.length === 0 ? (
        <Empty text={t("没有匹配的主机。")} />
      ) : (
        <div className="terminal-hosts">
          {items.map((s) => {
            const cpu = cpuMap[s.id] ?? s.cpu;
            return (
              <button
                key={s.id}
                type="button"
                data-terminal-server={s.id}
                onClick={() =>
                  s.sshConfigured === false
                    ? useAppStore.getState().openComposer("server", s.id)
                    : openSsh(s.id)
                }
                className="terminal-host-row"
              >
                <span
                  className={hasServerObservation(s) ? dotClass(s.status) : "status-dot bg-subtle"}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold tracking-tight">{s.name}</p>
                  <p className="truncate font-mono text-2xs text-muted">
                    {s.username}@{s.host}:{s.port}
                  </p>
                </div>
                {tagsOf(s)
                  .slice(0, 2)
                  .map((t) => (
                    <span key={t} className="chip chip-mute">
                      {t}
                    </span>
                  ))}
                <span className="text-2xs tabular-nums text-subtle">
                  {sessionIds.includes(s.id)
                    ? t("返回会话")
                    : s.sshConfigured === false
                      ? t("配置 SSH")
                      : s.collect === false
                        ? t("不采集")
                        : hasServerMetrics(s)
                          ? `CPU ${cpu}%`
                          : t("未采集")}
                </span>
                <SquareTerminal className="size-4 text-muted" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
