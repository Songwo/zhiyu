import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AlertCircle, RefreshCw, FileClock } from "lucide-react";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/lib/store";
import { hasWebRoutes, WebConflictError } from "@/lib/web";
import { workspaceView } from "./web-nav";
import { removeDraft, type Recovery } from "@/lib/web-drafts";
import {
  drafts,
  currentRevision,
  restoreDraft,
  retryWebSave,
  startWebSync,
  subscribeWebSave,
  webSaveProblem,
} from "@/lib/web-store";
import { WorkspaceLoading } from "./workspace-loading";
import { Button } from "./ui/button";

async function readWorkspace() {
  await useAppStore.persist.rehydrate();
  // Zustand catches storage exceptions internally. A resolved promise alone is not a successful read.
  if (!useAppStore.persist.hasHydrated()) throw new Error("Workspace hydration failed");
}

function enterWorkspace() {
  const state = useAppStore.getState();
  if (hasWebRoutes()) {
    const view = workspaceView(location.pathname);
    if (view !== state.view) state.setView(view);
  }
  state.setHydrated(true);
}

// Show only user-facing labels. Never print an entire snapshot or credential fields.
function draftChanges(draft: Recovery) {
  const current = useAppStore.getState();
  const labels: string[] = [];
  for (const key of [
    "servers",
    "domains",
    "services",
    "certs",
    "aiAssets",
    "reminders",
    "phoneNumbers",
    "mailboxes",
    "secrets",
  ] as const) {
    const items = draft.data.state[key];
    if (!Array.isArray(items)) continue;
    const old = new Map(current[key].map((item) => [item.id, JSON.stringify(item)]));
    for (const item of items) {
      if (old.get(item.id) === JSON.stringify(item)) continue;
      const name = item.label || item.name || item.title || item.domain || item.host;
      if (typeof name === "string") labels.push(name);
      if (labels.length >= 8) return labels;
    }
  }
  return labels;
}

function DraftReview({ records, keep }: { records: Recovery[]; keep: () => void }) {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function choose(draft: Recovery, restore: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      if (restore) await restoreDraft(draft);
      else await removeDraft(draft.id);
      // Re-read and compare any remaining drafts against the newly committed revision.
      location.reload();
    } catch (error) {
      if (error instanceof WebConflictError) {
        location.reload();
        return;
      }
      setMessage(t("未能处理草稿，请重试。"));
      setBusy(false);
    }
  }
  return (
    <main
      className="grid min-h-dvh place-items-center bg-canvas p-4 text-ink"
      data-app-ready="false"
    >
      <section className="w-full max-w-lg rounded-xl bg-card p-5 shadow-card">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <FileClock className="size-5" aria-hidden="true" />
          {t("发现未同步的资产修改")}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {t("草稿已加密保存在本机，仅当前登录会话可恢复。恢复会将这份资产快照保存到服务器。")}
        </p>
        {records.map((draft) => {
          const stale = draft.revision !== currentRevision();
          const changed = draftChanges(draft);
          return (
            <article key={draft.id} className="my-4 rounded-lg border border-line p-4">
              <strong className="text-sm">{new Date(draft.saved).toLocaleString()}</strong>
              {changed.length > 0 && (
                <p className="my-2 break-words text-sm text-muted">{changed.join(" · ")}</p>
              )}
              {stale && (
                <p className="mt-2 text-sm text-warning">
                  {t("服务器资料已更新，为避免覆盖，无法恢复旧快照。")}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!stale && (
                  <Button disabled={busy} onClick={() => void choose(draft, true)}>
                    {t("恢复并保存")}
                  </Button>
                )}
                {confirm === draft.id ? (
                  <>
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() => void choose(draft, false)}
                    >
                      {t("确认删除")}
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => setConfirm("")}>
                      {t("取消")}
                    </Button>
                  </>
                ) : (
                  <Button variant="outline" disabled={busy} onClick={() => setConfirm(draft.id)}>
                    {t("删除本机草稿")}
                  </Button>
                )}
              </div>
            </article>
          );
        })}
        {message && (
          <p role="alert" className="text-sm text-crit">
            {message}
          </p>
        )}
        <Button className="w-full" variant="secondary" disabled={busy} onClick={keep}>
          {t("保留草稿，打开服务器资料")}
        </Button>
      </section>
    </main>
  );
}

/** Do not mount editors, global shortcuts or probes over a temporarily empty workspace. */
export function WebAssetGate({ children }: { children: ReactNode }) {
  const ready = useAppStore((s) => s.hydrated);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [recovery, setRecovery] = useState<Recovery[]>([]);

  useEffect(() => {
    if (ready) return startWebSync(readWorkspace);
    let cancelled = false;
    void readWorkspace().then(
      async () => {
        if (cancelled) return;
        const found = await drafts.recover().catch(() => []);
        if (cancelled) return;
        if (found.length) setRecovery(found);
        else enterWorkspace();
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
  if (recovery.length)
    return (
      <DraftReview
        records={recovery}
        keep={() => {
          setRecovery([]);
          enterWorkspace();
        }}
      />
    );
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
  const backedUp = useSyncExternalStore(drafts.subscribe, drafts.persisted, () => false);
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
          : backedUp
            ? t("修改已加密暂存到本机，联网后将重试。请勿退出登录。")
            : t("资产修改尚未保存。请保持此页打开，联网后重试。")}
      </p>
      <Button size="sm" variant="outline" disabled={retrying} onClick={() => void retry()}>
        <RefreshCw aria-hidden="true" className={retrying ? "motion-safe:animate-spin" : ""} />
        {problem === "conflict" ? t("重新读取资料") : t("重试保存")}
      </Button>
    </aside>
  );
}
