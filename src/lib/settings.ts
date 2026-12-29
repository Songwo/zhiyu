import { desktop } from "./desktop";
import {
  DEFAULT_SIDEBAR_FAVORITES,
  normalizeSidebarFavorites,
  quickNavItems,
  type QuickNavMode,
} from "./navigation";
import { readSavedFilters, type SavedFilter } from "./saved-filters";
import {
  readTablePreferences,
  type TablePreferences,
  type TablePreference,
  type TableScope,
} from "./table-preferences";
import type { ViewId } from "./types";
import {
  readMonitorMinutes,
  validateMonitorMinutes,
} from "../../electron/services/server-monitor.mjs";
import {
  readZoomPercent,
  validateZoomPercent,
  zoomCommandForKey,
  stepZoomPercent,
  type ZoomPercent,
} from "../../electron/services/display.mjs";
export { ZOOM_PERCENTS, type ZoomPercent } from "../../electron/services/display.mjs";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { normalizeMotionMode, type MotionMode } from "./motion-policy.mjs";
import { getLocale, resolveLocale, setLocale, type LocaleChoice } from "./i18n";
import { normalizeGraphAppearance, type GraphAppearance } from "./graph-appearance";
import {
  normalizeTerminalAppearance,
  legacyTerminalAppearance,
  migrateTerminalAppearance,
} from "./terminal-appearance.mjs";
type TerminalAppearance = ReturnType<typeof normalizeTerminalAppearance>;

export type AssetLayout = "list" | "cards" | "table" | "graph";
export type ThemeChoice = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";
export const ACCENTS = ["stone", "pine", "graphite", "clay"] as const;
export type Accent = (typeof ACCENTS)[number];

function readAccent(value: unknown): Accent {
  return ACCENTS.find((key) => key === value) ?? "stone";
}

interface SettingsState {
  autoLoadMailImages: boolean;
  setAutoLoadMailImages: (enabled: boolean) => void;
  graphAppearance: GraphAppearance;
  setGraphAppearance: (value: GraphAppearance) => void;
  motionMode: MotionMode;
  setMotionMode: (mode: MotionMode) => void;
  terminalAppearance: TerminalAppearance;
  setTerminalAppearance: (value: Partial<TerminalAppearance>) => void;
  serverMonitorMinutes: number;
  monitorReady: boolean;
  setServerMonitorMinutes: (minutes: number) => Promise<void>;
  sidebarCollapsed: boolean;
  sidebarFavorites: ViewId[];
  quickNav: Record<QuickNavMode, ViewId[]>;
  setQuickNav: (mode: QuickNavMode, ids: readonly ViewId[]) => void;
  savedFilters: SavedFilter[];
  setSavedFilters: (value: SavedFilter[]) => void;
  setSidebarFavorites: (ids: readonly ViewId[]) => void;
  sidebarExpandedGroups: Record<string, boolean>;
  setSidebarGroupExpanded: (group: string, expanded: boolean) => void;
  overviewSingleColumn: boolean;
  setOverviewSingleColumn: (single: boolean) => void;
  /** 首页「快速开始」是否已被用户收起。 */
  quickStartHidden: boolean;
  setQuickStartHidden: (hidden: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  documentListCollapsed: boolean;
  setDocumentListCollapsed: (collapsed: boolean) => void;
  toolsExpanded: boolean;
  setToolsExpanded: (expanded: boolean) => void;
  zoomPercent: ZoomPercent;
  zoomReady: boolean;
  setZoomPercent: (value: ZoomPercent) => Promise<void>;
  /** 1 美元兑多少人民币；为空时续费视图按币种分开合计，不做换算。 */
  annualBudgets: Record<"CNY" | "USD", number | null>;
  usdToCny: number | null;
  setUsdToCny: (rate: number | null) => void;
  assetLayout: AssetLayout;
  tablePreferences: TablePreferences;
  setTablePreference: (key: TableScope, value: TablePreference) => void;
  setAssetLayout: (layout: AssetLayout) => void;
  language: LocaleChoice;
  setLanguage: (language: LocaleChoice) => void;
  theme: ThemeChoice;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** What `theme` currently resolves to — "system" follows the OS. */
  resolved: ResolvedTheme;
  setTheme: (theme: ThemeChoice) => void;
  setResolved: (resolved: ResolvedTheme) => void;
}

function readBudget(n: unknown) {
  return typeof n === "number" && n >= 0.01 && n <= 1e10 ? n : null;
}

function readRate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1000
    ? value
    : null;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function initialTerminalAppearance(): TerminalAppearance {
  try {
    return legacyTerminalAppearance(
      typeof window === "undefined" ? undefined : window.localStorage,
    );
  } catch {
    return normalizeTerminalAppearance(null);
  }
}

export function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  return choice === "system" ? systemTheme() : choice;
}

