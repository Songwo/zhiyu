/** Shared across Electron, Web and the authenticated API. Never accept asset data here. */
export const dashboardPanels = /** @type {const} */ ([
  "host",
  "operations",
  "forecast",
  "upcoming",
  "activity",
]);

/** @typedef {typeof dashboardPanels[number]} Panel */

/** @param {unknown} value
 * @returns {value is Panel[]}
 */
export function validHiddenPanels(value) {
  return (
    Array.isArray(value) &&
    value.length <= dashboardPanels.length &&
    new Set(value).size === value.length &&
    value.every((key) => dashboardPanels.includes(key))
  );
}
