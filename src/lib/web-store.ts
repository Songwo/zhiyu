import type { StateStorage } from "zustand/middleware";
import { toast } from "sonner";
import { t } from "./i18n";
import { webApi } from "./web";
import { createWebSnapshot } from "./web-snapshot";
import { createDraftJournal, removeDraft, type Recovery } from "./web-drafts";

export const drafts = createDraftJournal();

let timer: ReturnType<typeof setTimeout> | undefined;
let reload: (() => Promise<void>) | undefined;

const snapshot = createWebSnapshot({
  read: () =>
    webApi("store", {
      onHeaders: (headers) => drafts.initialize(headers.get("X-Zhiyu-Draft-Key")),
    }),
  journal: drafts.update,
  save: (data, revision) => webApi("store", { method: "PUT", body: { revision, data } }),
  onConflict: async () => {
    if (!reload) return;
    await reload();
    toast.warning(t("其他设备已更新资料。已载入最新内容，请重新操作。"));
  },
});

export const subscribeWebSave = snapshot.subscribe;
export const webSaveProblem = snapshot.problem;
export const currentRevision = snapshot.revision;

export async function restoreDraft({ id, data, revision }: Recovery) {
  if (revision !== snapshot.revision() || snapshot.busy())
    throw new Error("Draft revision changed");
  await webApi("store", { method: "PUT", body: { revision, data, draftScope: id.split(":")[0] } });
  await removeDraft(id);
}

/** Explicit saves must wait for the server and let the form handle any rollback. */
export async function flushWebStore() {
  clearTimeout(timer);
  await snapshot.flush();
}

// Background failures are surfaced by the persistent save notice in the web shell.
function sendPending() {
  void flushWebStore().catch(() => {});
}

export async function retryWebSave() {
  if (snapshot.problem() === "conflict") await reload?.();
  else await flushWebStore();
}

export const webStorage: StateStorage = {
  getItem: snapshot.load,
  setItem: async (_name, value) => {
    snapshot.enqueue(value);
    clearTimeout(timer);
    if (snapshot.busy()) timer = setTimeout(sendPending, 400);
  },
  removeItem: async () => {},
};

export function startWebSync(rehydrate: () => Promise<void>) {
  reload = rehydrate;
  let checking = false;
  let stopped = false;
  const check = async () => {
    if (checking || snapshot.busy() || document.visibilityState !== "visible") return;
    checking = true;
    try {
      const before = snapshot.revision();
      if (before === undefined) return;
      const res = await webApi<{ revision: string | null }>("store/revision");
      if (
        !stopped &&
        !snapshot.busy() &&
        snapshot.revision() === before &&
        (snapshot.problem() === "conflict" || res.revision !== before)
      )
        await rehydrate();
    } catch {
      // A failed read leaves the current workspace intact.
    } finally {
      checking = false;
    }
  };
  const onVisible = () => void check();
  const onOnline = () => {
    if (snapshot.problem()) void retryWebSave().catch(() => {});
    else onVisible();
  };
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!snapshot.busy()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  const onHide = () => {
    if (snapshot.busy() && !snapshot.problem()) sendPending();
  };
  const interval = setInterval(onVisible, 60_000);
  window.addEventListener("focus", onVisible);
  window.addEventListener("online", onOnline);
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    if (reload === rehydrate) reload = undefined;
    clearInterval(interval);
    window.removeEventListener("focus", onVisible);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("beforeunload", beforeUnload);
    window.removeEventListener("pagehide", onHide);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
