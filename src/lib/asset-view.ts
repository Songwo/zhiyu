import { calendarDay, daysUntilDay } from "../../electron/services/renewals.mjs";
import { hasServerMetrics } from "./server-observation.mjs";
import { operationalStatus, type Infrastructure } from "./ops-health.ts";
import { searchTerms } from "./search-terms.ts";
import type { AssetKind, Billing, ResourceRef, Snapshot, Status, ViewId } from "./types.ts";
import type { IntegrationRef } from "./integrations.ts";
import { refKey, type AssetRef } from "./operations.ts";

export interface AssetRow extends AssetRef {
  name: string;
  detail: string;
  tags: string[];
  status: Status;
  pending?: boolean;
  paused?: boolean;
  expires?: string;
  cpu?: number;
  memory?: number;
  monthlyUsd?: number;
  /** 以下字段只在对应类型的表格里使用，每类资产各取所需。 */
  disk?: number;
  os?: string;
  region?: string;
  billing?: Billing;
  registrar?: string;
  dns?: string;
  autoRenew?: boolean;
  integration?: IntegrationRef;
  provider?: string;
  plan?: string;
  usageText?: string;
  issuer?: string;
  mailKind?: "mailbox" | "alias" | "forward";
  mailUsedPct?: number;
  secretKind?: string;
  lastRotated?: string;
  serviceCategory?: string;
  serviceTypeName?: string;
  serviceTypeId?: string;
  url?: string;
  search: string;
}

export const VIEW_ASSET_KIND: Partial<Record<ViewId, AssetKind>> = {
  servers: "server",
  domains: "domain",
  certs: "cert",
  mail: "mail",
  ai: "ai",
  vault: "secret",
  services: "service",
};
export const GRAPH_KINDS: AssetKind[] = [
  "domain",
  "cert",
  "server",
  "service",
  "mail",
  "ai",
  "secret",
];

function health(asset: Infrastructure) {
  const status = operationalStatus(asset);
  return status === "paused" || status === "pending"
    ? { pending: true, paused: status === "paused" }
    : { status };
}

// 稳定的空数组让单类列表跳过其他类型的采集更新。
const empty: never[] = [];
export const selectResourceSnapshot = (state: Snapshot, only?: AssetKind) => ({
  servers: !only || only === "server" ? state.servers : empty,
  domains: !only || only === "domain" ? state.domains : empty,
  mailboxes: !only || only === "mail" ? state.mailboxes : empty,
  aiAssets: !only || only === "ai" ? state.aiAssets : empty,
  secrets: !only || only === "secret" ? state.secrets : empty,
  certs: !only || only === "cert" ? state.certs : empty,
  services: !only || only === "service" ? (state.services ?? empty) : empty,
  assetTypes: !only || only === "service" ? (state.assetTypes ?? empty) : empty,
  phoneNumbers: !only ? (state.phoneNumbers ?? empty) : empty,
});

export function assetRows(s: Snapshot): AssetRow[] {
  const typeNames = new Map((s.assetTypes ?? []).map((x) => [x.id, x.name]));
  const row = (
    kind: AssetKind,
    item: { id: string; tags: string[]; status: Status },
    name: string,
    detail: string,
    extra: Partial<AssetRow> = {},
    keywords: (string | undefined)[] = [],
  ): AssetRow => ({
    kind,
    id: item.id,
    name,
    detail,
    tags: item.tags ?? [],
    status: item.status,
    search: [name, detail, ...keywords, ...(item.tags ?? [])].join(" ").toLowerCase(),
    ...extra,
    expires: calendarDay(extra.expires) || undefined,
  });
  return [
    ...s.servers.map((x) =>
      row(
        "server",
        x,
        x.name,
        `${x.username}@${x.host}:${x.port}`,
        {
          ...health(x),
          cpu: hasServerMetrics(x) ? x.cpu : undefined,
          memory: hasServerMetrics(x) ? x.memory : undefined,
          disk: hasServerMetrics(x) ? x.disk : undefined,
          os: x.os,
          region: x.region,
          expires: x.expiresAt,
          billing: x.billing,
          integration: x.integration,
        },
        [x.label, x.os, x.region],
      ),
    ),
    ...s.domains.map((x) =>
      row(
        "domain",
        x,
        x.name,
        `${x.registrar} · ${x.dns}`,
        {
          ...health(x),
          expires: x.expiresAt || undefined,
          registrar: x.registrar,
          dns: x.dns,
          autoRenew: x.autoRenew,
          billing: x.billing,
          integration: x.integration,
        },
        x.nameservers,
      ),
    ),
    ...s.certs.map((x) =>
      row(
        "cert",
        x,
        x.cn,
        x.issuer,
        {
          ...health(x),
          expires: x.expiresAt,
          issuer: x.issuer,
        },
        x.sans,
      ),
    ),
    ...s.mailboxes.map((x) =>
      row("mail", x, x.address, x.forwardTo || x.domain, {
        mailKind: x.kind,
        mailUsedPct: x.quotaMb > 0 ? Math.min(100, (x.usedMb / x.quotaMb) * 100) : undefined,
      }),
    ),
    ...s.aiAssets.map((x) =>
      row(
        "ai",
        x,
        x.name,
        `${x.provider} · ${x.plan}`,
        {
          expires: x.oauthAccountId ? (x.subscriptionExpiresAt ?? undefined) : x.renewsAt,
          monthlyUsd: x.monthlyUsdKnown === false ? undefined : x.monthlyUsd,
          provider: x.provider,
          plan: x.plan,
          usageText: x.usageSummary || (x.usagePct > 0 ? `${Math.round(x.usagePct)}%` : undefined),
        },
        [x.accountEmail],
      ),
    ),
    ...s.secrets.map((x) =>
      row("secret", x, x.name, x.kind, { secretKind: x.kind, lastRotated: x.lastRotated }),
    ),
    ...(s.services ?? []).map((x) =>
      row(
        "service",
        x,
        x.name,
        `${x.provider} · ${x.url || x.category}`,
        {
          expires: x.expiresAt,
          billing: x.billing,
          provider: x.provider,
          serviceCategory: x.category,
          serviceTypeName: typeNames.get(x.typeId ?? ""),
          serviceTypeId: x.typeId,
          url: x.url,
          integration: x.integration,
        },
        [x.category, typeNames.get(x.typeId ?? "")],
      ),
    ),
  ];
}

