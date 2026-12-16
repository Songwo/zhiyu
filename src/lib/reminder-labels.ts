import { t } from "./i18n";
import type { Reminder, Server } from "./types";

export function expiryReminderLabel(days: Server["expiryReminderDays"]) {
  if (days === "off") return t("到期提醒已关闭");
  if (days === undefined) return t("到期提醒跟随全局设置");
  return days === 0 ? t("到期当天提醒") : t("提前 {0} 天提醒", days);
}

export const REPEAT_LABEL: Record<Reminder["repeat"], string> = {
  none: "不重复",
  week: "每周",
  month: "每月",
  year: "每年",
};

/** 倒计时文字：今天 / N 天后 / 已过期 N 天。 */
export function countdown(days: number) {
  return days === 0 ? t("今天") : days > 0 ? t("{0} 天后", days) : t("已过期 {0} 天", -days);
}
