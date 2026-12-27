import { AssetChangePrompt } from "./asset-data-actions";
import { exportAssetFile, useAssetImport } from "@/lib/asset-files";
import { shortcut } from "@/lib/shortcut-labels";
import { isWeb, webLogout } from "@/lib/web";
import { Lock, Unlock, ChevronRight, LayoutGrid, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes } from "react";
import { isDesktop } from "@/lib/desktop";
import { usePresence, useMotionPolicy } from "@/lib/motion";
import { m } from "motion/react";
import { useAppStore } from "@/lib/store";
import { useAttention } from "@/lib/use-attention";
import { NAV, sidebarPages, type NavGroup } from "@/lib/navigation";
import { SidebarDirectory } from "./sidebar-directory";
import { pageIntent } from "./page-intent";
import { cn } from "@/lib/utils";
import { useVault } from "@/lib/vault-state";
import { t } from "@/lib/i18n";
import { useProfile } from "@/lib/profile";
import { useSettings } from "@/lib/settings";
import { toast } from "sonner";
import { safeImageDataUrl } from "../../electron/services/image-data.mjs";
import { createInCurrentView } from "@/lib/create-asset";
import { LogoMark } from "./logo";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as Dialog from "@radix-ui/react-dialog";
import "./sidebar-navigation.css";
import { SHORTCUTS_EVENT } from "./keyboard-shortcuts";
import {
  canRestoreWorkspaceFocus,
  returnWorkspaceFocus,
  trackWorkspaceDialog,
} from "./workspace-focus";

type NavItem = NavGroup["items"][number];

