import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CornerDownLeft,
  GripVertical,
  LayoutGrid,
  Search,
  Star,
  X,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { useSearchHint } from "./use-search-hint";
import { commandResults } from "@/lib/command-results.mjs";
import { pageKeywords } from "@/lib/page-keywords";
import { shortcut } from "@/lib/shortcut-labels";
import { isDesktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import {
  DEFAULT_SIDEBAR_FAVORITES,
  placeSidebarFavorite,
  NAV_GROUPS,
  sidebarPages,
  toggleSidebarFavorite,
} from "@/lib/navigation";
import { useSettings } from "@/lib/settings";
import type { ViewId } from "@/lib/types";
import { useAttention } from "@/lib/use-attention";
import { Button } from "./ui/button";
import { pageIntent } from "./page-intent";
import { useRowDrag } from "./use-row-drag";

/** 每次打开都先展示完整目录。星标和页面跳转是两个独立按钮。 */
export function SidebarDirectory({
  view,
  onSelect,
}: {
  view: ViewId | undefined;
  onSelect: (id: ViewId) => void;
}) {
  const counts = useAttention();
  const favorites = useSettings((s) => s.sidebarFavorites);
  const save = useSettings((s) => s.setSidebarFavorites);
  const [ordering, setOrdering] = useState(false);
  const [feedback, setFeedback] = useState("");
  const drag = useRowDrag(".sidebar-order");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const hint = useSearchHint(input, "directory", !ordering);
  const grid = useRef<HTMLDivElement>(null);
  const filtering = Boolean(query.trim());
  const results = filtering
    ? (commandResults(
        [
          {
            heading: "",
            entries: NAV_GROUPS.flatMap((group) =>
              group.items.map((item) => ({
                ...item,
                label: t(item.label),
                search: t(group.title),
                aliases: pageKeywords(item.id, item.label, group.title),
              })),
            ),
          },
        ],
        query,
      ).sections[0]?.entries ?? [])
    : [];
  const groups = filtering
    ? [{ id: "matches", title: t("匹配 {0} 个功能", results.length), items: results }]
    : NAV_GROUPS;
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.target === input.current && event.key === "Enter" && filtering) {
      event.preventDefault();
      if (results[0] && !event.repeat) onSelect(results[0].id);
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const pages = [
      input.current,
      ...Array.from(
        grid.current?.querySelectorAll<HTMLButtonElement>(".sidebar-directory-page") ?? [],
      ),
    ];
    const index = pages.findIndex((node) => node === event.target);
    if (index < 0 || pages.length < 2) return;
    event.preventDefault();
    const next =
      pages[(index + (event.key === "ArrowDown" ? 1 : -1) + pages.length) % pages.length];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
  }
  const [beforeReset, setBeforeReset] = useState<ViewId[] | null>(null);
  const isDefault =
    favorites.length === DEFAULT_SIDEBAR_FAVORITES.length &&
    favorites.every((id, index) => id === DEFAULT_SIDEBAR_FAVORITES[index]);
  function change(next: ViewId[]) {
    setBeforeReset(null);
    save(next);
  }
  function move(id: ViewId, label: string, index: number, button: HTMLButtonElement) {
    if (useSettings.getState().sidebarFavorites !== favorites) return;
    const next = placeSidebarFavorite(favorites, id, index);
    if (next === favorites) return;
    change(next);
    setFeedback(t("「{0}」已移至第 {1} 位", t(label), index + 1));
    requestAnimationFrame(() => {
      if (!button.isConnected) return;
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest" });
    });
  }

  return (
    <>
      <header className="sidebar-directory-head">
        <div>
          <Dialog.Title asChild>
            <h2>{t(ordering ? "常用入口排序" : "全部功能")}</h2>
          </Dialog.Title>
          <Dialog.Description>
            {ordering
              ? t("拖动把手或用上下箭头排序，Home 置顶，End 置底。")
              : t("点名称打开，点星标添加或移除常用入口。")}
          </Dialog.Description>
        </div>
        <Dialog.Close className="sidebar-directory-close" aria-label={t("关闭")}>
          <X className="size-5" aria-hidden="true" />
        </Dialog.Close>
      </header>
      {!ordering && (
        <div className="sidebar-directory-search">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <input
            ref={input}
            aria-label={t("搜索功能")}
            placeholder={hint}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (grid.current) grid.current.scrollTop = 0;
            }}
            onKeyDown={navigate}
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              aria-label={t("清除搜索")}
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {ordering ? (
        <div className="sidebar-order">
          <span className="sr-only" role="status">
            {feedback}
          </span>
          <ol>
            {sidebarPages(favorites).map(({ id, icon: Icon, label }, index) => (
              <li key={id}>
                <button
                  className="sidebar-order-grip"
                  type="button"
                  aria-label={t("调整「{0}」的位置", t(label))}
                  aria-description={t("第 {0} 位，共 {1} 项", index + 1, favorites.length)}
                  title={t("拖动把手或用上下箭头排序，Home 置顶，End 置底。")}
                  disabled={favorites.length < 2}
                  onKeyDown={(event) => {
                    if (
                      event.nativeEvent.isComposing ||
                      event.altKey ||
                      event.metaKey ||
                      event.ctrlKey
                    )
                      return;
                    const to: Record<string, number> = {
                      Home: 0,
                      End: favorites.length - 1,
                      ArrowUp: index - 1,
                      ArrowDown: index + 1,
                    };
                    if (!Object.hasOwn(to, event.key)) return;
                    event.preventDefault();
                    move(id, label, to[event.key], event.currentTarget);
                  }}
                  onPointerDown={(event) => {
                    const button = event.currentTarget;
                    drag(event, (index) => move(id, label, index, button));
                  }}
                >
                  <GripVertical className="size-4" aria-hidden="true" />
                </button>
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{t(label)}</span>
                {index < 9 && isDesktop() && (
                  <kbd className="shrink-0 text-2xs text-muted">{shortcut(String(index + 1))}</kbd>
                )}
                {([-1, 1] as const).map((step) => {
                  const title = step < 0 ? t("上移「{0}」", t(label)) : t("下移「{0}」", t(label));
                  const Arrow = step < 0 ? ArrowUp : ArrowDown;
                  const disabled = index + step < 0 || index + step >= favorites.length;
                  return (
                    <Button
                      key={step}
                      variant="ghost"
                      size="icon"
                      title={title}
                      aria-label={title}
                      aria-disabled={disabled}
                      onClick={(event) => {
                        if (disabled) return;
                        move(id, label, index + step, event.currentTarget);
                      }}
                    >
                      <Arrow aria-hidden="true" />
                    </Button>
                  );
                })}
              </li>
            ))}
          </ol>
          {!favorites.length && (
            <p className="py-5 text-center text-meta text-muted">
              {t("还没有常用入口，返回全部功能点星标添加。")}
            </p>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={isDefault && !beforeReset}
            onClick={() => {
              if (beforeReset) change(beforeReset);
              else {
                setBeforeReset(favorites);
                save(DEFAULT_SIDEBAR_FAVORITES);
              }
            }}
          >
            {t(beforeReset ? "撤销恢复" : "恢复默认")}
          </Button>
        </div>
      ) : (
        <div
          ref={grid}
          className="sidebar-directory-grid"
          data-filtering={filtering}
          onKeyDown={navigate}
        >
          {groups.map((group) => (
            <section key={group.id} aria-label={t(group.title)}>
              <h3 aria-live="polite">{t(group.title)}</h3>
              {filtering && !results.length && (
                <p className="sidebar-directory-empty">
                  {t("没有找到功能，试试「域名」「密码」或「续费」。")}
                </p>
              )}
              {group.items.map(({ id, label, icon: Icon, badgeKey }, index) => {
                const attention = badgeKey ? counts[badgeKey] : 0;
                const pinned = favorites.includes(id);
                const action = pinned
                  ? t("从常用入口移除「{0}」", t(label))
                  : t("添加「{0}」到常用入口", t(label));
                return (
                  <div key={id} className="sidebar-directory-row">
                    <button
                      type="button"
                      className="sidebar-directory-page"
                      {...pageIntent(id)}
                      aria-current={view === id ? "page" : undefined}
                      aria-description={attention > 0 ? t("{0} 项待处理", attention) : undefined}
                      onClick={() => onSelect(id)}
                    >
                      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t(label)}</span>
                      {filtering && (
                        <span aria-hidden="true" className="sidebar-directory-section">
                          {results[index]?.search}
                        </span>
                      )}
                      {filtering && index === 0 && (
                        <CornerDownLeft
                          aria-hidden="true"
                          className="sidebar-directory-enter size-4 shrink-0"
                        />
                      )}
                      {attention > 0 && (
                        <span className="sidebar-badge-attention" aria-hidden="true">
                          {attention}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="sidebar-star"
                      aria-pressed={pinned}
                      aria-label={action}
                      title={action}
                      onClick={() => change(toggleSidebarFavorite(favorites, id))}
                    >
                      <Star
                        className="size-4"
                        fill={pinned ? "currentColor" : "none"}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
      <footer className="sidebar-directory-footer">
        <span role="status" className="text-meta text-muted tabular-nums">
          {t("已固定 {0} 项", favorites.length)}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setOrdering(!ordering)}>
          {ordering ? <LayoutGrid aria-hidden="true" /> : <ArrowUpDown aria-hidden="true" />}
          {t(ordering ? "返回全部功能" : "调整顺序")}
        </Button>
        <Dialog.Close asChild>
          <Button size="sm">{t("完成")}</Button>
        </Dialog.Close>
      </footer>
    </>
  );
}
