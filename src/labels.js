// SPDX-License-Identifier: GPL-3.0-only

/** Which tabs a plugin instance is allowed to relabel. */
export const SCOPES = Object.freeze(["self", "workspace"]);

/**
 * Strips a leading "N:" index from a tab label. Labels that are only an
 * index (herdr's default, e.g. "3") have no text and yield "".
 */
export function stripIndex(label) {
  const text = String(label ?? "").replace(/^\d+:/, "");
  return /^\d+$/.test(text) ? "" : text;
}

/**
 * Plans the tab renames needed so each affected label reads "<position>:<text>",
 * or just "<text>" when `index` is false.
 *
 * `tabs` is the workspace's tab list in display order; the 1-based position in
 * that list is the index. The own tab takes `slug` when there is one, and every
 * other tab keeps its current text. Tabs without text are left alone, so tabs
 * still carrying herdr's default label are never touched. With scope "self"
 * only the own tab is considered. Returns only the renames that change a label.
 */
export function planRenames({ tabs, tabId, slug, scope, index = true }) {
  const positions = new Map(tabs.map((tab, i) => [tab.tab_id, i + 1]));
  if (!positions.has(tabId)) return [];

  const renames = [];
  for (const tab of tabs) {
    const own = tab.tab_id === tabId;
    if (scope !== "workspace" && !own) continue;
    const text = own && slug ? slug : stripIndex(tab.label);
    if (!text) continue;
    const label = index ? `${positions.get(tab.tab_id)}:${text}` : text;
    if (label !== tab.label) renames.push({ tab_id: tab.tab_id, label });
  }
  return renames;
}
