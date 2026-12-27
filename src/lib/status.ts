import { phoneExpiry } from "../../electron/services/phone-numbers.mjs";
import { hasServerObservation, serverNeedsAttention } from "./server-observation.mjs";
import { operationalStatus } from "./ops-health.ts";
import type { AssetKind, Snapshot, Status, ViewId } from "./types.ts";
import { daysUntil } from "./utils.ts";

export const STATUS_LABEL: Record<Status, string> = {
  online: "正常",
  warning: "注意",
  offline: "告警",
};

export const KIND_LABEL: Record<AssetKind, string> = {
  server: "服务器",
  domain: "域名",
  mail: "邮箱",
  ai: "AI",
  secret: "密钥",
  cert: "证书",
  service: "服务资产",
};

export const VIEW_KIND: Partial<Record<ViewId, AssetKind>> = {
  servers: "server",
  domains: "domain",
  mail: "mail",
  ai: "ai",
  vault: "secret",
  certs: "cert",
  services: "service",
};

export function chipClass(status: Status): string {
  if (status === "online") return "chip chip-ok";
  if (status === "warning") return "chip chip-warn";
  return "chip chip-crit";
}

export function dotClass(status: Status): string {
  if (status === "online") return "status-dot status-dot-ok";
  if (status === "warning") return "status-dot status-dot-warn";
  return "status-dot status-dot-crit";
}

export function barTone(n: number): "ok" | "warn" | "crit" {
  if (n >= 90) return "crit";
  if (n >= 75) return "warn";
  return "ok";
}

export function expiryStatus(iso: string, now = new Date()): Status {
  const d = daysUntil(iso, now);
  if (d <= 7) return "offline";
  if (d <= 21) return "warning";
  return "online";
}

// Zustand 更新时只替换有变动的数组。弱引用让退出工作区后旧数据可以释放。
function countByList<T>(matches: (item: T, now: Date) => boolean) {
  const cache = new WeakMap<T[], { count: number; day: number }>();
  return (items: T[] | undefined, now: Date, day = 0) => {
    if (!items?.length) return 0;
    const saved = cache.get(items);
    if (saved?.day === day) return saved.count;
    let count = 0;
    for (const item of items) if (matches(item, now)) count++;
    cache.set(items, { count, day });
    return count;
  };
}

export function phoneAttentionDays(expiresAt: string, now: Date) {
  const { days } = phoneExpiry(expiresAt, now);
  return days !== null && days <= 30 ? days : null;
}

/** 只在不可变快照之间共用。只有号码的待处理条件与本地日期相关。 */
export function createAttentionSelector() {
  const countPhones = countByList<{ expiresAt: string }>(
    (record, now) => phoneAttentionDays(record.expiresAt, now) !== null,
  );
  const countServers = countByList<Snapshot["servers"][number]>(serverNeedsAttention);
  const countInfra = countByList<Snapshot["domains"][number] | Snapshot["certs"][number]>(
    (item) => operationalStatus(item) !== "online",
  );
  const countOther = countByList<{ status: Status }>((item) => item.status !== "online");

  return (s: Snapshot, now: Date) => {
    const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const phones = countPhones(s.phoneNumbers, now, day);
    const servers = countServers(s.servers, now);
    const domains = countInfra(s.domains, now);
    const mail = countOther(s.mailboxes, now);
    const ai = countOther(s.aiAssets, now);
    const vault = countOther(s.secrets, now);
    const certs = countInfra(s.certs, now);
    const services = countOther(s.services, now);
    return {
      phones,
      servers,
      domains,
      mail,
      ai,
      vault,
      certs,
      services,
      total: servers + domains + mail + ai + vault + certs + phones + services,
    };
  };
}

export function attentionOf(s: Snapshot, now = new Date()) {
  return createAttentionSelector()(s, now);
}

export function healthScore(s: Snapshot): number {
  const a = attentionOf(s);
  const n =
    s.servers.filter(hasServerObservation).length +
    s.domains.length +
    s.mailboxes.length +
    s.aiAssets.length +
    s.secrets.length +
    s.certs.length +
    (s.services ?? []).length;
  if (n === 0) return 100;
  const crit =
    s.servers.filter((x) => operationalStatus(x) === "offline").length +
    s.domains.filter((x) => operationalStatus(x) === "offline").length +
    s.certs.filter((x) => operationalStatus(x) === "offline").length +
    (s.services ?? []).filter((x) => x.status === "offline").length;
  const warn = a.total - a.phones - crit;
  const healthyWeight = n - crit - warn * 0.45;
  return Math.round(Math.max(8, Math.min(100, (healthyWeight / n) * 100)));
}