/**
 * Machine-local preferences.
 *
 * Deliberately not in `assets.json`: the asset file is the thing you export,
 * import on another machine and keep in sync, and a theme choice has no
 * business travelling with it.
 */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      autoLoadMailImages: false,
      setAutoLoadMailImages: (enabled) => set({ autoLoadMailImages: enabled }),
      graphAppearance: normalizeGraphAppearance(null),
      setGraphAppearance: (value) => set({ graphAppearance: normalizeGraphAppearance(value) }),
      motionMode: "full",
      setMotionMode: (mode) => set({ motionMode: normalizeMotionMode(mode) }),
      terminalAppearance: initialTerminalAppearance(),
      setTerminalAppearance: (value) =>
        set((state) => ({
          terminalAppearance: normalizeTerminalAppearance({
            ...state.terminalAppearance,
            ...value,
          }),
        })),
      serverMonitorMinutes: 5,
      monitorReady: false,
      setServerMonitorMinutes: async (value) => {
        const minutes = validateMonitorMinutes(value);
        const bridge = desktop();
        if (bridge) await bridge.preferences.set({ serverMonitorMinutes: minutes });
        set({ serverMonitorMinutes: minutes });
      },
      sidebarCollapsed: false,
      sidebarFavorites: [...DEFAULT_SIDEBAR_FAVORITES],
      quickNav: { desktop: quickNavItems("desktop", null), web: quickNavItems("web", null) },
      setQuickNav: (mode, ids) =>
        set((state) => ({ quickNav: { ...state.quickNav, [mode]: quickNavItems(mode, ids) } })),
      savedFilters: [],
      setSavedFilters: (value) => set({ savedFilters: readSavedFilters(value) }),
      setSidebarFavorites: (ids) => set({ sidebarFavorites: normalizeSidebarFavorites(ids) }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      sidebarExpandedGroups: {},
      setSidebarGroupExpanded: (group, expanded) =>
        set((state) => ({
          sidebarExpandedGroups: { ...state.sidebarExpandedGroups, [group]: expanded },
        })),
      documentListCollapsed: false,
      setDocumentListCollapsed: (documentListCollapsed) => set({ documentListCollapsed }),
      toolsExpanded: false,
      setToolsExpanded: (toolsExpanded) => set({ toolsExpanded }),
      zoomPercent: 100,
      zoomReady: false,
      setZoomPercent: async (value) => {
        const zoomPercent = validateZoomPercent(value);
        const bridge = desktop();
        if (bridge) {
          const state = await bridge.display.set(zoomPercent);
          set({ zoomPercent: state.zoomPercent });
        } else {
          set({ zoomPercent });
        }
      },
      overviewSingleColumn: false,
      setOverviewSingleColumn: (overviewSingleColumn) => set({ overviewSingleColumn }),
      quickStartHidden: false,
      setQuickStartHidden: (quickStartHidden) => set({ quickStartHidden }),
      annualBudgets: { CNY: null, USD: null },
      usdToCny: null,
      setUsdToCny: (rate) => set({ usdToCny: readRate(rate) }),
      assetLayout: "list",
      tablePreferences: {},
      setTablePreference: (scope, value) =>
        set((s) => ({
          tablePreferences: { ...s.tablePreferences, ...readTablePreferences({ [scope]: value }) },
        })),
      setAssetLayout: (assetLayout) => set({ assetLayout }),
      language: "system",
      setLanguage: (language) => set({ language }),
      theme: "system",
      accent: "stone",
      setAccent: (accent) => set({ accent: readAccent(accent) }),
      resolved: "light",
      setTheme: (theme) => set({ theme, resolved: resolveTheme(theme) }),
      setResolved: (resolved) => set({ resolved }),
    }),
    {
      name: "sinan-settings-v1",
      storage: createJSONStorage(() =>
        typeof window === "undefined"
          ? { getItem: () => null, setItem: () => {}, removeItem: () => {} }
          : window.localStorage,
      ),
      partialize: (s) =>
        ({
          theme: s.theme,
          accent: s.accent,
          autoLoadMailImages: s.autoLoadMailImages,
          motionMode: s.motionMode,
          terminalAppearance: s.terminalAppearance,
          graphAppearance: s.graphAppearance,
          serverMonitorMinutes: s.serverMonitorMinutes,
          language: s.language,
          assetLayout: s.assetLayout,
          tablePreferences: s.tablePreferences,
          annualBudgets: s.annualBudgets,
          usdToCny: s.usdToCny,
          zoomPercent: s.zoomPercent,
          toolsExpanded: s.toolsExpanded,
          sidebarCollapsed: s.sidebarCollapsed,
          sidebarFavorites: s.sidebarFavorites,
          quickNav: s.quickNav,
          savedFilters: s.savedFilters,
          sidebarExpandedGroups: s.sidebarExpandedGroups,
          overviewSingleColumn: s.overviewSingleColumn,
          quickStartHidden: s.quickStartHidden,
          documentListCollapsed: s.documentListCollapsed,
        }) as SettingsState,
      merge: (persisted, current) => {
        const saved = persisted as Partial<SettingsState> | undefined;
        return {
          ...current,
          ...saved,
          accent: readAccent(saved?.accent),
          assetLayout:
            saved?.assetLayout === "cards" ||
            saved?.assetLayout === "table" ||
            saved?.assetLayout === "graph"
              ? saved.assetLayout
              : "list",
          autoLoadMailImages: saved?.autoLoadMailImages === true,
          motionMode: normalizeMotionMode(saved?.motionMode),
          graphAppearance: normalizeGraphAppearance(saved?.graphAppearance),
          terminalAppearance: saved?.terminalAppearance
            ? migrateTerminalAppearance(saved.terminalAppearance)
            : initialTerminalAppearance(),
          zoomPercent: readZoomPercent(saved?.zoomPercent),
          zoomReady: false,
          monitorReady: false,
          serverMonitorMinutes: readMonitorMinutes(saved?.serverMonitorMinutes),
          toolsExpanded: saved?.toolsExpanded === true,
          sidebarCollapsed: saved?.sidebarCollapsed === true,
          sidebarFavorites: normalizeSidebarFavorites(saved?.sidebarFavorites),
          quickNav: {
            desktop: quickNavItems("desktop", saved?.quickNav?.desktop),
            web: quickNavItems("web", saved?.quickNav?.web),
          },
          savedFilters: readSavedFilters(saved?.savedFilters),
          tablePreferences: readTablePreferences(saved?.tablePreferences),
          sidebarExpandedGroups: Object.fromEntries(
            ["workspace", "infrastructure", "accounts", "security"].map((key) => [
              key,
              saved?.sidebarExpandedGroups?.[key] === true,
            ]),
          ),
          overviewSingleColumn: saved?.overviewSingleColumn === true,
          quickStartHidden: saved?.quickStartHidden === true,
          documentListCollapsed: saved?.documentListCollapsed === true,
          annualBudgets: {
            CNY: readBudget(saved?.annualBudgets?.CNY),
            USD: readBudget(saved?.annualBudgets?.USD),
          },
          usdToCny: readRate(saved?.usdToCny),
        };
      },
      onRehydrateStorage: () => (state) => {
        state?.setResolved(resolveTheme(state.theme));
      },
    },
  ),
);