export type AssetExpiry = "all" | "overdue" | "week" | "month" | "missing";

interface AssetFilterOptions {
  expiry?: AssetExpiry;
  now?: Date;
  serviceType?: string;
  services?: Snapshot["services"];
}

export function filterAssetRows(
  rows: AssetRow[],
  view: ViewId,
  query: string,
  attention: boolean,
  tags: string[],
  options: AssetFilterOptions = {},
) {
  return createAssetFilter(rows, view, attention, tags, options)(query);
}

/** 先算类型、状态、标签和到期范围，连续输入时只做文本匹配。 */
export function createAssetFilter(
  rows: AssetRow[],
  view: ViewId,
  attention: boolean,
  tags: string[],
  options: AssetFilterOptions = {},
) {
  const kind = VIEW_ASSET_KIND[view];
  const { expiry = "all", now = new Date(), serviceType } = options;
  const inWindow = (day?: string) => {
    if (expiry === "all") return true;
    if (!day) return expiry === "missing";
    if (expiry === "missing") return false;
    const days = daysUntilDay(day, now);
    if (expiry === "overdue") return days < 0;
    return days >= 0 && days <= (expiry === "week" ? 7 : 30);
  };
  const candidates = rows.filter(
    (row) =>
      (!kind || kind === row.kind) &&
      (!serviceType || serviceType === row.serviceTypeId) &&
      (!attention || (!row.pending && row.status !== "online")) &&
      tags.every((tag) => row.tags.includes(tag)) &&
      inWindow(row.expires),
  );
  // 自定义字段仅供服务页当前筛选使用，不附加到其他页面或关系图共用的行对象上。
  let serviceText: string[] | undefined;
  return (query: string): AssetRow[] => {
    if (!query.trim() || !candidates.length) return candidates;
    const matches = searchTerms(query);
    if (view === "services" && options.services && !serviceText) {
      const fields = new Map(options.services.map((item) => [item.id, item.fields]));
      serviceText = candidates.map((row) => {
        const values = fields.get(row.id);
        return values
          ? row.search + " " + Object.values(values).join(" ").toLowerCase()
          : row.search;
      });
    }
    return candidates.filter((row, i) => matches(serviceText?.[i] ?? row.search));
  };
}

// 仅把已保存的关联绘制为边；不依据名称猜测关系，也不暴露凭据。
export function assetGraph(rows: AssetRow[], links: Snapshot["links"], vertical = false) {
  // 图引擎会把节点 ID 放入选择器，编码后可容纳资产 ID 中的引号等字符。
  const nodeId = (ref: ResourceRef) => encodeURIComponent(refKey(ref));
  const ids = new Set(rows.map(refKey));
  const columns = GRAPH_KINDS.filter((kind) => rows.some((row) => row.kind === kind));
  const slots = new Map<AssetKind, number>();
  return {
    nodes: rows.map((row) => {
      const slot = slots.get(row.kind) ?? 0;
      slots.set(row.kind, slot + 1);
      return {
        id: nodeId(row),
        type: "asset" as const,
        position: vertical
          ? { x: slot * 260, y: columns.indexOf(row.kind) * 144 }
          : { x: columns.indexOf(row.kind) * 280, y: slot * 132 },
        data: { asset: row, vertical },
      };
    }),
    edges: (links ?? [])
      .filter((link) => ids.has(refKey(link.from)) && ids.has(refKey(link.to)))
      .map((link) => ({
        id: JSON.stringify([refKey(link.from), refKey(link.to)].sort()),
        source: nodeId(link.from),
        target: nodeId(link.to),
        type: "smoothstep",
      })),
  };
}
