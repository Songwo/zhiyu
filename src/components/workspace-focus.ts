// Radix 在卸载后异步触发关闭回调。后一个弹窗可能已经打开又关闭，仅检查 DOM
// 无法判断该把焦点还给谁。只允许最近打开的弹窗和它的父抽屉恢复焦点。
const focusOwners = new WeakMap<EventTarget, number>();
let latestOpening = 0;

export function trackWorkspaceDialog(event: Event, parent?: Element | null) {
  if (!event.target) return;
  const opening = ++latestOpening;
  focusOwners.set(event.target, opening);
  if (parent) focusOwners.set(parent, opening);
}

export function canRestoreWorkspaceFocus(event: Event) {
  event.preventDefault();
  return !!event.target && focusOwners.get(event.target) === latestOpening;
}

/** 弹层由顶栏、底栏、侧栏或快捷键唤起。关闭时优先保留键盘用户的原位置。 */
export function focusWorkspace() {
  document.querySelector<HTMLElement>("main.workspace-main")?.focus({ preventScroll: true });
}

export function workspaceTrigger() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  // 桌面版从「全部功能」切到搜索时，原来的菜单项会被卸载。
  if (active.closest(".sidebar-directory"))
    return document.querySelector<HTMLElement>('.sidebar-directory-trigger[aria-expanded="true"]');
  return active;
}

export function returnWorkspaceFocus(target: HTMLElement | null) {
  // 切到新建、快捷键或解锁弹窗时，不抢新弹窗的焦点。
  // 如果返回点在仍打开的父弹窗内（例如从「全部功能」回到抽屉），允许恢复。
  const dialogs = document.querySelectorAll(
    '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"], dialog[open]',
  );
  if (Array.from(dialogs).some((dialog) => !dialog.contains(target))) return;
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== target?.closest('[role="dialog"]') &&
    active.isConnected &&
    !active.matches(".workspace-main, .sidebar-directory-trigger")
  )
    return;
  if (target?.isConnected && target.getClientRects().length && !target.matches(":disabled"))
    target.focus({ preventScroll: true });
  else focusWorkspace();
}
