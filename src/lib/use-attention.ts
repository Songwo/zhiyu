import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { createAttentionSelector } from "./status";
import { useAppStore } from "./store";
import { useLocalDay } from "./use-local-day";

const select = createAttentionSelector();

/** 导航、工作区工具栏及总览共用各类资产的计数。 */
export function useAttention() {
  const today = useLocalDay();
  const now = useMemo(() => new Date(today + "T12:00:00"), [today]);
  return useAppStore(useShallow((state) => select(state, now)));
}
