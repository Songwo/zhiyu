import { randomId } from "./random-id.ts";

/**
 * Failed Web asset writes only. The authenticated server supplies the key in memory.
 * A record belongs to one page and cannot replace a different tab's pending changes.
 */
type Key = { scope: string; key: CryptoKey };
type Row = { id: string; saved: number; iv: Uint8Array<ArrayBuffer>; sealed: ArrayBuffer };
export type Recovery = {
  id: string;
  saved: number;
  revision: string | null;
  data: { version: 0; state: Record<string, unknown> };
};
const lifetime = 7 * 86_400_000;
const encoder = new TextEncoder();

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("zhiyu-pending-assets", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("drafts", { keyPath: "id" }).createIndex("saved", "saved");
    };
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Draft storage unavailable"));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function transact<T>(run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("drafts", "readwrite");
      tx.onabort = () => reject(tx.error);
      const result = run(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(result.result);
    });
  } finally {
    db.close();
  }
}

export async function sessionKey(encoded: string): Promise<Key> {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("Invalid session key");
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return {
    key,
    scope: Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  };
}

function cipher(id: string, saved: number, iv: Uint8Array<ArrayBuffer>) {
  return { name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify([id, saved])) };
}

export async function sealDraft(
  key: Key,
  id: string,
  revision: string | null,
  value: string,
): Promise<Row> {
  const saved = Date.now();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({ revision, data: JSON.parse(value) }));
  const sealed = await crypto.subtle.encrypt(cipher(id, saved, iv), key.key, plaintext);
  return { id, saved, iv, sealed };
}

export async function readDraft(key: Key, row: Row): Promise<Recovery> {
  const { id, saved, iv, sealed } = row;
  if (
    !id.startsWith(key.scope + ":") ||
    !Number.isSafeInteger(saved) ||
    saved < Date.now() - lifetime
  )
    throw new Error("Draft outside this session");
  const bytes = await crypto.subtle.decrypt(cipher(id, saved, iv), key.key, sealed);
  const { revision, data } = JSON.parse(new TextDecoder().decode(bytes));
  if (
    (revision !== null && typeof revision !== "string") ||
    data?.version !== 0 ||
    !data.state ||
    typeof data.state !== "object" ||
    Array.isArray(data.state)
  )
    throw new Error("Invalid draft");
  return { id, saved, revision, data };
}

export const removeDraft = (id: string) => transact((store) => store.delete(id));

export function createDraftJournal() {
  let secret: Promise<Key | null> | undefined;
  let owner = "";
  let writes = Promise.resolve();
  let persisted = false;
  let release: (() => void) | undefined;
  const listeners = new Set<() => void>();
  function setPersisted(next: boolean) {
    if (persisted === next) return;
    persisted = next;
    for (const listener of listeners) listener();
  }

  // Keep this tab's draft out of other live tabs' recovery lists when Web Locks are available.
  function lock(id: string) {
    if (!navigator.locks || release) return;
    const lease = new Promise<void>((resolve) => {
      release = resolve;
    });
    void navigator.locks.request("zhiyu-draft-" + id, () => lease).catch(() => {});
  }

  let change = 0;
  function update(value: string | null, revision: string | null) {
    const current = ++change;
    setPersisted(false);
    writes = writes
      .then(async () => {
        if (value === null) {
          release?.();
          release = undefined;
          if (owner) await removeDraft(owner);
          owner = "";
          return;
        }
        const key = await secret;
        if (!key || current !== change) return;
        owner ||= key.scope + ":" + randomId();
        lock(owner);
        const row = await sealDraft(key, owner, revision, value);
        if (current !== change) return;
        await transact((store) => store.put(row));
        if (current === change) setPersisted(true);
      })
      .catch(() => {
        // Quota, private mode and insecure contexts retain the original in-memory retry path.
        if (current === change) setPersisted(false);
      });
    return writes;
  }

  return {
    initialize(encoded: string | null) {
      if (!encoded || !globalThis.crypto?.subtle) return;
      secret ??= sessionKey(encoded).catch(() => null);
    },
    async recover(): Promise<Recovery[]> {
      const key = await secret;
      if (!key) return [];
      const rows: Row[] = await transact((store) => {
        const expired = store
          .index("saved")
          .openKeyCursor(IDBKeyRange.upperBound(Date.now() - lifetime));
        expired.onsuccess = () => {
          const cursor = expired.result;
          if (!cursor) return;
          store.delete(cursor.primaryKey);
          cursor.continue();
        };
        return store.getAll(IDBKeyRange.bound(key.scope + ":", key.scope + ":\uffff"));
      });
      if (!rows.length) return [];
      const locks = await navigator.locks?.query?.().catch(() => undefined);
      const active = new Set(locks?.held?.map((lock) => lock.name));
      const result: Recovery[] = [];
      for (const row of rows.sort((a, b) => b.saved - a.saved)) {
        if (row.id === owner || active.has("zhiyu-draft-" + row.id)) continue;
        try {
          result.push(await readDraft(key, row));
        } catch {
          /* An invalid record cannot be replayed. */
        }
      }
      return result;
    },
    update,
    persisted: () => persisted,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
