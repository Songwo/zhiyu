import { useState } from "react";
import { toast } from "sonner";
import { t } from "./i18n";
import { snapshotOf, useAppStore } from "./store";
import type { Snapshot } from "./types";
import { downloadJson } from "./utils";
import { parseAssetImport } from "./asset-import";

export function exportAssetFile() {
  const state = useAppStore.getState();
  downloadJson("zhiyu-assets.json", snapshotOf(state));
  state.log(t("已导出资产快照"));
}

/** 文件选择、读取、预览和确认分开。用户取消后不保留文件内容。 */
export function useAssetImport() {
  const [pending, setPending] = useState<{ file: string; data: Snapshot } | null>(null);
  function choose() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        setPending({ file: file.name, data: parseAssetImport(await file.text()) });
      } catch {
        toast.error(t("无法读取资产快照。请检查 JSON 格式与资产字段，现有记录未更改。"));
      }
    };
    input.click();
  }
  return { choose, pending, close: () => setPending(null) };
}
