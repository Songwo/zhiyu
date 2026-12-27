import { useAppStore } from "./store";
import type { Server } from "./types";
import { serverStatusWithContainerAlerts, type ContainerAlertConfig } from "./server-services";

/** 在最新资产上合并，避免设置面板覆盖同时返回的 SSH 采集结果。 */
export function changeContainerAlerts(
  id: string,
  change: (config: ContainerAlertConfig, server: Server) => ContainerAlertConfig,
) {
  const store = useAppStore.getState(),
    current = store.servers.find((s) => s.id === id);
  if (!current) return;
  const next = { ...current, containerAlerts: change(current.containerAlerts ?? {}, current) };
  store.upsertServer({ ...next, status: serverStatusWithContainerAlerts(next) });
}
