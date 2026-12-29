import * as Popover from "@radix-ui/react-popover";
import { ArrowDown, ArrowUp, GripVertical, PanelsTopLeft, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  dashboardPanels,
  validHiddenPanels,
  validPanelOrder,
} from "../../electron/services/dashboard.mjs";
import { t } from "@/lib/i18n";
import { isWeb, webApi, WebConflictError } from "@/lib/web";
import { useRowDrag } from "./use-row-drag";
import { Button } from "./ui/button";

type Panel = (typeof dashboardPanels)[number];
type Layout = { hidden: Panel[]; revision: number; order?: Panel[] };
const key = "zhiyu.dashboard.v1";
const defaults: Layout = { hidden: [], revision: 0 };

function localLayout(): Layout {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    // The first desktop layout stored just the list of hidden panels.
    if (validHiddenPanels(value)) return { hidden: value, revision: 0 };
    if (validHiddenPanels(value?.hidden) && validPanelOrder(value?.order))
      return { hidden: value.hidden, order: value.order, revision: 0 };
  } catch {
    // Read-only browsing still works when the browser blocks localStorage.
  }
  return defaults;
}

export function useDashboardLayout() {
  const [layout, setLayout] = useState(defaults);
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "failed">("loading");
  const [attempt, retry] = useState(0);
  const [open, setOpen] = useState(false);
  const [draft, edit] = useState<Panel[]>([]);
  const [order, reorder] = useState<Panel[]>([...dashboardPanels]);
  const [feedback, announce] = useState("");
  const drag = useRowDrag(".dashboard-options");
  const web = isWeb();
  const available = (id: Panel) => web || id !== "host";
  const rows = order.filter(available);
  const busy = status === "loading" || status === "saving";

  useEffect(() => {
    let stale = false;
    const read = web ? webApi<Layout>("dashboard") : Promise.resolve(localLayout());
    void read.then(
      (saved) => {
        if (stale) return;
        setLayout(saved);
        edit(saved.hidden);
        reorder(saved.order ?? [...dashboardPanels]);
        setStatus("ready");
      },
      () => {
        if (!stale) setStatus("failed");
      },
    );
    return () => {
      stale = true;
    };
  }, [web, attempt]);

  function refresh() {
    setStatus("loading");
    retry((n) => n + 1);
  }

  async function save() {
    if (status !== "ready") return;
    setStatus("saving");
    try {
      const next = { ...layout, hidden: draft, order };
      if (web) {
        setLayout(await webApi<Layout>("dashboard", { method: "PUT", body: next }));
      } else {
        localStorage.setItem(key, JSON.stringify({ hidden: draft, order }));
        setLayout(next);
      }
      setOpen(false);
      setStatus("ready");
    } catch (error) {
      if (error instanceof WebConflictError) {
        toast.warning(t("其他页面已修改布局，请根据最新布局重新选择。"));
        refresh();
      } else {
        setStatus("ready");
        toast.error(t("布局保存失败，请重试。"));
      }
    }
  }

  const labels: Record<Panel, string> = {
    host: t("主机监控"),
    operations: t("运维中心"),
    forecast: t("续费预测"),
    upcoming: t("近期续费"),
    activity: t("每日活动"),
  };
  function move(id: Panel, target: number, button: HTMLButtonElement) {
    if (busy || target < 0 || target >= rows.length || rows[target] === id) return;
    const next = [...rows];
    next.splice(next.indexOf(id), 1);
    next.splice(target, 0, id);
    let index = 0;
    reorder(order.map((panel) => (available(panel) ? next[index++] : panel)));
    announce(t("「{0}」已移至第 {1} 位", labels[id], target + 1));
    requestAnimationFrame(() => {
      if (!button.isConnected) return;
      const handle = button.closest("li")?.querySelector("button");
      const focus = button.disabled && handle ? handle : button;
      focus.focus({ preventScroll: true });
      focus.scrollIntoView({ block: "nearest" });
    });
  }
  const control = (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (status === "saving") return;
        if (value) {
          edit(layout.hidden);
          reorder(layout.order ?? [...dashboardPanels]);
          announce("");
        }
        setOpen(value);
      }}
    >
      <Popover.Trigger asChild>
        <Button variant="outline" title={t("自定义总览")} aria-label={t("自定义总览")}>
          <PanelsTopLeft aria-hidden="true" />
          <span className="hidden sm:inline">{t("自定义总览")}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          collisionPadding={12}
          sideOffset={8}
          className="dashboard-options"
          aria-label={t("自定义总览")}
        >
          <h2>{t("显示模块")}</h2>
          {status === "failed" ? (
            <div role="alert">
              <p>{t("无法读取布局，暂时显示默认模块。")}</p>
              <Button variant="outline" size="sm" onClick={refresh}>
                {t("重试")}
              </Button>
            </div>
          ) : (
            <>
              <p>{web ? t("保存在当前 Web 工作区") : t("仅保存在本机")}</p>
              <p>{t("拖动把手或用上下箭头排序，Home 置顶，End 置底。")}</p>
              <span className="sr-only" role="status">
                {feedback}
              </span>
              <ol aria-label={t("调整顺序")}>
                {rows.map((id, index) => (
                  <li key={id} data-panel-id={id}>
                    <button
                      type="button"
                      disabled={busy}
                      className="layout-grip"
                      aria-label={t("调整「{0}」的位置", labels[id])}
                      aria-description={t("第 {0} 位，共 {1} 项", index + 1, rows.length)}
                      onPointerDown={(event) => {
                        const button = event.currentTarget;
                        drag(event, (to) => move(id, to, button));
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.altKey ||
                          event.metaKey ||
                          event.ctrlKey ||
                          event.nativeEvent.isComposing
                        )
                          return;
                        const positions: Record<string, number> = {
                          Home: 0,
                          End: rows.length - 1,
                          ArrowUp: index - 1,
                          ArrowDown: index + 1,
                        };
                        if (!Object.hasOwn(positions, event.key)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        move(id, positions[event.key], event.currentTarget);
                      }}
                    >
                      <GripVertical aria-hidden="true" />
                    </button>
                    <label>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={!draft.includes(id)}
                        onChange={(event) =>
                          edit(
                            event.target.checked
                              ? draft.filter((item) => item !== id)
                              : [...draft, id],
                          )
                        }
                      />
                      {labels[id]}
                    </label>
                    {([-1, 1] as const).map((step) => {
                      const Arrow = step < 0 ? ArrowUp : ArrowDown;
                      const title =
                        step < 0 ? t("上移「{0}」", labels[id]) : t("下移「{0}」", labels[id]);
                      return (
                        <button
                          key={step}
                          type="button"
                          aria-label={title}
                          title={title}
                          disabled={busy || index + step < 0 || index + step >= rows.length}
                          onClick={(event) => move(id, index + step, event.currentTarget)}
                        >
                          <Arrow aria-hidden="true" />
                        </button>
                      );
                    })}
                  </li>
                ))}
              </ol>
              <footer>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    edit([]);
                    reorder([...dashboardPanels]);
                    announce("");
                  }}
                >
                  <RotateCcw aria-hidden="true" />
                  {t("恢复默认")}
                </Button>
                <Button size="sm" disabled={busy} onClick={() => void save()}>
                  {t("保存")}
                </Button>
              </footer>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
  const panels = (layout.order ?? dashboardPanels).filter(
    (id) => available(id) && !layout.hidden.includes(id),
  );
  return { panels, control };
}
