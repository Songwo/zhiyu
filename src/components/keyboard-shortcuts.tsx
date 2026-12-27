import { isAppleKeyboard } from "@/lib/shortcut-labels";
import { isDesktop } from "@/lib/desktop";
import { useSettings } from "@/lib/settings";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { createInCurrentView } from "@/lib/create-asset";
import { useAppStore } from "@/lib/store";
import { useVault } from "@/lib/vault-state";
import { EditorDialog } from "./ui/editor-dialog";

/** 打开快捷键说明：命令面板和其他入口派发这个事件。 */
export const SHORTCUTS_EVENT = "shortcuts:open";

const groups = (): { title: string; items: [keys: string[], label: string][] }[] => [
  {
    title: "查找与新建",
    items: [
      [["Ctrl", "K"], "搜索资产、页面与操作"],
      [["/"], "打开搜索"],
      [["Ctrl", "N"], "在当前页面新建资产"],
    ],
  },
  {
    title: "导航",
    items: [
      [["Alt", "←"], "后退：关闭详情或回到上一页"],
      [["Alt", "→"], "前进"],
      ...(isDesktop()
        ? [
            [
              ["Ctrl", "1–9"],
              isAppleKeyboard()
                ? "按住 ⌘ 看编号，按数字打开常用入口"
                : "按住 Ctrl 看编号，按数字打开常用入口",
            ] as [string[], string],
          ]
        : []),
      [["Esc"], "关闭弹窗、返回列表"],
    ],
  },
  {
    title: "界面",
    items: [
      [["Ctrl", ","], "打开设置"],
      [["Ctrl", "+"], "放大界面"],
      [["Ctrl", "-"], "缩小界面"],
      [["Ctrl", "0"], "恢复 100%"],
      [["?"], "显示本页快捷键"],
    ],
  },
];

const typing = (target: EventTarget | null) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('[role="textbox"], [role="combobox"], [role="menu"], [role="listbox"]')));

function slotsAvailable(target: EventTarget | null) {
  const state = useAppStore.getState();
  return (
    !typing(target) &&
    !state.expanded &&
    state.view !== "terminal" &&
    !state.commandOpen &&
    !state.settingsOpen &&
    !state.navigationDirectory &&
    !useVault.getState().prompt &&
    !document.querySelector(
      '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"], dialog[open]',
    )
  );
}

// 普通组合键往往只按住片刻。稍作停留才显示编号，不移动布局或修改用户偏好。
function useSidebarKeyHints() {
  useEffect(() => {
    if (!isDesktop()) return;
    const modifier = isAppleKeyboard() ? "Meta" : "Control";
    const root = document.documentElement;
    let timer: number | undefined;
    let active = false;
    const hide = () => {
      if (!active) return;
      active = false;
      window.clearTimeout(timer);
      root.removeAttribute("data-sidebar-keys");
    };
    const press = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key !== modifier) return hide();
      if (
        active ||
        event.isComposing ||
        event.defaultPrevented ||
        event.shiftKey ||
        event.altKey ||
        !slotsAvailable(event.target)
      )
        return;
      active = true;
      timer = window.setTimeout(() => {
        if (active && slotsAvailable(document.activeElement))
          root.setAttribute("data-sidebar-keys", "true");
        else hide();
      }, 260);
    };
    window.addEventListener("keydown", press, true);
    window.addEventListener("keyup", hide, true);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("focusin", hide, true);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      hide();
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("keyup", hide, true);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("focusin", hide, true);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
}

/** 按 ? 或从命令面板打开的快捷键一览；macOS 上把 Ctrl 显示为 ⌘。 */
export function KeyboardShortcuts() {
  useSidebarKeyHints();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => {
      if (useAppStore.getState().mobileNav) useAppStore.getState().setMobileNav(false);
      setOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey)
        return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.shiftKey) return;
      const key = event.key.toLowerCase();
      const slot = mod && /^[1-9]$/.test(key) && isDesktop() ? Number(key) - 1 : -1;
      if (
        mod
          ? slot === -1 && !["k", "n", ","].includes(key)
          : (key !== "/" && key !== "?") || typing(event.target)
      )
        return;
      const state = useAppStore.getState();
      // 弹窗内的按键留给当前控件。搜索框内同一个快捷键可以关闭搜索。
      if (mod && key === "k" && state.commandOpen) {
        event.preventDefault();
        if (!event.repeat) state.setCommandOpen(false);
        return;
      }
      const blocked =
        useVault.getState().prompt ||
        state.commandOpen ||
        state.settingsOpen ||
        document.querySelector(
          '[role="dialog"]:not(.sidebar-directory, .sidebar-drawer), [role="alertdialog"], dialog[open]',
        );
      if (blocked || (state.navigationDirectory && key !== "k" && key !== ",")) {
        if (mod) event.preventDefault();
        return;
      }
      if (slot !== -1) {
        if (!slotsAvailable(event.target) || event.repeat) return;
        const page = useSettings.getState().sidebarFavorites[slot];
        if (!page) return;
        event.preventDefault();
        state.setView(page);
        return;
      }
      event.preventDefault();
      if (event.repeat) return;
      if (key === "k" || key === "/") state.setCommandOpen(true);
      else if (key === ",") state.setSettingsOpen(true);
      else if (key === "n") {
        if (state.mobileNav) state.setMobileNav(false);
        void createInCurrentView();
      } else show();
    };
    window.addEventListener(SHORTCUTS_EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(SHORTCUTS_EVENT, show);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  if (!open) return null;
  const mac = isAppleKeyboard();
  return (
    <EditorDialog title={t("键盘快捷键")} onClose={() => setOpen(false)}>
      <div className="editor-scroll shortcut-groups">
        {groups().map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h3>{t(group.title)}</h3>
            <dl>
              {group.items.map(([keys, label]) => (
                <div key={label} className="shortcut-row">
                  <dt>{t(label)}</dt>
                  <dd>
                    {keys.map((key) => (
                      <kbd key={key}>
                        {mac && key === "Ctrl" ? "⌘" : mac && key === "Alt" ? "⌥" : key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </EditorDialog>
  );
}
