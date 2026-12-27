import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/lib/store";
import { hasWebRoutes } from "@/lib/web";
import { workspaceView } from "./web-nav";
import { retryWebSave, startWebSync, subscribeWebSave, webSaveProblem } from "@/lib/web-store";
import { WorkspaceLoading } from "./workspace-loading";
import { Button } from "./ui/button";

async function readWorkspace() {
  await useAppStore.persist.rehydrate();
  // Zustand catches storage exceptions internally. A resolved promise alone is not a successful read.
  if (!useAppStore.persist.hasHydrated()) throw new Error("Workspace hydration failed");
}

/** Do not mount editors, global shortcuts or probes over a temporarily empty workspace. */
export function WebAssetGate({ children }: { children: ReactNode }) {
  const ready = useAppStore((s) => s.hydrated);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (ready) return startWebSync(readWorkspace);
    let cancelled = false;
    void readWorkspace().then(
      () => {
        if (cancelled) return;
        // 在打开工作区前选定深链接目标，避免先挂载总览并请求主机与布局。
        const state = useAppStore.getState();
        if (hasWebRoutes()) {
          const view = workspaceView(location.pathname);
          if (view !== state.view) state.setView(view);
        }
        state.setHydrated(true);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ready, attempt]);

  if (ready) return children;
  if (!failed) return <WorkspaceLoading message={t("正在读取工作区…")} />;
  return (
    <div
      className="grid min-h-dvh place-items-center bg-canvas px-5 text-ink"
      data-app-ready="false"
    >
      <section role="alert" className="flex max-w-sm flex-col items-center gap-3 text-center">
        <AlertCircle className="size-6 text-warn" aria-hidden="true" />
        <h1 className="font-semibold">{t("暂时无法读取工作区")}</h1>
        <p className="text-sm text-muted">
          {t("请检查网络或服务器状态。读取成功前不会写入资产。")}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          <RefreshCw aria-hidden="true" />
          {t("重试")}
        </Button>
      </section>
    </div>
  );
}

export function WebSaveNotice() {
  const problem = useSyncExternalStore(subscribeWebSave, webSaveProblem, () => null);
  const [retrying, setRetrying] = useState(false);
  if (!problem) return null;

  async function retry() {
    setRetrying(true);
    try {
      await retryWebSave();
    } catch {
      // The notice stays visible until the server confirms a successful operation.
    } finally {
      setRetrying(false);
    }
  }

  return (
    <aside
      role="alert"
      className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-warn/30 bg-warn/5 px-4 py-2 text-sm sm:mx-6"
    >
      <AlertCircle className="size-4 shrink-0 text-warn" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-36">
        {problem === "conflict"
          ? t("其他设备已修改资料。请重新读取后再编辑。")
          : t("资产修改尚未保存。请保持此页打开，联网后重试。")}
      </p>
      <Button size="sm" variant="outline" disabled={retrying} onClick={() => void retry()}>
        <RefreshCw aria-hidden="true" className={retrying ? "motion-safe:animate-spin" : ""} />
        {problem === "conflict" ? t("重新读取资料") : t("重试保存")}
      </Button>
    </aside>
  );
}