/** 读取桌面偏好之前不采集，避免手动模式在启动时漏发一轮请求。 */
export function startMonitorSync(onError: (message: string) => void): () => void {
  const bridge = desktop();
  let disposed = false;
  if (!bridge) {
    useSettings.setState({ monitorReady: true });
    return () => {};
  }
  void bridge.preferences
    .get()
    .then((preferences) => {
      if (!disposed)
        useSettings.setState({
          serverMonitorMinutes: readMonitorMinutes(preferences.serverMonitorMinutes),
          monitorReady: true,
        });
    })
    .catch((error: unknown) => {
      if (!disposed) onError(error instanceof Error ? error.message : String(error));
    });
  return () => {
    disposed = true;
  };
}

/**
 * Keep `<html data-theme>` in step with the choice and, for "system", with the
 * OS switching underneath us.
 *
 * The attribute is always a concrete "light"/"dark" so the stylesheet needs one
 * override block rather than one per source of truth.
 */
export function startThemeSync(): () => void {
  if (typeof window === "undefined") return () => {};

  const apply = () => {
    const { theme, accent } = useSettings.getState();
    const resolved = resolveTheme(theme);
    document.documentElement.dataset.accent = accent;
    document.documentElement.dataset.theme = resolved;
    // Native form controls, scrollbars and the window background follow this.
    document.documentElement.style.colorScheme = resolved;
    if (useSettings.getState().resolved !== resolved) {
      useSettings.getState().setResolved(resolved);
    }
  };

  apply();
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", apply);
  const unsubscribe = useSettings.subscribe((next, previous) => {
    if (next.theme !== previous.theme || next.accent !== previous.accent) apply();
  });

  return () => {
    media.removeEventListener("change", apply);
    unsubscribe();
  };
}

