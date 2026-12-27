import { Star } from "lucide-react";
import { toast } from "sonner";
import type { KeyboardEventHandler } from "react";
import { isDesktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { type NAV, toggleSidebarFavorite } from "@/lib/navigation";
import { useSettings } from "@/lib/settings";
import { shortcut } from "@/lib/shortcut-labels";

export function PagePin({
  page,
  palette = false,
  onKeyDown,
}: {
  page: (typeof NAV)[number];
  palette?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}) {
  const favorites = useSettings((s) => s.sidebarFavorites);
  const save = useSettings((s) => s.setSidebarFavorites);
  const pinned = favorites.includes(page.id);
  const label = t(page.label);
  const action = pinned ? t("从常用入口移除「{0}」", label) : t("添加「{0}」到常用入口", label);
  return (
    <button
      type="button"
      className={palette ? "command-page-pin" : "chrome-action titlebar-pin shrink-0"}
      onMouseDown={palette ? (event) => event.preventDefault() : undefined}
      onKeyDown={onKeyDown}
      aria-pressed={pinned}
      aria-label={action}
      title={action}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => {
        const next = toggleSidebarFavorite(favorites, page.id);
        save(next);
        // 搜索中星标和快捷键会立即更新，额外的浮层会盖住小窗口的操作区。
        if (palette) return;
        const slot = next.length;
        toast(
          pinned
            ? t("已从常用入口移除「{0}」", label)
            : slot <= 9 && isDesktop()
              ? t("已固定「{0}」，按 {1} 打开", label, shortcut(String(slot)))
              : t("已固定「{0}」", label),
          { id: "sidebar-pin", duration: 2200 },
        );
      }}
    >
      <Star aria-hidden="true" fill={pinned ? "currentColor" : "none"} />
      {palette && <span className="truncate">{action}</span>}
    </button>
  );
}
