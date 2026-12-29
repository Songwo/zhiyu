import { operationalStatus } from "./ops-health.ts";
import { hasServerMetrics } from "./server-observation.mjs";
import type { Server } from "./types.ts";

export type MetricKey = "cpu" | "memory" | "disk";
export type HostOrder = "default" | "name" | "status" | "expiry" | MetricKey;
export type HostState = ReturnType<typeof operationalStatus>;

// A high resource reading can be a warning on a connected server.
export function hostSummary(servers: Server[]) {
  const summary = { online: 0, offline: 0, pending: 0, paused: 0, nodes: 0 };
  for (const server of servers) {
    const status = operationalStatus(server);
    summary[status === "warning" ? "online" : status]++;
    summary.nodes += server.nodes?.length ?? 0;
  }
  return summary;
}

export function canShowReadings(server: Server) {
  const status = operationalStatus(server);
  return hasServerMetrics(server) && (status === "online" || status === "warning");
}

export function readPercent(server: Server, field: MetricKey, live?: number) {
  if (!canShowReadings(server)) return null;
  const value = live ?? server[field];
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

// Region comes only from the asset, never from a lookup of its address or credentials.
const regions = [
  [
    "CN",
    "中国",
    "北京",
    "杭州",
    "上海",
    "深圳",
    "广州",
    "成都",
    "南京",
    "青岛",
    "宁夏",
    "天津",
    "西安",
    "beijing",
    "shanghai",
    "hangzhou",
    "shenzhen",
    "china",
  ],
  [
    "US",
    "美国",
    "美东",
    "美西",
    "俄勒冈",
    "硅谷",
    "洛杉矶",
    "弗吉尼亚",
    "西雅图",
    "圣何塞",
    "达拉斯",
    "纽约",
    "波特兰",
    "芝加哥",
    "united states",
    "los angeles",
    "virginia",
    "oregon",
    "usa",
  ],
  ["HK", "香港", "中国香港", "hong kong", "hongkong", "ap-east-1"],
  ["JP", "日本", "东京", "大阪", "japan", "tokyo", "osaka", "ap-northeast-1", "ap-northeast-3"],
  ["KR", "韩国", "首尔", "seoul", "south korea", "ap-northeast-2"],
  ["TW", "台北", "台湾", "中国台湾", "taipei", "ap-east-2"],
  ["SG", "新加坡", "singapore", "ap-southeast-1"],
  ["FR", "法国", "巴黎", "paris", "france", "eu-west-3"],
  ["DE", "德国", "法兰克福", "frankfurt", "germany", "eu-central-1"],
  ["NL", "荷兰", "阿姆斯特丹", "amsterdam", "netherlands"],
  ["GB", "英国", "伦敦", "london", "uk", "united kingdom", "eu-west-2"],
  ["CA", "加拿大", "蒙特利尔", "多伦多", "canada", "toronto"],
  ["AU", "澳大利亚", "澳洲", "悉尼", "墨尔本", "australia", "sydney", "ap-southeast-2"],
  ["BR", "巴西", "圣保罗", "brazil", "sa-east-1"],
  ["FI", "芬兰", "赫尔辛基", "finland", "helsinki"],
  ["IN", "印度", "孟买", "india", "mumbai", "ap-south-1"],
  ["RU", "俄罗斯", "莫斯科", "russia", "moscow"],
  ["CH", "瑞士", "苏黎世", "switzerland", "zurich", "eu-central-2"],
  ["IE", "爱尔兰", "都柏林", "ireland", "dublin", "eu-west-1"],
  ["SE", "瑞典", "斯德哥尔摩", "sweden", "stockholm", "eu-north-1"],
  ["TH", "泰国", "曼谷", "thailand", "bangkok"],
  ["ID", "印度尼西亚", "印尼", "雅加达", "indonesia", "jakarta"],
  ["MY", "马来西亚", "吉隆坡", "malaysia", "kuala lumpur"],
];
const flags = new Map(
  regions.flatMap(([code, ...names]) =>
    [code, ...names].map((name) => [name.toLowerCase(), code] as const),
  ),
);

export function regionFlag(region?: string) {
  if (typeof region !== "string") return undefined;
  const parts = region
    .toLowerCase()
    .trim()
    .split(/\s*[·|/,，()（）]\s*|\s+-\s+/);
  for (const part of parts) {
    const found = flags.get(part);
    if (found) return found;
  }
  return undefined;
}

export function sortReadings<T extends { id: string }>(
  rows: T[],
  servers: Map<string, Server>,
  field: MetricKey,
  live?: Record<string, number>,
) {
  const value = (row: T) => {
    const server = servers.get(row.id);
    return server ? (readPercent(server, field, live?.[row.id]) ?? -1) : -1;
  };
  return [...rows].sort((a, b) => value(b) - value(a));
}