export function startLocaleSync(onReady: (failed: boolean) => void): () => void {
  let generation = 0;
  const apply = async () => {
    const request = ++generation;
    let failed = false;
    try {
      await setLocale(resolveLocale(useSettings.getState().language));
    } catch {
      // 离线或更新中的服务器可能暂时取不到英文包，保留原语言和用户偏好。
      failed = true;
    }
    if (generation !== request) return;
    document.documentElement.lang = getLocale() === "zh" ? "zh-CN" : "en";
    onReady(failed);
  };
  void apply();
  const unsubscribe = useSettings.subscribe((state, old) => {
    if (state.language !== old.language) void apply();
  });
  window.addEventListener("languagechange", apply);
  return () => {
    generation++;
    unsubscribe();
    window.removeEventListener("languagechange", apply);
  };
}

/** 桌面以主进程偏好为准；网页预览采用布局缩放，避免 transform 栅格拉伸。 */
export function startDisplaySync(onError: (message: string) => void): () => void {
  const bridge = desktop();
  if (bridge) {
    let disposed = false;
    let changed = false;
    const off = bridge.display.onChanged((state) => {
      changed = true;
      useSettings.setState({ zoomPercent: readZoomPercent(state.zoomPercent), zoomReady: true });
    });
    const offError = bridge.display.onError((event) => onError(event.message));
    void bridge.display
      .get()
      .then((state) => {
        if (!disposed && !changed)
          useSettings.setState({
            zoomPercent: readZoomPercent(state.zoomPercent),
            zoomReady: true,
          });
      })
      .catch((error: unknown) => {
        if (!disposed) {
          useSettings.setState({ zoomReady: true });
          onError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      disposed = true;
      off();
      offError();
    };
  }
  const apply = () => {
    const factor = useSettings.getState().zoomPercent / 100;
    document.documentElement.style.zoom = String(factor);
    document.documentElement.style.setProperty("--app-zoom", String(factor));
    document.documentElement.style.setProperty("--app-viewport-height", `calc(100dvh / ${factor})`);
  };
  apply();
  useSettings.setState({ zoomReady: true });
  const off = useSettings.subscribe(apply);
  const onKey = (event: KeyboardEvent) => {
    const command = zoomCommandForKey({
      key: event.key,
      control: event.ctrlKey,
      meta: event.metaKey,
      alt: event.altKey,
    });
    if (!command) return;
    event.preventDefault();
    void useSettings
      .getState()
      .setZoomPercent(stepZoomPercent(useSettings.getState().zoomPercent, command));
  };
  window.addEventListener("keydown", onKey);
  return () => {
    off();
    window.removeEventListener("keydown", onKey);
    document.documentElement.style.removeProperty("zoom");
    document.documentElement.style.removeProperty("--app-zoom");
    document.documentElement.style.removeProperty("--app-viewport-height");
  };
}
