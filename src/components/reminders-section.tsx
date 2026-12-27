import { BellRing, Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { daysUntil, localDay, shiftDay } from "../../electron/services/reminders.mjs";
import { useLocalDay } from "@/lib/use-local-day";
import { newId } from "@/lib/asset-types";
import { isDesktop } from "@/lib/desktop";
import { isWeb } from "@/lib/web";
import { t } from "@/lib/i18n";
import { notifyWhenAssetSaved, useAppStore } from "@/lib/store";
import type { Reminder } from "@/lib/types";
import { cn } from "@/lib/utils";
import { expiryReminderLabel, REPEAT_LABEL } from "@/lib/reminder-labels";
import { formatBilling } from "@/lib/billing";
import { Button } from "./ui/button";
import { EditorDialog } from "./ui/editor-dialog";
import { Field, Input, Select, Textarea } from "./ui/input";
import { PageSection } from "./ui/page";

const TEMPLATES: Array<[string, Reminder["repeat"], number]> = [
  ["宽带续费", "year", 7],
  ["车险续保", "year", 14],
  ["信用卡还款", "month", 3],
  ["护照到期", "none", 60],
];

function blank(title = "", repeat: Reminder["repeat"] = "none", leadDays = 3): Reminder {
  const due = new Date();
  due.setDate(due.getDate() + 7);
  return { id: newId("rem"), title, note: "", dueAt: localDay(due), repeat, leadDays };
}

/** 费用与续费页的「备忘提醒」：自己写的事项与日期，大号倒计时。 */
export function RemindersSection({ sectionId }: { sectionId: string }) {
  const reminders = useAppStore((s) => s.reminders);
  const servers = useAppStore((s) => s.servers);
  const expiring = useMemo(
    () =>
      servers
        .filter((s) => !s.demo && s.expiresAt && s.expiryReminderDays !== "off")
        .sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!)),
    [servers],
  );
  const hydrated = useAppStore((s) => s.hydrated);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [showDone, setShowDone] = useState(false);
  const today = useLocalDay();
  const [query, setQuery] = useState("");
  const active = useMemo(() => {
    const now = new Date(today + "T12:00:00");
    return reminders
      .filter((r) => !r.done)
      .map((r) => ({ r, days: daysUntil(r.dueAt, now) }))
      .sort((a, b) => a.days - b.days);
  }, [reminders, today]);
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const assets = expiring.filter((s) => matches([s.name, s.expiresAt].join(" ")));
  const memos = active.filter(({ r }) => matches([r.title, r.note, r.dueAt].join(" ")));
  const done = reminders.filter((r) => r.done);
  const hasItems = active.length + expiring.length > 0;
  if (!hydrated) return null;
  const state = useAppStore.getState();
  return (
    <PageSection
      id={sectionId}
      tabIndex={-1}
      title={t("备忘提醒")}
      description={t("查看资产到期提醒，或为其他事项新建普通提醒。")}
      aria-label={t("备忘提醒")}
      action={
        <div className="flex items-center gap-2">
          <BrowserNotifyButton />
          <Button size="sm" onClick={() => setEditing(blank())}>
            <Plus className="size-4" />
            {t("新建提醒")}
          </Button>
        </div>
      }
    >
      {(hasItems || query) && (
        <div className="mb-3 flex items-center gap-3">
          <Input
            type="search"
            placeholder={t("搜索资产名、提醒、备注或日期")}
            aria-label={t("搜索资产名、提醒、备注或日期")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="shrink-0 text-xs text-muted" aria-live="polite">
            {t("{0} 项待办", assets.length + memos.length)}
          </span>
        </div>
      )}
      {needle && !assets.length && !memos.length && (
        <div className="reminder-empty">
          <p>{t("没有匹配的待办。")}</p>
          <Button variant="outline" size="sm" onClick={() => setQuery("")}>
            {t("清空搜索")}
          </Button>
        </div>
      )}
      {assets.length > 0 && (
        <div className="reminder-grid">
          {assets.map((server) => {
            const days = daysUntil(server.expiresAt!, new Date(today + "T12:00:00"));
            return (
              <article
                key={server.id}
                data-tone={days < 0 ? "over" : days <= 7 ? "due" : "later"}
                className="reminder-card"
                aria-label={t("资产到期：{0}", server.name)}
              >
                <Countdown days={days} />
                <div className="min-w-0 flex-1">
                  <h3>{server.name}</h3>
                  <p className="reminder-meta">
                    {t("资产到期")} · {server.expiresAt} ·{" "}
                    {expiryReminderLabel(server.expiryReminderDays)}
                  </p>
                  {server.billing && (
                    <p className="reminder-note">{formatBilling(server.billing)}</p>
                  )}
                </div>
                <div className="reminder-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(event) => {
                      const {
                        x,
                        y,
                        width: w,
                        height: h,
                      } = event.currentTarget.getBoundingClientRect();
                      state.setExpanded({ kind: "server", id: server.id, origin: { x, y, w, h } });
                    }}
                  >
                    {t("查看资产")}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("编辑 {0}", server.name)}
                    onClick={() => state.openComposer("server", server.id)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {!hasItems && !needle ? (
        <div className="reminder-empty">
          <BellRing aria-hidden="true" />
          <p>{t("还没有提醒。从常见事项开始：")}</p>
          <div className="reminder-templates">
            {TEMPLATES.map(([title, repeat, lead]) => (
              <button
                key={title}
                type="button"
                onClick={() => setEditing(blank(t(title), repeat, lead))}
              >
                {t(title)} · {t(REPEAT_LABEL[repeat])}
              </button>
            ))}
          </div>
        </div>
      ) : (
        memos.length > 0 && (
          <div className="reminder-grid">
            {memos.map(({ r, days }) => (
              <article
                key={r.id}
                className="reminder-card"
                data-tone={days < 0 ? "over" : days <= r.leadDays ? "due" : "later"}
                aria-label={t("提醒 {0}", r.title)}
              >
                <Countdown days={days} />
                <div className="min-w-0 flex-1">
                  <h3>{r.title}</h3>
                  <p className="reminder-meta">
                    {t("普通提醒")} · {r.dueAt} · {t(REPEAT_LABEL[r.repeat])} ·{" "}
                    {t("提前 {0} 天提醒", r.leadDays)}
                  </p>
                  {r.note && <p className="reminder-note">{r.note}</p>}
                </div>
                <div className="reminder-actions">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("完成 {0}", r.title)}
                    title={
                      r.repeat === "none"
                        ? t("完成")
                        : t("完成这一次，顺延到 {0}", shiftDay(r.dueAt, r.repeat))
                    }
                    onClick={() => {
                      const before = r;
                      state.completeReminder(r.id);
                      const after = useAppStore.getState().reminders.find((x) => x.id === r.id);
                      toast.success(
                        after?.done
                          ? t("已完成「{0}」", r.title)
                          : t("已完成，下次 {0}", after?.dueAt ?? ""),
                        {
                          action: {
                            label: t("撤销"),
                            onClick: () => useAppStore.getState().upsertReminder(before),
                          },
                        },
                      );
                    }}
                  >
                    <Check className="size-4" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("编辑 {0}", r.title)}
                    onClick={() => setEditing(r)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )
      )}
      {done.length > 0 && (
        <div className="reminder-done">
          <button type="button" className="section-link" onClick={() => setShowDone((v) => !v)}>
            {showDone ? t("收起已完成") : t("已完成 {0} 项", done.length)}
          </button>
          {showDone && (
            <ul>
              {done.map((r) => (
                <li key={r.id}>
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="text-2xs text-subtle">{r.doneAt ?? r.dueAt}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("恢复 {0}", r.title)}
                    onClick={() => state.upsertReminder({ ...r, done: false, doneAt: undefined })}
                  >
                    <RotateCcw className="size-4" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="danger-ghost"
                    aria-label={t("删除 {0}", r.title)}
                    onClick={() => state.removeReminder(r.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {editing && <ReminderEditor reminder={editing} onClose={() => setEditing(null)} />}
    </PageSection>
  );
}

export function ReminderEditor({ reminder, onClose }: { reminder: Reminder; onClose: () => void }) {
  const exists = useAppStore((s) => s.reminders.some((r) => r.id === reminder.id));
  const [form, setForm] = useState(reminder);
  const set = <K extends keyof Reminder>(key: K, value: Reminder[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  return (
    <EditorDialog title={exists ? t("编辑提醒") : t("新建提醒")} onClose={onClose}>
      <form
        className="reminder-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            useAppStore.getState().upsertReminder({ ...form, title: form.title.trim() });
            notifyWhenAssetSaved(t("已保存提醒「{0}」", form.title.trim()));
            onClose();
          } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error));
          }
        }}
      >
        <Field label={t("提醒什么")}>
          <Input
            aria-label={t("提醒什么")}
            required
            autoFocus
            maxLength={80}
            placeholder={t("例如：宽带续费")}
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("日期")}>
            <Input
              aria-label={t("日期")}
              type="date"
              required
              value={form.dueAt}
              onChange={(e) => set("dueAt", e.target.value)}
            />
          </Field>
          <Field label={t("重复")}>
            <Select
              aria-label={t("重复")}
              value={form.repeat}
              onValueChange={(v) => set("repeat", v as Reminder["repeat"])}
              options={Object.entries(REPEAT_LABEL).map(([value, label]) => ({
                value,
                label: t(label),
              }))}
            />
          </Field>
        </div>
        <Field label={t("提前几天提醒")}>
          <Select
            aria-label={t("提前几天提醒")}
            value={String(form.leadDays)}
            onValueChange={(v) => set("leadDays", Number(v))}
            options={[0, 1, 3, 7, 14, 30, 60].map((d) => ({
              value: String(d),
              label: d === 0 ? t("当天") : t("提前 {0} 天", d),
            }))}
          />
        </Field>
        <Field label={t("备注")}>
          <Textarea
            aria-label={t("备注")}
            maxLength={1000}
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
          />
        </Field>
        <p className="text-2xs text-subtle">
          {isWeb()
            ? t(
                "打开页面时会弹浏览器通知；在「设置 → 提醒推送」里配置后，服务器会按时推送到微信或 Telegram，浏览器关着也能收到。",
              )
            : t(
                "桌面版会弹系统通知，也可以在「设置 → 邮件推送」里推送到微信或 Telegram；网页版在打开时提醒。",
              )}
        </p>
        <div className={cn("flex gap-2", exists ? "justify-between" : "justify-end")}>
          {exists && (
            <Button
              type="button"
              variant="danger-ghost"
              onClick={() => {
                useAppStore.getState().removeReminder(reminder.id);
                toast.success(t("已删除提醒"), {
                  action: {
                    label: t("撤销"),
                    onClick: () => useAppStore.getState().upsertReminder(reminder),
                  },
                });
                onClose();
              }}
            >
              <Trash2 className="size-4" />
              {t("删除")}
            </Button>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("取消")}
            </Button>
            <Button type="submit" disabled={!form.title.trim() || !form.dueAt}>
              {t("保存")}
            </Button>
          </div>
        </div>
      </form>
    </EditorDialog>
  );
}

/** 网页版：请求浏览器通知权限，打开页面时按时提醒。 */
function BrowserNotifyButton() {
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  if (isDesktop() || permission !== "default") return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => void Notification.requestPermission().then((p) => setPermission(p))}
    >
      <BellRing className="size-4" />
      {t("开启浏览器通知")}
    </Button>
  );
}

function Countdown({ days }: { days: number }) {
  return (
    <div className="reminder-count">
      <strong>{days === 0 ? t("今天") : Math.abs(days)}</strong>
      {days !== 0 && <span>{days > 0 ? t("天后") : t("天前到期")}</span>}
    </div>
  );
}
