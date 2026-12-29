import {
  SETTINGS_GROUPS,
  settingsLabel,
  type AppearanceControl,
  type SettingsTab,
} from "@/lib/settings-directory";
import { QuickNavSettings } from "./quick-nav-settings";
import { SettingsNav } from "./settings-nav";
import { AssetChangePrompt, ClearAssetButton } from "./asset-data-actions";
import { exportAssetFile, useAssetImport } from "@/lib/asset-files";
import { vaultApi } from "@/lib/vault-api";
import {
  ArrowLeft,
  Check,
  ExternalLink,
  FolderOpen,
  Loader2,
  Lock,
  Fingerprint,
  Monitor,
  Moon,
  ScrollText,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { CalendarExport, DesktopSettings } from "./operations-panel";
import { AgentSettings } from "./agent-settings";
import { StorageSettings } from "./storage-settings";
import { BackupSettings } from "./backup-settings";
import { MailPushSettings } from "./mail-push-settings";
import { WebPushSettings } from "./web-push-settings";
import { ExtensionSettings } from "./extension-settings";
import { AppUpdatePanel } from "./app-update-panel";
import { ProfileForm } from "./onboarding";
import { WebAccountSettings } from "./web-account-settings";
import { WebSecuritySettings } from "./web-security-settings";
import { SyncSettings } from "./sync-settings";
import { hostBridge, openExternal } from "@/lib/web-bridge";
import { PrimaryIdentityPanel } from "./primary-identity-panel";
import { Field, Input, Select } from "./ui/input";
import { RELEASES } from "@/lib/changelog";
import { desktop, type AppInfo } from "@/lib/desktop";
import { isWeb } from "@/lib/web";
import { usePresence } from "@/lib/motion";
import {
  ACCENTS,
  useSettings,
  ZOOM_PERCENTS,
  type Accent,
  type ZoomPercent,
  type ThemeChoice,
} from "@/lib/settings";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useVault } from "@/lib/vault-state";
import { t, type LocaleChoice } from "@/lib/i18n";
import { TERMINAL_CURSORS, TERMINAL_FONTS, TERMINAL_THEMES } from "@/lib/terminal-appearance.mjs";
import type { MotionMode } from "@/lib/motion-policy.mjs";
import { EditorDialog } from "./ui/editor-dialog";

const MotionPreview = lazy(() =>
  import("./motion-preview").then((module) => ({ default: module.MotionPreview })),
);

const IntegrationsSettings = lazy(() =>
  import("./integrations/integrations-settings").then((module) => ({
    default: module.IntegrationsSettings,
  })),
);

/** 右上角的设置弹窗：所有分页同一尺寸（与「云服务与探针」一致），切换分页时窗口不跳动。 */
export function Settings() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const { mounted, shown } = usePresence(open, 180);

  useEffect(() => {
    const show = (tab: SettingsTab) => () => {
      const state = useAppStore.getState();
      state.setSettingsTab(tab);
      // 已经在设置页里时就地切换分页，不再叠一层弹窗。
      if (!state.settingsPage) setOpen(true);
    };
    const showProfile = show("profile");
    const showIntegrations = show("integrations");
    window.addEventListener("settings:profile", showProfile);
    window.addEventListener("settings:integrations", showIntegrations);
    return () => {
      window.removeEventListener("settings:profile", showProfile);
      window.removeEventListener("settings:integrations", showIntegrations);
    };
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector('.editor-dialog, [role="alertdialog"]')
      )
        setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <button
        type="button"
        aria-label={t("关闭设置")}
        className="anim-scrim absolute inset-0 bg-scrim"
        data-shown={shown}
        onClick={() => setOpen(false)}
      />
      <div
        data-shown={shown}
        role="dialog"
        aria-modal="true"
        aria-label={t("设置")}
        className="settings-dialog anim-panel relative z-10 flex w-full overflow-hidden rounded-2xl bg-card shadow-float"
      >
        <SettingsBody
          header={
            <div className="sticky top-0 z-10 flex items-center justify-end bg-card/90 px-3 py-2 backdrop-blur">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("关闭")}
                onClick={() => setOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
          }
        />
      </div>
    </div>
  );
}

