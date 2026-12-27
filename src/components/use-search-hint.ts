import { useLayoutEffect, useState, type RefObject } from "react";
import { t } from "@/lib/i18n";

/** 字段宽度会随窗口缩放、清除按钮和目录的排列模式改变。 */
export function useSearchHint(
  field: RefObject<HTMLInputElement | null>,
  kind: "workspace" | "directory",
  visible = true,
) {
  const [room, setRoom] = useState<"large" | "normal" | "small">("large");
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || !visible) return;
    const resize = () => {
      const css = getComputedStyle(el);
      const width = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const em = width / parseFloat(css.fontSize);
      setRoom(em >= 22 ? "large" : em >= 12 ? "normal" : "small");
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [field, visible]);

  if (room === "small") return t("搜索");
  if (kind === "directory")
    return room === "large"
      ? t("搜功能名、别名或拼音，如「账单」「fwq」")
      : t("搜功能，如 fwq 找服务器");
  return room === "large" ? t("搜索资产、操作或页面，支持拼音首字母…") : t("搜名称或拼音首字母");
}
