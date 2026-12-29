import "./compact-workspace.css";
import { m } from "motion/react";
import { useMotionPreset } from "@/lib/motion";
import {
  DocumentsWorkspace,
  PhoneWorkspace,
  RenewalsWorkspace,
  HostMonitorView,
  UsageWorkspace,
  AssetListCards,
  AssetWorkspace,
  DomainsCloudflareEntry,
  MailWorkspace,
  VaultWorkspace,
  AgentView,
  GlobalNodesHub,
  ManagedCardsWorkspace,
  PagePlaceholder,
} from "./workspace-pages";
import { Suspense, useId, useState, type ReactNode } from "react";
import { SlidersHorizontal, X, LayoutGrid, Table2, Network, Plus, List } from "lucide-react";
import { IntegrationsEntry } from "./integrations/entry";
import { AssetTypeManagerButton } from "./asset-type-manager";
import { Overview } from "./overview";
import { NAV_ALL as NAV } from "./web-nav";
import { AssetOrganizer } from "./asset-organizer";
import { SavedFilterMenu, SavedFilterStrip } from "./saved-filter-menu";
import { supportsSavedFilters } from "@/lib/saved-filters";
import { useSettings } from "@/lib/settings";
import { ListOrder } from "./list-order";
import { TagFilter } from "./tag-bar";
import { RefreshAllButton } from "./refresh-button";
import { Button } from "./ui/button";
import { Select } from "./ui/input";
import { WorkspaceControls, WorkspaceHeader, WorkspaceSearch } from "./ui/workspace-layout";
import { type ProbeKind } from "@/lib/probes";
import { useAttention } from "@/lib/use-attention";
import { emptyAssetFilters, useAppStore } from "@/lib/store";
import {
  AssetListingContext,
  useAssetListing,
  useListingData,
  useMatchedCount,
} from "@/lib/use-asset-listing";
import { VIEW_ASSET_KIND, type AssetExpiry } from "@/lib/asset-view";
import { tagIndex } from "@/lib/tags";
import type { ViewId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { CREATE_LABELS } from "@/lib/create-asset";

function ListingProvider({ graph, children }: { graph: boolean; children: ReactNode }) {
  const listing = useListingData(graph);
  return <AssetListingContext.Provider value={listing}>{children}</AssetListingContext.Provider>;
}

export function AssetListingScope({
  view,
  graph,
  children,
}: {
  view: ViewId;
  graph: boolean;
  children: ReactNode;
}) {
  if (
    view === "mail" ||
    (!VIEW_ASSET_KIND[view] && !["tags", "relations", "terminal"].includes(view))
  )
    return children;
  return (
    <ListingProvider
      key={view}
      graph={view === "relations" || (graph && view !== "terminal" && view !== "vault")}
    >
      {children}
    </ListingProvider>
  );
}

export function MainView() {
  const view = useAppStore((s) => s.view);
  const animation = useMotionPreset("view");
  // Re-keying replays the entrance, so switching views reads as a change of
  // place rather than a silent content swap.
  return (
    <m.div
      key={view}
      {...animation}
      className={cn(view === "docs" && "documents-view", view === "agent" && "agent-view-frame")}
    >
      {/* 总览已静态加载，与外壳同步水合，避免语言切换早于总览水合。 */}
      {view === "overview" ? (
        <Overview />
      ) : (
        <Suspense fallback={<PagePlaceholder />}>
          {view === "services" && <IntegrationsEntry />}
          {view === "services" && <ServiceTypeBar />}
          {view === "domains" && (
            <Suspense fallback={null}>
              <DomainsCloudflareEntry />
            </Suspense>
          )}
          <ViewBody />
        </Suspense>
      )}
    </m.div>
  );
}

function ViewBody() {
  const view = useAppStore((s) => s.view);
  const layout = useSettings((s) => s.assetLayout);
  const hydrated = useAppStore((s) => s.hydrated);
  if (view === "mail") return <MailWorkspace />;
  if (
    hydrated &&
    ["servers", "services", "domains", "ai", "certs", "tags"].includes(view) &&
    (layout === "table" || layout === "graph")
  )
    return <AssetWorkspace />;
  switch (view) {
    case "cards":
      return <ManagedCardsWorkspace key="payment" kind="payment" />;
    case "esims":
      return <ManagedCardsWorkspace key="esim" kind="esim" />;
    case "relations":
      return <AssetWorkspace />;
    case "docs":
      return <DocumentsWorkspace />;
    case "usage":
      return <UsageWorkspace />;
    case "phones":
      return <PhoneWorkspace />;
    case "renewals":
      return <RenewalsWorkspace />;
    case "nodes":
      return <NodesView />;
    case "vault":
      return <VaultWorkspace />;
    case "agent":
      return <AgentView />;
    case "servers":
    case "services":
    case "domains":
    case "ai":
    case "certs":
    case "tags":
    case "terminal":
      return <AssetListCards view={view} />;
    case "host":
      return <HostMonitorView />;
  }
}

function NodesView() {
  return (
    <div className="mx-4 mt-1 space-y-5 pb-24">
      <GlobalNodesHub />
    </div>
  );
}

/** 每个页面标题下的一句说明。 */
const PAGE_DESC: Partial<Record<ViewId, string>> = {
  overview: "集中管理资产，快速找到需要处理的事项。",
  renewals: "按到期时间查看续费，按月、按年折算支出。",
  agent: "接上你自己的模型，直接询问自己的资产。",
  servers: "主机状态、指标采样与 SSH 终端。",
  nodes: "自建节点的状态、流量与订阅来源。",
  domains: "域名注册信息、DNS 与到期时间。",
  certs: "TLS 证书检查与到期提醒。",
  services: "在线服务与云资源的台账。",
  ai: "AI 订阅的额度、用量与月度开支。",
  usage: "按来源、日期与模型查看用量。机场总用量、本机客户端流量和 AI Token 分别统计。",
  mail: "邮箱文件夹、阅读与新邮件提醒。",
  vault: "加密保存的账号、密码与密钥。",
  tags: "按标签跨类别整理资产。",
  relations: "资产与文档之间的真实关联。",
  terminal: "已打开的 SSH 会话。",
  host: "网页版所在主机的 CPU、内存、磁盘、网络与进程，每 5 秒刷新。",
};

const LIST_VIEWS: ViewId[] = [
  "servers",
  "services",
  "domains",
  "ai",
  "certs",
  "tags",
  "vault",
  "mail",
];

export function TopTabs() {
  const view = useAppStore((s) => s.view);
  const item = NAV.find((entry) => entry.id === view);
  const openComposer = useAppStore((s) => s.openComposer);
  // 这些工作区在内部统一呈现标题、摘要和主要操作。
  if (["docs", "overview", "renewals", "cards", "esims", "relations", "phones"].includes(view))
    return null;
  const desc = PAGE_DESC[view];
  const hasList = LIST_VIEWS.includes(view);
  const kind = item?.kind;
  return (
    <>
      <WorkspaceHeader
        className="page-view-heading"
        title={t(item?.label ?? "资产总览")}
        meta={hasList && <PageMeta view={view} />}
        help={desc && t(desc)}
        actions={
          kind && (
            <Button onClick={() => openComposer(kind)}>
              <Plus />
              {t(CREATE_LABELS[kind])}
            </Button>
          )
        }
      />
      {hasList && <ListHeader key={view} view={view} />}
    </>
  );
}

/** 标题旁保留总数与风险数量，页面说明通过帮助按钮展开。 */
function PageMeta({ view }: { view: ViewId }) {
  const total = useAppStore((s) => {
    switch (view) {
      case "servers":
        return s.servers.length;
      case "services":
        return s.services.length;
      case "domains":
        return s.domains.length;
      case "certs":
        return s.certs.length;
      case "ai":
        return s.aiAssets.length;
      case "vault":
        return s.secrets.length;
      case "mail":
        return s.mailboxes.length;
      case "tags":
        return tagIndex(s).length;
      default:
        return 0;
    }
  });
  const counts = useAttention();
  const pending = counts[BADGE_KEY[view]];
  const matches = useMatchedCount();
  const showMatches =
    view !== "tags" && view !== "vault" && matches !== undefined && matches !== total;
  const parts = [
    view === "tags"
      ? t("{0} 个标签", total)
      : showMatches
        ? t("匹配 {0} / {1} 项", matches, total)
        : t("共 {0} 项", total),
    ...(pending > 0 && view !== "tags" ? [t("{0} 项需要留意", pending)] : []),
  ];
  return (
    <p className="page-meta" aria-live="polite">
      {parts.map((part, index) => (
        <span key={index} className={index === 1 && pending > 0 ? "page-meta-warn" : undefined}>
          {part}
        </span>
      ))}
    </p>
  );
}

function ListOrderMenu() {
  const listing = useAssetListing();
  return (
    <ListOrder
      className="asset-order"
      label={t("列表排序")}
      server={listing.kind === "server"}
      value={listing.order}
      onChange={listing.setOrder}
    />
  );
}

function ListHeader({ view }: { view: ViewId }) {
  const filter = useAppStore((s) => s.filter);
  const setFilter = useAppStore((s) => s.setFilter);
  const query = useAppStore((s) => s.query);
  const setQuery = useAppStore((s) => s.setQuery);
  const [tools, setTools] = useState(false);
  const toolsId = useId();
  const tags = useAppStore((s) => s.tagFilter);
  const tagCount = tags.length;
  const expiry = useAppStore((s) => s.expiryFilter);
  const serviceType = useAppStore((s) => s.serviceTypeFilter);
  const title = TITLE[view] || { all: "全部", attention: "需处理" };
  const layout = useSettings((s) => s.assetLayout);
  const setLayout = useSettings((s) => s.setAssetLayout);
  const hydrated = useAppStore((s) => s.hydrated);
  const pending = useAttention()[BADGE_KEY[view]];
  const shownLayout = hydrated && !(view === "tags" && layout === "list") ? layout : "cards";
  const collection = view === "mail" || view === "vault";
  const canGroup = !collection && view !== "tags";
  const filtered =
    tagCount > 0 || filter !== "all" || query !== "" || expiry !== "all" || !!serviceType;

  return (
    <div
      className="asset-list-toolbar"
      data-tools={supportsSavedFilters(view) ? (tools ? "open" : "closed") : undefined}
    >
      <WorkspaceControls
        actionsId={toolsId}
        search={
          <>
            <WorkspaceSearch
              label={t("筛选当前列表")}
              placeholder={t("筛选当前列表")}
              hint={collection ? undefined : t("搜索当前列表，空格分词")}
              value={query}
              onChange={setQuery}
            />
            {supportsSavedFilters(view) && (
              <Button
                size="sm"
                variant="outline"
                className="list-tools-toggle"
                aria-expanded={tools}
                aria-controls={toolsId}
                aria-label={t("列表工具")}
                onClick={() => setTools((v) => !v)}
              >
                <SlidersHorizontal aria-hidden="true" />
                <span>{t("工具")}</span>
              </Button>
            )}
          </>
        }
        filters={
          <>
            <div className="segmented" role="group" aria-label={t("筛选")}>
              <button
                type="button"
                onClick={() => setFilter("all")}
                aria-pressed={filter === "all"}
                className="segmented-item"
              >
                {t(title.all)}
              </button>
              <button
                type="button"
                onClick={() => setFilter("attention")}
                aria-pressed={filter === "attention"}
                className="segmented-item"
              >
                <span>{t(title.attention)}</span>
                {pending > 0 && <span className="segmented-count">{pending}</span>}
              </button>
            </div>
            {canGroup && (
              <Select
                aria-label={t("按到期时间筛选")}
                className="min-h-9 w-auto gap-1 px-3 py-1 text-meta"
                value={expiry}
                onValueChange={(value) =>
                  useAppStore.setState({ expiryFilter: value as AssetExpiry })
                }
                options={[
                  { value: "all", label: t("全部日期") },
                  { value: "overdue", label: t("已逾期") },
                  { value: "week", label: t("7 天内") },
                  { value: "month", label: t("30 天内") },
                  { value: "missing", label: t("未填到期日") },
                ]}
              />
            )}
            <TagFilter canGroup={canGroup} />
            {filtered && (
              <Button
                className="workspace-reset"
                variant="ghost"
                size="sm"
                onClick={() => useAppStore.setState(emptyAssetFilters)}
                aria-label={t("重置筛选")}
                title={t("重置筛选")}
              >
                <X aria-hidden="true" />
                <span>{t("重置筛选")}</span>
              </Button>
            )}
          </>
        }
        actions={
          <>
            {supportsSavedFilters(view) && shownLayout === "list" && <ListOrderMenu />}
            {supportsSavedFilters(view) && <SavedFilterMenu view={view} />}
            <RefreshAllButton kind={PROBE_KIND[view]} />
            {!collection && (
              <div className="segmented segmented-icons" role="group" aria-label={t("显示方式")}>
                {(
                  [
                    ...(supportsSavedFilters(view)
                      ? [{ mode: "list", label: "列表视图", Icon: List } as const]
                      : []),
                    { mode: "cards", label: "卡片视图", Icon: LayoutGrid },
                    { mode: "table", label: "表格视图", Icon: Table2 },
                    { mode: "graph", label: "关系图", Icon: Network },
                  ] as const
                ).map(({ mode, label, Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    aria-label={t(label)}
                    title={t(label)}
                    aria-pressed={shownLayout === mode}
                    onClick={() => setLayout(mode)}
                    className="segmented-item"
                  >
                    <Icon aria-hidden="true" />
                    <span className="asset-view-caption" aria-hidden="true">
                      {mode === "list"
                        ? t("列表")
                        : mode === "cards"
                          ? t("卡片")
                          : mode === "table"
                            ? t("表格")
                            : t("图谱")}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {view !== "mail" && <AssetOrganizer />}
          </>
        }
      />
      {supportsSavedFilters(view) && tagCount > 0 && (
        <div className="asset-mobile-tags">
          {tags.map((tag) => (
            <button
              type="button"
              key={tag}
              aria-label={t("移除标签筛选「{0}」", tag)}
              onClick={() => useAppStore.getState().toggleTag(tag)}
            >
              <span>{tag}</span>
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {supportsSavedFilters(view) && <SavedFilterStrip view={view} />}
    </div>
  );
}

/** Which live probe the refresh button in this view should run. */
const PROBE_KIND: Record<ViewId, ProbeKind | null> = {
  cards: null,
  esims: null,
  relations: null,
  renewals: null,
  phones: null,
  docs: null,
  usage: null,
  overview: "server",
  nodes: "server",
  servers: "server",
  services: null,
  domains: "domain",
  mail: null,
  ai: null,
  vault: null,
  certs: "cert",
  tags: null,
  agent: null,
  terminal: "server",
  host: null,
};

const BADGE_KEY: Record<ViewId, keyof ReturnType<typeof useAttention>> = {
  cards: "services",
  esims: "services",
  relations: "total",
  renewals: "total",
  phones: "phones",
  docs: "total",
  usage: "total",
  overview: "total",
  nodes: "total",
  servers: "servers",
  services: "services",
  domains: "domains",
  mail: "mail",
  ai: "ai",
  vault: "vault",
  certs: "certs",
  tags: "total",
  agent: "total",
  terminal: "servers",
  host: "total",
};

const TITLE: Record<string, { all: string; attention: string }> = {
  overview: { all: "为你准备", attention: "需处理" },
  nodes: { all: "全部自建节点", attention: "需处理" },
  services: { all: "全部服务", attention: "需处理" },
  servers: { all: "全部主机", attention: "异常" },
  domains: { all: "全部域名", attention: "需处理" },
  mail: { all: "全部邮箱", attention: "需处理" },
  ai: { all: "全部订阅", attention: "用量告警" },
  vault: { all: "全部密钥", attention: "待轮换" },
  certs: { all: "全部证书", attention: "需处理" },
  tags: { all: "全部分组", attention: "需处理" },
  agent: { all: "问答", attention: "需处理" },
  terminal: { all: "会话", attention: "离线主机" },
};

function ServiceTypeBar() {
  const types = useAppStore((s) => s.assetTypes);
  const activeType = useAppStore((s) => s.serviceTypeFilter);
  return (
    <div className="service-type-bar mx-4 mt-4">
      {types.length > 0 && (
        <div className="service-type-chips" role="group" aria-label={t("按资产类型筛选")}>
          {[{ id: "", name: t("全部类型") }, ...types].map((type) => (
            <button
              key={type.id}
              type="button"
              aria-pressed={activeType === type.id}
              onClick={() => useAppStore.setState({ serviceTypeFilter: type.id })}
            >
              {type.name}
            </button>
          ))}
        </div>
      )}
      <AssetTypeManagerButton />
    </div>
  );
}
