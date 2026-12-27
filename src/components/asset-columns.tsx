import * as Popover from "@radix-ui/react-popover";
import type { Table } from "@tanstack/react-table";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, X } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { useMotionPolicy } from "@/lib/motion";
import type { AssetRow } from "@/lib/asset-view";
import { columnVisibility, compactHiddenColumns, type TableScope } from "@/lib/table-preferences";
import { t } from "@/lib/i18n";
import { Button } from "./ui/button";
import "./asset-columns.css";

function scrollEdges(pane: HTMLElement) {
  const left = pane.scrollLeft > 1;
  const right = pane.scrollWidth - pane.clientWidth - pane.scrollLeft > 1;
  return (left ? 1 : 0) | (right ? 2 : 0);
}

/** 只在确实有列藏在视口外时提供翻列操作。滚动不触发表格重绘。 */
export function ColumnScroll({ region }: { region: RefObject<HTMLDivElement | null> }) {
  const [edges, setEdges] = useState(0);
  const motion = useMotionPolicy();
  useEffect(() => {
    const pane = region.current;
    const table = pane?.querySelector("table");
    if (!pane || !table) return;
    const measure = () => setEdges(scrollEdges(pane));
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(table);
    pane.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", measure);
    };
  }, [region]);
  const scroll = (direction: number) => {
    const pane = region.current;
    if (!pane) return;
    const pinned = [...pane.querySelectorAll("thead th")].reduce((width, cell) => {
      const style = getComputedStyle(cell);
      return (
        width +
        (style.position === "sticky" && (style.left !== "auto" || style.right !== "auto")
          ? cell.clientWidth
          : 0)
      );
    }, 0);
    // 连续翻列时 scroll 事件可能还未到达，直接按实际坐标计算目标。
    const step = Math.max(96, Math.round((pane.clientWidth - pinned) * 0.8));
    pane.scrollTo({
      left: Math.max(0, pane.scrollLeft + direction * step),
      behavior: motion === "full" ? "smooth" : "instant",
    });
    setEdges(scrollEdges(pane));
  };
  if (!edges) return null;
  return (
    <div className="asset-column-scroll">
      <Button
        size="icon-sm"
        variant="ghost"
        title={t("向左查看列")}
        aria-label={t("向左查看列")}
        aria-disabled={!(edges & 1)}
        onClick={() => scroll(-1)}
      >
        <ArrowLeft />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        title={t("向右查看列")}
        aria-label={t("向右查看列")}
        aria-disabled={!(edges & 2)}
        onClick={() => scroll(1)}
      >
        <ArrowRight />
      </Button>
    </div>
  );
}

export function AssetColumns({ table, scope }: { table: Table<AssetRow>; scope: TableScope }) {
  const options = table.getAllLeafColumns().filter((column) => column.getCanHide());
  const hidden = options.filter((column) => !column.getIsVisible()).length;
  const sorted = options.some((column) => column.getIsSorted());
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="ghost" className="asset-column-trigger" aria-label={t("列设置")}>
          <Columns3 aria-hidden="true" />
          {t("列设置")}
          {hidden > 0 && (
            <span className="column-count">
              {options.length - hidden}/{options.length}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="asset-column-menu"
          align="end"
          sideOffset={6}
          collisionPadding={10}
          aria-label={t("列设置")}
        >
          <div className="asset-column-title">
            <h3>{t("显示哪些列")}</h3>
            <Popover.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("关闭")}>
                <X aria-hidden="true" />
              </Button>
            </Popover.Close>
          </div>
          <div className="column-presets">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                table.setColumnVisibility(columnVisibility(compactHiddenColumns(scope)))
              }
            >
              {t("只看重点列")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => table.setColumnVisibility({})}>
              {t("显示全部列")}
            </Button>
          </div>
          <div className="asset-column-options">
            {options.map((column) => {
              const order = column.getIsSorted();
              return (
                <label key={column.id}>
                  <input
                    type="checkbox"
                    checked={column.getIsVisible()}
                    onChange={column.getToggleVisibilityHandler()}
                  />
                  <span>{String(column.columnDef.header)}</span>
                  {order === "asc" && <ArrowUp aria-label={t("升序")} />}
                  {order === "desc" && <ArrowDown aria-label={t("降序")} />}
                </label>
              );
            })}
          </div>
          <p>{sorted ? t("隐藏排序列会取消该列排序。") : t("按资产类型自动保存到本机。")}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