export function Sidebar({
  className,
  collapsible = false,
  ...rest
}: HTMLAttributes<HTMLElement> & { collapsible?: boolean }) {
  const preference = useSettings((s) => s.sidebarCollapsed);
  const favorites = useSettings((s) => s.sidebarFavorites);
  const commonItems = sidebarPages(favorites);
  const addTrigger = useRef<HTMLButtonElement | null>(null);
  const directoryTrigger = useRef<HTMLButtonElement | null>(null);
  const directorySource = collapsible ? "sidebar" : "drawer";
  const directoryOpen = useAppStore((s) => s.navigationDirectory === directorySource);
  const pageSelected = useRef(false);
  const setNavigationDirectory = useAppStore((s) => s.setNavigationDirectory);
  const openDirectory = (add: HTMLButtonElement | null = null) => {
    // 退出动画尚未结束就重开时，Radix 可能复用同一个焦点区域。
    pageSelected.current = false;
    addTrigger.current = add;
    setNavigationDirectory(directorySource);
  };
  const collapsed = collapsible && preference;
  const [motionReady, setMotionReady] = useState(false);
  useEffect(() => {
    // 等待持久化布局落定，避免首次打开时从默认宽度播放收起动画。
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setMotionReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);
  const view = useAppStore((s) => (s.settingsPage ? undefined : s.view));
  const setView = useAppStore((s) => s.setView);
  const counts = useAttention();
  const currentItem = commonItems.some((item) => item.id === view)
    ? undefined
    : NAV.find((item) => item.id === view);

  // 选中项背后的高亮块随选中项滑动，而不是每个按钮各自闪一下背景。
  const navRef = useRef<HTMLDivElement>(null);
  const motionMode = useMotionPolicy();
  const [pill, setPill] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const active = nav.querySelector<HTMLElement>('.sidebar-nav-item[data-active="true"]');
      if (!active) return setPill(null);
      // offset* 相对导航的内边距盒，与绝对定位的参照一致，不受滚动条槽位和按压缩放影响。
      setPill({
        top: active.offsetTop,
        left: active.offsetLeft,
        width: active.offsetWidth,
        height: active.offsetHeight,
      });
    };
    // 导航放不下时在可继续滚动的一侧淡出，让被裁掉的图标看得出下面还有内容。
    const fade = () => {
      const top = nav.scrollTop > 2;
      const bottom = nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2;
      nav.dataset.fade = top && bottom ? "both" : top ? "top" : bottom ? "bottom" : "none";
    };
    const update = () => {
      measure();
      fade();
    };
    update();
    const active = nav.querySelector<HTMLElement>('.sidebar-nav-item[data-active="true"]');
    if (active) {
      if (active.offsetTop < nav.scrollTop) nav.scrollTop = active.offsetTop;
      else if (active.offsetTop + active.offsetHeight > nav.scrollTop + nav.clientHeight)
        nav.scrollTop = active.offsetTop + active.offsetHeight - nav.clientHeight;
    }
    fade();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    for (const item of nav.querySelectorAll(".sidebar-nav-item")) observer.observe(item);
    nav.addEventListener("scroll", fade, { passive: true });
    return () => {
      observer.disconnect();
      nav.removeEventListener("scroll", fade);
    };
  }, [view, collapsed, favorites]);

  return (
    <Tooltip.Provider delayDuration={250} skipDelayDuration={100}>
      <aside
        id={collapsible ? "primary-navigation" : undefined}
        data-collapsed={collapsed}
        data-motion-ready={motionReady}
        className={cn("app-sidebar flex h-full w-60 shrink-0 flex-col select-none", className)}
        {...rest}
      >
        <div className="sidebar-brand drag-strip">
          <LogoMark className="sidebar-brand-mark size-7 shrink-0" />
          <span className="sidebar-item-label sidebar-brand-name">
            {t("知屿")} <span>Zhiyu</span>
          </span>
          {!collapsible && (
            <Dialog.Close className="chrome-action sidebar-drawer-close" aria-label={t("关闭菜单")}>
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          )}
        </div>

        <div className="sidebar-create">
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                aria-label={t("新建资产")}
                className="sidebar-create-button"
                onClick={() => {
                  if (!collapsible) useAppStore.getState().setMobileNav(false);
                  void createInCurrentView();
                }}
              >
                <Plus className="sidebar-item-icon size-[18px] shrink-0" strokeWidth={2} />
                <span className="sidebar-item-label">{t("新建资产")}</span>
                <kbd className="sidebar-item-counts sidebar-create-kbd">{shortcut("N")}</kbd>
              </button>
            </Tooltip.Trigger>
            {collapsed && (
              <Tooltip.Portal>
                <Tooltip.Content side="right" sideOffset={10} className="sidebar-tooltip">
                  {t("新建资产")}
                  <Tooltip.Arrow className="fill-ink" />
                </Tooltip.Content>
              </Tooltip.Portal>
            )}
          </Tooltip.Root>
        </div>

        <div className="sidebar-favorites-head">
          <span className="sidebar-nav-caption">{t("常用入口")}</span>
          <button
            type="button"
            aria-label={t("添加常用入口")}
            title={t("添加常用入口")}
            aria-haspopup="dialog"
            onClick={(event) => openDirectory(event.currentTarget)}
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>
        <nav
          aria-label={t("主导航")}
          className="sidebar-nav flex min-h-0 flex-1 flex-col px-3 pb-4"
        >
          <div ref={navRef} className="sidebar-nav-list relative min-h-0 overflow-y-auto">
            <m.span
              aria-hidden="true"
              className="sidebar-active-pill"
              data-motion-engine="motion"
              data-visible={Boolean(pill)}
              initial={false}
              animate={
                pill
                  ? {
                      x: pill.left,
                      y: pill.top,
                      width: pill.width,
                      height: pill.height,
                      opacity: 1,
                    }
                  : { opacity: 0 }
              }
              transition={
                motionMode === "full" && motionReady
                  ? { type: "spring", duration: 0.32, bounce: 0 }
                  : { duration: 0 }
              }
            />
            {commonItems.map((item, index) => (
              <SidebarPage
                key={item.id}
                item={item}
                slot={isDesktop() && index < 9 ? index + 1 : undefined}
                active={view === item.id}
                attention={item.badgeKey ? counts[item.badgeKey] : 0}
                compact={collapsed}
                onSelect={() => setView(item.id)}
              />
            ))}
            {currentItem && (
              <div className="sidebar-current">
                <span className="sidebar-nav-caption sidebar-item-label">{t("当前页面")}</span>
                <SidebarPage
                  item={currentItem}
                  active
                  attention={currentItem.badgeKey ? counts[currentItem.badgeKey] : 0}
                  compact={collapsed}
                  onSelect={() => setView(currentItem.id)}
                />
              </div>
            )}
          </div>
          <div className="sidebar-directory-entry">
            <Dialog.Root
              open={directoryOpen}
              onOpenChange={(open) => {
                if (open) openDirectory();
                else setNavigationDirectory(null);
              }}
            >
              <Tooltip.Root>
                <Dialog.Trigger asChild>
                  <Tooltip.Trigger asChild>
                    <button
                      ref={directoryTrigger}
                      type="button"
                      aria-label={t("全部功能")}
                      className="sidebar-nav-item sidebar-directory-trigger flex w-full items-center justify-between gap-2 text-left"
                    >
                      <span className="sidebar-item-content flex min-w-0 items-center gap-3">
                        <LayoutGrid
                          className="sidebar-item-icon size-[18px] shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="sidebar-item-label truncate">{t("全部功能")}</span>
                      </span>
                      <ChevronRight
                        className="sidebar-directory-chevron size-4 shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </Tooltip.Trigger>
                </Dialog.Trigger>
                {collapsed && <SidebarTooltip label={t("全部功能")} />}
              </Tooltip.Root>
              <Dialog.Portal>
                <Dialog.Overlay className="sidebar-directory-overlay" />
                <Dialog.Content
                  className="sidebar-directory"
                  onOpenAutoFocus={(event) => {
                    trackWorkspaceDialog(
                      event,
                      directoryTrigger.current?.closest(".sidebar-drawer"),
                    );
                    const field = document.querySelector<HTMLInputElement>(
                      ".sidebar-directory-search input",
                    );
                    if (field && window.matchMedia("(pointer: fine)").matches) {
                      event.preventDefault();
                      field.focus({ preventScroll: true });
                    }
                  }}
                  onEscapeKeyDown={(event) => {
                    if (event.isComposing || event.keyCode === 229 || event.repeat)
                      event.preventDefault();
                  }}
                  onCloseAutoFocus={(event) => {
                    if (!canRestoreWorkspaceFocus(event)) return;
                    const { commandOpen, settingsOpen, mobileNav, navigationDirectory } =
                      useAppStore.getState();
                    if (navigationDirectory) return;
                    const add = addTrigger.current;
                    addTrigger.current = null;
                    if (commandOpen || settingsOpen || (!collapsible && !mobileNav)) return;
                    // 关闭回调已在卸载后运行，避免额外一帧把用户刚移走的焦点拉回正文。
                    returnWorkspaceFocus(
                      pageSelected.current ? null : (add ?? directoryTrigger.current),
                    );
                  }}
                >
                  <SidebarDirectory
                    view={view}
                    onSelect={(id) => {
                      pageSelected.current = true;
                      setView(id);
                    }}
                  />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </nav>

        {/* 密钥库入口固定在导航底部，收起后仍可直接操作。 */}
        <div className="sidebar-profile-footer mt-auto shrink-0 space-y-1 p-3">
          <SidebarUtilities compact={collapsed} />
          <ProfileMenu compact={collapsed} />
        </div>
      </aside>
    </Tooltip.Provider>
  );
}

