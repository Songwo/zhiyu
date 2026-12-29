import { RenewalProvider } from "./renewal-provider";
import { hostBridge, onWebEvent } from "@/lib/web-bridge";
import { useProfile } from "@/lib/profile";
import { startWebExtensionBroker } from "@/lib/web-extension";
import { WebSecurityNotice } from "./web-security-notice";
import { AppUpdateNotice } from "./app-update-notice";
import { startUpdateNotices } from "@/lib/app-updates";
import { ViewErrorBoundary } from "./view-error-boundary";
import { isWeb } from "@/lib/web";
import { WorkspaceLoading } from "./workspace-loading";
import { WebAssetGate, WebSaveNotice } from "./web-workspace-status";
import { QuickNav } from "./quick-nav";
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { Toaster, toast } from "sonner";
import { CommandPalette } from "./command-palette";
const Composer = lazy(() => import("./composer").then((m) => ({ default: m.Composer })));
const CreateAssetPicker = lazy(() =>
  import("./create-asset-picker").then((m) => ({ default: m.CreateAssetPicker })),
);
import { CaptureInbox } from "./capture-inbox";
const AssetDetailPage = lazy(() =>
  import("./expand-layer").then((m) => ({ default: m.AssetDetailPage })),
);
import { RightRail } from "./right-rail";
import { Sidebar } from "./sidebar";
import { WebBottomNav, WebMenuSheet, WebTopBar } from "./web-shell";
import { GlobalMarkdownImport } from "./global-markdown-import";
const Settings = lazy(() => import("./settings").then((m) => ({ default: m.Settings })));
const SettingsPage = lazy(() => import("./settings").then((m) => ({ default: m.SettingsPage })));
const SshTerminal = lazy(() =>
  import("./ssh-terminal").then((module) => ({ default: module.SshTerminal })),
);
import { TitleBar } from "./title-bar";
import { VaultGate } from "./vault-gate";
import { Onboarding } from "./onboarding";
import { KeyboardShortcuts } from "./keyboard-shortcuts";
import { AssetListingScope, MainView, TopTabs } from "./views";
import { desktop, isDesktop } from "@/lib/desktop";
import { useLive } from "@/lib/live";
import { startNavHistory } from "@/lib/nav-history";
import * as Dialog from "@radix-ui/react-dialog";
import {
  canRestoreWorkspaceFocus,
  returnWorkspaceFocus,
  trackWorkspaceDialog,
} from "./workspace-focus";
import { refreshAll, startContainerAlertClock } from "@/lib/probes";
import { migrateSecretValues } from "@/lib/vault-migrate";
import { useAppStore } from "@/lib/store";
import { mergeSnapshotChange } from "@/lib/snapshot-merge";
import { cn } from "@/lib/utils";
import {
  startThemeSync,
  startLocaleSync,
  startDisplaySync,
  startMonitorSync,
  useSettings,
} from "@/lib/settings";
import { startServerMonitor } from "../../electron/services/server-monitor.mjs";
import { useVault } from "@/lib/vault-state";
import { useDocuments } from "@/lib/documents";
import { t, subscribeLocale, getLocale, resolveLocale } from "@/lib/i18n";
import { useBrowserReminders } from "@/lib/browser-reminders";
import { WorkspaceMotion } from "./motion-provider";

/** 首次打开才加载，之后保留挂载，使原有关闭动画与事件订阅继续工作。 */
function DeferredOverlay({
  open,
  children,
}: {
  open: boolean;
  children: import("react").ReactNode;
}) {
  const [seen, setSeen] = useState(open);
  useEffect(() => {
    if (open) setSeen(true);
  }, [open]);
  return open || seen ? children : null;
}

export function AppShell() {
  useLayoutEffect(() => startThemeSync(), []);
  const [languageFailed, setLanguageFailed] = useState(false);
  const [languageReady, setLanguageReady] = useState(
    () =>
      (!isWeb() && !isDesktop()) || resolveLocale(useSettings.getState().language) === getLocale(),
  );
  useEffect(
    () =>
      startLocaleSync((failed) => {
        setLanguageReady(true);
        setLanguageFailed(failed);
      }),
    [],
  );
  if (!languageReady) return <WorkspaceLoading message="Loading Zhiyu…" />;
  return (
    <WorkspaceMotion>
      {isWeb() ? (
        <WebAssetGate>
          <WorkspaceShell languageFailed={languageFailed} />
        </WebAssetGate>
      ) : (
        <WorkspaceShell languageFailed={languageFailed} />
      )}
    </WorkspaceMotion>
  );
}

