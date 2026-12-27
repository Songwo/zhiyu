import type { AssetExpiry } from "./asset-view.ts";
import type { ViewId } from "./types.ts";

const supported = ["servers", "domains", "services", "ai", "certs"] as const;
export type FilterView = (typeof supported)[number];
export const SAVED_FILTER_LIMIT = 8;
const dates: readonly AssetExpiry[] = ["all", "week", "month", "overdue", "missing"];
export function supportsSavedFilters(view: ViewId): view is FilterView {
  return supported.some((id) => id === view);
}

export interface FilterCriteria {
  filter: "attention" | "all";
  expiryFilter: AssetExpiry;
  tagFilter: string[];
  serviceTypeFilter: string;
}

export interface SavedFilter extends FilterCriteria {
  id: string;
  name: string;
  view: FilterView;
}

/** 明确列出允许保存的条件，搜索词、资产内容和界面临时状态不落盘。 */
export function filterCriteria(source: FilterCriteria): FilterCriteria {
  return {
    filter: source.filter,
    expiryFilter: source.expiryFilter,
    tagFilter: [...new Set(source.tagFilter)].sort(),
    serviceTypeFilter: source.serviceTypeFilter,
  };
}

export function matchesFilter(a: FilterCriteria, b: FilterCriteria) {
  return (
    a.filter === b.filter &&
    a.expiryFilter === b.expiryFilter &&
    a.serviceTypeFilter === b.serviceTypeFilter &&
    a.tagFilter.length === b.tagFilter.length &&
    a.tagFilter.every((tag) => b.tagFilter.includes(tag))
  );
}

export function hasCriteria(item: FilterCriteria) {
  return (
    item.filter !== "all" ||
    item.expiryFilter !== "all" ||
    !!item.serviceTypeFilter ||
    !!item.tagFilter.length
  );
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !/[\r\n\t]/.test(value);
}

/** 无效项直接丢弃，避免缺失条件的预设在批量操作时意外扩大范围。 */
export function readSavedFilters(value: unknown): SavedFilter[] {
  if (!Array.isArray(value)) return [];
  const result: SavedFilter[] = [];
  for (const item of value) {
    if (
      !item ||
      !supportsSavedFilters(item.view) ||
      !isText(item.id, 80) ||
      !/^[\w-]+$/.test(item.id) ||
      !isText(item.name, 48) ||
      !item.name.trim() ||
      !["attention", "all"].includes(item.filter) ||
      !dates.includes(item.expiryFilter) ||
      !isText(item.serviceTypeFilter, 128) ||
      (item.view !== "services" && item.serviceTypeFilter) ||
      !Array.isArray(item.tagFilter) ||
      item.tagFilter.length > 24 ||
      item.tagFilter.some((tag: unknown) => !isText(tag, 128) || !tag.trim()) ||
      !hasCriteria(item) ||
      result.some((x) => x.id === item.id)
    )
      continue;
    const existing = result.filter((x) => x.view === item.view);
    const name = item.name.trim();
    if (
      existing.length >= SAVED_FILTER_LIMIT ||
      existing.some((x) => x.name.toLowerCase() === name.toLowerCase() || matchesFilter(x, item))
    )
      continue;
    result.push({ id: item.id, name, view: item.view, ...filterCriteria(item) });
  }
  return result;
}
