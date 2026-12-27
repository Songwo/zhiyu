import * as Popover from "@radix-ui/react-popover";
import { Bookmark, Check, Pencil, Trash2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { randomId } from "@/lib/random-id";
import { useSettings } from "@/lib/settings";
import { emptyAssetFilters, useAppStore } from "@/lib/store";
import { openSavedFilter } from "@/lib/open-filter";
import {
  filterCriteria,
  hasCriteria,
  matchesFilter,
  readSavedFilters,
  SAVED_FILTER_LIMIT,
  type FilterView,
  type FilterCriteria,
  type SavedFilter,
} from "@/lib/saved-filters";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import "./saved-filter-menu.css";

const ranges = { week: "7 天内", month: "30 天内", missing: "未填到期日", overdue: "已逾期" };
function describe(item: FilterCriteria, types: { id: string; name: string }[]) {
  return [
    item.filter === "attention" && t("需处理"),
    item.expiryFilter !== "all" && t(ranges[item.expiryFilter]),
    item.serviceTypeFilter &&
      (types.find((type) => type.id === item.serviceTypeFilter)?.name ?? t("类型已移除")),
    ...item.tagFilter.map((tag) => "#" + tag),
  ]
    .filter(Boolean)
    .join(" · ");
}

function useCriteria() {
  return useAppStore(
    useShallow(({ filter, expiryFilter, serviceTypeFilter, tagFilter }) => ({
      filter,
      expiryFilter,
      serviceTypeFilter,
      tagFilter,
    })),
  );
}

export function SavedFilterStrip({ view }: { view: FilterView }) {
  const saved = useSettings((s) => s.savedFilters).filter((item) => item.view === view);
  const current = useCriteria();
  const typing = useAppStore((s) => !!s.query);
  const types = useAppStore((s) => s.assetTypes);
  if (!saved.length) return null;
  return (
    <div className="saved-filter-strip" role="group" aria-label={t("常用筛选")}>
      <Bookmark aria-hidden="true" />
      {saved.map((item) => {
        const active = !typing && matchesFilter(current, item);
        return (
          <button
            type="button"
            key={item.id}
            title={describe(item, types)}
            aria-pressed={active}
            aria-label={t("常用筛选「{0}」", item.name)}
            onClick={() =>
              active ? useAppStore.setState(emptyAssetFilters) : openSavedFilter(item)
            }
          >
            {active && <Check aria-hidden="true" />}
            <span>{item.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SavedFilterMenu({ view }: { view: FilterView }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const toggle = (value: boolean) => {
    if (!value) setEditing(null);
    setOpen(value);
  };
  const count = useSettings((s) => s.savedFilters.filter((item) => item.view === view).length);
  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Trigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="saved-filter-trigger"
          aria-label={t("常用筛选")}
          title={t("常用筛选")}
        >
          <Bookmark aria-hidden="true" fill={count ? "currentColor" : "none"} />
          <span>{t("常用筛选")}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="saved-filter-panel"
          align="end"
          collisionPadding={12}
          sideOffset={8}
          aria-label={t("常用筛选")}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229) event.preventDefault();
            else if (editing) {
              event.preventDefault();
              setEditing(null);
            }
          }}
        >
          <FilterEditor
            view={view}
            close={() => toggle(false)}
            editing={editing}
            rename={setEditing}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function FilterEditor({
  view,
  close,
  editing,
  rename,
}: {
  view: FilterView;
  close: () => void;
  editing: string | null;
  rename: (id: string | null) => void;
}) {
  const all = useSettings((s) => s.savedFilters);
  const save = useSettings((s) => s.setSavedFilters);
  const types = useAppStore((s) => s.assetTypes);
  const criteria = useCriteria();
  const saved = all.filter((item) => item.view === view);
  const current = saved.find((item) => matchesFilter(item, criteria));
  const summary = describe(criteria, types);
  const [draft, edit] = useState("");
  const [removed, setRemoved] = useState<{ item: SavedFilter; index: number } | null>(null);
  const [newName, setNewName] = useState("");
  const prior = useRef<string | null>(null);
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());
  useLayoutEffect(() => {
    if (!editing && prior.current) renameButtons.current.get(prior.current)?.focus();
    prior.current = editing;
  }, [editing]);
  const target = saved.find((item) => item.id === editing);
  if (target) {
    const trimmed = newName.trim();
    const duplicate = saved.some(
      (item) => item.id !== target.id && item.name.toLowerCase() === trimmed.toLowerCase(),
    );
    const valid = trimmed.length > 0 && !duplicate && !/[\r\t\n]/.test(trimmed);
    return (
      <>
        <header>
          <strong>{t("修改筛选名称")}</strong>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("返回")}
            onClick={() => rename(null)}
          >
            <X aria-hidden="true" />
          </Button>
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            save(all.map((item) => (item.id === target.id ? { ...item, name: trimmed } : item)));
            rename(null);
          }}
        >
          <label>
            {t("筛选名称")}
            <Input
              value={newName}
              autoFocus
              autoComplete="off"
              maxLength={48}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setNewName(event.target.value)}
              aria-invalid={duplicate}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.nativeEvent.isComposing || event.keyCode === 229)
                )
                  event.preventDefault();
              }}
            />
          </label>
          <p role="status">{duplicate ? t("这个名称已经用过了") : describe(target, types)}</p>
          <div className="filter-rename-actions">
            <Button size="sm" variant="ghost" onClick={() => rename(null)}>
              {t("取消")}
            </Button>
            <Button size="sm" type="submit" disabled={!valid}>
              {t("保存")}
            </Button>
          </div>
        </form>
      </>
    );
  }
  const name = draft.trim() || summary.slice(0, 48).trim();
  const problem = !hasCriteria(criteria)
    ? t("先选择状态、到期时间、标签或服务类型。搜索词不会保存。")
    : current
      ? t("已保存为「{0}」", current.name)
      : saved.length >= SAVED_FILTER_LIMIT
        ? t("本页最多保存 {0} 组筛选", SAVED_FILTER_LIMIT)
        : saved.some((item) => item.name.toLowerCase() === name.toLowerCase())
          ? t("这个名称已经用过了")
          : "";
  function onSave(event: FormEvent) {
    event.preventDefault();
    if (problem) return;
    const item = { id: randomId(), name, view, ...filterCriteria(criteria) };
    const next = readSavedFilters([...all, item]);
    if (!next.some((entry) => entry.id === item.id)) {
      toast.error(t("无法保存此组合，请检查名称和标签长度。"));
      return;
    }
    save(next);
    close();
    toast.success(t("筛选已保存"));
  }
  return (
    <>
      <header>
        <strong>
          {t("常用筛选")}{" "}
          <small>
            {saved.length} / {SAVED_FILTER_LIMIT}
          </small>
        </strong>
        <Popover.Close asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t("关闭")}>
            <X aria-hidden="true" />
          </Button>
        </Popover.Close>
      </header>
      {saved.length > 0 && (
        <ul>
          {saved.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="saved-filter-apply"
                onClick={() => {
                  openSavedFilter(item);
                  close();
                }}
              >
                <span>{item.name}</span>
                <small>{describe(item, types)}</small>
              </button>
              <button
                type="button"
                className="filter-rename"
                ref={(button) => {
                  if (button) renameButtons.current.set(item.id, button);
                  else renameButtons.current.delete(item.id);
                }}
                aria-label={t("重命名筛选「{0}」", item.name)}
                title={t("修改筛选名称")}
                onClick={() => {
                  setNewName(item.name);
                  rename(item.id);
                }}
              >
                <Pencil aria-hidden="true" />
              </button>
              <Button
                size="icon"
                variant="danger-ghost"
                aria-label={t("移除筛选「{0}」", item.name)}
                onClick={() => {
                  save(all.filter((x) => x.id !== item.id));
                  setRemoved({ item, index: all.indexOf(item) });
                }}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removed && (
        <div className="saved-filter-undo" role="status">
          <span>{t("已移除「{0}」", removed.item.name)}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const restored = all.slice();
              restored.splice(removed.index, 0, removed.item);
              save(restored);
              setRemoved(null);
            }}
          >
            {t("撤销移除")}
          </Button>
        </div>
      )}
      <form onSubmit={onSave}>
        {!hasCriteria(criteria) && (
          <div className="filter-examples">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useAppStore.setState({ filter: "attention" })}
            >
              {t("需处理")}
            </Button>
            {(["overdue", "week", "month"] as const).map((range) => (
              <Button
                key={range}
                variant="secondary"
                size="sm"
                onClick={() => useAppStore.setState({ expiryFilter: range })}
              >
                {t(ranges[range])}
              </Button>
            ))}
          </div>
        )}
        {hasCriteria(criteria) && !current && saved.length < SAVED_FILTER_LIMIT && (
          <>
            <label>
              {t("筛选名称")}
              <Input
                value={draft}
                onChange={(e) => edit(e.target.value)}
                placeholder={summary.slice(0, 48)}
                maxLength={48}
                autoComplete="off"
              />
            </label>
            {draft && <small>{summary}</small>}
            <p>{t("只在本机保存名称、状态、到期范围、标签和服务类型。应用时会清空搜索框。")}</p>
            <Button type="submit" disabled={!!problem} size="sm">
              {t("保存当前筛选")}
            </Button>
          </>
        )}
        {problem && <p role="status">{problem}</p>}
      </form>
    </>
  );
}
