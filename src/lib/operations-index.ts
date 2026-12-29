import { calendarDay, daysUntilDay } from "../../electron/services/renewals.mjs";
import { operationalStatus } from "./ops-health.ts";
import { searchTerms } from "./search-terms.ts";
import type { ActivityItem, Snapshot } from "./types.ts";

type Assets = Pick<Snapshot, "servers" | "domains" | "certs">;
export type OpsKind = "all" | "server" | "domain" | "cert";
export type OpsHealth = "all" | "alerts" | "online" | "unobserved";
export interface OpsFilter {
  kind: OpsKind;
  health: OpsHealth;
  search: string;
  byExpiry: boolean;
  originalOrder?: boolean;
}

export const defaultOpsFilter: OpsFilter = {
  kind: "all",
  health: "all",
  search: "",
  byExpiry: false,
};
const priority = { offline: 0, warning: 1, pending: 2, paused: 3, online: 4 };

/** Index only fields shown in the asset lists. Notes, credentials and probe output are excluded. */
export function operationsIndex({ servers, domains, certs }: Assets, today: string) {
  const now = new Date(today + "T12:00:00");
  return [
    ...servers.map((asset) => ({
      asset,
      kind: "server" as const,
      name: asset.name,
      fields: [asset.host, asset.region, asset.os],
    })),
    ...domains.map((asset) => ({
      asset,
      kind: "domain" as const,
      name: asset.name,
      fields: [asset.registrar, asset.dns],
    })),
    ...certs.map((asset) => ({
      asset,
      kind: "cert" as const,
      name: asset.cn,
      fields: [asset.issuer, ...(asset.sans ?? [])],
    })),
  ].map(({ asset, name, kind, fields }) => {
    const status = operationalStatus(asset);
    const health =
      status === "online"
        ? "online"
        : status === "pending" || status === "paused"
          ? "unobserved"
          : "alerts";
    const date = calendarDay(asset.expiresAt);
    return {
      id: asset.id,
      name,
      kind,
      status,
      health,
      date,
      detail: "registrar" in asset ? asset.registrar : "issuer" in asset ? asset.issuer : undefined,
      probedAt: asset.probedAt,
      failed: Boolean(asset.probeError) && status !== "paused",
      days: date ? daysUntilDay(date, now) : null,
      search: [name, ...fields, ...(asset.tags ?? [])].join(" ").toLowerCase(),
    } as const;
  });
}

/** Only link exact references. Names can change or be reused after deletion. */
export function incidentTarget(index: ReturnType<typeof operationsIndex>, event: ActivityItem) {
  if (!event.incident || !event.incidentAssetId) return;
  return index.find((row) => row.kind === event.kind && row.id === event.incidentAssetId);
}

export function filterOperations(
  index: ReturnType<typeof operationsIndex>,
  events: ActivityItem[],
  filter: OpsFilter,
) {
  return createOperationsFilter(index)(events, filter);
}

/** 每种顺序只排一次，在稳定的排序结果中匹配，原始索引仍用于事件定位。 */
export function createOperationsFilter(index: ReturnType<typeof operationsIndex>) {
  const sorted = new Map<boolean, typeof index>();
  return (events: ActivityItem[], filter: OpsFilter) => {
    let order = filter.originalOrder ? index : sorted.get(filter.byExpiry);
    if (!order) {
      order = [...index].sort((a, b) => {
        const status = priority[a.status] - priority[b.status];
        const date = (a.days ?? Number.MAX_SAFE_INTEGER) - (b.days ?? Number.MAX_SAFE_INTEGER);
        return (filter.byExpiry ? date || status : status || date) || a.name.localeCompare(b.name);
      });
      sorted.set(filter.byExpiry, order);
    }
    const matches = searchTerms(filter.search);
    const health = { online: 0, alerts: 0, unobserved: 0 };
    const kinds = { all: 0, server: 0, domain: 0, cert: 0 };
    const rows = order.filter((row) => {
      if (!matches(row.search)) return false;
      const inKind = filter.kind === "all" || filter.kind === row.kind;
      const inHealth = filter.health === "all" || filter.health === row.health;
      if (inKind) health[row.health]++;
      if (inHealth) {
        kinds.all++;
        kinds[row.kind]++;
      }
      return inKind && inHealth;
    });
    const history = events.filter(
      (event) =>
        event.incident &&
        (filter.kind === "all" || filter.kind === event.kind) &&
        matches(event.text.toLowerCase()),
    );
    return { rows, history, health, kinds };
  };
}
