import type { AssetKind } from "./types";
import type { SortingState, VisibilityState } from "@tanstack/react-table";

export const TABLE_SIZES = [25, 50, 100] as const;
export type TableScope = AssetKind | "all";
export type TablePreference = {
  pageSize: number;
  sorting: SortingState;
  hiddenColumns?: string[];
};
export type TablePreferences = Partial<Record<TableScope, TablePreference>>;
const scopes: TableScope[] = ["server", "domain", "cert", "mail", "service", "ai", "secret", "all"];
export const defaultTable: TablePreference = {
  pageSize: 25,
  sorting: [{ id: "name", desc: false }],
};
// 名称和操作始终可见。每类资产独立记忆，隐藏范围不跨类别。
const optionalColumns: Record<TableScope, string[]> = {
  server: ["status", "cpu", "memory", "disk", "system", "expires", "cost", "tags"],
  domain: ["status", "expires", "registrar", "dns", "autoRenew", "cost", "tags"],
  cert: ["status", "expires", "issuer", "tags"],
  ai: ["status", "provider", "plan", "usage", "expires", "monthlyUsd", "tags"],
  mail: ["status", "mailKind", "mailUsedPct", "tags"],
  secret: ["secretKind", "lastRotated", "tags"],
  service: ["status", "category", "provider", "url", "expires", "cost", "tags"],
  all: ["kind", "status", "expires", "cost", "tags"],
};

const essentials = new Set([
  "status",
  "expires",
  "kind",
  "cpu",
  "memory",
  "monthlyUsd",
  "mailUsedPct",
  "secretKind",
  "lastRotated",
  "category",
]);

export function columnVisibility(hidden: string[] = []): VisibilityState {
  return Object.fromEntries(hidden.map((id) => [id, false]));
}

export function compactHiddenColumns(scope: TableScope) {
  return optionalColumns[scope].filter((column) => !essentials.has(column));
}

/** 本机只保留显示偏好。行号、页码、搜索词、勾选项和行数据都不保存。 */
export function readTablePreferences(input: unknown): TablePreferences {
  if (!input || typeof input !== "object") return {};
  const result: TablePreferences = {};
  for (const scope of scopes) {
    const value = (input as TablePreferences)[scope];
    if (!value || typeof value !== "object") continue;
    const pageSize = TABLE_SIZES.find((n) => n === value.pageSize) ?? defaultTable.pageSize;
    const allowed = optionalColumns[scope];
    const hidden = Array.isArray(value.hiddenColumns) ? value.hiddenColumns.slice(0, 32) : [];
    const hiddenColumns = allowed.filter((id) => hidden.includes(id));
    const seen = new Set<string>();
    const sorting: SortingState = [];
    if (Array.isArray(value.sorting)) {
      for (const column of value.sorting.slice(0, 12)) {
        if (
          !column ||
          (column.id !== "name" && !allowed.includes(column.id)) ||
          column.id === "tags" ||
          hiddenColumns.includes(column.id) ||
          seen.has(column.id) ||
          typeof column.desc !== "boolean"
        )
          continue;
        seen.add(column.id);
        sorting.push({ id: column.id, desc: column.desc });
      }
    }
    const unsorted = Array.isArray(value.sorting) && value.sorting.length === 0;
    result[scope] = {
      pageSize,
      sorting: sorting.length || unsorted ? sorting : defaultTable.sorting,
      ...(hiddenColumns.length ? { hiddenColumns } : {}),
    };
  }
  return result;
}
