// SPDX-License-Identifier: GPL-3.0-only

const MAX_DEPTH = 32;

/**
 * Returns the root session shown by the TUI's current route, or undefined when
 * the TUI is not on a session route or an ancestor is not loaded yet. Child
 * (subagent) sessions resolve to their root so browsing one never retitles
 * the tab.
 */
export function currentRootSession(api) {
  const route = api.route.current;
  if (route?.name !== "session") return undefined;
  const id = route.params?.sessionID;
  if (typeof id !== "string" || id === "") return undefined;

  let session = api.state.session.get(id);
  for (let depth = 0; session && depth < MAX_DEPTH; depth++) {
    if (!session.parentID) return session;
    session = api.state.session.get(session.parentID);
  }
  return undefined;
}
