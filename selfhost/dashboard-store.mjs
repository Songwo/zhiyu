import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { validHiddenPanels, validPanelOrder } from "../electron/services/dashboard.mjs";
import { writeAtomic } from "./atomic-write.mjs";

export const initialLayout = () => ({ hidden: [], revision: 0 });

export function validLayout(value) {
  return (
    Boolean(value) &&
    Object.keys(value).every((key) => ["hidden", "revision", "order"].includes(key)) &&
    (!Object.hasOwn(value, "order") || validPanelOrder(value.order)) &&
    validHiddenPanels(value.hidden) &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0 &&
    value.revision < 2147483647
  );
}

export function fileDashboardStore(dir) {
  const file = join(dir, "dashboard.json");
  let writes = Promise.resolve();
  async function get() {
    try {
      const value = JSON.parse(await readFile(file, "utf8"));
      if (!validLayout(value)) throw new Error("Invalid saved dashboard layout");
      return value;
    } catch (error) {
      if (error.code === "ENOENT") return initialLayout();
      throw error;
    }
  }
  return {
    get,
    // Keep preferences off the workspace queue, so a slow save cannot delay asset writes.
    put({ hidden, revision, order }) {
      const save = writes.then(async () => {
        const current = await get();
        if (current.revision !== revision) return null;
        // A legacy client may toggle visibility without sending the order.
        const next = { ...current, hidden, revision: revision + 1 };
        if (order) next.order = order;
        await writeAtomic(file, JSON.stringify(next));
        return next;
      });
      writes = save.catch(() => {});
      return save;
    },
  };
}

export async function dashboardStore(dir, options = {}) {
  const url = options.url?.trim();
  if (!url) return fileDashboardStore(dir);
  const key = options.workspace?.trim();
  if (!key || !/^[a-zA-Z0-9_-]{1,64}$/.test(key))
    throw new Error(
      "使用 PostgreSQL 时需提供唯一的 ZHIYU_DASHBOARD_ID（1–64 位字母、数字、_ 或 -）",
    );
  const { openDashboardDatabase } = await import("./dashboard-postgres.mjs");
  return openDashboardDatabase(url, key);
}
