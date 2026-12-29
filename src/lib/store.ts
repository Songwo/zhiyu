import { incidentChange, type Infrastructure } from "./ops-health";
import type { AppearanceControl } from "./settings-directory";
import type { AssetExpiry } from "./asset-view";
import { isWeb } from "./web";
import { webStorage, flushWebStore } from "./web-store";
import { trackPersistence } from "./persist-barrier.mjs";
import { toast } from "sonner";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { selectiveStorage } from "./selective-storage";
import { desktop, isDesktop } from "./desktop";
import { EMPTY_SNAPSHOT, SEED_ACTIVITY, SEED_SNAPSHOT } from "./seed";
import type {
  ActivityItem,
  AiAsset,
  AssetKind,
  Billing,
  Certificate,
  Domain,
  Mailbox,
  PhoneNumber,
  Secret,
  Server,
  ServiceAsset,
  AssetType,
  Reminder,
  Snapshot,
  ResourceRef,
  ViewId,
} from "./types";
import { uid } from "./utils";
import { t } from "./i18n.ts";
import {
  openTerminalSession,
  leaveTerminalSession,
  disconnectTerminalSession,
} from "./terminal-sessions.mjs";
import { normalizeLinks, refKey, type AssetLink } from "./operations";
import type { AiAccount } from "./ai-accounts";
import { subscriptionFromAccount } from "./ai-subscriptions";
import { normalizeSnapshotImages } from "../../electron/services/image-data.mjs";
import { normalizeMailFolders } from "./mail-folders";
import { normalizeSecretFolders } from "./secret-folders";
import {
  normalizePhoneNumber,
  normalizePhoneNumbers,
} from "../../electron/services/phone-numbers.mjs";
import { normalizeUsageDraft } from "./usage-setup.mjs";
import {
  mutateResourceRelation,
  replacePhoneRelations,
} from "../../electron/services/resource-links.mjs";
import {
  calendarDay,
  normalizeBilling,
  normalizeExpiryReminderDays,
} from "../../electron/services/renewals.mjs";
import { normalizeAssetType, normalizeAssetTypes } from "../../electron/services/asset-types.mjs";
import {
  completeReminder,
  normalizeReminder,
  normalizeReminders,
} from "../../electron/services/reminders.mjs";
import { retainActivity } from "./activity-history.mjs";

export type ComposerAsset =
  Server | Domain | Mailbox | AiAsset | Secret | Certificate | ServiceAsset;

export interface UsageSetupDraft {
  type?: "3x-ui" | "subscription" | "openai-api" | "anthropic-api";
  serverId?: string;
  nodeId?: string;
  name?: string;
}

export interface ExpandState {
  kind: AssetKind;
  id: string;
  focus?: "account" | "nodes";
  nodeId?: string;
  origin: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
}

export interface AppState extends Snapshot {
  services: ServiceAsset[];
  upsertService: (s: ServiceAsset) => void;
  assetTypes: AssetType[];
  reminders: Reminder[];
  upsertReminder: (reminder: Reminder) => void;
  removeReminder: (id: string) => void;
  /** 完成一次：不重复的标为已完成，重复的顺延到下一期。 */
  completeReminder: (id: string) => void;
  upsertAssetType: (type: AssetType) => void;
  /** 删除类型；已用这个类型的资产保留，回到「其他服务」。 */
  removeAssetType: (id: string) => void;
  phoneNumbers: PhoneNumber[];
  phoneFilter: "all" | "attention" | "expired" | "active" | "unknown";
  phoneFocusId: string | null;
  phoneCreateRequested: boolean;
  setPhoneFilter: (filter: AppState["phoneFilter"]) => void;
  openPhones: (options?: {
    id?: string;
    query?: string;
    attention?: boolean;
    create?: boolean;
  }) => void;
  upsertPhoneNumber: (record: PhoneNumber, targets?: ResourceRef[]) => void;
  removePhoneNumber: (id: string) => void;
  links: AssetLink[];
  linkAssets: (from: ResourceRef, to: ResourceRef) => void;
  unlinkAssets: (from: ResourceRef, to: ResourceRef) => void;
  removeResourceLinks: (ref: ResourceRef) => void;
  view: ViewId;
  filter: "all" | "attention";
  expiryFilter: AssetExpiry;
  serviceTypeFilter: string;
  query: string;
  /** Tags the current list is narrowed to. Every selected tag must match. */
  tagFilter: string[];
  /** Break the list into one section per tag instead of one flat grid. */
  groupByTag: boolean;
  activity: ActivityItem[];
  expanded: ExpandState | null;
  relationFocus: ResourceRef | null;
  sshServerId: string | null;
  sshSessionIds: string[];
  commandOpen: boolean;
  navigationDirectory: "sidebar" | "drawer" | null;
  setNavigationDirectory: (source: AppState["navigationDirectory"]) => void;
  settingsOpen: boolean;
  /** 系统设置作为主内容区的一页打开（头像菜单进入），与右上角的设置弹窗互不影响。 */
  settingsPage: boolean;
  /** 从其他页面带到 AI 助手的问题；助手页填入输入框后清空。 */
  agentPrompt: { text: string; changes?: boolean } | null;
  askAgent: (text: string, options?: { changes?: boolean }) => void;
  clearAgentPrompt: () => void;
  settingsTab: string;
  settingsFocus?: AppearanceControl;
  composerOpen: boolean;
  createPickerOpen: boolean;
  setCreatePickerOpen: (open: boolean) => void;
  composerKind: AssetKind;
  editingId: string | null;
  composerPreset: Record<string, string> | null;
  usageSetupDraft: UsageSetupDraft | null;
  openUsageSetup: (draft?: UsageSetupDraft) => void;
  clearUsageSetup: () => void;
  mobileNav: boolean;
  hydrated: boolean;

