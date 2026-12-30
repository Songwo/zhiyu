import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { searchTerms } from "@/lib/search-terms";
import { refKey } from "@/lib/operations";
import type { ResourceRef } from "@/lib/types";
import { resourceKindLabel } from "@/lib/resource-inventory";
import { getLocale, t } from "@/lib/i18n";

const pageSize = 50;
const chipLimit = 6;

export function AssetPicker({
  entries,
  selected,
  onChange,
  label,
}: {
  entries: (ResourceRef & { label: string; search?: string })[];
  selected: string[];
  onChange: (keys: string[]) => void;
  label: string;
}) {
  const [query, setQuery] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [page, setPage] = useState(1);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const focusRow = useRef<number | null>(null);
  const locale = getLocale();
  const unique = useMemo(() => {
    const distinct = new Map(entries.map((entry) => [refKey(entry), entry]));
    return Array.from(distinct, ([key, entry]) => {
      const label = resourceKindLabel(entry);
      const kind = locale === "zh" ? label : t(label);
      return {
        key,
        label: entry.label,
        kind,
        text: [entry.label, kind, entry.search ?? ""].join(" ").toLowerCase(),
      };
    });
  }, [entries, locale]);
  const keys = useMemo(() => new Set(selected), [selected]);
  const chosen = useMemo(() => unique.filter((entry) => keys.has(entry.key)), [unique, keys]);
  const source = onlySelected ? chosen : unique;
  const visible = useMemo(() => {
    if (!query.trim()) return source;
    const matches = searchTerms(query);
    return source.filter((entry) => matches(entry.text));
  }, [query, source]);
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const current = Math.min(page, pages);
  if (page !== current) setPage(current);
  const rows = visible.slice((current - 1) * pageSize, current * pageSize);
  const all = visible.length > 0 && visible.every((entry) => keys.has(entry.key));
  const partial = !all && visible.some((entry) => keys.has(entry.key));
  // 换页或取消勾选会卸载当前焦点。让键盘操作留在列表内，结果为空时返回搜索。
  useLayoutEffect(() => {
    if (focusRow.current === null) return;
    const inputs = list.current?.querySelectorAll("input");
    const index = focusRow.current;
    focusRow.current = null;
    (inputs?.[index] ?? inputs?.[inputs.length - 1] ?? search.current)?.focus();
  });
  return (
    <div className="asset-picker min-w-0 space-y-2" role="group" aria-label={label}>
      {chosen.length > 0 && chosen.length <= chipLimit && (
        <div className="flex flex-wrap gap-1.5" aria-label={t("已选关联")}>
          {chosen.map((entry) => (
            <span
              key={entry.key}
              className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-2xs"
            >
              <span className="truncate" title={`${entry.label} · ${entry.kind}`}>
                {entry.label}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-6 min-h-6 min-w-6"
                aria-label={t("移除关联 {0}", entry.label)}
                title={t("移除关联 {0}", entry.label)}
                onClick={(event) => {
                  if (!event.detail) search.current?.focus();
                  onChange(selected.filter((key) => key !== entry.key));
                }}
              >
                <X className="size-3" />
              </Button>
            </span>
          ))}
        </div>
      )}
      <Input
        ref={search}
        aria-label={t("搜索资产名称或类型")}
        placeholder={t("搜索资产名称或类型")}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-meta">
        <label className="flex min-h-11 items-center gap-2">
          <input
            onClick={(event) => {
              if (onlySelected && !event.detail) focusRow.current = 0;
            }}
            ref={(node) => {
              if (node) node.indeterminate = partial;
            }}
            type="checkbox"
            checked={all}
            disabled={!visible.length}
            onChange={() => {
              // 全选覆盖所有匹配页，保留其他搜索条件下已选的项。
              const next = new Set(selected);
              for (const { key } of visible) {
                if (all) next.delete(key);
                else next.add(key);
              }
              onChange([...next]);
            }}
          />
          {t("选择搜索结果")} ({visible.length})
        </label>
        <span className="text-muted" role="status">
          {t("已选 {0} 项", chosen.length)}
        </span>
        {(unique.length > chipLimit || onlySelected) && (
          <Button
            type="button"
            size="sm"
            variant={onlySelected ? "secondary" : "ghost"}
            aria-pressed={onlySelected}
            onClick={() => {
              setOnlySelected(!onlySelected);
              setPage(1);
            }}
          >
            {t("只看已选")}
          </Button>
        )}
      </div>
      <div
        ref={list}
        key={JSON.stringify([query, onlySelected, current])}
        className="h-56 overflow-y-auto border-y border-line"
      >
        {!visible.length && <p className="py-4 text-meta text-muted">{t("没有匹配的资产")}</p>}
        {rows.map((entry, index) => (
          <label
            key={entry.key}
            className="flex min-h-11 items-center gap-3 border-b border-line py-2 text-meta"
          >
            <input
              type="checkbox"
              checked={keys.has(entry.key)}
              onClick={(event) => {
                if (onlySelected && !event.detail) focusRow.current = index;
              }}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...new Set([...selected, entry.key])]
                    : selected.filter((key) => key !== entry.key),
                )
              }
            />
            <span className="min-w-0 flex-1 break-words">{entry.label}</span>
            <span className="shrink-0 text-subtle">{entry.kind}</span>
          </label>
        ))}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={t("上一页")}
            disabled={current === 1}
            onClick={(event) => {
              if (!event.detail) focusRow.current = 0;
              setPage(current - 1);
            }}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-meta text-muted" role="status">
            {t("第 {0} / {1} 页", current, pages)}
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={t("下一页")}
            disabled={current === pages}
            onClick={(event) => {
              if (!event.detail) focusRow.current = 0;
              setPage(current + 1);
            }}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
