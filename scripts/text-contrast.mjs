/** 在隔离的样例页中检查实际渲染的纯色文字和祖先背景。跳过透明层、图片、停用控件及隐藏内容。
 * 无法代替人工检查焦点、图标、渐变或可访问性树。颜色由浏览器转换到 sRGB。
 * https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
 */
export function textContrastIssues() {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const luminance = (rgb) =>
    rgb
      .slice(0, 3)
      .reduce(
        (v, n, i) =>
          v +
          [0.2126, 0.7152, 0.0722][i] *
            (n / 255 <= 0.04045 ? n / 255 / 12.92 : Math.pow((n / 255 + 0.055) / 1.055, 2.4)),
        0,
      );
  const color = () => Array.from(ctx.getImageData(0, 0, 1, 1).data);
  const problems = [],
    seen = new Set();
  for (const el of document.body.querySelectorAll("*")) {
    if (
      ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) ||
      ["SCRIPT", "STYLE", "NOSCRIPT", "OPTION", "TITLE"].includes(el.tagName) ||
      el.closest("button:disabled, [aria-hidden=true], .sr-only") ||
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    const style = getComputedStyle(el),
      rect = el.getBoundingClientRect();
    if (rect.width < 3 || rect.height < 3) continue;
    const parents = [];
    for (let it = el; it; it = it.parentElement) parents.unshift(getComputedStyle(it));
    if (parents.some((s) => s.opacity < 1 || s.backgroundImage !== "none")) continue;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1, 1);
    for (const s of parents) {
      ctx.fillStyle = s.backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
    }
    const bg = color(),
      b = luminance(bg);
    ctx.fillStyle = style.color;
    ctx.fillRect(0, 0, 1, 1);
    const fg = color(),
      f = luminance(fg);
    const ratio = (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05);
    const fs = parseFloat(style.fontSize);
    const min = fs >= 24 || (fs >= 18.66 && +style.fontWeight >= 700) ? 3 : 4.5;
    const key = [fg.join(), bg.join(), el.className?.toString().slice(0, 23)].join();
    if (ratio < min && !seen.has(key)) {
      seen.add(key);
      problems.push([
        Math.round(ratio * 100) / 100,
        el.textContent.trim().slice(0, 14),
        el.className?.toString().slice(0, 40) ||
          el.parentElement.className?.toString().slice(0, 40),
        fg.slice(0, 3).join(),
        bg.slice(0, 3).join(),
      ]);
    }
  }
  return problems.sort((a, b) => a[0] - b[0]);
}