/**
 * 头像菜单进入的系统设置：主内容区里的一页，左侧分组导航、右侧内容，
 * 顶部返回原页面；后退、Esc 都先回到原页面。
 */
export function SettingsPage() {
  const open = useAppStore((s) => s.settingsPage);
  const close = useAppStore((s) => s.closeSettingsPage);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], .editor-dialog')) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
  if (!open) return null;
  return (
    <section className="settings-page" aria-label={t("设置")}>
      <div className="detail-bar">
        <button type="button" className="detail-back" onClick={close}>
          <ArrowLeft aria-hidden="true" />
          <span>{t("返回")}</span>
        </button>
      </div>
      <header className="settings-page-head">
        <h1>{t("系统设置")}</h1>
        <p>{t("外观、连接、数据与安全，都在这里调整。")}</p>
      </header>
      <div className="settings-page-panel">
        <SettingsBody />
      </div>
    </section>
  );
}

function SettingsBody({ header }: { header?: ReactNode }) {
  const tab = useAppStore((s) => s.settingsTab) as SettingsTab;
  const setTab = useAppStore((s) => s.setSettingsTab);
  const focus = useAppStore((s) => s.settingsFocus);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== "appearance" || !focus) return;
    // 等待页面自己的滚动复位和搜索框卸载，再定位到当前选项。
    const frame = requestAnimationFrame(() => {
      const state = useAppStore.getState();
      if (state.settingsFocus !== focus || state.settingsTab !== tab) return;
      const section = content.current?.querySelector<HTMLElement>(`[data-appearance="${focus}"]`);
      const control =
        section?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:enabled') ??
        section?.querySelector<HTMLButtonElement>("button:enabled");
      if (section && control && !state.commandOpen && (state.settingsPage || state.settingsOpen)) {
        const target = section.offsetHeight > window.innerHeight * 0.65 ? control : section;
        target.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
        control.focus({ preventScroll: true });
      }
      setTab(tab);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus, tab, setTab]);
  return (
    <>
      <div className="settings-mobile-nav">
        <Select
          aria-label={t("设置分类")}
          value={tab}
          onValueChange={setTab}
          options={SETTINGS_GROUPS.flatMap((group) =>
            group.tabs.map((entry) => ({
              value: entry.id,
              label: t(settingsLabel(entry, isWeb())),
              description: t(group.title),
            })),
          )}
        />
      </div>
      <SettingsNav tab={tab} select={setTab} />

      <div ref={content} className="settings-content min-w-0 flex-1 overflow-y-auto">
        {header}
        <div key={tab} className="settings-content-body px-6 pb-8">
          {tab === "profile" &&
            (desktop() ? (
              <div className="space-y-6">
                <PrimaryIdentityPanel />
                <ProfileForm />
              </div>
            ) : (
              <div className="space-y-6">
                {isWeb() && <PrimaryIdentityPanel />}
                <ProfileForm />
                {isWeb() && <WebAccountSettings />}
                {isWeb() && <WebSecuritySettings />}
              </div>
            ))}
          {tab === "appearance" && <Appearance />}
          {tab === "terminal" && <TerminalSettings />}
          {tab === "monitoring" && <Monitoring />}
          {tab === "integrations" && (
            <Suspense fallback={<p>{t("正在加载…")}</p>}>
              <IntegrationsSettings />
            </Suspense>
          )}
          {tab === "vault" && <VaultSection />}
          {tab === "data" && (
            <>
              <DataSection />
              <BackupSettings />
            </>
          )}
          {tab === "sync" && <SyncSettings />}
          {tab === "agent" && <AgentSettings />}
          {tab === "mail-push" &&
            (isWeb() ? (
              <div className="space-y-8">
                <WebPushSettings />
                <MailPushSettings />
              </div>
            ) : (
              <MailPushSettings />
            ))}
          {tab === "extension" && <ExtensionSettings />}
          {tab === "storage" && <StorageSettings />}
          {tab === "about" && <About />}
          {tab === "changelog" && <Changelog />}
        </div>
      </div>
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {hint && <p className="mt-1 text-meta leading-relaxed text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
  control,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  control?: AppearanceControl;
}) {
  return (
    <div
      data-appearance={control}
      className="settings-option-row flex items-center gap-4 border-b border-line py-3 last:border-b-0"
    >
      <div className="min-w-0 flex-1">
        <div className="text-meta font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-2xs leading-relaxed text-subtle">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function AccentPicker() {
  const accent = useSettings((s) => s.accent);
  const setAccent = useSettings((s) => s.setAccent);
  const labels: Record<Accent, string> = {
    stone: t("暖灰"),
    pine: t("松绿"),
    graphite: t("石墨"),
    clay: t("陶土"),
  };
  return (
    <div data-appearance="accent" className="border-b border-line py-4">
      <div className="text-meta font-medium">{t("界面配色")}</div>
      <div className="accent-choices" role="group" aria-label={t("界面配色")}>
        {ACCENTS.map((id) => (
          <button
            key={id}
            type="button"
            data-swatch={id}
            aria-pressed={accent === id}
            onClick={() => setAccent(id)}
          >
            <span aria-hidden="true">{accent === id && <Check strokeWidth={3} />}</span>
            {labels[id]}
          </button>
        ))}
      </div>
    </div>
  );
}

const THEMES: Array<{ id: ThemeChoice; label: string; icon: LucideIcon }> = [
  { id: "system", label: "跟随系统", icon: Monitor },
  { id: "light", label: "浅色", icon: Sun },
  { id: "dark", label: "深色", icon: Moon },
];

/** 同一份缩略图同时展示明暗配色，预览不改变文档主题，也无需加载实际资产。 */
function ThemePreview({ mode }: { mode: ThemeChoice }) {
  return (
    <span className="theme-preview" aria-hidden="true">
      {(["light", "dark"] as const).map((tone) =>
        mode === "system" || mode === tone ? (
          <span className="theme-sample" key={tone} data-tone={tone}>
            <svg viewBox="0 0 212 82" fill="none" focusable="false">
              <rect
                x="1"
                y="1"
                width="210"
                height="88"
                rx="7"
                fill="var(--sample-bg)"
                stroke="var(--sample-line)"
              />
              <path d="M8 2H48V82H2V8Q2 2 8 2" fill="var(--sample-card)" />
              <g fill="var(--sample-accent)">
                <rect x="9" y="10" width="8" height="8" rx="3" />
                <rect x="6" y="26" width="37" height="10" rx="3" opacity=".16" />
                <rect x="10" y="30" width="23" height="2" rx="1" />
                <rect x="175" y="10" width="26" height="10" rx="3" fill="var(--sample-action)" />
              </g>
              <path
                d="M22 14H35M60 15H94"
                stroke="var(--sample-text)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M11 43H34M11 54H38M11 65H30"
                stroke="var(--sample-line)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <g fill="var(--sample-card)" stroke="var(--sample-line)" strokeWidth=".7">
                <rect x="57" y="29" width="70" height="46" rx="5" />
                <rect x="134" y="29" width="67" height="46" rx="5" />
              </g>
              <circle cx="76" cy="52" r="11" stroke="var(--sample-line)" strokeWidth="4" />
              <path d="M76 41A11 11 0 0 1 84 60" stroke="#eca442" strokeWidth="4" />
              <path
                d="M96 45H115M96 52H109M96 59H113"
                stroke="var(--sample-line)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M146 64V55M157 64V45M168 64V49M179 64V39M190 64V43"
                stroke="var(--sample-accent)"
                strokeWidth="6"
                strokeLinecap="round"
              />
            </svg>
          </span>
        ) : null,
      )}
    </span>
  );
}

function Appearance() {
  const guideHidden = useSettings((s) => s.quickStartHidden);
  const setGuideHidden = useSettings((s) => s.setQuickStartHidden);
  const motionMode = useSettings((s) => s.motionMode);
  const setMotionMode = useSettings((s) => s.setMotionMode);
  const [previewOpen, setPreviewOpen] = useState(false);
  const zoomPercent = useSettings((s) => s.zoomPercent);
  const zoomReady = useSettings((s) => s.zoomReady);
  const setZoomPercent = useSettings((s) => s.setZoomPercent);
  const [zoomBusy, setZoomBusy] = useState(false);
  const [zoomError, setZoomError] = useState<string | null>(null);
  const changeZoom = async (value: ZoomPercent) => {
    setZoomBusy(true);
    setZoomError(null);
    try {
      await setZoomPercent(value);
    } catch (error) {
      setZoomError(error instanceof Error ? error.message : String(error));
    } finally {
      setZoomBusy(false);
    }
  };
  const language = useSettings((s) => s.language);
  const setLanguage = useSettings((s) => s.setLanguage);
  const theme = useSettings((s) => s.theme);
  const resolved = useSettings((s) => s.resolved);
  const setTheme = useSettings((s) => s.setTheme);

  return (
    <Section title={t("外观")}>
      <Row label={t("语言")} control="language">
        <Select
          className="w-36 text-meta"
          aria-label={t("语言")}
          value={language}
          onValueChange={(value) => setLanguage(value as LocaleChoice)}
          options={[
            { value: "system", label: t("跟随系统") },
            { value: "zh", label: "简体中文" },
            { value: "en", label: "English" },
          ]}
        />
      </Row>
      <Row
        label={t("界面动效")}
        control="motion"
        hint={t("完整动效自动遵循系统的减少动态效果设置，修改后立即生效。")}
      >
        <Select
          className="w-36 text-meta"
          aria-label={t("界面动效")}
          value={motionMode}
          onValueChange={(value) => setMotionMode(value as MotionMode)}
          options={[
            { value: "full", label: t("完整动效") },
            { value: "reduced", label: t("轻量动效") },
            { value: "off", label: t("关闭动效") },
          ]}
        />
      </Row>
      <div className="settings-option-row flex items-center justify-between gap-3 border-b border-line py-3">
        <span className="text-meta text-muted">{t("体验关联展开、卡片翻转与步骤衔接")}</span>
        <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
          {t("预览动效")}
        </Button>
      </div>
      {previewOpen && (
        <EditorDialog title={t("知屿动效预览")} onClose={() => setPreviewOpen(false)}>
          <Suspense fallback={<p className="p-5 text-sm text-muted">{t("正在加载…")}</p>}>
            <MotionPreview />
          </Suspense>
        </EditorDialog>
      )}
      <div data-appearance="zoom" className="border-b border-line py-3">
        <div className="text-meta font-medium">{t("界面大小")}</div>
        <p className="mt-1 text-2xs leading-relaxed text-muted">
          {t("调整文字与控件大小，不改变系统显示设置。")}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t("界面大小")} className="flex flex-wrap gap-2">
            {ZOOM_PERCENTS.map((value) => (
              <Button
                key={value}
                variant={zoomPercent === value ? "solid" : "outline"}
                size="sm"
                aria-pressed={zoomPercent === value}
                disabled={!zoomReady || zoomBusy}
                onClick={() => void changeZoom(value)}
              >
                {value}%
              </Button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!zoomReady || zoomBusy || zoomPercent === 100}
            onClick={() => void changeZoom(100)}
          >
            {t("恢复默认大小")}
          </Button>
        </div>
        <p className="mt-2 text-2xs text-muted">
          {t("快捷键：Ctrl / ⌘ + 加减号调整，Ctrl / ⌘ + 0 恢复 100%。")}
        </p>
        {zoomError && (
          <p role="alert" className="mt-2 text-meta text-crit">
            {t("界面大小设置失败：{0}", zoomError)}
          </p>
        )}
      </div>
      <div className="mt-4 text-meta font-medium">{t("界面主题")}</div>
      <div
        role="group"
        aria-label={t("界面主题")}
        className="theme-choices mt-3"
        data-appearance="theme"
      >
        {THEMES.map((option) => {
          const on = theme === option.id;
          const Icon = option.icon;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              className={cn("theme-option", on && "theme-option-on")}
              onClick={() => setTheme(option.id)}
            >
              <ThemePreview mode={option.id} />
              <span className="theme-caption text-meta font-medium">
                <Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />
                <span>{t(option.label)}</span>
                {on && <Check className="ms-auto size-4" strokeWidth={2.6} aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </div>
      {theme === "system" && (
        <p className="mt-3 text-2xs text-subtle">
          {t(
            "当前系统为{0}，主题会跟着系统一起切换。",
            resolved === "dark" ? t("深色") : t("浅色"),
          )}
        </p>
      )}
      <AccentPicker />
      <Row label={t("快速开始")} control="guide" hint={t("在总览显示未完成的新手步骤。")}>
        <Select
          className="w-36 text-meta"
          aria-label={t("快速开始")}
          value={guideHidden ? "hide" : "show"}
          onValueChange={(value) => setGuideHidden(value === "hide")}
          options={[
            { value: "show", label: t("显示") },
            { value: "hide", label: t("隐藏") },
          ]}
        />
      </Row>
      <QuickNavSettings />
      <DesktopSettings />
    </Section>
  );
}

function TerminalSettings() {
  const appearance = useSettings((s) => s.terminalAppearance);
  const setAppearance = useSettings((s) => s.setTerminalAppearance);
  const hasSession = useAppStore((s) => Boolean(s.sshServerId));
  return (
    <Section title={t("终端")} hint={t("统一调整所有终端会话的阅读外观，修改后即时生效。")}>
      <Row label={t("终端配色")} hint={t("默认与软件主题保持一致，也可单独选择柔和配色。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端配色")}
          value={appearance.theme}
          onValueChange={(value) => setAppearance({ theme: value as typeof appearance.theme })}
          options={Object.entries(TERMINAL_THEMES).map(([value, label]) => ({
            value,
            label: t(label),
          }))}
        />
      </Row>
      <Row label={t("终端字体")} hint={t("未安装所选字体时，自动使用系统等宽字体。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端字体")}
          value={appearance.font}
          onValueChange={(value) => setAppearance({ font: value as typeof appearance.font })}
          options={Object.entries(TERMINAL_FONTS).map(([value, font]) => ({
            value,
            label: font.label,
          }))}
        />
      </Row>
      <Row label={t("终端字号")} hint={t("只调整命令和输出文字，不影响其他界面。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("终端字号")}
          value={String(appearance.fontSize)}
          onValueChange={(value) => setAppearance({ fontSize: Number(value) })}
          options={Array.from({ length: 12 }, (_, index) => ({
            value: String(index + 11),
            label: `${index + 11} px`,
          }))}
        />
      </Row>
      <Row label={t("光标样式")} hint={t("终端失去焦点时光标会变暗，便于确认输入位置。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("光标样式")}
          value={appearance.cursorStyle}
          onValueChange={(value) =>
            setAppearance({ cursorStyle: value as typeof appearance.cursorStyle })
          }
          options={Object.entries(TERMINAL_CURSORS).map(([value, label]) => ({
            value,
            label: t(label),
          }))}
        />
      </Row>
      <Row label={t("光标闪烁")} hint={t("关闭后光标保持常亮，减少闪烁干扰。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("光标闪烁")}
          value={appearance.cursorBlink ? "on" : "off"}
          onValueChange={(value) => setAppearance({ cursorBlink: value === "on" })}
          options={[
            { value: "off", label: t("常亮") },
            { value: "on", label: t("闪烁") },
          ]}
        />
      </Row>
      <Row label={t("输出跟随")} hint={t("上翻历史或选择文字时暂停跟随，随时可回到最新输出。")}>
        <Select
          className="w-40 text-meta"
          aria-label={t("输出跟随")}
          value={appearance.autoFollow ? "on" : "off"}
          onValueChange={(value) => setAppearance({ autoFollow: value === "on" })}
          options={[
            { value: "on", label: t("自动跟随") },
            { value: "off", label: t("锁定滚动") },
          ]}
        />
      </Row>
      <Row
        label={t("历史输出行数")}
        hint={t("达到上限后仅移除最旧的输出，避免长时间运行占用过多内存。")}
      >
        <Select
          className="w-40 text-meta"
          aria-label={t("历史输出行数")}
          value={String(appearance.scrollback)}
          onValueChange={(value) => setAppearance({ scrollback: Number(value) })}
          options={[1000, 5000, 10000, 20000].map((value) => ({
            value: String(value),
            label: t("{0} 行", value),
          }))}
        />
      </Row>
      <p className="mt-4 text-2xs leading-relaxed text-muted">
        {t(
          "离开终端或关闭窗口到托盘会保留会话，并通过 SSH 心跳保活。显式断开、锁定密钥库或完全退出程序时结束连接。",
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const store = useAppStore.getState();
            store.setSettingsOpen(false);
            store.openSsh(store.sshServerId || "__terminal_preview__");
          }}
        >
          {t(hasSession ? "返回终端" : "查看终端效果")}
        </Button>
        <span className="text-2xs text-muted">
          {t("仅在本机保存，不影响服务器或远程编辑器的配置。")}
        </span>
      </div>
    </Section>
  );
}

function Monitoring() {
  const minutes = useSettings((s) => s.serverMonitorMinutes);
  const ready = useSettings((s) => s.monitorReady);
  const setMinutes = useSettings((s) => s.setServerMonitorMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      await setMinutes(Number(value));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={t("监控采集")} hint={t("按需要选择采集频率，最近的结果会在所选周期内复用。")}>
      <Field label={t("服务器自动采集")}>
        <Select
          aria-label={t("服务器自动采集")}
          value={String(minutes)}
          disabled={!ready || busy}
          onValueChange={(value) => void save(value)}
          options={[
            { value: "0", label: t("仅手动刷新") },
            ...[1, 5, 15, 30, 60].map((n) => ({ value: String(n), label: t("每 {0} 分钟", n) })),
          ]}
        />
      </Field>
      <p className="mt-3 text-meta leading-relaxed text-muted">
        {t(
          "自动采集仅在窗口可见且密钥库已解锁时进行。手动刷新按钮始终可用；本机 AI 用量监控独立运行，不受此设置影响。",
        )}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-meta text-crit">
          {error}
        </p>
      )}
    </Section>
  );
}

function VaultSection() {
  const vault = vaultApi();
  const exists = useVault((s) => s.exists);
  const unlocked = useVault((s) => s.unlocked);
  const lock = useVault((s) => s.lock);
  const refresh = useVault((s) => s.refresh);
  const requireVault = useVault((s) => s.require);

  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [biometric, setBiometric] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [biometricBusy, setBiometricBusy] = useState(false);

  useEffect(() => {
    if (!vault?.biometricStatus || !exists) return;
    let current = true;
    void vault
      .biometricStatus()
      .then((status) => {
        if (current) setBiometric(status);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [vault, exists]);

  if (!vault) {
    return (
      <Section title={t("密钥库")} hint={t("浏览器预览没有密钥库；桌面版才会加密保存凭据。")}>
        <p className="text-meta text-muted">—</p>
      </Section>
    );
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPw !== confirmPw) {
      setError(t("两次输入的新主密码不一致"));
      return;
    }
    setBusy(true);
    try {
      const res = await vault!.changePassword(oldPw, newPw);
      setBiometric((status) => status && { ...status, enabled: false });
      await refresh();
      setOldPw("");
      setNewPw("");
      setConfirmPw("");
      toast(t("主密码已更新，{0} 条凭据已重新加密", res.count));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBiometric() {
    if (!vault || !biometric) return;
    setBiometricBusy(true);
    try {
      if (biometric.enabled) await vault.biometricDisable?.();
      else await vault.biometricEnable?.();
      setBiometric(await vault.biometricStatus!());
      toast.success(t(biometric.enabled ? "Touch ID 解锁已关闭" : "Touch ID 解锁已开启"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBiometricBusy(false);
    }
  }

  return (
    <>
      <Section title={t("密钥库")} hint={t("SSH 凭据、各服务账号密码与密钥完整值都存在这里。")}>
        <Row label={t("状态")} hint={exists ? undefined : t("第一次保存凭据时会让你设置主密码。")}>
          <span className={cn("chip", unlocked ? "chip-ok" : "chip-mute")}>
            {exists ? (unlocked ? t("已解锁") : t("已锁定")) : t("尚未创建")}
          </span>
        </Row>
        <Row label={t("锁定")} hint={t("锁定后内存中的密钥立即丢弃，再次读取需要重新输入主密码。")}>
          {unlocked ? (
            <Button variant="outline" size="sm" onClick={() => void lock()}>
              <Lock className="size-3.5" />

              {t("立即锁定")}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={!exists}
              onClick={() => void requireVault(t("解锁后可以修改主密码或读取已保存的凭据。"))}
            >
              {t("解锁")}
            </Button>
          )}
        </Row>
        {(biometric?.available || biometric?.enabled) && exists && (
          <Row
            label={t("Touch ID 解锁")}
            hint={t(
              "仅在这台 Mac 保存受系统钥匙串保护的解锁材料。开启时需验证指纹；主密码始终可用。",
            )}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={biometricBusy || (!biometric.enabled && !unlocked)}
              onClick={() => void toggleBiometric()}
            >
              {biometricBusy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Fingerprint className="size-3.5" />
              )}
              {t(biometric.enabled ? "关闭 Touch ID" : "开启 Touch ID")}
            </Button>
          </Row>
        )}
      </Section>

      {exists && (
        <Section
          title={t("修改主密码")}
          hint={t("换密码会用新密钥把每一条凭据重新加密一遍，全部成功后才落盘。")}
        >
          <form onSubmit={changePassword} className="space-y-3">
            <Field label={t("当前主密码")}>
              <Input
                type="password"
                value={oldPw}
                autoComplete="current-password"
                onChange={(e) => setOldPw(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("新主密码")}>
                <Input
                  type="password"
                  value={newPw}
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  onChange={(e) => setNewPw(e.target.value)}
                />
              </Field>
              <Field label={t("再输一次")}>
                <Input
                  type="password"
                  value={confirmPw}
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  onChange={(e) => setConfirmPw(e.target.value)}
                />
              </Field>
            </div>
            {error && <p className="text-meta text-crit">{error}</p>}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy || oldPw.length < 6 || newPw.length < 10}>
                {busy && <Loader2 className="size-3.5 animate-spin" />}

                {t("更新主密码")}
              </Button>
              <span className="text-2xs text-subtle">
                {t("忘记主密码无法找回，凭据需要重新录入。")}
              </span>
            </div>
          </form>
        </Section>
      )}
    </>
  );
}

function DataSection() {
  const bridge = desktop();
  const importer = useAssetImport();
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void hostBridge()
      ?.info()
      .then(setInfo)
      .catch(() => {});
  }, []);

  return (
    <Section title={t("数据")} hint={t("资产记录是明文 JSON，凭据在同目录下单独加密保存。")}>
      <Row label={t("导出提醒日历")}>
        <CalendarExport />
      </Row>
      {info && (
        <Row
          label={t(info.web ? "服务器资料目录" : "数据目录")}
          hint={
            info.web ? t("{0}（Docker 部署时是挂载的 ./zhiyu-data）", info.userData) : info.userData
          }
        >
          {bridge && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                bridge
                  ?.openDataDir()
                  .catch((err) => toast(err instanceof Error ? err.message : t("无法打开目录")))
              }
            >
              <FolderOpen className="size-3.5" />

              {t("打开")}
            </Button>
          )}
        </Row>
      )}
      <Row
        label={t("导出 JSON")}
        hint={t("快照是明文文件，可能包含敏感字段。完整迁移请使用下方的加密备份。")}
      >
        <Button variant="outline" size="sm" onClick={exportAssetFile}>
          {t("导出")}
        </Button>
      </Row>
      <Row label={t("导入 JSON")} hint={t("选择文件后可先对照资产数量，确认后才会替换。")}>
        <Button variant="outline" size="sm" onClick={importer.choose}>
          {t("导入")}
        </Button>
        {importer.pending && (
          <AssetChangePrompt pending={importer.pending} close={importer.close} />
        )}
      </Row>
      <Row
        label={t("清空资产记录")}
        hint={t("移除资产、关联、提醒和活动记录。文档和独立加密凭据保留。")}
      >
        <ClearAssetButton />
      </Row>
    </Section>
  );
}

function About() {
  const bridge = desktop();
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void hostBridge()
      ?.info()
      .then(setInfo)
      .catch(() => {});
  }, []);

  return (
    <Section title={t("关于")} hint={t("知屿 —— 个人数字资产指挥台。")}>
      <Row label={t("当前版本")}>
        <span className="font-mono text-meta tabular-nums">{info?.version ?? "—"}</span>
      </Row>
      <Row label={t("运行模式")}>
        <span className="text-meta">
          {!info
            ? "—"
            : info.web
              ? t("自托管网页版")
              : info.portable
                ? t("便携版")
                : info.packaged
                  ? t("安装版")
                  : t("开发版")}
        </span>
      </Row>
      <AppUpdatePanel />
      <Row
        label={t("资料目录")}
        hint={info?.portable ? t("便携版资料随程序目录一起移动。") : undefined}
      >
        <div className="flex max-w-72 min-w-0 items-center gap-2">
          <span className="truncate font-mono text-2xs text-muted" title={info?.userData}>
            {info?.userData ?? "—"}
          </span>
          {bridge && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("打开资料目录")}
              onClick={() => void bridge.openDataDir()}
            >
              <FolderOpen className="size-3.5" />
            </Button>
          )}
        </div>
      </Row>
      <Row label={t("运行环境")}>
        <span className="font-mono text-2xs text-muted">
          {!info
            ? "—"
            : info.web
              ? `Node ${info.node} · ${info.platform} ${info.arch}`
              : `Electron ${info.electron} · Node ${info.node} · ${info.arch}`}
        </span>
      </Row>
      <Row label={t("项目主页")}>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void openExternal("https://github.com/Songwo/zhiyu")}
        >
          <ExternalLink className="size-3.5" />
          GitHub
        </Button>
      </Row>
    </Section>
  );
}

function Changelog() {
  return (
    <Section title={t("更新日志")}>
      <ol className="space-y-6">
        {RELEASES.map((release) => (
          <li key={release.version}>
            <div className="flex items-baseline gap-2">
              <h4 className="font-mono text-body font-semibold tabular-nums">{release.version}</h4>
              <span className="text-2xs tabular-nums text-subtle">{release.date}</span>
              <span className="text-meta text-muted">{release.title}</span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {release.changes.map((change) => (
                <li key={change} className="flex gap-2 text-meta leading-relaxed text-muted">
                  <ScrollText className="mt-0.5 size-3.5 shrink-0 text-subtle" strokeWidth={1.9} />
                  <span>{change}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </Section>
  );
}
