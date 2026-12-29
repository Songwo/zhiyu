/** Shared across Electron, Web and the authenticated API. Never accept asset data here. */
export const dashboardPanels = /** @type {const} */ ([
  "operations",
  "upcoming",
  "forecast",
  "host",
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

/** A saved order is a permutation, including hidden and Web-only panels.
 * @param {unknown} value
 * @returns {value is Panel[]}
 */
export function validPanelOrder(value) {
  return validHiddenPanels(value) && value.length === dashboardPanels.length;
}
