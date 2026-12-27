import {
  FileText,
  Phone,
  CreditCard,
  Smartphone,
  ChartNoAxesCombined,
  Bot,
  CalendarClock,
  Cloud,
  Globe,
  House,
  KeyRound,
  Mail,
  Server,
  MessagesSquare,
  Shield,
  SquareTerminal,
  Tags,
  Radio,
  Network,
  type LucideIcon,
} from "lucide-react";
import type { AssetKind, ViewId } from "./types";
import type { attentionOf } from "./status";

export interface NavGroup {
  id: string;
  title: string;
  items: {
    id: ViewId;
    label: string;
    icon: LucideIcon;
    badgeKey?: keyof ReturnType<typeof attentionOf>;
    kind?: AssetKind;
  }[];
}

// 完整功能目录与全局搜索共用一份导航定义。
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "workspace",
    title: "工作台",
    items: [
      { id: "overview", label: "资产总览", icon: House, badgeKey: "total" },
      { id: "relations", label: "资产关系图", icon: Network },
      { id: "renewals", label: "费用与续费", icon: CalendarClock },
      { id: "docs", label: "文档资产", icon: FileText },
      { id: "agent", label: "AI 助手", icon: MessagesSquare },
    ],
  },
  {
    id: "infrastructure",
    title: "基础设施",
    items: [
      { id: "servers", label: "服务器", icon: Server, badgeKey: "servers", kind: "server" },
      { id: "nodes", label: "自建节点", icon: Radio },
      { id: "domains", label: "域名", icon: Globe, badgeKey: "domains", kind: "domain" },
      { id: "certs", label: "安全证书", icon: Shield, badgeKey: "certs", kind: "cert" },
      { id: "services", label: "服务资产", icon: Cloud, badgeKey: "services", kind: "service" },
    ],
  },
  {
    id: "accounts",
    title: "账号与订阅",
    items: [
      { id: "ai", label: "AI 订阅", icon: Bot, badgeKey: "ai", kind: "ai" },
      { id: "usage", label: "用量记录", icon: ChartNoAxesCombined },
      { id: "mail", label: "邮箱", icon: Mail, badgeKey: "mail", kind: "mail" },
      { id: "phones", label: "号码管理", icon: Phone, badgeKey: "phones" },
      { id: "cards", label: "U 卡与支付卡", icon: CreditCard },
      { id: "esims", label: "eSIM 卡", icon: Smartphone },
    ],
  },
  {
    id: "security",
    title: "安全与整理",
    items: [
      { id: "vault", label: "密钥库", icon: KeyRound, badgeKey: "vault", kind: "secret" },
      { id: "tags", label: "标签", icon: Tags },
    ],
  },
  {
    id: "tools",
    title: "工具",
    items: [{ id: "terminal", label: "终端", icon: SquareTerminal }],
  },
];

// 扁平导出给快捷键或其他模块使用
export const NAV = NAV_GROUPS.flatMap((g) => g.items);

export const DEFAULT_SIDEBAR_FAVORITES: readonly ViewId[] = [
  "overview",
  "renewals",
  "mail",
  "docs",
];
const pages = new Map(NAV.map((item) => [item.id, item]));

/** 网页版保留最后一个「全部」，桌面版在左上角另有完整菜单。 */
export type QuickNavMode = "desktop" | "web";
export const DEFAULT_QUICK_NAV: Record<QuickNavMode, readonly ViewId[]> = {
  desktop: ["overview", "servers", "docs", "ai", "phones"],
  web: ["overview", "host", "servers", "docs"],
};

export function quickNavItems(mode: QuickNavMode, value: unknown): ViewId[] {
  const defaults = DEFAULT_QUICK_NAV[mode];
  if (!Array.isArray(value)) return [...defaults];
  const ids = new Set<ViewId>();
  for (const id of value) {
    if (pages.has(id) || (mode === "web" && id === "host")) ids.add(id);
    if (ids.size === defaults.length) break;
  }
  return [...new Set([...ids, ...defaults])].slice(0, defaults.length);
}

/** 选择已在底栏的功能时交换位置，保留两项。 */
export function setQuickNavSlot(mode: QuickNavMode, items: ViewId[], slot: number, id: ViewId) {
  if (
    (!pages.has(id) && !(mode === "web" && id === "host")) ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= items.length ||
    items[slot] === id
  )
    return items;
  const next = items.slice();
  const previous = items.indexOf(id);
  if (previous !== -1) next[previous] = items[slot];
  next[slot] = id;
  return next;
}

/** 旧版没有此字段。主动清空的列表保留为空，升级后忽略已下线的页面。 */
export function normalizeSidebarFavorites(value: unknown): ViewId[] {
  if (!Array.isArray(value)) return [...DEFAULT_SIDEBAR_FAVORITES];
  const ids = value.filter((id): id is ViewId => pages.has(id));
  if (value.length && !ids.length) return [...DEFAULT_SIDEBAR_FAVORITES];
  return [...new Set(ids)];
}

export function sidebarPages(favorites: readonly ViewId[]) {
  return favorites.flatMap((id) => pages.get(id) ?? []);
}

export function toggleSidebarFavorite(favorites: ViewId[], id: ViewId) {
  if (!pages.has(id)) return favorites;
  return favorites.includes(id) ? favorites.filter((value) => value !== id) : [...favorites, id];
}

export function moveSidebarFavorite(favorites: ViewId[], id: ViewId, offset: -1 | 1) {
  return placeSidebarFavorite(favorites, id, favorites.indexOf(id) + offset);
}

/** 按拖放完成后的序号移动一项。未知页面、越界位置和原地放下都不写入偏好。 */
export function placeSidebarFavorite(favorites: ViewId[], id: ViewId, to: number) {
  const from = favorites.indexOf(id);
  if (from < 0 || from === to || !Number.isInteger(to) || to < 0 || to >= favorites.length)
    return favorites;
  const next = [...favorites];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}
