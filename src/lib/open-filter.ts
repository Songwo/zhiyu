import { filterCriteria, type SavedFilter } from "./saved-filters";
import { useAppStore } from "./store";

/** 一次替换所有筛选条件，避免把上次页面的搜索词、类型或选中项带入。 */
export function openSavedFilter(item: SavedFilter) {
  const state = useAppStore.getState();
  if (state.view !== item.view || state.settingsPage || state.expanded) state.setView(item.view);
  useAppStore.setState({ ...filterCriteria(item), query: "" });
}