  setView: (v: ViewId) => void;
  setFilter: (f: "all" | "attention") => void;
  setQuery: (q: string) => void;
  toggleTag: (tag: string) => void;
  /** Jump to the cross-kind view for one tag. */
  focusTag: (tag: string) => void;
  clearTags: () => void;
  setGroupByTag: (v: boolean) => void;
  setExpanded: (e: ExpandState | null) => void;
  openSsh: (serverId: string) => void;
  closeSsh: () => void;
  disconnectSsh: (id: string) => void;
  clearSshSessions: () => void;
  setCommandOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  openSettingsPage: (tab?: string, target?: AppearanceControl) => void;
  closeSettingsPage: () => void;
  setSettingsTab: (tab: string, target?: AppearanceControl) => void;
  openComposer: (
    kind: AssetKind,
    editingId?: string | null,
    preset?: Record<string, string>,
  ) => void;
  linkAssetsMany: (from: ResourceRef, targets: ResourceRef[]) => void;
  upsertAssetWithRelations: (
    kind: AssetKind,
    asset: ComposerAsset,
    targets: ResourceRef[],
    documentLinkTargets?: ResourceRef[],
  ) => void;
  closeComposer: () => void;
  setMobileNav: (v: boolean) => void;
  setHydrated: (v: boolean) => void;

  upsertServer: (s: Server) => void;
  upsertDomain: (s: Domain) => void;
  upsertMail: (s: Mailbox) => void;
  upsertAi: (s: AiAsset) => void;
  syncAiAccount: (account: AiAccount, assetId?: string) => void;
  disconnectAiAccount: (accountId: string) => void;
  upsertSecret: (s: Secret) => void;
  upsertCert: (s: Certificate) => void;
  remove: (kind: AssetKind, id: string) => void;
  patchServerMetrics: (
    id: string,
    patch: Partial<Pick<Server, "cpu" | "memory" | "status" | "lastSeen">>,
  ) => void;
  log: (
    text: string,
    kind?: ActivityItem["kind"],
    metadata?: Pick<ActivityItem, "incident" | "incidentAssetId" | "renewal">,
  ) => void;
  resetDemo: () => void;
  importSnapshot: (snap: Snapshot) => void;
}

/** Sample data is a web-preview thing; the desktop app starts with your assets only. */
// 只有浏览器预览用演示数据；桌面版与自托管网页版从空白开始。
const initialSnapshot = () => (isDesktop() || isWeb() ? EMPTY_SNAPSHOT : SEED_SNAPSHOT);
const initialActivity = () => (isDesktop() || isWeb() ? [] : SEED_ACTIVITY);

export const emptyAssetFilters = {
  filter: "all" as const,
  query: "",
  expiryFilter: "all" as const,
  serviceTypeFilter: "",
  tagFilter: [] as string[],
};