function WorkspaceShell({ languageFailed }: { languageFailed: boolean }) {
  useEffect(() => {
    if (languageFailed) toast.error("English could not be loaded. Refresh to try again.");
  }, [languageFailed]);
  useEffect(() => startContainerAlertClock(), []);
  useEffect(() => startUpdateNotices(), []);
  useEffect(() => startWebExtensionBroker(), []);
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => "zh" as const);
  useBrowserReminders();
  useEffect(() => startNavHistory(), []);
  useEffect(() => startDisplaySync((message) => toast(t("界面大小设置失败：{0}", message))), []);
  useEffect(() => {
    const bridge = desktop();
    if (bridge) void bridge.preferences.set({ locale }).catch((err) => toast(String(err.message)));
  }, [locale]);
  useEffect(() => {
    const bridge = desktop();
    if (!bridge) return;
    const off = bridge.onAttention((asset) => {
      if (asset.kind === "phone") {
        const state = useAppStore.getState();
        const phone = state.phoneNumbers.find((record) => record.id === asset.id);
        state.openPhones(phone ? { id: phone.id } : { attention: true });
        return;
      }
      useAppStore.getState().setExpanded({
        kind: asset.kind,
        id: asset.id,
        origin: { x: window.innerWidth / 2, y: 50, w: 100, h: 50 },
      });
    });
    const offVault = bridge.onVaultChanged(() => {
      if (useAppStore.getState().composerPreset?._captureId) useAppStore.getState().closeComposer();
      void useVault.getState().refresh();
    });
    const offPasswords = bridge.passwords.onChanged((assets) => {
      useAppStore.setState((state) => ({
        secrets: [
          ...state.secrets,
          ...assets.filter((asset) => !state.secrets.some((item) => item.id === asset.id)),
        ],
      }));
    });
    const offDocuments = bridge.documents.onChanged?.((change) => {
      if (change?.document || change?.removedId) {
        useDocuments.getState().acceptChange(change);
        return;
      }
      void useDocuments
        .getState()
        .load(true)
        .catch((error) => toast.error(String(error.message)));
    });
    const offAssets = bridge.store.onChanged?.((change) => {
      const state = useAppStore.getState();
      state.importSnapshot(mergeSnapshotChange(state, change));
    });
    const offMetricError = bridge.metrics.onError((event) =>
      toast(t("指标记录失败：{0}", event.error)),
    );
    return () => {
      off();
      offVault();
      offPasswords();
      offDocuments?.();
      offAssets?.();
      offMetricError();
    };
  }, []);
  const view = useAppStore((s) => s.view);
  const composerOpen = useAppStore((s) => s.composerOpen);
  const pickerOpen = useAppStore((s) => s.createPickerOpen);
  const expanded = useAppStore((s) => Boolean(s.expanded));
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const settingsPage = useAppStore((s) => s.settingsPage);
  const terminalOpen = useAppStore(
    (s) =>
      s.view === "terminal" &&
      (s.sshServerId === "__terminal_preview__" ||
        s.servers.some((server) => server.id === s.sshServerId)),
  );
  // 首次打开设置前也能响应轻量的快捷入口事件。
  useEffect(() => {
    const profile = () => {
      const state = useAppStore.getState();
      state.setSettingsTab("profile");
      if (!state.settingsPage) state.setSettingsOpen(true);
    };
    const integrations = () => {
      const state = useAppStore.getState();
      state.setSettingsTab("integrations");
      if (!state.settingsPage) state.setSettingsOpen(true);
    };
    window.addEventListener("settings:profile", profile);
    window.addEventListener("settings:integrations", integrations);
    return () => {
      window.removeEventListener("settings:profile", profile);
      window.removeEventListener("settings:integrations", integrations);
    };
  }, []);
  // 资产详情和系统设置页都占据主内容区，列表只隐藏不卸载。
  const detailOpen = useAppStore((s) => Boolean(s.expanded) || s.settingsPage);
  // 详情组件按需下载。由常驻的工作区处理返回，首个加载帧也能取消。
  useLayoutEffect(() => {
    if (!expanded || settingsPage) return;
    const back = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.repeat) return;
      const state = useAppStore.getState();
      if (
        !state.expanded ||
        state.settingsPage ||
        state.commandOpen ||
        state.composerOpen ||
        state.createPickerOpen ||
        state.settingsOpen ||
        state.mobileNav ||
        state.navigationDirectory ||
        useVault.getState().prompt ||
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],dialog[open]',
        )
      )
        return;
      state.setExpanded(null);
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [expanded, settingsPage]);
  const workspaceScroll = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const listFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // 页面共用此容器；只在导航时归零，保留数据刷新和文档内部的阅读位置。
    listScroll.current = 0;
    listFocus.current = null;
    workspaceScroll.current?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [view]);
  // 打开详情前记下列表的滚动位置（订阅在渲染前同步触发），返回时回到原处。
  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        if (
          (state.expanded || state.settingsPage) &&
          !previous.expanded &&
          !previous.settingsPage
        ) {
          listScroll.current = workspaceScroll.current?.scrollTop ?? 0;
          const source = document.activeElement;
          listFocus.current =
            source instanceof HTMLElement && source.closest(".workspace-view") ? source : null;
        }
      }),
    [],
  );
  useEffect(() => {
    if (!isWeb()) return;
    const offProfile = onWebEvent("profile:changed", () => void useProfile.getState().refresh());
    const offDocuments = onWebEvent<import("@/lib/documents").DocumentChange>(
      "documents:changed",
      (change) => useDocuments.getState().acceptChange(change),
    );
    return () => {
      offProfile();
      offDocuments();
    };
  }, []);
  useLayoutEffect(() => {
    workspaceScroll.current?.scrollTo({
      top: detailOpen ? 0 : listScroll.current,
      left: 0,
      behavior: "instant",
    });
    if (!detailOpen && listFocus.current) {
      const source = listFocus.current;
      listFocus.current = null;
      if (
        source.isConnected &&
        source.getClientRects().length &&
        !source.matches(":disabled") &&
        !document.querySelector('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]')
      ) {
        source.focus({ preventScroll: true });
      }
    }
  }, [detailOpen]);
  const setHydrated = useAppStore((s) => s.setHydrated);
  const hydrated = useAppStore((s) => s.hydrated);
  const assetLayout = useSettings((s) => s.assetLayout);
  const wideWorkspace =
    (hydrated &&
      (assetLayout === "table" || assetLayout === "graph") &&
      view !== "agent" &&
      view !== "terminal") ||
    view === "docs" ||
    view === "usage" ||
    view === "nodes" ||
    view === "phones" ||
    view === "agent" ||
    view === "overview" ||
    view === "renewals" ||
    view === "relations" ||
    view === "host" ||
    view === "terminal";
  const vaultUnlocked = useVault((s) => s.unlocked);
  const previousVaultUnlocked = useRef(vaultUnlocked);
  useEffect(() => {
    if (previousVaultUnlocked.current && !vaultUnlocked) useAppStore.getState().clearSshSessions();
    previousVaultUnlocked.current = vaultUnlocked;
  }, [vaultUnlocked]);
  const monitorReady = useSettings((s) => s.monitorReady);
  const serverMonitorMinutes = useSettings((s) => s.serverMonitorMinutes);
  useEffect(() => startMonitorSync((message) => toast.error(message)), []);

  useEffect(() => {
    if (isWeb()) return;
    void Promise.resolve(useAppStore.persist.rehydrate()).then(() => setHydrated(true));
  }, [setHydrated]);

  // Web preview only: the numbers have nothing behind them, so they drift
  // instead of sitting frozen. The desktop build reads the real thing below.
  useEffect(() => {
    if (isDesktop() || isWeb()) return;
    const tick = () => {
      const servers = useAppStore.getState().servers;
      for (const s of servers) {
        if (s.status === "offline" || s.sshConfigured === false || s.collect === false) continue;
        const prevC = useLive.getState().cpu[s.id] ?? s.cpu;
        const prevM = useLive.getState().memory[s.id] ?? s.memory;
        const cpu = clamp(prevC + (Math.random() - 0.48) * 5, 3, 98);
        const memory = clamp(prevM + (Math.random() - 0.5) * 2.4, 8, 96);
        useLive.getState().set(s.id, Math.round(cpu), Math.round(memory));
      }
    };
    tick();
    const t = window.setInterval(tick, 2400);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    void useVault.getState().refresh();
  }, []);

  // Anything still holding a plaintext secret body moves into the vault the
  // first time it is open.
  useEffect(() => {
    if (!isDesktop() || !vaultUnlocked) return;
    void migrateSecretValues();
  }, [vaultUnlocked]);

  // Real metric sweeps, but never before the vault is open: probing needs the
  // stored credentials, and a password prompt on launch would be rude.
  useEffect(() => {
    if (!hostBridge() || !vaultUnlocked || !monitorReady) return;
    return startServerMonitor({
      minutes: serverMonitorMinutes,
      visible: () => document.visibilityState === "visible",
      refresh: () => refreshAll("server", { force: false, minAgeMs: serverMonitorMinutes * 60000 }),
      onError: (error) => toast.error(error instanceof Error ? error.message : String(error)),
    });
  }, [vaultUnlocked, monitorReady, serverMonitorMinutes]);

  const web = isWeb();
  const workspace = (
    <>
      {web && <WebSecurityNotice />}
      <AppUpdateNotice />
      {/* 对话使用内部滚动；资产视图保留两列共用的滚动区域。 */}
      <div
        ref={workspaceScroll}
        className={cn(
          "workspace-scroll min-h-0 flex-1 overflow-y-auto",
          web && "web-scroll",
          !detailOpen && view === "docs" && "documents-shell",
          !detailOpen && view === "agent" && "agent-shell",
        )}
      >
        <div
          data-workspace-view={settingsPage ? "settings" : expanded ? "detail" : view}
          className={cn(
            "page-container flex items-start",
            !detailOpen && (view === "docs" || view === "agent") && "page-container-wide",
            !detailOpen && view === "agent" && "agent-shell-columns",
          )}
        >
          <main
            tabIndex={-1}
            className={cn(
              "workspace-main @container min-w-0 flex-1",
              !detailOpen && view === "agent" && "agent-shell-main",
              !detailOpen && !wideWorkspace && "workspace-main-with-rail",
            )}
          >
            <Suspense
              fallback={
                <div className="p-6 text-sm text-muted" role="status">
                  {t("正在加载…")}
                </div>
              }
            >
              {expanded && <AssetDetailPage />}
              {settingsPage && <SettingsPage />}
            </Suspense>
            {/* 详情打开时列表只隐藏不卸载，返回时筛选、展开状态都还在。 */}
            <div className="workspace-view" hidden={detailOpen || terminalOpen}>
              <RenewalProvider>
                <ViewErrorBoundary key={view}>
                  <AssetListingScope view={view} graph={assetLayout === "graph"}>
                    <TopTabs />
                    <MainView />
                  </AssetListingScope>
                </ViewErrorBoundary>
              </RenewalProvider>
            </div>
            <div hidden={!terminalOpen || detailOpen}>
              <DeferredOverlay open={terminalOpen}>
                <ViewErrorBoundary>
                  <Suspense
                    fallback={
                      <div className="p-6 text-sm text-muted" role="status">
                        {t("正在加载…")}
                      </div>
                    }
                  >
                    <SshTerminal active={terminalOpen && !detailOpen} />
                  </Suspense>
                </ViewErrorBoundary>
              </DeferredOverlay>
            </div>
          </main>
          {!detailOpen && !wideWorkspace && <RightRail />}
        </div>
      </div>
    </>
  );
  const overlays = (
    <>
      <Suspense fallback={null}>
        <DeferredOverlay open={settingsOpen}>
          <Settings />
        </DeferredOverlay>
        <DeferredOverlay open={composerOpen}>
          <Composer />
        </DeferredOverlay>
        <DeferredOverlay open={pickerOpen}>
          <CreateAssetPicker />
        </DeferredOverlay>
      </Suspense>
      <CaptureInbox />
      <GlobalMarkdownImport />
      <CommandPalette key={locale} />
      <KeyboardShortcuts />
      <VaultGate />
      <Onboarding />
      <Toaster
        position="bottom-right"
        toastOptions={{
          className: "!bg-card !text-ink !shadow-[var(--shadow-float)] !border-0 !rounded-lg",
        }}
      />
    </>
  );

  // 网页版：顶部导航条取代左侧栏与标题栏，内容区放宽，窄屏用底部快捷栏与整屏菜单。
  if (web)
    return (
      <div
        data-app-ready={hydrated}
        className="app-frame web-frame h-[var(--app-viewport-height,100dvh)] min-h-0 text-ink"
      >
        <WebTopBar />
        <WebSaveNotice />
        {workspace}
        <WebBottomNav />
        <WebMenuSheet />
        {overlays}
      </div>
    );

  return (
    <div
      data-app-ready={hydrated}
      className="app-frame flex h-[var(--app-viewport-height,100dvh)] min-h-0 bg-chrome text-ink"
    >
      <Sidebar collapsible className="hidden md:flex" />
      <MobileDrawer />

      {/* 固定标题栏，页面内容在独立的工作区内滚动。 */}
      <div className="app-main flex min-w-0 flex-1 flex-col">
        <div className="app-panel flex min-h-0 flex-1 flex-col">
          <TitleBar />
          {workspace}
        </div>
      </div>

      <QuickNav />

      {overlays}
    </div>
  );
}

