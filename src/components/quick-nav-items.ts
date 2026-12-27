import { getLocale } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import type { ViewId } from "@/lib/types";
import type { QuickNavMode } from "@/lib/navigation";
import { NAV_ALL } from "./web-nav";

// 底栏文字单独使用短名称。完整页面名仍用于提示和设置列表。
const SHORT_LABELS: Record<ViewId, [string, string]> = {
  overview: ["总览", "Home"],
  relations: ["关系图", "Links"],
  renewals: ["续费", "Renew"],
  docs: ["文档", "Docs"],
  agent: ["助手", "Agent"],
  servers: ["服务器", "Servers"],
  nodes: ["节点", "Nodes"],
  domains: ["域名", "Domains"],
  certs: ["证书", "Certs"],
  services: ["服务", "Services"],
  ai: ["AI 订阅", "AI subs"],
  usage: ["用量", "Usage"],
  mail: ["邮箱", "Mail"],
  phones: ["号码", "Phones"],
  cards: ["支付卡", "Cards"],
  esims: ["eSIM", "eSIM"],
  vault: ["密钥库", "Vault"],
  tags: ["标签", "Tags"],
  terminal: ["终端", "Terminal"],
  host: ["主机", "Host"],
};

export function quickNavLabel(id: ViewId) {
  return SHORT_LABELS[id][getLocale() === "en" ? 1 : 0];
}

const pages = new Map(NAV_ALL.map((page) => [page.id, page]));
export function useQuickNavPages(mode: QuickNavMode) {
  const ids = useSettings((state) => state.quickNav[mode]);
  return ids.flatMap((id) => pages.get(id) ?? []);
}
