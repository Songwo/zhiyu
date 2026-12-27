import { AssetChangePrompt } from "./asset-data-actions";
import { exportAssetFile, useAssetImport } from "@/lib/asset-files";
import { shortcut } from "@/lib/shortcut-labels";
import { useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  ChevronDown,
  LayoutGrid,
  Lock,
  Menu as MenuIcon,
  Moon,
  Plus,
  Search,
  Sun,
  Unlock,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createInCurrentView } from "@/lib/create-asset";
import { t } from "@/lib/i18n";
import { useProfile } from "@/lib/profile";
import { useSettings } from "@/lib/settings";
import { useAttention } from "@/lib/use-attention";
import { useAppStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useVault } from "@/lib/vault-state";
import { webLogout } from "@/lib/web";
import { safeImageDataUrl } from "../../electron/services/image-data.mjs";
import { SHORTCUTS_EVENT } from "./keyboard-shortcuts";
import { LogoMark } from "./logo";
import { NAV_GROUPS, type NavGroup } from "@/lib/navigation";
import { WEB_NAV } from "./web-nav";
import { QuickNav } from "./quick-nav";
import { pageIntent } from "./page-intent";
import {
  canRestoreWorkspaceFocus,
  focusWorkspace,
  returnWorkspaceFocus,
  trackWorkspaceDialog,
  workspaceTrigger,
} from "./workspace-focus";
import "./web-shell.css";

type NavItem = NavGroup["items"][number];

/** 网页版的导航分组：在桌面版分组基础上把「主机监控」放进工作台。 */
const GROUPS: NavGroup[] = NAV_GROUPS.map((group) =>
  group.title === "工作台"
    ? { ...group, items: [group.items[0], ...WEB_NAV, ...group.items.slice(1)] }
    : group,
);
const ALL = GROUPS.flatMap((group) => group.items);
const find = (id: ViewId) => ALL.find((item) => item.id === id)!;

/** 顶栏常驻的入口，其余放进「更多」。 */
const PRIMARY: Array<{ id: ViewId; label: string }> = [
  { id: "overview", label: "总览" },
  { id: "relations", label: "资产关系图" },
  { id: "host", label: "主机监控" },
  { id: "servers", label: "服务器" },
  { id: "domains", label: "域名" },
  { id: "renewals", label: "续费" },
  { id: "docs", label: "文档" },
  { id: "agent", label: "AI 助手" },
];

function openPages(event: MouseEvent<HTMLButtonElement>) {
  // 触屏点击按钮时浏览器不一定会聚焦触发器。
  event.currentTarget.focus({ preventScroll: true });
  useAppStore.getState().setMobileNav(true);
}

