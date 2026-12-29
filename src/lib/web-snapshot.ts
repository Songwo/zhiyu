import { WebConflictError } from "./web.ts";

type Snapshot = { data: unknown; revision: string | null };
type Transport = {
  read: () => Promise<Snapshot>;
  save: (data: unknown, revision: string | null) => Promise<{ revision: string }>;
  onConflict: () => Promise<void>;
  journal?: (value: string | null, revision: string | null) => Promise<void>;
};
type Problem = "unsaved" | "conflict" | null;

function serializeSnapshot({ data, revision }: Snapshot) {
  if (data === null && revision === null) return null;
  if (
    !revision ||
    typeof revision !== "string" ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  )
    throw new Error("Invalid workspace response");
  // Some early workspace files stored the asset collections without a Zustand envelope.
  if (!("state" in data)) return JSON.stringify({ state: data, version: 0 });
  if (
    !data.state ||
    typeof data.state !== "object" ||
    Array.isArray(data.state) ||
    ("version" in data && data.version !== 0)
  )
    throw new Error("Unsupported workspace format");
  return JSON.stringify(data);
}

/** One writer per tab. Encrypted recovery copies always retain the original server revision. */
export function createWebSnapshot(transport: Transport) {
  let revision: string | null | undefined;
  let acknowledged: string | null = null;
  let pending: string | null = null;
  let active: Promise<void> | null = null;
  let generation = 0;
  let problem: Problem = null;
  const listeners = new Set<() => void>();

  function report(value: Problem) {
    if (problem === value) return;
    problem = value;
    for (const listener of listeners) listener();
  }

  async function load() {
    const request = ++generation;
    const result = await transport.read();
    // A delayed sync must never replace edits made while downloading the remote snapshot.
    if (request !== generation) throw new Error("Superseded workspace read");
    const value = serializeSnapshot(result);
    revision = result.revision;
    acknowledged = value;
    pending = null;
    report(null);
    return value;
  }

  let journaled = false;
  function persistFailure() {
    if (!transport.journal || revision === undefined || pending === null) return;
    journaled = true;
    return transport.journal(pending, revision);
  }

  function clearDraft() {
    if (!journaled) return;
    journaled = false;
    return transport.journal?.(null, null);
  }

  function enqueue(value: string) {
    if (revision === undefined) throw new Error("Workspace not loaded");
    if (problem === "conflict") throw new WebConflictError("Workspace needs refreshing");
    generation++;
    // Undo before the debounce expires cancels the pending write. Undo during an active
    // request must instead follow that request using its new revision.
    pending = !active && value === acknowledged ? null : value;
    if (pending === null) {
      void clearDraft();
      report(null);
    } else if (problem === "unsaved" || globalThis.navigator?.onLine === false) {
      void persistFailure();
    }
  }

  async function drain() {
    while (pending !== null && revision !== undefined) {
      const value = pending;
      pending = null;
      if (value === acknowledged) continue;
      try {
        const saved = await transport.save(JSON.parse(value), revision);
        if (!saved.revision || typeof saved.revision !== "string")
          throw new Error("Missing workspace revision");
        generation++;
        revision = saved.revision;
        acknowledged = value;
        if (journaled && pending !== null) void persistFailure();
      } catch (error) {
        if (error instanceof WebConflictError) {
          // Every queued change shares the rejected base revision. Replaying any of them
          // after a reload would overwrite another device's successful edit.
          pending = null;
          report("conflict");
          await clearDraft();
          await transport.onConflict().catch(() => {});
        } else {
          pending ??= value;
          report("unsaved");
          await persistFailure();
        }
        throw error;
      }
    }
    if (journaled) await clearDraft();
    report(null);
  }

  async function flush() {
    if (problem === "conflict") throw new WebConflictError("Workspace needs refreshing");
    while (active || pending !== null) {
      active ??= drain().finally(() => {
        active = null;
      });
      await active;
    }
  }

  return {
    load,
    enqueue,
    flush,
    revision: () => revision,
    busy: () => active !== null || pending !== null,
    problem: () => problem,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
