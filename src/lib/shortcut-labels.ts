/** Electron 优先用宿主平台，浏览器按键盘惯例显示修饰键。 */
export function isAppleKeyboard(
  platform = (typeof document !== "undefined" && document.documentElement.dataset.platform) ||
    (typeof navigator !== "undefined" && navigator.platform) ||
    "",
) {
  return /^(darwin|mac|iphone|ipad|ipod)/i.test(platform);
}

export function shortcut(key: string) {
  return (isAppleKeyboard() ? "⌘ " : "Ctrl ") + key;
}
