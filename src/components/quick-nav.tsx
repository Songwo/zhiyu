import { LayoutGrid } from "lucide-react";
import type { MouseEventHandler } from "react";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/lib/store";
import { quickNavLabel, useQuickNavPages } from "./quick-nav-items";
import { pageIntent } from "./page-intent";
import "./quick-nav.css";

export function QuickNav({ openPages }: { openPages?: MouseEventHandler<HTMLButtonElement> }) {
  const items = useQuickNavPages(openPages ? "web" : "desktop");
  const view = useAppStore((s) => (s.settingsPage ? null : s.view));
  const setView = useAppStore((s) => s.setView);
  const menuOpen = useAppStore((s) => s.mobileNav);

  return (
    <nav aria-label={t("快捷导航")} className={openPages ? "quick-nav web-bottom" : "quick-nav"}>
      {items.map(({ id, label, icon: Icon }) => {
        const short = quickNavLabel(id);
        return (
          <button
            key={id}
            type="button"
            aria-label={short}
            aria-description={short !== t(label) ? t(label) : undefined}
            title={t(label)}
            aria-current={view === id ? "page" : undefined}
            data-active={view === id}
            {...pageIntent(id)}
            onClick={() => setView(id)}
          >
            <Icon aria-hidden="true" strokeWidth={view === id ? 2.3 : 1.8} />
            <span>{short}</span>
          </button>
        );
      })}
      {openPages && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-label={t("全部")}
          title={t("全部")}
          data-active={view !== null && !items.some((item) => item.id === view)}
          onClick={openPages}
        >
          <LayoutGrid aria-hidden="true" />
          <span>{t("全部")}</span>
        </button>
      )}
    </nav>
  );
}
