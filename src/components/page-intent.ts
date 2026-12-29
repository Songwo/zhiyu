import type { PointerEvent, FocusEvent } from "react";
import { useSettings } from "@/lib/settings";
import type { ViewId } from "@/lib/types";
import {
  DocumentsWorkspace,
  PhoneWorkspace,
  RenewalsWorkspace,
  HostMonitorView,
  UsageWorkspace,
  AssetListCards,
  AssetWorkspace,
  DomainsCloudflareEntry,
  MailWorkspace,
  VaultWorkspace,
  AgentView,
  GlobalNodesHub,
  ManagedCardsWorkspace,
} from "./workspace-pages";

const pages: Partial<Record<ViewId, { warm: () => void }>> = {
  docs: DocumentsWorkspace,
  phones: PhoneWorkspace,
  renewals: RenewalsWorkspace,
  host: HostMonitorView,
  usage: UsageWorkspace,
  relations: AssetWorkspace,
  mail: MailWorkspace,
  vault: VaultWorkspace,
  agent: AgentView,
  nodes: GlobalNodesHub,
  cards: ManagedCardsWorkspace,
  esims: ManagedCardsWorkspace,
};

function warmPage(id: ViewId) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData || id === "overview" || id === "terminal") return;
  if (id === "domains") DomainsCloudflareEntry.warm();
  const layout = useSettings.getState().assetLayout;
  const target =
    pages[id] ?? (layout === "cards" || layout === "list" ? AssetListCards : AssetWorkspace);
  target.warm();
}

/** 只加载前端模块。掠过的菜单、节流量模式和触摸滚动不提前加载。 */
export function pageIntent(view: ViewId) {
  const hover = (element: HTMLElement, selector: string) => {
    window.setTimeout(() => {
      if (element.isConnected && element.matches(selector)) warmPage(view);
    }, 85);
  };
  return {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse") hover(event.currentTarget, ":hover");
    },
    onFocus: (event: FocusEvent<HTMLElement>) => hover(event.currentTarget, ":focus-visible"),
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button === 0) warmPage(view);
    },
  };
}
