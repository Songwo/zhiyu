import { calendarDay, daysUntilDay } from "../../electron/services/renewals.mjs";
import { t } from "./i18n.ts";
import { operationalStatus } from "./ops-health.ts";
import { searchTerms } from "./search-terms.ts";
import { serverNeedsAttention } from "./server-observation.mjs";
import { KIND_LABEL, phoneAttentionDays, STATUS_LABEL } from "./status.ts";
import type { AssetKind, Snapshot, Status } from "./types.ts";

export const ATTENTION_KIND = { ...KIND_LABEL, phone: "号码" };

export interface AttentionItem {
  id: string;
  kind: AssetKind | "phone";
  status: "offline" | "warning";
  title: string;
  detail: string;
}

function expiryDetail(iso: string, now: Date) {
  const day = calendarDay(iso);
  if (!day) return t("未填写到期日");
  const d = daysUntilDay(day, now);
  return d < 0 ? t("已过期") : d === 0 ? t("今天到期") : t("{0} 天后到期", d);
}

/** 使用与总览一致的条件。按严重程度分组，同级保留类型和原始顺序。
 * 右栏每组最多收集 limit 项。只有打开完整列表才构建全部行。 */
export function attentionRows(s: Snapshot, now: Date, limit = Infinity): AttentionItem[] {
  const offline: AttentionItem[] = [];
  const warning: AttentionItem[] = [];
  const buckets = { offline, warning };
  function wanted(status: Status | "paused" | "pending"): status is AttentionItem["status"] {
    return (status === "offline" || status === "warning") && buckets[status].length < limit;
  }

  for (const item of s.servers) {
    if (offline.length >= limit) return offline;
    if (!serverNeedsAttention(item)) continue;
    const status = item.probeError ? "offline" : item.status;
    if (wanted(status))
      buckets[status].push({
        kind: "server",
        id: item.id,
        status,
        title: item.name,
        detail: item.probeError
          ? t("采集失败")
          : status === "offline"
            ? t("主机离线")
            : t("请检查主机指标"),
      });
  }
  for (const item of s.certs) {
    if (offline.length >= limit) return offline;
    const status = operationalStatus(item);
    if (wanted(status))
      buckets[status].push({
        kind: "cert",
        id: item.id,
        status,
        title: item.cn,
        detail: item.probeError
          ? t("采集失败")
          : item.trusted === false
            ? t("证书链不受信任")
            : expiryDetail(item.expiresAt, now),
      });
  }
  for (const item of s.domains) {
    if (offline.length >= limit) return offline;
    const status = operationalStatus(item);
    if (wanted(status))
      buckets[status].push({
        kind: "domain",
        id: item.id,
        status,
        title: item.name,
        detail: item.probeError ? t("采集失败") : expiryDetail(item.expiresAt, now),
      });
  }
  for (const item of s.aiAssets) {
    if (offline.length >= limit) return offline;
    if (wanted(item.status))
      buckets[item.status].push({
        kind: "ai",
        id: item.id,
        status: item.status,
        title: item.name,
        detail: t("请检查订阅与用量"),
      });
  }
  for (const item of s.mailboxes) {
    if (offline.length >= limit) return offline;
    if (wanted(item.status))
      buckets[item.status].push({
        kind: "mail",
        id: item.id,
        status: item.status,
        title: item.address,
        detail: t("请检查邮箱状态"),
      });
  }
  for (const item of s.services ?? []) {
    if (offline.length >= limit) return offline;
    if (wanted(item.status))
      buckets[item.status].push({
        kind: "service",
        id: item.id,
        status: item.status,
        title: item.name,
        detail: t("手动记录状态"),
      });
  }
  for (const item of s.secrets) {
    if (offline.length >= limit) return offline;
    if (wanted(item.status))
      buckets[item.status].push({
        kind: "secret",
        id: item.id,
        status: item.status,
        title: item.name,
        detail: t("建议轮换"),
      });
  }
  for (const item of s.phoneNumbers ?? []) {
    if (offline.length >= limit) return offline;
    const days = phoneAttentionDays(item.expiresAt, now);
    if (days === null) continue;
    const status = days <= 0 ? "offline" : "warning";
    if (wanted(status))
      buckets[status].push({
        kind: "phone",
        id: item.id,
        status,
        title: item.label || item.number,
        detail:
          days < 0
            ? t("已过期 {0} 天", -days)
            : days === 0
              ? t("今天到期")
              : t("{0} 天后到期", days),
      });
  }
  return offline.concat(warning.slice(0, limit - offline.length));
}

/** 仅在搜索时索引实际展示的字段，原始备注、凭据或错误内容不参与。
 * 记录、日期或语言变化时调用方会提供新列表，索引随列表一起释放。 */
export function createAttentionFilter(rows: AttentionItem[]) {
  const index: string[] = [];
  return (query: string, kind = "", status = "") => {
    const terms = query.normalize("NFKC").trim();
    if (!terms && !kind && !status) return rows;
    const matches = searchTerms(terms);
    return rows.filter((item, i) => {
      if ((kind && item.kind !== kind) || (status && item.status !== status)) return false;
      if (!terms) return true;
      index[i] ??= [
        item.title,
        t(ATTENTION_KIND[item.kind]),
        t(STATUS_LABEL[item.status]),
        item.detail,
      ]
        .join(" ")
        .normalize("NFKC")
        .toLowerCase();
      return matches(index[i]);
    });
  };
}
