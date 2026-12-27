import { normalizeSnapshotImages } from "../../electron/services/image-data.mjs";
import type { Snapshot } from "./types";

export const snapshotLists = [
  ["servers", "服务器"],
  ["domains", "域名"],
  ["services", "服务资产"],
  ["aiAssets", "AI 订阅"],
  ["certs", "安全证书"],
  ["phoneNumbers", "号码台账"],
  ["mailboxes", "邮箱"],
  ["secrets", "密钥"],
  ["assetTypes", "自定义资产类型"],
  ["links", "资产关联"],
  ["reminders", "提醒"],
  ["mailFolders", "邮箱文件夹"],
  ["secretFolders", "密钥文件夹"],
] as const satisfies ReadonlyArray<readonly [keyof Snapshot, string]>;

const names = {
  servers: "name",
  domains: "name",
  mailboxes: "address",
  aiAssets: "name",
  secrets: "name",
  certs: "cn",
  services: "name",
  phoneNumbers: "number",
} as const;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function invalid(): never {
  throw new Error("Invalid asset snapshot");
}

/** 在确认前只读取资产部分。兼容导出的 JSON 和带有 state 的本地文件，忽略文件中的活动、会话和界面设置。 */
export function parseAssetImport(text: string): Snapshot {
  const outer: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!record(outer)) return invalid();
  const raw = Object.hasOwn(outer, "state") ? outer.state : outer;
  if (!record(raw) || !Object.keys(names).some((key) => Object.hasOwn(raw, key))) return invalid();
  const result: Record<string, unknown[]> = {};
  for (const [key] of snapshotLists) {
    const list = raw[key] === undefined ? [] : raw[key];
    if (!Array.isArray(list)) return invalid();
    if (!Object.hasOwn(names, key)) {
      if (!list.every(record)) return invalid();
      result[key] = list;
      continue;
    }
    const field = names[key as keyof typeof names];
    const ids = new Set<string>();
    result[key] = list.map((item: unknown) => {
      if (
        !record(item) ||
        typeof item.id !== "string" ||
        !item.id.trim() ||
        ids.has(item.id) ||
        typeof item[field] !== "string"
      )
        return invalid();
      ids.add(item.id);
      if (key === "phoneNumbers") return item;
      const tags = item.tags === undefined ? [] : item.tags;
      if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) return invalid();
      for (const field of [
        "host",
        "notes",
        "expiresAt",
        "renewsAt",
        "provider",
        "plan",
        "url",
        "issuer",
        "dns",
        "registrar",
        "username",
        "address",
        "label",
        "hint",
        "domain",
      ]) {
        if (item[field] != null && typeof item[field] !== "string") return invalid();
      }
      for (const field of ["nodes", "sans", "nameservers"]) {
        if (item[field] !== undefined && !Array.isArray(item[field])) return invalid();
      }
      if (Array.isArray(item.nodes) && !item.nodes.every(record)) return invalid();
      return { ...item, tags };
    });
  }
  return normalizeSnapshotImages(result as unknown as Snapshot);
}

export function summarizeChange(before: Snapshot, after?: Snapshot) {
  return snapshotLists.flatMap(([key, label]) => {
    // 清空资产时保留文件夹。导入会按快照中对应的文件夹列表替换。
    if (!after && (key === "mailFolders" || key === "secretFolders")) return [];
    const from = before[key]?.length ?? 0;
    const to = after?.[key]?.length ?? 0;
    return from || to ? [{ key, label, from, to }] : [];
  });
}
