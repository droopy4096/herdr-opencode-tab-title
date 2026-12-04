// SPDX-License-Identifier: GPL-3.0-only

import { SCOPES, planRenames } from "./labels.js";
import { request, subscribe } from "./herdr.js";
import { currentRootSession } from "./session.js";
import { slugify } from "./slug.js";

const POLL_INTERVAL_MS = 250;
const TAB_EVENT_DEBOUNCE_MS = 200;
const DEFAULT_WORDS = 2;
const MAX_WORDS = 6;

/** Command id, shown in the palette and usable as the slash command below. */
export const TOGGLE_COMMAND = "herdr-tab-title.toggle";
const TOGGLE_SLASH = "herdr-tab";

const ENV_PREFIX = "OPENCODE_HERDR_TAB_TITLE_";
const FALSE_VALUES = new Set(["0", "false", "no", "off"]);

function parseBool(value, fallback) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string" && value !== "") return !FALSE_VALUES.has(value.trim().toLowerCase());
  return fallback;
}

/**
 * Resolves plugin configuration. Environment variables override plugin
 * options, which override defaults:
 *
 *   OPENCODE_HERDR_TAB_TITLE_DISABLE=1          turn the plugin off
 *   OPENCODE_HERDR_TAB_TITLE_SCOPE=self|workspace
 *   OPENCODE_HERDR_TAB_TITLE_WORDS=<1-6>        words kept in the slug
 *   OPENCODE_HERDR_TAB_TITLE_INDEX=0|1          prefix labels with "<position>:"
 */
export function resolveConfig(options = {}, env = process.env) {
  const scope = env[`${ENV_PREFIX}SCOPE`] ?? options?.scope;
  const words = Number.parseInt(env[`${ENV_PREFIX}WORDS`] ?? options?.words, 10);
  return {
    disabled: parseBool(env[`${ENV_PREFIX}DISABLE`], false) || options?.disable === true,
    scope: SCOPES.includes(scope) ? scope : "self",
    words: Number.isInteger(words) && words >= 1 ? Math.min(words, MAX_WORDS) : DEFAULT_WORDS,
    index: parseBool(env[`${ENV_PREFIX}INDEX`] ?? options?.index, true),
  };
}

/**
 * opencode TUI plugin entry. Labels this pane's herdr tab "<position>:<slug>"
 * (or just "<slug>" with index off), where the slug is a short form of the root
 * session's title shown in the TUI.
 *
 * Registers a "Toggle herdr tab title" command (`/herdr-tab`) that pauses and
 * resumes the labeling for this opencode instance, for tabs split into several
 * panes where one title would be ambiguous. Pausing restores the label the tab
 * had before the plugin took it over.
 */
export async function tui(api, options) {
  const socketPath = process.env.HERDR_SOCKET_PATH;
  const tabId = process.env.HERDR_TAB_ID;
  if (process.env.HERDR_ENV !== "1" || !socketPath || !tabId) return;

  const config = resolveConfig(options);
  if (config.disabled) return;

  const workspaceId = process.env.HERDR_WORKSPACE_ID ?? tabId.split(":")[0];
  let disposed = false;
  let active = true;
  let slug = "";
  // Label the tab had before this instance took it over, and the last label
  // this instance applied; used to restore the tab when labeling is paused.
  let original;
  let applied;
  let queued = false;
  let chain = Promise.resolve();
  let debounce;

  // Runs are serialized and coalesced: triggers that arrive while a run is
  // queued share it, triggers during a run schedule exactly one more. Each run
  // reads `active` when it executes, so a toggle never races a pending run.
  function relabel() {
    if (queued || disposed || (!active && applied === undefined)) return;
    queued = true;
    chain = chain.then(async () => {
      queued = false;
      if (disposed) return;
      try {
        const { tabs } = await request(socketPath, "tab.list", { workspace_id: workspaceId });
        const own = tabs.find((tab) => tab.tab_id === tabId);
        if (!own) return;

        if (!active) {
          // Restore only a label this instance set and nobody changed since.
          if (applied !== undefined && own.label === applied && original !== undefined) {
            await request(socketPath, "tab.rename", { tab_id: tabId, label: original });
          }
          applied = undefined;
          original = undefined;
          return;
        }

        if (own.label !== applied) original = own.label;
        for (const rename of planRenames({ tabs, tabId, slug, scope: config.scope, index: config.index })) {
          if (rename.tab_id === tabId) applied = rename.label;
          await request(socketPath, "tab.rename", rename);
        }
      } catch {
        // herdr is optional; the next trigger retries.
      }
    });
  }

  // Keeps the previous label while the TUI is off a session route or the
  // session is not loaded yet.
  function evaluate() {
    if (disposed) return;
    let next;
    try {
      const session = currentRootSession(api);
      if (!session) return;
      next = slugify(session.title, config.words);
    } catch {
      return;
    }
    if (next === slug) return;
    slug = next;
    relabel();
  }

  function onTabEvent(_name, data) {
    const eventWorkspace = data?.workspace_id ?? data?.tab?.workspace_id;
    if (eventWorkspace && eventWorkspace !== workspaceId) return;
    clearTimeout(debounce);
    debounce = setTimeout(relabel, TAB_EVENT_DEBOUNCE_MS);
    debounce.unref?.();
  }

  // Tab layout events only matter when the label carries the position or when
  // other tabs are relabeled. Own renames emit tab.renamed, so it is only
  // subscribed to (loop-safe, since planned renames are a fixed point) when
  // this instance relabels other tabs.
  const tabEvents = [];
  if (config.index || config.scope === "workspace") tabEvents.push("tab.created", "tab.closed", "tab.moved");
  if (config.scope === "workspace") tabEvents.push("tab.renamed");

  const unsubscribeEvents = ["session.created", "session.updated"].map((type) => api.event.on(type, evaluate));
  const stopSubscription = tabEvents.length > 0 ? subscribe(socketPath, tabEvents, { onEvent: onTabEvent, onConnect: relabel }) : () => {};
  const poll = setInterval(evaluate, POLL_INTERVAL_MS);
  poll.unref?.();

  function toggle() {
    active = !active;
    relabel();
    api.ui?.toast?.({
      variant: "info",
      title: "herdr tab title",
      message: active ? "Tab title updates resumed for this session." : "Tab title updates paused for this session.",
    });
  }

  // Deprecated in opencode's plugin typings but the command API of the v1 TUI
  // plugin interface this plugin targets.
  const unregisterCommand = api.command?.register?.(() => [
    {
      // Static: opencode does not re-read the title after registration, so the
      // toast reports the new state instead.
      title: "Toggle herdr tab title",
      value: TOGGLE_COMMAND,
      description: "Toggle updating the herdr tab label from this session's title",
      category: "herdr",
      slash: { name: TOGGLE_SLASH },
      onSelect: (dialog) => {
        dialog?.clear?.();
        toggle();
      },
    },
  ]);

  api.lifecycle.onDispose(() => {
    disposed = true;
    unregisterCommand?.();
    clearInterval(poll);
    clearTimeout(debounce);
    stopSubscription();
    for (const unsubscribe of unsubscribeEvents) unsubscribe();
  });

  evaluate();
  relabel();
}

export default {
  id: "herdr-opencode-tab-title",
  tui,
};