function MobileDrawer() {
  const open = useAppStore((s) => s.mobileNav);
  const setMobileNav = useAppStore((s) => s.setMobileNav);
  const dismissed = useRef(false);
  useEffect(() => {
    if (!open) return;
    // 跨过窄屏断点时卸载抽屉，防止不可见弹窗仍然锁定焦点。
    const wide = window.matchMedia("(min-width: 768px)");
    const check = () => {
      if (wide.matches) setMobileNav(false);
    };
    check();
    wide.addEventListener("change", check);
    return () => wide.removeEventListener("change", check);
  }, [open, setMobileNav]);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        dismissed.current = !next;
        setMobileNav(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="sidebar-drawer-scrim" />
        <Dialog.Content
          aria-describedby={undefined}
          className="sidebar-drawer"
          onOpenAutoFocus={(event) => {
            trackWorkspaceDialog(event);
            dismissed.current = false;
            const active = document.querySelector<HTMLElement>(
              '.sidebar-drawer [aria-current="page"]',
            );
            if (active) {
              event.preventDefault();
              active.focus({ preventScroll: true });
              active.scrollIntoView({ block: "nearest", behavior: "instant" });
            }
          }}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229 || event.repeat) {
              event.preventDefault();
              return;
            }
            // 子弹窗挂载的首帧可能仍由上一层接到 Escape，只关闭最上层。
            const state = useAppStore.getState();
            if (state.navigationDirectory === "drawer") {
              event.preventDefault();
              state.setNavigationDirectory(null);
            } else if (
              document.querySelector(
                '.sidebar-drawer .sidebar-profile-trigger[aria-expanded="true"]',
              )
            ) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (!canRestoreWorkspaceFocus(event)) return;
            const state = useAppStore.getState();
            if (
              state.mobileNav ||
              state.commandOpen ||
              state.settingsOpen ||
              state.composerOpen ||
              state.createPickerOpen
            )
              return;
            returnWorkspaceFocus(
              dismissed.current ? document.querySelector(".mobile-menu-button") : null,
            );
          }}
        >
          <Dialog.Title className="sr-only">{t("主导航")}</Dialog.Title>
          <Sidebar className="anim-drawer relative h-full shadow-float" data-shown={open} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function clamp(n: number, a: number, b: number) {
  return Math.min(b, Math.max(a, n));
}
