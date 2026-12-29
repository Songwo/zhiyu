import {
  SETTINGS_GROUPS,
  settingsLabel,
  settingsAliases,
  appearanceTarget,
} from "@/lib/settings-directory";
import { KIND_ICON } from "./asset-icons";
import { Command } from "cmdk";
import * as Dialog from "@radix-ui/react-dialog";
import {
  CalendarDays,
  Bookmark,
  Search,
  History,
  CornerDownLeft,
  Keyboard,
  Settings2,
  SunMoon,
  Sparkles,
  Plus,
  SquareTerminal,
  Tag,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { lazyValue } from "@/lib/lazy-value";
import { createCommandSearch } from "@/lib/command-results.mjs";
import { pageKeywords } from "@/lib/page-keywords";
import { openSavedFilter } from "@/lib/open-filter";
import { NAV_GROUPS } from "@/lib/navigation";
import { isWeb } from "@/lib/web";
import { isDesktop } from "@/lib/desktop";
import { shortcut } from "@/lib/shortcut-labels";
import { useNavHistory } from "@/lib/nav-history";
import { NAV_ALL as NAV } from "./web-nav";
import { useAppStore } from "@/lib/store";
import { KIND_LABEL } from "@/lib/status";
import { tagIndex, tagsOf } from "@/lib/tags";
import type { AssetKind } from "@/lib/types";
import { t } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { SHORTCUTS_EVENT } from "./keyboard-shortcuts";
import { PagePin } from "./page-pin";
import {
  canRestoreWorkspaceFocus,
  returnWorkspaceFocus,
  trackWorkspaceDialog,
  workspaceTrigger,
} from "./workspace-focus";
import "./command-palette.css";
import { useSearchHint } from "./use-search-hint";

interface Entry {
  id: string;
  page?: (typeof NAV)[number];
  /** What cmdk filters against — never rendered. */
  search: string;
  aliases?: string[];
  icon: LucideIcon;
  label: string;
  meta?: string;
  hint?: string;
  run: (query: string) => void;
}

interface Section {
  heading: string;
  scope: "page" | "action" | "asset" | "tag" | "ssh";
  entries: Entry[];
}

/** 弹窗内按需生成条目。只浏览页面或操作时，无需为每项资产创建动作和标签索引。 */
function deferredSection(
  scope: Section["scope"],
  heading: string,
  collect: () => Entry[],
): Section {
  let entries: Entry[] | undefined;
  return {
    scope,
    heading,
    get entries() {
      return (entries ??= collect());
    },
  };
}

const webSuggestions = ["overview", "servers", "domains", "renewals", "docs", "host"];

const categories = [
  ["", "全部"],
  ["page", "页面"],
  ["asset", "资产"],
  ["action", "操作"],
  ["tag", "标签"],
  ["ssh", "SSH"],
] as const;

// 保留弹窗的 Tab 循环和 Esc，避免工具按钮的回车/方向键也驱动列表。
function buttonKeys(event: React.KeyboardEvent<HTMLButtonElement>) {
  if (["Enter", " ", "Home", "End", "ArrowDown", "ArrowUp"].includes(event.key))
    event.stopPropagation();
}

// 工作区只复用未变化的展示条目。用户输入、规范化索引、号码备注和 SSH 操作留在弹窗内。
function useAssetCatalog(onClose: () => void) {
  const setView = useAppStore((s) => s.setView);
  const focusTag = useAppStore((s) => s.focusTag);
  const setExpanded = useAppStore((s) => s.setExpanded);
  const servers = useAppStore((s) => s.servers);
  const domains = useAppStore((s) => s.domains);
  const mailboxes = useAppStore((s) => s.mailboxes);
  const aiAssets = useAppStore((s) => s.aiAssets);
  const secrets = useAppStore((s) => s.secrets);
  const certs = useAppStore((s) => s.certs);
  const services = useAppStore((s) => s.services);

  return useMemo(() => {
    /** Open an asset's detail sheet from the middle of the screen. */
    const reveal = (kind: AssetKind, id: string, view: Parameters<typeof setView>[0]) => () => {
      setView(view);
      const w = Math.min(560, window.innerWidth - 48);
      setExpanded({
        kind,
        id,
        origin: {
          x: (window.innerWidth - w) / 2,
          y: window.innerHeight * 0.32,
          w,
          h: 180,
        },
      });
      onClose();
    };

    const kindNames: Partial<Record<AssetKind, string>> = {};
    const asset = (
      kind: AssetKind,
      id: string,
      label: string,
      meta: string,
      tags: string[],
      view: Parameters<typeof setView>[0],
    ): Entry => ({
      id: `${kind}:${id}`,
      search: `${tags.join(" ")} ${(kindNames[kind] ??= t(KIND_LABEL[kind]))}`,
      icon: KIND_ICON[kind],
      label,
      meta,
      run: reveal(kind, id, view),
    });

    const lists = [servers, domains, mailboxes, aiAssets, secrets, services, certs];
    return {
      servers,
      hasAssets: lists.some((rows) => rows.length),
      hasTags: lazyValue(() => lists.some((rows) => rows.some((item) => tagsOf(item).length))),
      assets: lazyValue<Entry[]>(() => [
        ...servers.map((s) => asset("server", s.id, s.name, s.host, tagsOf(s), "servers")),
        ...domains.map((s) => asset("domain", s.id, s.name, s.registrar, tagsOf(s), "domains")),
        ...mailboxes.map((s) => asset("mail", s.id, s.address, s.domain, tagsOf(s), "mail")),
        ...aiAssets.map((s) => asset("ai", s.id, s.name, s.provider, tagsOf(s), "ai")),
        ...secrets.map((s) => asset("secret", s.id, s.name, s.hint, tagsOf(s), "vault")),
        ...services.map((s) => asset("service", s.id, s.name, s.url, tagsOf(s), "services")),
        ...certs.map((s) => asset("cert", s.id, s.cn, s.issuer, tagsOf(s), "certs")),
      ]),
      tags: lazyValue<Entry[]>(() => {
        const tags = tagIndex({
          servers,
          domains,
          mailboxes,
          aiAssets,
          secrets,
          certs,
          services,
        });
        return tags.map((entry) => ({
          id: `tag:${entry.tag}`,
          search: t("标签 分组 {0}", entry.tag),
          icon: Tag,
          label: entry.tag,
          meta: t("{0} 项资产", entry.total),
          run: () => {
            focusTag(entry.tag);
            onClose();
          },
        }));
      }),
    };
  }, [
    servers,
    domains,
    mailboxes,
    aiAssets,
    secrets,
    certs,
    services,
    setView,
    setExpanded,
    focusTag,
    onClose,
  ]);
}

export function CommandPalette() {
  const open = useAppStore((s) => s.commandOpen);
  const setOpen = useAppStore((s) => s.setCommandOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const catalog = useAssetCatalog(close);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-command-scrim fixed inset-0 z-50 bg-scrim" />
        <Palette onClose={close} catalog={catalog} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Palette({
  onClose,
  catalog,
}: {
  onClose: () => void;
  catalog: ReturnType<typeof useAssetCatalog>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hint = useSearchHint(input, "workspace");
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  // 手机软键盘通常只收缩视觉视口，布局视口与 dvh 可能仍是全屏高度。
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const node = panel.current;
    if (!viewport || !node) return;
    function align() {
      if (!viewport || !node) return;
      const zoom = Number(document.documentElement.style.zoom) || 1;
      const inset = viewport.scale === 1 && viewport.height + 2 < window.innerHeight;
      node.toggleAttribute("data-keyboard", inset);
      node.style.setProperty("--visual-height", `${viewport.height / zoom}px`);
      node.style.setProperty("--visual-top", `${viewport.offsetTop / zoom}px`);
    }
    align();
    viewport.addEventListener("resize", align);
    viewport.addEventListener("scroll", align);
    return () => {
      viewport.removeEventListener("resize", align);
      viewport.removeEventListener("scroll", align);
    };
  }, []);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("");
  const recent = useNavHistory((s) => s.recent);
  const pinned = useSettings((s) => s.sidebarFavorites);
  const savedFilters = useSettings((s) => s.savedFilters);
  const current = useAppStore((s) => s.view);
  const deferredQuery = useDeferredValue(query);
  const setView = useAppStore((s) => s.setView);
  const openSsh = useAppStore((s) => s.openSsh);
  const openComposer = useAppStore((s) => s.openComposer);
  const { servers } = catalog;
  const phoneNumbers = useAppStore((s) => s.phoneNumbers);

  /**
   * Sections are built from data and empty ones are dropped — a heading with
   * nothing under it (which is what an empty estate used to show) reads as a
   * broken list rather than an empty one.
   */
  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];

    const pages: Entry[] = NAV.map((n) => ({
      id: `page:${n.id}`,
      page: n,
      search: t("{0} 页面", n.label),
      aliases: pageKeywords(
        n.id,
        n.label,
        NAV_GROUPS.find((group) => group.items.some((item) => item.id === n.id))?.title,
      ),
      icon: n.icon,
      label: t(n.label),
      run: () => {
        setView(n.id);
        onClose();
      },
    }));
    out.push({ scope: "page", heading: t("页面"), entries: pages });

    // 常用操作：搜「主题」「设置」「模板」「快捷键」都能直达。
    out.push({
      scope: "action",
      heading: t("操作"),
      entries: [
        {
          id: "action:templates",
          search: t("订阅模板 常用订阅 新建 ChatGPT iCloud Cloudflare"),
          icon: Sparkles,
          label: t("从常用订阅模板添加"),
          run: () => {
            onClose();
            useAppStore.getState().setCreatePickerOpen(true);
          },
        },
        {
          id: "action:custom-type",
          search: t("自定义资产 自定义类型 字段 NAS 新建类型"),
          icon: Sparkles,
          label: t("新建自定义资产类型"),
          run: () => {
            onClose();
            useAppStore.getState().setCreatePickerOpen(true);
          },
        },
        {
          id: "action:calendar",
          search: t("续费日历 到期 续费 费用"),
          icon: CalendarDays,
          label: t("打开续费日历"),
          run: () => {
            setView("renewals");
            onClose();
          },
        },
        {
          id: "action:theme",
          search: t("切换主题 深色 浅色 外观 dark light"),
          icon: SunMoon,
          label: t("切换深色 / 浅色外观"),
          run: () => {
            const settings = useSettings.getState();
            settings.setTheme(settings.resolved === "dark" ? "light" : "dark");
            onClose();
          },
        },
        {
          id: "action:settings",
          search: t("系统设置 偏好"),
          aliases: [
            "设置",
            "系统设置",
            "偏好设置",
            "shezhi",
            "sz",
            "xtsz",
            "settings",
            "preferences",
          ],
          icon: Settings2,
          label: t("打开系统设置"),
          run: () => {
            onClose();
            useAppStore.getState().openSettingsPage();
          },
        },
        {
          id: "action:shortcuts",
          search: t("键盘快捷键 快捷键 帮助 shortcut"),
          aliases: ["kuaijiejian", "kjj", "shortcuts", "help"],
          icon: Keyboard,
          label: t("键盘快捷键"),
          run: () => {
            onClose();
            window.dispatchEvent(new Event(SHORTCUTS_EVENT));
          },
        },
      ],
    });

    if (savedFilters.length) {
      out.push({
        scope: "action",
        heading: t("常用筛选"),
        entries: savedFilters.map((item) => ({
          id: "filter:" + item.id,
          label: item.name,
          meta: t(NAV.find((entry) => entry.id === item.view)!.label),
          search: t("常用筛选"),
          icon: Bookmark,
          run: () => {
            openSavedFilter(item);
            onClose();
          },
        })),
      });
    }

    out.push({
      scope: "action",
      heading: t("设置分类"),
      entries: SETTINGS_GROUPS.flatMap((group) =>
        group.tabs.map((entry) => ({
          id: "setting:" + entry.id,
          label: t(settingsLabel(entry, isWeb())),
          meta: t("系统设置"),
          aliases: settingsAliases(entry.id),
          search: t(group.title) + " " + entry.label + " settings",
          icon: Settings2,
          run: (query) => {
            onClose();
            const target = entry.id === "appearance" ? appearanceTarget(query) : undefined;
            useAppStore.getState().openSettingsPage(entry.id, target?.id);
          },
        })),
      ),
    });
    if (phoneNumbers.length || catalog.hasAssets) {
      out.push(
        deferredSection("asset", t("资产"), () => {
          if (!phoneNumbers.length) return catalog.assets();
          const phones = phoneNumbers.map((phone) => ({
            id: `phone:${phone.id}`,
            search: `${phone.provider} ${phone.notes}`,
            icon: KIND_ICON.phone,
            label: phone.label || phone.number,
            meta: phone.label ? phone.number : phone.provider,
            run: () => {
              useAppStore.getState().openPhones({ id: phone.id });
              onClose();
            },
          }));
          return [...phones, ...catalog.assets()];
        }),
      );
    }
    if (catalog.hasTags()) out.push(deferredSection("tag", t("分组"), catalog.tags));
    out.push({
      scope: "action",
      heading: t("新建"),
      entries: (Object.keys(KIND_LABEL) as AssetKind[]).map((kind) => ({
        id: `new:${kind}`,
        search: t("新建 添加 {0}", t(KIND_LABEL[kind])),
        icon: Plus,
        label: t("添加{0}", t(KIND_LABEL[kind])),
        aliases: ["新建" + KIND_LABEL[kind], "添加" + KIND_LABEL[kind], "新增" + KIND_LABEL[kind]],
        run: () => {
          openComposer(kind);
          onClose();
        },
      })),
    });

    if (servers.some((server) => server.sshConfigured !== false))
      out.push(
        deferredSection("ssh", t("SSH 会话"), () =>
          servers
            .filter((server) => server.sshConfigured !== false)
            .map((s) => ({
              id: `ssh:${s.id}`,
              search: `ssh ${s.name} ${s.host} ${s.username} ${tagsOf(s).join(" ")}`,
              icon: SquareTerminal,
              label: t("连接 {0}", s.name),
              meta: `${s.username}@${s.host}`,
              hint: s.status === "offline" ? t("离线") : undefined,
              run: () => {
                if (s.status !== "offline") openSsh(s.id);
                else setView("servers");
                onClose();
              },
            })),
        ),
      );
    return out;
  }, [servers, phoneNumbers, catalog, setView, openSsh, openComposer, savedFilters, onClose]);

  const search = useMemo(() => createCommandSearch(sections), [sections]);
  const available = categories.filter(([key]) => !key || sections.some((s) => s.scope === key));
  const filter = available.some(([key]) => key === scope) ? scope : "";
  const results = useMemo(() => {
    if (filter || deferredQuery.trim()) return search(deferredQuery, filter);
    // 空查询只展示便于回访的入口，避免用大量资产名称占满视窗。
    const pages = sections.find((part) => part.scope === "page")!.entries;
    const pick = (ids: readonly string[]) =>
      ids.flatMap((id) => pages.find((entry) => entry.id === "page:" + id) ?? []);
    const opened = pick(recent);
    const favorites = isWeb() ? webSuggestions : pinned;
    const shortcuts = pick(favorites)
      .filter((entry) => !opened.includes(entry) && entry.id !== "page:" + current)
      .slice(0, 5);
    const actions = sections.find((part) => part.scope === "action")!.entries;
    const suggestions = [
      { scope: "recent", heading: t("最近访问"), entries: opened },
      { scope: "page", heading: t("常用入口"), entries: shortcuts },
      {
        scope: "action",
        heading: t("常用操作"),
        entries: actions.filter((entry) =>
          ["action:templates", "action:calendar", "action:settings", "action:shortcuts"].includes(
            entry.id,
          ),
        ),
      },
    ].filter((part) => part.entries.length);
    const shown = suggestions.reduce((count, part) => count + part.entries.length, 0);
    return { sections: suggestions, total: shown, shown };
  }, [search, sections, deferredQuery, filter, recent, pinned, current]);
  const selectionKey = filter + ":" + deferredQuery;
  const control = appearanceTarget(deferredQuery);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [selectionKey]);
  // cmdk 的内部筛选已禁用。查询更新后，旧选项可能被卸载，显式保持一个可见的活动项。
  const [selection, setSelection] = useState({ query: "", id: "" });
  const entries = results.sections.flatMap((group) => group.entries);
  const listId = useId();
  const optionIds = new Map(entries.map((item, index) => [item.id, `${listId}-option-${index}`]));
  const active =
    (selection.query === selectionKey && entries.find((item) => item.id === selection.id)) ||
    entries[0];
  // 只在首组唯一命中页面时提供星标。鼠标移向页脚经过别的结果时，目标保持不变。
  const first = results.sections[0];
  const pinTarget =
    !isWeb() &&
    query === deferredQuery &&
    query.trim() &&
    first?.scope === "page" &&
    first.entries.length === 1
      ? first.entries[0].page
      : undefined;
  const slot = pinTarget && isDesktop() ? pinned.indexOf(pinTarget.id) + 1 : 0;
  const pinKey = slot > 0 && slot <= 9 ? shortcut(String(slot)) : null;
  return (
    <Dialog.Content
      ref={panel}
      aria-describedby={undefined}
      className="workspace-command"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        trackWorkspaceDialog(event);
        trigger.current = workspaceTrigger();
        input.current?.focus({ preventScroll: true });
      }}
      onEscapeKeyDown={(event) => {
        // 输入法取消选字时保留搜索与下层页面。
        event.preventDefault();
        if (!event.isComposing && event.keyCode !== 229) onClose();
      }}
      onCloseAutoFocus={(event) => {
        if (canRestoreWorkspaceFocus(event)) returnWorkspaceFocus(trigger.current);
      }}
    >
      <Dialog.Title className="sr-only">{t("搜索资产与操作")}</Dialog.Title>
      <Command
        label={t("搜索资产与操作")}
        className="workspace-command-body flex flex-col overflow-hidden rounded-xl bg-card shadow-float"
        loop
        vimBindings={false}
        shouldFilter={false}
        value={active?.id ?? ""}
        onValueChange={(id) => setSelection({ query: selectionKey, id })}
      >
        <div className="workspace-command-field">
          <Search className="size-5 shrink-0" aria-hidden="true" />
          <Command.Input
            asChild
            ref={input}
            aria-label={t("搜索资产与操作")}
            value={query}
            onValueChange={setQuery}
            placeholder={hint}
            className="h-13 min-w-0 flex-1 bg-transparent px-2 text-body outline-none placeholder:text-subtle"
          >
            <input
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation();
              }}
              aria-activedescendant={
                active && query === deferredQuery ? optionIds.get(active.id) : undefined
              }
            />
          </Command.Input>
          <Dialog.Close
            className="workspace-command-close"
            aria-label={t("关闭搜索")}
            onKeyDown={buttonKeys}
          >
            <X className="size-4" />
          </Dialog.Close>
          {query && (
            <button
              type="button"
              className="workspace-command-clear"
              aria-label={t("清除搜索")}
              onKeyDown={buttonKeys}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              {t("清除")}
            </button>
          )}
        </div>
        <div className="workspace-command-filters" role="group" aria-label={t("搜索范围")}>
          {available.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onMouseDown={(event) => event.preventDefault()}
              onKeyDown={buttonKeys}
              onClick={() => {
                setScope(key);
                input.current?.focus({ preventScroll: true });
              }}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <Command.List
          ref={list}
          aria-busy={query !== deferredQuery}
          className="min-h-0 flex-1 overflow-y-auto p-2"
        >
          {query === deferredQuery && (
            <Command.Empty className="px-3 py-8 text-center text-meta text-muted">
              <p>{t("没有匹配项")}</p>
              {filter && (
                <button
                  type="button"
                  className="workspace-command-expand"
                  onKeyDown={buttonKeys}
                  onClick={() => {
                    setScope("");
                    input.current?.focus();
                  }}
                >
                  {t("在全部范围搜索")}
                </button>
              )}
            </Command.Empty>
          )}
          {results.sections.map((section) => (
            <Command.Group key={section.heading} heading={section.heading} className="cmd-group">
              {section.entries.map((entry) => (
                <Item
                  key={entry.id}
                  optionId={optionIds.get(entry.id)!}
                  value={entry.id}
                  onSelect={() => {
                    if (query === deferredQuery) entry.run(query);
                  }}
                >
                  <entry.icon
                    className="command-entry-icon size-4 shrink-0"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {entry.id === "setting:appearance" && control && t(control.label) + " · "}
                    {entry.label}
                  </span>
                  {entry.meta && (
                    <span className="truncate font-mono text-2xs text-subtle">{entry.meta}</span>
                  )}
                  {entry.hint && <span className="ml-auto chip chip-mute">{entry.hint}</span>}
                  {pinKey && entry.page === pinTarget && (
                    <kbd
                      className="ml-auto command-pin-shortcut"
                      aria-hidden="true"
                      title={t("关闭搜索后，按 {0} 打开", pinKey)}
                    >
                      {pinKey}
                    </kbd>
                  )}
                  {section.scope === "recent" && (
                    <History aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-muted" />
                  )}
                  <CornerDownLeft
                    aria-hidden="true"
                    className="command-entry-return size-4 shrink-0"
                  />
                </Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
        {results.total > results.shown && (
          <p className="shrink-0 border-t border-line px-4 py-2 text-2xs text-muted" role="status">
            {t("显示前 {0} 项，共 {1} 项；继续输入可缩小范围。", results.shown, results.total)}
          </p>
        )}
        <footer className="command-actions flex shrink-0 items-center gap-4 border-t border-line px-4 text-2xs text-subtle">
          <span>
            <Key>↑</Key>
            <Key>↓</Key> {t("选择")}
          </span>
          <span>
            <Key>↵</Key> {t("打开")}
          </span>
          <span>
            <Key>esc</Key> {t("关闭")}
          </span>
          {pinTarget && <PagePin page={pinTarget} palette onKeyDown={buttonKeys} />}
        </footer>
      </Command>
    </Dialog.Content>
  );
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="mr-1 inline-grid h-4 min-w-4 place-items-center rounded-xs bg-line px-1 font-mono text-2xs text-muted">
      {children}
    </kbd>
  );
}

function Item({
  optionId,
  value,
  children,
  onSelect,
}: {
  optionId: string;
  value: string;
  children: ReactNode;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      asChild
      value={value}
      onSelect={onSelect}
      className="flex h-10 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-meta transition-colors duration-150 ease-out data-[selected=true]:bg-line"
    >
      <div id={optionId}>{children}</div>
    </Command.Item>
  );
}