function SidebarAttention({ count }: { count: number }) {
  if (!count) return null;
  return (
    <>
      <span className="sidebar-item-counts sidebar-badge-attention" aria-hidden="true">
        {count}
      </span>
      <span className="sidebar-attention-dot" aria-hidden="true" />
    </>
  );
}

function SidebarTooltip({ label, attention = 0 }: { label: string; attention?: number }) {
  return (
    <Tooltip.Portal>
      <Tooltip.Content side="right" sideOffset={10} className="sidebar-tooltip">
        {label}
        {attention > 0 && <span className="ml-2 text-xs">{t("{0} 项待处理", attention)}</span>}
        <Tooltip.Arrow className="fill-ink" />
      </Tooltip.Content>
    </Tooltip.Portal>
  );
}

function SidebarPage({
  item,
  slot,
  active,
  attention,
  compact,
  onSelect,
}: {
  item: NavItem;
  slot?: number;
  active: boolean;
  attention: number;
  compact: boolean;
  onSelect: () => void;
}) {
  const { icon: Icon, label } = item;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          aria-label={t(label)}
          aria-keyshortcuts={slot ? "Control+" + slot + " Meta+" + slot : undefined}
          title={slot && !compact ? t(label) + " · " + shortcut(String(slot)) : undefined}
          aria-description={attention > 0 ? t("{0} 项待处理", attention) : undefined}
          aria-current={active ? "page" : undefined}
          data-active={active}
          className="sidebar-nav-item flex w-full items-center justify-between gap-2 text-left"
          {...pageIntent(item.id)}
          onClick={onSelect}
        >
          <span className="sidebar-item-content flex min-w-0 items-center gap-3">
            <Icon
              className="sidebar-item-icon size-[18px] shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="sidebar-item-label truncate">{t(label)}</span>
          </span>
          <SidebarAttention count={attention} />
          {slot && (
            <kbd className="sidebar-slot-key" aria-hidden="true">
              {compact ? slot : shortcut(String(slot))}
            </kbd>
          )}
        </button>
      </Tooltip.Trigger>
      {compact && (
        <SidebarTooltip
          label={slot ? t(label) + " · " + shortcut(String(slot)) : t(label)}
          attention={attention}
        />
      )}
    </Tooltip.Root>
  );
}

