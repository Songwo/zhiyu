import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { ChevronLeft, ChevronRight, ListFilter, RotateCcw } from "lucide-react";
import { selectResourceSnapshot } from "@/lib/asset-view";
import {
  ATTENTION_KIND,
  attentionRows,
  createAttentionFilter,
  type AttentionItem,
} from "@/lib/attention-list";
import { getLocale, t } from "@/lib/i18n";
import { openFromEvent } from "@/lib/open-asset";
import { chipClass, STATUS_LABEL } from "@/lib/status";
import { useAppStore } from "@/lib/store";
import type { AssetKind, ViewId } from "@/lib/types";
import { useLocalDay } from "@/lib/use-local-day";
import { cn } from "@/lib/utils";
import { KIND_ICON } from "./asset-icons";
import { Button } from "./ui/button";
import { EditorDialog } from "./ui/editor-dialog";
import { Input, Select } from "./ui/input";

const PAGE_SIZE = 20;
const KIND_VIEW: Record<AssetKind, ViewId> = {
  server: "servers",
  domain: "domains",
  mail: "mail",
  ai: "ai",
  secret: "vault",
  cert: "certs",
  service: "services",
};

function useAttentionRows(limit?: number) {
  const snapshot = useAppStore(useShallow(selectResourceSnapshot));
  const today = useLocalDay();
  return useMemo(
    () => attentionRows(snapshot, new Date(today + "T12:00:00"), limit),
    [snapshot, today, limit],
  );
}

function AttentionRow({ item, onSelect }: { item: AttentionItem; onSelect: () => void }) {
  const Icon = KIND_ICON[item.kind];
  const detail = t(ATTENTION_KIND[item.kind]) + " · " + item.detail;
  return (
    <li>
      <button
        type="button"
        className="row-tap flex w-full items-center gap-2.5 px-4 py-2.5 text-left hover:bg-line focus-visible:bg-line"
        onClick={(event) => {
          onSelect();
          if (item.kind === "phone") useAppStore.getState().openPhones({ id: item.id });
          else openFromEvent(event, item.kind, item.id);
        }}
      >
        <Icon
          className={cn("size-4 shrink-0", item.status === "offline" ? "text-crit" : "text-warn")}
          strokeWidth={1.9}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium" title={item.title}>
            {item.title}
          </span>
          <span className="block truncate text-2xs text-muted" title={detail}>
            {detail}
          </span>
        </span>
        <span className={chipClass(item.status)}>{t(STATUS_LABEL[item.status])}</span>
      </button>
    </li>
  );
}

export function AttentionPreview() {
  const alerts = useAttentionRows(5);
  return alerts.length === 0 ? (
    <p className="px-4 pb-4 text-meta text-muted">{t("暂无待处理事项")}</p>
  ) : (
    <>
      <ul>
        {alerts.map((item) => (
          <AttentionRow
            key={item.kind + ":" + item.id}
            item={item}
            onSelect={() => {
              const state = useAppStore.getState();
              if (item.kind !== "phone" && state.view !== KIND_VIEW[item.kind])
                state.setView(KIND_VIEW[item.kind]);
            }}
          />
        ))}
      </ul>
      <div className="border-t border-line px-4 py-1">
        <AttentionButton />
      </div>
    </>
  );
}

export function AttentionButton({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={children ? "overview-review" : "section-link min-h-9"}
        aria-label={t("查看全部待处理事项")}
        aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        {children ?? (
          <>
            <ListFilter aria-hidden="true" />
            {t("查看全部")}
          </>
        )}
      </button>
      {open && <AttentionDialog key={getLocale()} onClose={() => setOpen(false)} />}
    </>
  );
}