const emptyUi = {
  view: "overview" as ViewId,
  ...emptyAssetFilters,
  phoneFilter: "all" as const,
  phoneFocusId: null as string | null,
  phoneCreateRequested: false,
  groupByTag: false,
  expanded: null,
  sshServerId: null,
  sshSessionIds: [] as string[],
  commandOpen: false,
  navigationDirectory: null,
  settingsOpen: false,
  settingsPage: false,
  agentPrompt: null,
  relationFocus: null,
  settingsTab: "appearance",
  composerOpen: false,
  createPickerOpen: false,
  composerKind: "server" as AssetKind,
  editingId: null,
  composerPreset: null,
  usageSetupDraft: null,
  mobileNav: false,
};

/**
 * On the desktop the assets live in a real file under the user's app-data
 * directory, not in a browser origin that an update or a cache clear can wipe.
 * The shape is the same either way, so the store does not care which it got.
 */
const diskStorage: StateStorage = {
  getItem: async () => {
    const file = await desktop()?.store.load();
    return file ? JSON.stringify(file) : null;
  },
  setItem: async (_name, value) => {
    await desktop()?.store.save(JSON.parse(value));
  },
  removeItem: async () => {
    await desktop()?.store.save({} as never);
  },
};

/** SSR has neither a bridge nor a browser; hydration happens after mount. */
const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

// `createJSONStorage` calls this immediately, so it must be declared above the
// store — and must not touch `window` on the server render.
function pickStorage(): StateStorage {
  if (typeof window === "undefined") return noopStorage;
  return isDesktop() ? diskStorage : isWeb() ? webStorage : window.localStorage;
}

function persistedAssets(s: AppState) {
  return {
    phoneNumbers: s.phoneNumbers,
    assetTypes: s.assetTypes,
    reminders: s.reminders,
    links: s.links,
    servers: s.servers,
    domains: s.domains,
    mailboxes: s.mailboxes,
    mailFolders: s.mailFolders,
    secretFolders: s.secretFolders,
    aiAssets: s.aiAssets,
    secrets: s.secrets,
    certs: s.certs,
    services: s.services,
    activity: retainActivity(s.activity),
  };
}

const storageName = "sinan-assets-v1";
const snapshotStorage = selectiveStorage(
  createJSONStorage<Snapshot & { activity: ActivityItem[] }>(pickStorage)!,
);
const assetPersistence = trackPersistence(snapshotStorage, {
  onError: (error) =>
    toast.error(t("保存失败：{0}", error instanceof Error ? error.message : String(error))),
});
export async function flushAssetPersistence() {
  await assetPersistence.flush();
  if (isWeb()) await flushWebStore();
}

/** Only confirm optimistic edits after storage responds. Failures already trigger a
 * persistence toast or the web retry notice. */
export function notifyWhenAssetSaved(message: string) {
  void flushAssetPersistence().then(
    () => toast.success(message),
    () => {},
  );
}

