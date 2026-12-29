import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

/** 只从把手开始，按行预览，松手后才改变设置。边缘滚动也使用缩放后的实际尺寸。 */
export function useRowDrag(paneSelector: string) {
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  return (event: ReactPointerEvent<HTMLButtonElement>, commit: (index: number) => void) => {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return;
    const grip: HTMLButtonElement = event.currentTarget;
    const row = grip.closest("li");
    const pane = grip.closest<HTMLElement>(paneSelector);
    const list = row?.parentElement;
    if (!row || !pane || !list || list.childElementCount < 2) return;
    const rows = Array.from(list.querySelectorAll("li"));
    const from = rows.indexOf(row);
    if (from < 0) return;
    const { pointerId, clientY: start } = event;
    const boxes = rows.map((el) => el.getBoundingClientRect());
    const top = pane.scrollTop;
    const bounds = pane.getBoundingClientRect();
    const scale = bounds.height / pane.offsetHeight;
    const height = boxes[from].height;
    const first = boxes[0].top - boxes[from].top;
    const last = boxes[boxes.length - 1].bottom - boxes[from].bottom;
    const controller = new AbortController();
    const { signal } = controller;
    let frame = 0;
    let target = from;
    let active = false;
    let y = start;

    const preview = () => {
      if (!active) return;
      const delta = Math.max(first, Math.min(last, y - start + (pane.scrollTop - top) * scale));
      const edge = delta < 0 ? boxes[from].top + delta : boxes[from].bottom + delta;
      row.style.setProperty("--move-y", String(delta / scale) + "px");
      let index = from;
      for (let i = 0; i < boxes.length; i++) {
        if (i < from && edge < boxes[i].top + boxes[i].height / 2) {
          index = i;
          break;
        }
        if (i > from && edge > boxes[i].top + boxes[i].height / 2) index = i;
      }
      if (index === target) return;
      target = index;
      rows.forEach((el, i) => {
        if (i === from) return;
        const shift = i >= index && i < from ? height : i <= index && i > from ? -height : 0;
        el.style.setProperty("--move-y", String(shift / scale) + "px");
      });
    };
    const scroll = () => {
      frame = 0;
      const distance =
        y < bounds.top + 36 ? y - bounds.top - 36 : Math.max(0, y - bounds.bottom + 36);
      const before = pane.scrollTop;
      if (distance)
        pane.scrollTop += Math.sign(distance) * Math.min(12, Math.ceil(Math.abs(distance) / 4));
      preview();
      if (before !== pane.scrollTop) frame = requestAnimationFrame(scroll);
    };
    const finish = (save = false) => {
      controller.abort();
      cancelAnimationFrame(frame);
      cancel.current = null;
      if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
      delete list.dataset.drag;
      delete row.dataset.lifted;
      for (const el of rows) el.style.removeProperty("--move-y");
      if (save && target !== from) commit(target);
    };
    const stop = () => finish(false);
    cancel.current = stop;
    grip.setPointerCapture(pointerId);
    grip.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== pointerId) return;
        y = e.clientY;
        if (!active && Math.abs(y - start) < 4) return;
        active = true;
        list.dataset.drag = "true";
        row.dataset.lifted = "true";
        if (!frame) frame = requestAnimationFrame(scroll);
      },
      { signal },
    );
    grip.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== pointerId) return;
        y = e.clientY;
        preview();
        finish(active && e.clientX >= bounds.left && e.clientX <= bounds.right);
      },
      { signal },
    );
    grip.addEventListener("lostpointercapture", stop, { signal });
    grip.addEventListener("pointercancel", stop, { signal });
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("resize", stop, { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          stop();
        }
      },
      { capture: true, signal },
    );
  };
}
