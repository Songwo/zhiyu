import { useSyncExternalStore } from "react";
import { localDay } from "../../electron/services/reminders.mjs";

const subscribers = new Set<() => void>();
let timer: number;

function readDay() {
  return localDay(new Date());
}

function refresh() {
  window.clearTimeout(timer);
  for (const listener of subscribers) listener();
  // 同一窗口只设一个定时器。午夜主动切换，白天每分钟检查系统时间调整。
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  timer = window.setTimeout(refresh, Math.min(60_000, midnight.getTime() - now.getTime() + 10));
}

function subscribe(listener: () => void) {
  if (!subscribers.size) {
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    refresh();
  }
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size) {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    }
  };
}

export function useLocalDay() {
  return useSyncExternalStore(subscribe, readDay, readDay);
}
