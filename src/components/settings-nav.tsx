import { useRef, useState, type KeyboardEvent } from "react";
import {
  Archive,
  BookOpen,
  CircleHelp,
  CircleUserRound,
  CloudCog,
  HardDrive,
  History,
  KeyRound,
  MonitorCog,
  Palette,
  Plug,
  Radio,
  RefreshCw,
  Search,
  TerminalSquare,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  SETTINGS_GROUPS,
  appearanceTarget,
  type AppearanceControl,
  settingsAliases,
  settingsLabel,
  type SettingsTab,
} from "@/lib/settings-directory";
import { commandResults } from "@/lib/command-results.mjs";
import { isWeb } from "@/lib/web";
import { t } from "@/lib/i18n";
import "./settings-nav.css";

const icons: Record<SettingsTab, LucideIcon> = {
  profile: CircleUserRound,
  appearance: Palette,
  agent: BookOpen,
  integrations: CloudCog,
  monitoring: MonitorCog,
  terminal: TerminalSquare,
  "mail-push": Radio,
  extension: Plug,
  vault: KeyRound,
  data: Archive,
  sync: RefreshCw,
  storage: HardDrive,
  about: CircleHelp,
  changelog: History,
};

export function SettingsNav({
  tab,
  select,
}: {
  tab: SettingsTab;
  select: (id: SettingsTab, target?: AppearanceControl) => void;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const results = query.trim()
    ? commandResults(
        SETTINGS_GROUPS.map((group) => ({
          heading: t(group.title),
          entries: group.tabs.map((entry) => ({
            id: entry.id,
            label: t(settingsLabel(entry, isWeb())),
            search: t(group.title),
            aliases: settingsAliases(entry.id),
          })),
        })),
        query,
      )
    : null;
  const groups =
    results?.sections.map((group) => ({ title: group.heading, tabs: group.entries })) ??
    SETTINGS_GROUPS;
  function clear() {
    setQuery("");
    input.current?.focus({ preventScroll: true });
    if (root.current) root.current.scrollTop = 0;
  }
  function choose(id: SettingsTab) {
    const target = id === "appearance" ? appearanceTarget(query) : undefined;
    select(id, target?.id);
    if (query) clear();
    if (target) return;
    requestAnimationFrame(() => {
      const pane = root.current?.nextElementSibling;
      if (!pane) return;
      pane.scrollTop = 0;
      if (pane.closest(".settings-page")) {
        const workspace = pane.closest(".workspace-scroll");
        if (workspace) workspace.scrollTop = 0;
      }
      root.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    });
  }
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      clear();
      return;
    }
    if (event.target === input.current && event.key === "Enter" && results) {
      event.preventDefault();
      const first = results.sections[0]?.entries[0]?.id;
      if (first && !event.repeat) choose(first);
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const targets = [
      input.current,
      ...(root.current?.querySelectorAll<HTMLButtonElement>(".settings-tab") ?? []),
    ];
    const current = targets.findIndex((el) => el === event.target);
    if (current < 0) return;
    event.preventDefault();
    const dest =
      targets[(current + (event.key === "ArrowUp" ? -1 : 1) + targets.length) % targets.length];
    dest?.focus({ preventScroll: true });
    dest?.scrollIntoView({ block: "nearest" });
  }
  return (
    <nav
      ref={root}
      aria-label={t("设置分类")}
      className="settings-nav flex min-h-0 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line p-2"
      onKeyDown={navigate}
    >
      <h2 className="sr-only">{t("设置")}</h2>
      <div className="settings-search">
        <Search aria-hidden="true" />
        <input
          ref={input}
          type="text"
          aria-label={t("查找设置")}
          placeholder={t("查找设置")}
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (root.current) root.current.scrollTop = 0;
          }}
        />
        {query && (
          <button type="button" aria-label={t("清除搜索")} onClick={clear}>
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      {results && !results.total && (
        <p role="status" className="px-2 py-4 text-meta text-muted">
          {t("没有匹配项")}
        </p>
      )}
      {groups.map((group) => (
        <div key={group.title} role="group" aria-label={t(group.title)} className="mb-2">
          <div className="settings-tab-group">{t(group.title)}</div>
          {group.tabs.map((entry) => {
            const Icon = icons[entry.id];
            return (
              <button
                type="button"
                key={entry.id}
                aria-current={tab === entry.id ? "page" : undefined}
                className={tab === entry.id ? "settings-tab settings-tab-on" : "settings-tab"}
                onClick={() => choose(entry.id)}
              >
                <Icon aria-hidden="true" strokeWidth={1.75} />
                {t(settingsLabel(entry, isWeb()))}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