function SidebarUtilities({ compact }: { compact: boolean }) {
  const unlocked = useVault((s) => s.unlocked);
  const [busy, setBusy] = useState(false);
  const entries = [
    ...(isDesktop()
      ? [
          {
            label: t(unlocked ? "锁定密钥库" : "解锁密钥库"),
            icon: unlocked ? Unlock : Lock,
            action: async () => {
              if (unlocked) await useVault.getState().lock();
              else await useVault.getState().require(t("解锁后继续查看和编辑账号。"));
            },
          },
        ]
      : []),
  ];
  return entries.map(({ label, icon: Icon, action }) => (
    <Tooltip.Root key={label}>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={busy}
          className="sidebar-nav-item flex w-full items-center gap-3 text-left disabled:opacity-50"
          onClick={async () => {
            setBusy(true);
            if (useAppStore.getState().mobileNav) useAppStore.getState().setMobileNav(false);
            try {
              await action();
            } catch (error) {
              toast.error(error instanceof Error ? error.message : String(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon className="sidebar-item-icon size-[18px] shrink-0" strokeWidth={1.75} />
          <span className="sidebar-item-label truncate">{label}</span>
        </button>
      </Tooltip.Trigger>
      {compact && (
        <Tooltip.Portal>
          <Tooltip.Content side="right" sideOffset={10} className="sidebar-tooltip">
            {label}
            <Tooltip.Arrow className="fill-ink" />
          </Tooltip.Content>
        </Tooltip.Portal>
      )}
    </Tooltip.Root>
  ));
}

function ProfileMenu({ compact = false }: { compact?: boolean }) {
  const importer = useAssetImport();
  const vaultUnlocked = useVault((s) => s.unlocked);
  const lockVault = useVault((s) => s.lock);
  const name = useProfile((s) => s.profile?.name) || "知屿用户";
  const avatarDataUrl = useProfile((s) => s.profile?.avatarDataUrl);
  const avatar = useMemo(() => safeImageDataUrl(avatarDataUrl), [avatarDataUrl]);
  const [open, setOpen] = useState(false);
  const { mounted, shown } = usePresence(open, 150);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        setOpen(false);
        root.current?.querySelector<HTMLButtonElement>(".sidebar-profile-trigger")?.focus();
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function item(label: string, onClick: () => void) {
    return (
      <button
        type="button"
        className="sidebar-menu-item block w-full text-left text-ink"
        onClick={() => {
          setOpen(false);
          onClick();
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <div
      ref={root}
      className={cn(
        "sidebar-profile-card relative flex items-center",
        compact && "sidebar-profile-compact",
      )}
    >
      <button
        type="button"
        aria-label={t("更多操作")}
        aria-expanded={open}
        title={compact ? `${name} · ${t(vaultUnlocked ? "凭据已解锁" : "凭据已锁定")}` : undefined}
        className="sidebar-profile-trigger flex min-w-0 w-full items-center gap-2.5 rounded-lg text-left text-muted hover:text-ink"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sidebar-profile-avatar relative grid size-9 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-card">
          {avatar ? (
            <img src={avatar} alt={t("个人头像")} className="size-full rounded-full object-cover" />
          ) : (
            Array.from(name)[0]
          )}
          <span
            className={cn("sidebar-vault-dot", vaultUnlocked ? "bg-ok" : "bg-muted")}
            aria-hidden="true"
          />
        </span>

        <span className="sidebar-profile-details min-w-0 flex-1">
          <span className="block truncate text-xs font-bold leading-tight text-ink">{name}</span>
          <span className="flex items-center gap-1 text-[10.5px] text-muted">
            {vaultUnlocked ? (
              <span className="flex items-center gap-1 text-ok font-medium">
                <Unlock className="size-2.5" />
                <span>{t("凭据已解锁")}</span>
              </span>
            ) : (
              <span className="flex items-center gap-1 text-muted">
                <Lock className="size-2.5" />
                <span>{t("凭据已锁定")}</span>
              </span>
            )}
          </span>
        </span>
        <span
          className="sidebar-profile-ellipsis grid size-7 shrink-0 place-items-center"
          aria-hidden="true"
        >
          ···
        </span>
      </button>

      {mounted && (
        <div
          className={cn(
            "anim-panel sidebar-menu absolute bottom-14 left-0 right-0 z-30 overflow-hidden p-1",
            compact && "sidebar-profile-popover",
          )}
          data-shown={shown}
        >
          <div className="border-b border-line px-3 py-1.5 text-[11px] font-semibold text-muted">
            {t("工作区与备份")}
          </div>
          {item(t("个人资料"), () => useAppStore.getState().openSettingsPage("profile"))}
          {item(t("数据与备份"), () => useAppStore.getState().openSettingsPage("data"))}
          {item(t("导出 JSON 快照"), exportAssetFile)}
          {item(t("导入 JSON 快照"), importer.choose)}
          {item(t("系统设置…"), () => useAppStore.getState().openSettingsPage())}
          {item(t("键盘快捷键"), () => window.dispatchEvent(new Event(SHORTCUTS_EVENT)))}
          {vaultUnlocked && item(t("立即锁定密钥库"), () => void lockVault())}
          {isWeb() && item(t("退出登录"), () => void webLogout())}
        </div>
      )}
      {importer.pending && <AssetChangePrompt pending={importer.pending} close={importer.close} />}
    </div>
  );
}