function logIncident(
  state: AppState,
  kind: "server" | "domain" | "cert",
  previous: Infrastructure | undefined,
  next: Infrastructure,
) {
  const change = incidentChange(previous, next);
  if (!change) return;
  const name = "cn" in next ? next.cn : next.name;
  state.log(
    change === "recovered"
      ? t("「{0}」已恢复正常", name)
      : change === "warning"
        ? t("「{0}」状态变为注意", name)
        : t("「{0}」出现告警", name),
    kind,
    { incident: change, incidentAssetId: next.id },
  );
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...initialSnapshot(),
      services: [],
      assetTypes: [],
      reminders: [],
      phoneNumbers: [],
      mailFolders: normalizeMailFolders(undefined),
      secretFolders: normalizeSecretFolders(undefined),
      ...emptyUi,
      links: [],
      linkAssets: (from, to) => set(mutateResourceRelation(get(), from, to)),
      linkAssetsMany: (from, targets) => {
        const initial = get();
        let next = { links: initial.links, phoneNumbers: initial.phoneNumbers };
        for (const target of targets)
          next = mutateResourceRelation({ ...initial, ...next }, from, target);
        set(next);
      },
      // 资产与普通资源关系一次写入同一份快照，避免出现“资产已保存但关系丢了”的中间态。
      upsertAssetWithRelations: (kind, asset, targets, documentLinkTargets = []) =>
        set((state) => {
          const patch =
            kind === "server"
              ? { servers: upsert(state.servers, asset as Server) }
              : kind === "domain"
                ? { domains: upsert(state.domains, asset as Domain) }
                : kind === "mail"
                  ? { mailboxes: upsert(state.mailboxes, asset as Mailbox) }
                  : kind === "ai"
                    ? { aiAssets: upsert(state.aiAssets, asset as AiAsset) }
                    : kind === "secret"
                      ? { secrets: upsert(state.secrets, asset as Secret) }
                      : kind === "cert"
                        ? { certs: upsert(state.certs, asset as Certificate) }
                        : { services: upsert(state.services, asset as ServiceAsset) };
          const owner = { kind, id: asset.id } as ResourceRef;
          const ownerKey = refKey(owner);
          const base = { ...state, ...patch };
          let links = base.links.filter(
            (link) => refKey(link.from) !== ownerKey && refKey(link.to) !== ownerKey,
          );
          let phoneNumbers =
            kind === "ai"
              ? base.phoneNumbers.map((phone) =>
                  phone.subscriptionIds.includes(asset.id)
                    ? {
                        ...phone,
                        subscriptionIds: phone.subscriptionIds.filter((id) => id !== asset.id),
                      }
                    : phone,
                )
              : base.phoneNumbers;
          const unique = [
            ...new Map(
              [
                ...targets.filter((target) => target.kind !== "document"),
                ...documentLinkTargets.filter((target) => target.kind === "document"),
              ].map((target) => [refKey(target), target]),
            ).values(),
          ];
          for (const target of unique) {
            if (refKey(target) === ownerKey) continue;
            const next = mutateResourceRelation({ ...base, links, phoneNumbers }, owner, target);
            links = next.links;
            phoneNumbers = next.phoneNumbers;
          }
          return { ...patch, links, phoneNumbers };
        }),
      unlinkAssets: (from, to) => set(mutateResourceRelation(get(), from, to, true)),
      removeResourceLinks: (ref) =>
        set({
          links: get().links.filter(
            (link) => refKey(link.from) !== refKey(ref) && refKey(link.to) !== refKey(ref),
          ),
        }),
      activity: initialActivity(),
      hydrated: false,

      // A tag selection belongs to the list you picked it in.
      setView: (view) =>
        set({
          view,
          expanded: null,
          settingsPage: false,
          ...emptyAssetFilters,
          mobileNav: false,
          navigationDirectory: null,
          phoneFilter: "all",
          phoneFocusId: null,
          phoneCreateRequested: false,
        }),
      setCreatePickerOpen: (createPickerOpen) => set({ createPickerOpen, commandOpen: false }),
      setPhoneFilter: (phoneFilter) => set({ phoneFilter, phoneFocusId: null }),
      openPhones: (options = {}) =>
        set({
          view: "phones",
          ...emptyAssetFilters,
          query: options.query ?? "",
          phoneFocusId: options.id ?? null,
          phoneFilter: options.attention ? "attention" : "all",
          phoneCreateRequested: options.create ?? false,
          expanded: null,
          mobileNav: false,
          commandOpen: false,
        }),
      setFilter: (filter) => set({ filter }),
      setQuery: (query) => set({ query, phoneFocusId: null }),
      toggleTag: (tag) =>
        set({
          tagFilter: get().tagFilter.includes(tag)
            ? get().tagFilter.filter((t) => t !== tag)
            : [...get().tagFilter, tag],
        }),
      clearTags: () => set({ tagFilter: [] }),
      // Sets both at once: `setView` clears the selection on its own, which is
      // right everywhere except here, where the tag *is* the destination.
      focusTag: (tag) =>
        set({
          view: "tags",
          ...emptyAssetFilters,
          tagFilter: [tag],
          mobileNav: false,
          expanded: null,
        }),
      setGroupByTag: (groupByTag) => set({ groupByTag }),
      setExpanded: (expanded) => {
        const previous = get().expanded;
        set(expanded ? { expanded, settingsPage: false } : { expanded });
        if (!expanded || (previous?.id === expanded.id && previous.kind === expanded.kind)) return;
        if (
          !(get()[collectionKey(expanded.kind)] as { id: string }[]).some(
            (item) => item.id === expanded.id,
          )
        )
          return;
        const labels: Record<AssetKind, string> = {
          server: "服务器",
          domain: "域名",
          mail: "邮箱",
          ai: "AI 订阅",
          secret: "密钥库",
          cert: "安全证书",
          service: "服务资产",
        };
        get().log(t("查看了{0}详情", t(labels[expanded.kind])), expanded.kind);
      },
      openSsh: (sshServerId) =>
        set((state) => ({
          sshServerId,
          sshSessionIds: openTerminalSession(state.sshSessionIds, sshServerId),
          expanded: null,
          settingsPage: false,
          view: "terminal",
        })),
      closeSsh: () => set((state) => leaveTerminalSession(state.sshSessionIds, state.sshServerId)),
      disconnectSsh: (id) =>
        set((state) => disconnectTerminalSession(state.sshSessionIds, state.sshServerId, id)),
      clearSshSessions: () => set({ sshServerId: null, sshSessionIds: [] }),
      setNavigationDirectory: (navigationDirectory) => set({ navigationDirectory }),
      setCommandOpen: (commandOpen) =>
        set((state) => ({
          commandOpen,
          ...(commandOpen && (state.navigationDirectory || state.mobileNav)
            ? { navigationDirectory: null, mobileNav: false }
            : {}),
        })),
      setSettingsOpen: (settingsOpen) =>
        set((state) => ({
          settingsOpen,
          commandOpen: false,
          ...(settingsOpen && (state.navigationDirectory || state.mobileNav)
            ? { navigationDirectory: null, mobileNav: false }
            : {}),
        })),
      openSettingsPage: (tab, settingsFocus) =>
        set({
          settingsPage: true,
          settingsTab: tab ?? get().settingsTab,
          settingsFocus,
          settingsOpen: false,
          expanded: null,
          commandOpen: false,
          mobileNav: false,
        }),
      closeSettingsPage: () => set({ settingsPage: false, settingsFocus: undefined }),
      askAgent: (text, options = {}) =>
        set({
          view: "agent",
          expanded: null,
          settingsPage: false,
          commandOpen: false,
          mobileNav: false,
          agentPrompt: { text, changes: options.changes },
        }),
      clearAgentPrompt: () => set({ agentPrompt: null }),
      setSettingsTab: (settingsTab, settingsFocus) => set({ settingsTab, settingsFocus }),
      openComposer: (composerKind, editingId = null, preset) =>
        set({
          composerOpen: true,
          composerKind,
          editingId,
          composerPreset: preset ?? null,
          expanded: null,
        }),
      closeComposer: () => set({ composerOpen: false, editingId: null, composerPreset: null }),
      openUsageSetup: (draft = {}) =>
        set({
          view: "usage",
          usageSetupDraft: normalizeUsageDraft(draft) as UsageSetupDraft,
          expanded: null,
          composerOpen: false,
          editingId: null,
          composerPreset: null,
          commandOpen: false,
          mobileNav: false,
          ...emptyAssetFilters,
        }),
      clearUsageSetup: () => set({ usageSetupDraft: null }),
      setMobileNav: (mobileNav) =>
        set((state) => ({
          mobileNav,
          ...(!mobileNav && state.navigationDirectory === "drawer"
            ? { navigationDirectory: null }
            : {}),
        })),
      setHydrated: (hydrated) => set({ hydrated }),

      upsertPhoneNumber: (record, targets) =>
        set(replacePhoneRelations(get(), normalizePhoneNumber(record), targets)),
      removePhoneNumber: (id) => {
        const state = get();
        const phoneNumbers = state.phoneNumbers.filter((record) => record.id !== id);
        set({ phoneNumbers, links: normalizeLinks(state.links, { ...state, phoneNumbers }) });
      },
      upsertServer: (s) => {
        const state = get(),
          servers = upsert(state.servers, s);
        set({ servers, links: normalizeLinks(state.links, { ...state, servers }) });
        logIncident(
          state,
          "server",
          state.servers.find((x) => x.id === s.id),
          s,
        );
      },
      upsertDomain: (s) => {
        const state = get();
        set({ domains: upsert(state.domains, s) });
        logIncident(
          state,
          "domain",
          state.domains.find((x) => x.id === s.id),
          s,
        );
      },
      upsertMail: (s) => set({ mailboxes: upsert(get().mailboxes, s) }),
      upsertAi: (s) => set({ aiAssets: upsert(get().aiAssets, s) }),
      syncAiAccount: (account, assetId) => {
        const previous =
          get().aiAssets.find((item) => item.oauthAccountId === account.id) ??
          get().aiAssets.find((item) => item.id === assetId);
        get().upsertAi(subscriptionFromAccount(account, previous));
      },
      disconnectAiAccount: (accountId) =>
        set({
          aiAssets: get().aiAssets.map((item) =>
            item.oauthAccountId === accountId
              ? { ...item, oauthDisconnected: true, status: "warning" }
              : item,
          ),
        }),
      upsertSecret: (s) => set({ secrets: upsert(get().secrets, s) }),
      upsertCert: (s) => {
        const state = get();
        set({ certs: upsert(state.certs, s) });
        logIncident(
          state,
          "cert",
          state.certs.find((x) => x.id === s.id),
          s,
        );
      },
      upsertService: (s) => set({ services: upsert(get().services, s) }),
      upsertReminder: (reminder) =>
        set({
          reminders: normalizeReminders(upsert(get().reminders, normalizeReminder(reminder))),
        }),
      removeReminder: (id) => set({ reminders: get().reminders.filter((r) => r.id !== id) }),
      completeReminder: (id) =>
        set({ reminders: get().reminders.map((r) => (r.id === id ? completeReminder(r) : r)) }),
      upsertAssetType: (type) =>
        set({
          assetTypes: normalizeAssetTypes(upsert(get().assetTypes, normalizeAssetType(type))),
        }),
      removeAssetType: (id) =>
        set({
          serviceTypeFilter: get().serviceTypeFilter === id ? "" : get().serviceTypeFilter,
          assetTypes: get().assetTypes.filter((type) => type.id !== id),
          services: get().services.map((service) => {
            if (service.typeId !== id) return service;
            const { typeId: _typeId, fields: _fields, ...rest } = service;
            return rest;
          }),
        }),

      remove: (kind, id) => {
        const key = collectionKey(kind);
        const removed = (
          get()[key] as { id: string; name?: string; address?: string; cn?: string }[]
        ).find((x) => x.id === id);
        set({
          [key]: (get()[key] as { id: string }[]).filter((x) => x.id !== id),
          links: normalizeLinks(get().links, {
            ...get(),
            [key]: (get()[key] as { id: string }[]).filter((x) => x.id !== id),
          } as AppState),
          expanded: null,
          ...(kind === "ai"
            ? {
                phoneNumbers: get().phoneNumbers.map((record) => ({
                  ...record,
                  subscriptionIds: record.subscriptionIds.filter(
                    (subscriptionId) => subscriptionId !== id,
                  ),
                })),
              }
            : {}),
        } as Partial<AppState>);
        get().log(t("已移除 {0}", removed?.name ?? removed?.address ?? removed?.cn ?? id), kind);
      },

      patchServerMetrics: (id, patch) =>
        set({
          servers: get().servers.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        }),

      log: (text, kind = "system", metadata) =>
        set({
          activity: retainActivity([
            {
              id: uid("act"),
              ...metadata,
              at: new Date().toISOString(),
              text,
              kind,
            },
            ...get().activity,
          ]),
        }),

      resetDemo: () =>
        set({
          ...initialSnapshot(),
          services: [],
          assetTypes: [],
          reminders: [],
          phoneNumbers: [],
          links: [],
          activity: initialActivity(),
          ...emptyUi,
        }),

      importSnapshot: (input) => {
        const snap = normalizeSnapshotImages(input);
        set({
          links: normalizeLinks(snap.links, snap),
          phoneNumbers: normalizePhoneNumbers(snap.phoneNumbers),
          assetTypes: normalizeAssetTypes(snap.assetTypes),
          reminders: normalizeReminders(snap.reminders),
          servers: withServerExpiry(snap.servers ?? []),
          domains: withBilling(snap.domains ?? []),
          mailboxes: snap.mailboxes ?? [],
          mailFolders: normalizeMailFolders(snap.mailFolders),
          secretFolders: normalizeSecretFolders(snap.secretFolders),
          aiAssets: snap.aiAssets ?? [],
          secrets: snap.secrets ?? [],
          certs: snap.certs ?? [],
          services: snap.services ?? [],
        });
      },
    }),
    {
      name: storageName,
      skipHydration: true,
      storage: assetPersistence.storage,
      // Records written before tags existed have no `tags` array, and every
      // reader treats it as required. Normalise once, on the way in.
      merge: (persisted, current) => {
        const saved = normalizeSnapshotImages(
          (persisted ?? initialSnapshot()) as Partial<AppState>,
          {
            strict: false,
          },
        );
        const merged: AppState = {
          ...current,
          ...saved,
          activity: retainActivity(saved.activity ?? current.activity),
          phoneNumbers: normalizePhoneNumbers(saved.phoneNumbers, false),
          assetTypes: normalizeAssetTypes(saved.assetTypes, false),
          reminders: normalizeReminders(saved.reminders, false),
          servers: withServerExpiry(withTags(saved.servers)),
          domains: withBilling(withTags(saved.domains)),
          mailboxes: withTags(saved.mailboxes),
          mailFolders: normalizeMailFolders(saved.mailFolders),
          secretFolders: normalizeSecretFolders(saved.secretFolders),
          aiAssets: withTags(saved.aiAssets),
          secrets: withTags(saved.secrets),
          certs: withTags(saved.certs),
          services: withTags(saved.services),
          links: normalizeLinks(saved.links, {
            servers: saved.servers ?? [],
            domains: saved.domains ?? [],
            mailboxes: saved.mailboxes ?? [],
            aiAssets: saved.aiAssets ?? [],
            secrets: saved.secrets ?? [],
            certs: saved.certs ?? [],
            services: saved.services ?? [],
            phoneNumbers: saved.phoneNumbers ?? [],
          }),
        };
        // Loading older web snapshots fills defaults in memory. UI changes must not
        // publish these defaults as an edit or invalidate other tabs’ revisions.
        if (isWeb()) {
          snapshotStorage.rememberLoaded(storageName, {
            state: persistedAssets(merged),
            version: 0,
          });
        }
        return merged;
      },
      partialize: persistedAssets,
    },
  ),
);

