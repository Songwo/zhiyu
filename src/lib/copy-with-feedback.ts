import { toast } from "sonner";
import { t } from "./i18n";
import { copyText } from "./utils";

export async function copyWithFeedback(text: string) {
  try {
    await copyText(text);
    toast(t("已复制到剪贴板"));
  } catch {
    toast.error(t("复制失败，请手动复制"));
  }
}