/** 网页版顶栏：悬浮在页面上方的居中导航条，取代桌面版的左侧栏与标题栏。 */
export function WebTopBar() {
  const view = useAppStore((s) => s.view);
  const settingsPage = useAppStore((s) => s.settingsPage);
  const setView = useAppStore((s) => s.setView);
  const setCommandOpen = useAppStore((s) => s.setCommandOpen);
  const badges = useAttention();
  const menuOpen = useAppStore((s) => s.mobileNav);
  const inMore = !PRIMARY.some((item) => item.id === view);

  return (
    <>
      <header className="web-topbar">
        <button type="button" className="web-skip" onClick={focusWorkspace}>
          {t("跳到主内容")}
        </button>
        <div className="web-topbar-bar">
          <button
            type="button"
            className="web-brand"
            aria-label={t("回到总览")}
            onClick={() => setView("overview")}
          >
            <LogoMark className="size-7 shrink-0" />
            <span className="web-brand-name">
              {t("知屿")}
              <span>Zhiyu</span>
            </span>
          </button>

          <nav aria-label={t("主导航")} className="web-nav">
            {PRIMARY.map((item) => {
              const active = !settingsPage && view === item.id;
              const badge = find(item.id).badgeKey ? badges[find(item.id).badgeKey!] : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-description={
                    badge > 0 && item.id !== "overview" ? t("{0} 项待处理", badge) : undefined
                  }
                  className="web-nav-item"
                  {...pageIntent(item.id)}
                  data-active={active}
                  onClick={() => setView(item.id)}
                >
                  {t(item.label)}
                  {badge > 0 && item.id !== "overview" && (
                    <span className="web-nav-badge" aria-hidden="true">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
            <MoreMenu active={!settingsPage && inMore} />
          </nav>

          <div className="web-actions">
            <button
              type="button"
              className="web-search"
              aria-label={t("搜索资产")}
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+k Meta+k /"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setCommandOpen(true);
              }}
            >
              <Search className="size-4" />
              <span className="web-search-label">{t("搜索资产")}</span>
              <kbd>{shortcut("K")}</kbd>
            </button>
            <button
              type="button"
              className="web-icon-button web-new"
              aria-label={t("新建资产")}
              title={t("新建资产（{0}）", shortcut("N"))}
              onClick={() => void createInCurrentView()}
            >
              <Plus className="size-4" />
              <span className="web-new-label">{t("新建")}</span>
            </button>
            <ThemeButton />
            <VaultButton />
            <AccountMenu />
            <button
              type="button"
              className="web-icon-button web-menu-button"
              aria-label={t("打开菜单")}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={openPages}
            >
              <MenuIcon className="size-5" />
            </button>
          </div>
        </div>
      </header>
    </>
  );
}

function ThemeButton() {
  const resolved = useSettings((s) => s.resolved);
  const setTheme = useSettings((s) => s.setTheme);
  return (
    <button
      type="button"
      className="web-icon-button web-optional"
      aria-label={t("切换主题外观")}
      onClick={() => setTheme(resolved === "dark" ? "light" : "dark")}
    >
      {resolved === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function VaultButton() {
  const unlocked = useVault((s) => s.unlocked);
  const exists = useVault((s) => s.exists);
  const label = t(unlocked ? "锁定密钥库" : exists ? "解锁密钥库" : "创建密钥库");
  return (
    <button
      type="button"
      className="web-icon-button web-optional"
      aria-label={label}
      title={label}
      data-on={unlocked}
      onClick={async () => {
        try {
          if (unlocked) await useVault.getState().lock();
          else await useVault.getState().require(t("解锁后继续查看和编辑账号。"));
        } catch (error) {
          toast.error(error instanceof Error ? error.message : String(error));
        }
      }}
    >
      {unlocked ? <Unlock className="size-4" /> : <Lock className="size-4" />}
    </button>
  );
}

/** 「更多」：其余页面按分组平铺成一块面板，键盘可以上下选择。 */
function MoreMenu({ active }: { active: boolean }) {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const badges = useAttention();
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className="web-nav-item" data-active={active}>
          <LayoutGrid className="size-4" aria-hidden="true" />
          {active ? t(find(view).label) : t("更多")}
          <ChevronDown className="web-nav-chevron size-3.5" aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="center" sideOffset={12} className="web-more">
          {GROUPS.map((group) => (
            <Menu.Group key={group.title} className="web-more-group">
              <Menu.Label className="web-more-title">
                {t(group.title === "工具" ? "更多工具" : group.title)}
              </Menu.Label>
              {group.items.map((item) => {
                const Icon = item.icon;
                const badge = item.badgeKey ? badges[item.badgeKey] : 0;
                return (
                  <Menu.Item
                    key={item.id}
                    className="web-more-item"
                    {...pageIntent(item.id)}
                    aria-description={
                      badge > 0 && item.id !== "overview" ? t("{0} 项待处理", badge) : undefined
                    }
                    data-active={view === item.id}
                    onSelect={() => setView(item.id)}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{t(item.label)}</span>
                    {badge > 0 && item.id !== "overview" && (
                      <span className="web-nav-badge" aria-hidden="true">
                        {badge}
                      </span>
                    )}
                  </Menu.Item>
                );
              })}
            </Menu.Group>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AccountMenu() {
  const name = useProfile((s) => s.profile?.name) || t("知屿用户");
  const avatarDataUrl = useProfile((s) => s.profile?.avatarDataUrl);
  const avatar = useMemo(() => safeImageDataUrl(avatarDataUrl), [avatarDataUrl]);
  const unlocked = useVault((s) => s.unlocked);
  const store = useAppStore;
  const importer = useAssetImport();
  const item = (label: string, onSelect: () => void) => (
    <Menu.Item className="web-account-item" onSelect={onSelect}>
      {label}
    </Menu.Item>
  );
  return (
    <>
      {importer.pending && <AssetChangePrompt pending={importer.pending} close={importer.close} />}
      <Menu.Root modal={false}>
        <Menu.Trigger asChild>
          <button type="button" className="web-avatar" aria-label={t("账号与设置")}>
            {avatar ? (
              <img src={avatar} alt="" className="size-full rounded-full object-cover" />
            ) : (
              Array.from(name)[0]
            )}
            <span className={cn("web-avatar-dot", unlocked ? "bg-ok" : "bg-muted")} aria-hidden />
          </button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={12} className="web-account">
            <div className="web-account-head">
              <strong>{name}</strong>
              <span>{t(unlocked ? "凭据已解锁" : "凭据已锁定")}</span>
            </div>
            {item(t("个人资料"), () => store.getState().openSettingsPage("profile"))}
            {item(t("系统设置…"), () => store.getState().openSettingsPage())}
            {item(t("键盘快捷键"), () => window.dispatchEvent(new Event(SHORTCUTS_EVENT)))}
            <Menu.Separator className="web-account-sep" />
            {item(t("数据与备份"), () => store.getState().openSettingsPage("data"))}
            {item(t("导出 JSON 快照"), exportAssetFile)}
            {item(t("导入 JSON 快照"), importer.choose)}
            {unlocked && item(t("立即锁定密钥库"), () => void useVault.getState().lock())}
            <Menu.Separator className="web-account-sep" />
            {item(t("退出登录"), () => void webLogout())}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}

/** 按实际网格行定位。同一组最后一行缺一格时，跨组上下移动仍选最近的列。 */
function movePageFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const key = event.key;
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(".web-sheet-item"),
  );
  const index = items.indexOf(event.target as HTMLButtonElement);
  const current = items[index];
  event.preventDefault();
  let next: HTMLButtonElement | undefined;
  if (key === "Home") next = items[0];
  else if (key === "End") next = items.at(-1);
  else if (key === "ArrowLeft" || key === "ArrowRight" || !current)
    next = !current
      ? key === "ArrowUp"
        ? items.at(-1)
        : items[0]
      : items[index + (key === "ArrowRight" ? 1 : -1)];
  else {
    const forward = key === "ArrowDown";
    const candidates = forward ? items.slice(index + 1) : items.slice(0, index).reverse();
    for (const item of candidates) {
      if (item.offsetTop === current.offsetTop) continue;
      if (next && next.offsetTop !== item.offsetTop) break;
      if (
        !next ||
        Math.abs(item.offsetLeft - current.offsetLeft) <
          Math.abs(next.offsetLeft - current.offsetLeft)
      )
        next = item;
    }
  }
  if (next) {
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/** 顶栏和底栏打开同一个弹窗，关闭时只把焦点还给本次入口。 */
export function WebMenuSheet() {
  const open = useAppStore((s) => s.mobileNav);
  const setOpen = useAppStore((s) => s.setMobileNav);
  const trigger = useRef<HTMLElement | null>(null);
  const destination = useRef<"search" | "page" | null>(null);

  useEffect(() => {
    if (!open) return;
    // 窗口、语言或应用缩放变化时，由实际导航布局决定是否仍需要菜单。
    const menu = document.querySelector(".web-menu-button");
    if (!menu) return;
    const observer = new ResizeObserver(() => {
      if (!menu.getClientRects().length) setOpen(false);
    });
    observer.observe(menu);
    return () => observer.disconnect();
  }, [open, setOpen]);

  const search = () => {
    destination.current = "search";
    setOpen(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="web-sheet-backdrop" />
        <Dialog.Content
          className="web-sheet"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            trackWorkspaceDialog(event);
            trigger.current = workspaceTrigger();
            destination.current = null;
          }}
          onCloseAutoFocus={(event) => {
            if (!canRestoreWorkspaceFocus(event)) return;
            const action = destination.current;
            destination.current = null;
            if (action === "page") focusWorkspace();
            else {
              returnWorkspaceFocus(trigger.current);
              if (action === "search") useAppStore.getState().setCommandOpen(true);
            }
          }}
          onKeyDown={(event) => {
            if (
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            const mod = event.ctrlKey || event.metaKey;
            if (
              !event.altKey &&
              !event.shiftKey &&
              (mod ? event.key.toLowerCase() === "k" : event.key === "/")
            ) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) search();
            } else movePageFocus(event);
          }}
        >
          <div className="web-sheet-head">
            <LogoMark className="size-7 shrink-0" />
            <Dialog.Title>{t("全部页面")}</Dialog.Title>
            <Dialog.Close className="web-icon-button" aria-label={t("关闭菜单")}>
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <button
            type="button"
            className="web-sheet-search"
            aria-haspopup="dialog"
            onClick={search}
          >
            <Search className="size-4" />
            {t("搜索资产")}
            <kbd aria-hidden="true">/</kbd>
          </button>
          <PageGroups
            onSelect={(view) => {
              destination.current = "page";
              useAppStore.getState().setView(view);
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PageGroups({ onSelect }: { onSelect: (id: ViewId) => void }) {
  const current = useAppStore((s) => (s.settingsPage ? null : s.view));
  const badges = useAttention();
  return (
    <nav className="web-sheet-groups" aria-label={t("主导航")}>
      {GROUPS.map((group) => {
        const title = t(group.title === "工具" ? "更多工具" : group.title);
        return (
          <section key={group.id} aria-label={title}>
            <h2>{title}</h2>
            <div className="web-sheet-grid">
              {group.items.map((item: NavItem) => {
                const Icon = item.icon;
                const badge = item.badgeKey && item.id !== "overview" ? badges[item.badgeKey] : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="web-sheet-item"
                    {...pageIntent(item.id)}
                    aria-current={current === item.id ? "page" : undefined}
                    aria-description={badge > 0 ? t("{0} 项待处理", badge) : undefined}
                    onClick={() => onSelect(item.id)}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                    <span>{t(item.label)}</span>
                    {badge > 0 && (
                      <span className="web-nav-badge" aria-hidden="true">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </nav>
  );
}

export function WebBottomNav() {
  return <QuickNav openPages={openPages} />;
}