function AttentionDialog({ onClose }: { onClose: () => void }) {
  const rows = useAttentionRows();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const focusFirst = useRef(false);
  const filter = useMemo(() => createAttentionFilter(rows), [rows]);
  const matches = useMemo(() => filter(query, kind, status), [filter, query, kind, status]);
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  if (page !== current) setPage(current);
  const visible = matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  useLayoutEffect(() => {
    if (!focusFirst.current) return;
    focusFirst.current = false;
    list.current?.querySelector("button")?.focus();
  }, [current]);

  function moveFocus(event: KeyboardEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      !list.current
    )
      return;
    const buttons = Array.from(list.current.querySelectorAll("button"));
    if (event.target === search.current) {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      buttons[0]?.focus();
      return;
    }
    const index = buttons.findIndex((button) => button === event.target);
    if (index < 0) return;
    switch (event.key) {
      case "ArrowUp":
        (buttons[index - 1] ?? search.current)?.focus();
        break;
      case "ArrowDown":
        buttons[index + 1]?.focus();
        break;
      case "Home":
        buttons[0]?.focus();
        break;
      case "End":
        buttons.at(-1)?.focus();
        break;
      case "PageUp":
      case "PageDown": {
        const next = current + (event.key === "PageDown" ? 1 : -1);
        if (next >= 1 && next <= pages) {
          focusFirst.current = true;
          setPage(next);
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <EditorDialog title={t("待处理事项")} onClose={onClose}>
      <div className="attention-browser">
        <div className="attention-filters grid grid-cols-2 gap-2 border-b border-line p-3">
          <div className="col-span-full flex items-center gap-2">
            <Input
              ref={search}
              type="search"
              className="min-w-0"
              autoFocus={window.matchMedia("(pointer: fine)").matches}
              aria-label={t("搜索待处理事项")}
              placeholder={t("搜索名称、类型或提示")}
              value={query}
              onKeyDown={moveFocus}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={t("重置筛选")}
              title={t("重置筛选")}
              disabled={!kind && !status && !query}
              onClick={() => {
                setQuery("");
                setKind("");
                setStatus("");
                setPage(1);
                search.current?.focus();
              }}
            >
              <RotateCcw />
            </Button>
          </div>
          <Select
            className="min-w-0"
            aria-label={t("资产类型")}
            value={kind}
            onValueChange={(value) => {
              setKind(value);
              setPage(1);
            }}
            options={[
              { value: "", label: t("全部类型") },
              ...Object.entries(ATTENTION_KIND).map(([value, label]) => ({
                value,
                label: t(label),
              })),
            ]}
          />
          <Select
            className="min-w-0"
            aria-label={t("按状态筛选")}
            value={status}
            onValueChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: "", label: t("全部状态") },
              { value: "offline", label: t(STATUS_LABEL.offline) },
              { value: "warning", label: t(STATUS_LABEL.warning) },
            ]}
          />
        </div>
        {matches.length ? (
          <ul
            key={JSON.stringify([query, kind, status, current])}
            ref={list}
            onKeyDown={moveFocus}
            className="min-h-0 divide-y divide-line overflow-y-auto overscroll-contain"
          >
            {visible.map((item) => (
              <AttentionRow key={item.kind + ":" + item.id} item={item} onSelect={onClose} />
            ))}
          </ul>
        ) : (
          <p className="p-5 text-center text-meta text-muted">
            {t("没有匹配的资产，请调整筛选条件。")}
          </p>
        )}
        <div className="flex items-center justify-between gap-1 border-t border-line px-3 py-1.5">
          <Button
            size="icon"
            variant="ghost"
            className={pages === 1 ? "invisible" : "shrink-0"}
            aria-label={t("上一页")}
            disabled={current <= 1}
            onClick={(event) => {
              focusFirst.current = !event.detail;
              setPage(current - 1);
            }}
          >
            <ChevronLeft />
          </Button>
          <div className="text-center text-meta text-muted tabular-nums" role="status">
            <span>{t("共 {0} 项", matches.length)}</span>
            {pages > 1 && (
              <span className="ml-2 inline-block">{t("第 {0} / {1} 页", current, pages)}</span>
            )}
          </div>
          <Button
            size="icon"
            variant="ghost"
            className={pages === 1 ? "invisible" : "shrink-0"}
            aria-label={t("下一页")}
            disabled={current >= pages}
            onClick={(event) => {
              focusFirst.current = !event.detail;
              setPage(current + 1);
            }}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </EditorDialog>
  );
}
