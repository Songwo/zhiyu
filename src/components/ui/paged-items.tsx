import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from "lucide-react";
import { t } from "@/lib/i18n";
import "./paged-items.css";

type Props<T> = {
  label: string;
  items: T[];
  size: number;
  initialIndex?: number;
  preview?: { count: number; label: string };
  children: (visible: T[]) => ReactNode;
};

/** 摘要和导出仍使用完整清单。只给当前窗口里的记录挂载可操作组件。 */
export function PagedItems<T>({
  label,
  items,
  initialIndex = 0,
  size,
  preview,
  children,
}: Props<T>) {
  const [page, setPage] = useState(() => 1 + Math.floor(Math.max(initialIndex, 0) / size));
  const [opened, setOpened] = useState(false);
  const start = useRef<HTMLDivElement>(null);
  const pages = Math.ceil(items.length / size);
  const current = Math.max(1, Math.min(pages, page));
  if (page !== current) setPage(current);
  const more = preview && items.length > preview.count;
  const collapsed = more && !opened;
  const offset = collapsed ? 0 : (current - 1) * size;
  const visible = items.slice(offset, offset + (collapsed ? preview.count : size));
  const showingPages = !collapsed && pages > 1;
  // 翻页后的焦点跟随这次提交，下一帧不会抢走刚刚选中条目的焦点。
  const jump = useRef<"focus" | "scroll" | null>(null);
  useLayoutEffect(() => {
    const mode = jump.current;
    jump.current = null;
    const anchor = start.current;
    if (!mode || !anchor) return;
    if (mode === "focus") anchor.focus({ preventScroll: true });
    anchor.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [current, opened]);
  function controls(bottom: boolean) {
    const change = (next: number) => {
      if (!Number.isInteger(next) || next < 1 || next > pages || next === current) return;
      if (bottom) jump.current = "focus";
      setPage(next);
    };
    return (
      <div className="list-pagination" role="group" aria-label={t("{0}分页", label)}>
        <span className="list-page-range" role={bottom ? undefined : "status"}>
          {offset + 1}–{offset + visible.length} / {items.length}
        </span>
        <div>
          <button
            type="button"
            aria-label={t("上一页")}
            aria-disabled={current <= 1}
            onClick={() => change(current - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <label>
            <input
              key={current}
              type="text"
              inputMode="numeric"
              spellCheck={false}
              autoComplete="off"
              aria-label={t("输入页码，按回车跳转")}
              defaultValue={current}
              maxLength={String(pages).length}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                e.currentTarget.value = String(current);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  const n = Number(e.currentTarget.value);
                  e.currentTarget.value = String(current);
                  if (Number.isInteger(n) && n >= 1 && n <= pages && n !== current) {
                    jump.current = "focus";
                    change(n);
                  } else e.currentTarget.select();
                }
              }}
            />
            <span>/ {pages}</span>
          </label>
          <button
            type="button"
            aria-label={t("下一页")}
            aria-disabled={current >= pages}
            onClick={() => change(current + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {pages > 1 && (
        <div className="list-page-top" tabIndex={-1} ref={start}>
          {showingPages && controls(false)}
        </div>
      )}
      {children(visible)}
      {showingPages && visible.length > 8 && controls(true)}
      {more && (
        <button
          type="button"
          className="section-link list-page-expand"
          aria-expanded={opened}
          onClick={() => {
            if (pages > 1) jump.current = opened ? "scroll" : "focus";
            setOpened(!opened);
            setPage(1);
          }}
        >
          {opened ? t("收起") : preview.label}
          {opened ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
      )}
    </>
  );
}
