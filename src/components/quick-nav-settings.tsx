import { useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, LayoutGrid } from "lucide-react";
import { t } from "@/lib/i18n";
import { DEFAULT_QUICK_NAV, quickNavItems, setQuickNavSlot } from "@/lib/navigation";
import { useSettings } from "@/lib/settings";
import { isWeb } from "@/lib/web";
import { quickNavLabel, useQuickNavPages } from "./quick-nav-items";
import { NAV_ALL } from "./web-nav";
import { Button } from "./ui/button";
import "./quick-nav-settings.css";

export function QuickNavSettings() {
  const mode = isWeb() ? "web" : "desktop";
  const items = useQuickNavPages(mode);
  const ids = useSettings((s) => s.quickNav[mode]);
  const favorites = useSettings((s) => s.sidebarFavorites);
  const save = useSettings((s) => s.setQuickNav);
  const [notice, setNotice] = useState("");
  const defaults = DEFAULT_QUICK_NAV[mode];
  const fromSidebar = quickNavItems(mode, favorites);

  return (
    <section data-appearance="bottom" className="quick-editor" aria-label={t("底部导航")}>
      <h3>{t("底部导航")}</h3>
      <p>{t("窄屏时显示。点一个位置更换功能，选中已有功能会交换位置。")}</p>
      <div className="quick-editor-preview">
        {items.map(({ label, icon: Icon, id }, index) => (
          <Menu.Root key={index} modal={false}>
            <Menu.Trigger asChild>
              <button
                type="button"
                title={t(label)}
                aria-label={t("更改第 {0} 个入口，当前为{1}", index + 1, t(label))}
              >
                <Icon aria-hidden="true" />
                <span>{quickNavLabel(id)}</span>
              </button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content
                className="quick-editor-options"
                aria-label={t("选择底栏功能")}
                sideOffset={6}
                collisionPadding={12}
                loop
              >
                {NAV_ALL.map(({ id: choice, label: name, icon: ItemIcon }) => {
                  const slot = ids.indexOf(choice);
                  return (
                    <Menu.Item
                      key={choice}
                      className="quick-editor-option"
                      textValue={t(name)}
                      onSelect={() => {
                        if (choice === id) return;
                        save(mode, setQuickNavSlot(mode, ids, index, choice));
                        setNotice(
                          slot < 0
                            ? t("第 {0} 个入口已改为{1}", index + 1, t(name))
                            : t("已交换第 {0} 和第 {1} 个入口", index + 1, slot + 1),
                        );
                      }}
                    >
                      <ItemIcon aria-hidden="true" />
                      <span>{t(name)}</span>
                      {index === slot ? (
                        <Check aria-label={t("已选中")} />
                      ) : slot >= 0 ? (
                        <small>{t("交换位置 {0}", slot + 1)}</small>
                      ) : null}
                    </Menu.Item>
                  );
                })}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        ))}
        {mode === "web" && (
          <div title={t("全部")}>
            <LayoutGrid aria-hidden="true" />
            <span>{t("全部")}</span>
          </div>
        )}
      </div>
      <div className="quick-editor-actions">
        {mode === "desktop" && (
          <Button
            size="sm"
            variant="outline"
            disabled={!favorites.length || ids.every((id, i) => fromSidebar[i] === id)}
            onClick={() => {
              save(mode, fromSidebar);
              setNotice(t("已套用侧栏顺序，之后可以单独调整。"));
            }}
          >
            {t("套用侧栏顺序")}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={ids.every((id, i) => defaults[i] === id)}
          onClick={() => {
            save(mode, defaults);
            setNotice(t("底部导航已恢复默认"));
          }}
        >
          {t("恢复默认")}
        </Button>
      </div>
      <p role="status">{notice}</p>
    </section>
  );
}
