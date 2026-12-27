import { RenewalContext } from "@/lib/renewal-context";
import { useMemo, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { createRenewalModel } from "@/lib/renewal-model";
import { useLocalDay } from "@/lib/use-local-day";
import { useAppStore } from "@/lib/store";

/** 缓存随工作区卸载。更新资料、同步恢复或跨天后，旧的预测和清单一起失效。 */
export function RenewalProvider({ children }: { children: ReactNode }) {
  const snapshot = useAppStore(
    useShallow(({ servers, domains, services, phoneNumbers, aiAssets, certs }) => ({
      servers,
      domains,
      services,
      phoneNumbers,
      aiAssets,
      certs,
    })),
  );
  const today = useLocalDay();
  const model = useMemo(() => createRenewalModel(snapshot, today), [snapshot, today]);
  return <RenewalContext.Provider value={model}>{children}</RenewalContext.Provider>;
}
