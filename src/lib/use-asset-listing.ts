import { createContext, useContext, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  selectResourceSnapshot,
  assetRows,
  createAssetFilter,
  VIEW_ASSET_KIND,
} from "./asset-view";
import { useAppStore } from "./store";
import { useLocalDay } from "./use-local-day";
import { lazyValue } from "./lazy-value";
import { useSettings } from "./settings";
import { useLive } from "./live";
import { sortReadings, type HostOrder } from "./server-line";
import { intlLocale } from "./i18n";

/** 卡片、表格、关系图起点与批量整理共用一组条件。只有关系图需要取出其他类型的邻居。 */
export function useListingData(graph: boolean) {
  const { view, query, filter, tags, expiry, serviceType } = useAppStore(
    useShallow((s) => ({
      view: s.view === "terminal" ? "servers" : s.view,
      query: s.query,
      filter: s.filter,
      tags: s.tagFilter,
      expiry: s.expiryFilter,
      serviceType: s.view === "services" ? s.serviceTypeFilter : "",
    })),
  );
  const [order, setOrder] = useState<HostOrder>("default");
  const kind = VIEW_ASSET_KIND[view];
  const only = graph ? undefined : kind;
  const snapshot = useAppStore(useShallow((state) => selectResourceSnapshot(state, only)));
  const today = useLocalDay();
  // 未筛选的单类卡片直接用原始数组。表格、关系图、批量整理或筛选首次读取时，
  // 再为当前快照生成行。输入后续字符只需更新匹配结果。
  const wholeList =
    !!only && filter === "all" && !tags.length && expiry === "all" && !serviceType && !query.trim();
  const getBase = useMemo(() => lazyValue(() => assetRows(snapshot)), [snapshot]);
  const getSearch = useMemo(
    () =>
      lazyValue(() =>
        createAssetFilter(getBase(), view, filter === "attention", tags, {
          expiry,
          now: new Date(today + "T12:00:00"),
          serviceType,
          services: snapshot.services,
        }),
      ),
    [getBase, view, filter, tags, expiry, today, serviceType, snapshot.services],
  );
  const getRows = useMemo(() => lazyValue(() => getSearch()(query)), [getSearch, query]);
  const filterKey = JSON.stringify([view, query, filter, tags, expiry, serviceType]);
  return {
    snapshot,
    order,
    setOrder,
    today,
    get base() {
      return getBase();
    },
    get rows() {
      return getRows();
    },
    wholeList,
    filterKey,
    kind,
    query,
  };
}

export const AssetListingContext = createContext<ReturnType<typeof useListingData> | null>(null);

export function useAssetListing() {
  const value = useContext(AssetListingContext);
  if (!value) throw new Error("AssetListingScope is required");
  return value;
}

export function useMatchedCount() {
  const listing = useContext(AssetListingContext);
  return listing && !listing.wholeList ? listing.rows.length : undefined;
}

/** Default lists do not materialize table rows. Sort a filtered copy, never the stored assets. */
export function useAssetItems<T extends { id: string }>(source: T[]) {
  const listing = useAssetListing();
  const rows = listing.wholeList ? null : listing.rows;
  const flat = useSettings((s) => s.assetLayout === "list");
  const order = flat ? listing.order : "default";
  const live = useLive((s) =>
    order === "cpu" ? s.cpu : order === "memory" ? s.memory : undefined,
  );
  const selected = useMemo(() => {
    if (!rows) return source;
    const ids = new Set(rows.map((row) => row.id));
    return source.filter((item) => ids.has(item.id));
  }, [rows, source]);
  const servers = listing.snapshot.servers;
  const base =
    order === "default" || order === "cpu" || order === "memory" || order === "disk"
      ? null
      : (rows ?? listing.base);
  const locale = intlLocale();
  const items = useMemo(() => {
    if (order === "default") return selected;
    if (order === "cpu" || order === "memory" || order === "disk") {
      return sortReadings(selected, new Map(servers.map((s) => [s.id, s])), order, live);
    }
    if (!base) return selected;
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    const priority = { offline: 0, warning: 1, online: 2 };
    const sorted = [...base].sort((a, b) => {
      if (order === "status")
        return (a.pending ? 3 : priority[a.status]) - (b.pending ? 3 : priority[b.status]);
      if (order === "expiry")
        return (a.expires || "9999-12-31").localeCompare(b.expires || "9999-12-31");
      return collator.compare(a.name, b.name);
    });
    const map = new Map(selected.map((item) => [item.id, item]));
    return sorted.map((row) => map.get(row.id)!);
  }, [base, order, locale, selected, servers, live]);
  const now = useMemo(() => new Date(listing.today + "T12:00:00"), [listing.today]);
  return { items, flat, now, filterKey: listing.filterKey };
}
