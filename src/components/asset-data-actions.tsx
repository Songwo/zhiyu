import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { FileInput, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { summarizeChange } from "@/lib/asset-import";
import { isDesktop } from "@/lib/desktop";
import { isWeb } from "@/lib/web";
import { t } from "@/lib/i18n";
import { notifyWhenAssetSaved, snapshotOf, useAppStore } from "@/lib/store";
import type { Snapshot } from "@/lib/types";
import { Button } from "./ui/button";

export function ClearAssetButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
        {t(isDesktop() || isWeb() ? "清空" : "重置演示数据")}
      </Button>
      {open && <AssetChangePrompt close={() => setOpen(false)} />}
    </>
  );
}

export function AssetChangePrompt({
  pending,
  close,
}: {
  pending?: { file: string; data: Snapshot };
  close: () => void;
}) {
  const before = useAppStore(useShallow(snapshotOf));
  const activity = useAppStore((s) => s.activity.length);
  const demo = !pending && !isDesktop() && !isWeb();
  const rows = summarizeChange(before, pending?.data);
  const Icon = pending ? FileInput : Trash2;
  const title = pending
    ? t("用快照替换当前资产？")
    : demo
      ? t("重置演示数据")
      : t("清空资产记录？");
  function apply() {
    const state = useAppStore.getState();
    try {
      if (pending) {
        state.importSnapshot(pending.data);
        state.log(t("已导入资产快照"));
        notifyWhenAssetSaved(t("已导入资产快照"));
      } else {
        state.resetDemo();
        notifyWhenAssetSaved(t(demo ? "演示数据已重置" : "资产记录已清空"));
      }
      close();
    } catch {
      toast.error(t("无法读取资产快照。请检查 JSON 格式与资产字段，现有记录未更改。"));
    }
  }
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[90] bg-ink/35" />
        <AlertDialog.Content className="fixed inset-x-3 top-1/2 z-[91] mx-auto max-h-[90dvh] max-w-md -translate-y-1/2 overflow-auto rounded-2xl bg-card p-5 text-ink shadow-float">
          <AlertDialog.Title className="flex items-center gap-2 text-lg font-semibold">
            <Icon className="size-5 shrink-0 text-crit" aria-hidden="true" />
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="my-3 break-words text-body leading-relaxed text-muted">
            {pending
              ? t(
                  "「{0}」会替换当前资产、类型、文件夹、关联和提醒。文件中缺少的类别会变为空。",
                  pending.file,
                )
              : demo
                ? t("当前演示中的改动会丢失。")
                : t("将移除下列记录和 {0} 条活动记录，并关闭当前终端会话。", activity)}
          </AlertDialog.Description>
          {!demo && rows.length > 0 && (
            <table className="w-full text-left text-meta tabular-nums">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className="px-2 py-2">{t("类别")}</th>
                  <th className="px-2 text-right">{t("操作前")}</th>
                  <th className="px-2 text-right">{t("操作后")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ key, label, from, to }) => (
                  <tr key={key} className="border-b border-line">
                    <th className="px-2 py-1.5 font-medium">{t(label)}</th>
                    <td className="px-2 text-right">{from}</td>
                    <td className={"px-2 text-right font-medium " + (to < from ? "text-crit" : "")}>
                      {to}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!demo && (
            <p className="my-4 text-meta leading-relaxed text-muted">
              {t("文档和独立加密凭据保留。操作无法撤销，建议先备份。")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="outline">{t("取消")}</Button>
            </AlertDialog.Cancel>
            <Button variant="danger" onClick={apply}>
              {pending ? t("确认替换") : demo ? t("确认重置") : t("确认清空")}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