function withTags<T extends { tags?: string[] }>(list: T[] | undefined): T[] {
  return (list ?? []).map((x) => (Array.isArray(x.tags) ? x : { ...x, tags: [] }));
}

/** 费用是后加的可选字段：缺失保持缺失，残缺或非法的值直接去掉。 */
function withBilling<T extends { billing?: Billing }>(list: T[]): T[] {
  return list.map((x) => {
    const { billing: raw, ...rest } = x;
    const billing = normalizeBilling(raw);
    return { ...rest, ...(billing ? { billing } : {}) } as T;
  });
}

/** 服务器的 VPS 到期日同样是可选字段，统一成 YYYY-MM-DD。 */
function withServerExpiry(list: Server[]): Server[] {
  return withBilling(list).map(({ expiresAt: raw, expiryReminderDays: saved, ...rest }) => {
    const expiresAt = calendarDay(raw);
    const expiryReminderDays = normalizeExpiryReminderDays(saved);
    return {
      ...rest,
      ...(expiresAt ? { expiresAt } : {}),
      ...(expiryReminderDays !== undefined ? { expiryReminderDays } : {}),
    };
  });
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [item, ...list];
  const next = list.slice();
  next[i] = item;
  return next;
}

function collectionKey(
  kind: AssetKind,
): Exclude<
  keyof Snapshot,
  "links" | "mailFolders" | "secretFolders" | "phoneNumbers" | "assetTypes" | "reminders"
> {
  switch (kind) {
    case "server":
      return "servers";
    case "domain":
      return "domains";
    case "mail":
      return "mailboxes";
    case "ai":
      return "aiAssets";
    case "secret":
      return "secrets";
    case "cert":
      return "certs";
    case "service":
      return "services";
  }
}

export function snapshotOf(s: Snapshot): Snapshot {
  return {
    phoneNumbers: s.phoneNumbers ?? [],
    assetTypes: s.assetTypes ?? [],
    reminders: s.reminders ?? [],
    links: s.links ?? [],
    servers: s.servers,
    domains: s.domains,
    mailboxes: s.mailboxes,
    mailFolders: s.mailFolders,
    secretFolders: s.secretFolders,
    aiAssets: s.aiAssets,
    secrets: s.secrets,
    certs: s.certs,
    services: s.services ?? [],
  };
}
