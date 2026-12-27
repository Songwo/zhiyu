import * as Popover from "@radix-ui/react-popover";
import { PanelsTopLeft, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { dashboardPanels, validHiddenPanels } from "../../electron/services/dashboard.mjs";
import { t } from "@/lib/i18n";
import { isWeb, webApi, WebConflictError } from "@/lib/web";
import { Button } from "./ui/button";

type Panel = (typeof dashboardPanels)[number];
type Layout = { hidden: Panel[]; revision: number };
const key = "zhiyu.dashboard.v1";
const defaults: Layout = { hidden: [], revision: 0 };

function localLayout(): Layout {
  try {
    const hidden: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (validHiddenPanels(hidden)) return { hidden, revision: 0 };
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
  const web = isWeb();
  const busy = status === "loading" || status === "saving";

  useEffect(() => {
    let stale = false;
    const read = web ? webApi<Layout>("dashboard") : Promise.resolve(localLayout());
    void read.then(
      (saved) => {
        if (stale) return;
        setLayout(saved);
        edit(saved.hidden);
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
      const next = { ...layout, hidden: draft };
      if (web) {
        setLayout(await webApi<Layout>("dashboard", { method: "PUT", body: next }));
      } else {
        localStorage.setItem(key, JSON.stringify(draft));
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
  const control = (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (status === "saving") return;
        if (value) edit(layout.hidden);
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
              {dashboardPanels
                .filter((id) => id !== "host" || web)
                .map((id) => (
                  <label key={id}>
                    {labels[id]}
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
                  </label>
                ))}
              <footer>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => edit([])}>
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
  return { visible: (panel: Panel) => !layout.hidden.includes(panel), control };
}
