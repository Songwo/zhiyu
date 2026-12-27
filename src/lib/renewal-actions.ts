import { toast } from "sonner";
import type { RenewalEntry } from "../../electron/services/renewals.mjs";
import { newId } from "./asset-types";
import { t } from "./i18n";
import { recordRenewal, undoRenewal } from "./renewal-record";
import { flushAssetPersistence, useAppStore } from "./store";

const saving = new Set<string>();

export async function markRenewed(entry: RenewalEntry, next: string) {
  const key = entry.kind + ":" + entry.id;
  if (saving.has(key)) return;
  const id = newId("renewal");
  const patch = recordRenewal(useAppStore.getState(), entry, id);
  if (!patch) {
    toast.warning(t("资产或费用已变化，请核对最新到期日。"));
    return;
  }
  saving.add(key);
  try {
    useAppStore.setState(patch);
    await flushAssetPersistence();
    if (useAppStore.getState().activity.some((record) => record.renewal?.id === id)) {
      toast.success(t("已标记续费：下次到期 {0}", next), {
        action: { label: t("撤销"), onClick: () => void revertRenewal(id) },
      });
    }
  } catch {
    // 保存失败由工作区显示重试提示，保留尚未发送的日期与金额。
  } finally {
    saving.delete(key);
  }
}

export async function revertRenewal(id: string) {
  const patch = undoRenewal(useAppStore.getState(), id);
  if (!patch) {
    toast.warning(t("到期日或记录已变化，无法撤销这笔续费。"));
    return;
  }
  useAppStore.setState(patch);
  await flushAssetPersistence().then(
    () => toast.success(t("已撤销续费标记")),
    () => {},
  );
}
