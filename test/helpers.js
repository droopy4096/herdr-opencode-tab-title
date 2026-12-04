// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/** Polls until `condition` is truthy; rejects with `message` after `timeoutMs`. */
export async function waitFor(condition, message, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await condition();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for: ${message}`);
}

/**
 * Minimal in-memory herdr socket API: tab.list, tab.rename, events.subscribe,
 * plus helpers that mutate the tab set and broadcast the matching events.
 */
export async function startFakeHerdr(initialTabs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-herdr-"));
  const socketPath = path.join(dir, "herdr.sock");
  const state = { tabs: structuredClone(initialTabs), renames: [], subscribers: new Set() };

  const broadcast = (event, data) => {
    for (const { socket, types } of state.subscribers) {
      if (types.includes(event.replace("_", "."))) socket.write(`${JSON.stringify({ event, data })}\n`);
    }
  };

  const server = net.createServer((socket) => {
    let buffer = "";
    socket.on("error", () => {});
    socket.on("close", () => {
      for (const sub of state.subscribers) if (sub.socket === socket) state.subscribers.delete(sub);
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const { id, method, params } = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        const reply = (result) => socket.write(`${JSON.stringify({ id, result })}\n`);
        switch (method) {
          case "tab.list":
            reply({
              type: "tab_list",
              tabs: state.tabs.filter((t) => !params.workspace_id || t.workspace_id === params.workspace_id),
            });
            break;
          case "tab.rename": {
            const tab = state.tabs.find((t) => t.tab_id === params.tab_id);
            tab.label = params.label;
            state.renames.push({ ...params });
            reply({ type: "tab_info", tab });
            broadcast("tab_renamed", { type: "tab_renamed", tab_id: tab.tab_id, workspace_id: tab.workspace_id, label: tab.label });
            break;
          }
          case "events.subscribe":
            state.subscribers.add({ socket, types: params.subscriptions.map((s) => s.type) });
            reply({ type: "subscription_started" });
            break;
          default:
            socket.write(`${JSON.stringify({ id, error: { message: `unknown method ${method}` } })}\n`);
        }
      }
    });
  });
  await new Promise((resolve) => server.listen(socketPath, resolve));

  return {
    socketPath,
    state,
    label: (tabId) => state.tabs.find((t) => t.tab_id === tabId)?.label,
    closeTab(tabId) {
      const [tab] = state.tabs.splice(state.tabs.findIndex((t) => t.tab_id === tabId), 1);
      broadcast("tab_closed", { type: "tab_closed", tab_id: tab.tab_id, workspace_id: tab.workspace_id });
    },
    async stop() {
      for (const { socket } of state.subscribers) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function tab(tab_id, label, workspace_id = "w1") {
  return { tab_id, workspace_id, label, number: 0, focused: false, pane_count: 1, agent_status: "idle" };
}

/** Fake of the slice of the opencode TUI plugin API that the plugin uses. */
export function fakeApi() {
  const sessions = new Map();
  const handlers = new Map();
  const disposers = [];
  const commands = new Set();
  const toasts = [];
  const api = {
    route: { current: { name: "home" } },
    state: { session: { get: (id) => sessions.get(id) } },
    event: {
      on(type, handler) {
        const set = handlers.get(type) ?? new Set();
        set.add(handler);
        handlers.set(type, set);
        return () => set.delete(handler);
      },
    },
    lifecycle: { onDispose: (fn) => disposers.push(fn) },
    command: {
      register(factory) {
        commands.add(factory);
        return () => commands.delete(factory);
      },
    },
    ui: { toast: (toast) => toasts.push(toast) },
  };
  return {
    api,
    setSession: (session) => sessions.set(session.id, session),
    openSession: (id) => {
      api.route.current = { name: "session", params: { sessionID: id } };
    },
    emit: (type) => handlers.get(type)?.forEach((h) => h({ type, properties: {} })),
    handlerCount: () => [...handlers.values()].reduce((n, set) => n + set.size, 0),
    dispose: () => disposers.forEach((fn) => fn()),
    toasts,
    /** Commands as the TUI would list them right now. */
    commands: () => [...commands].flatMap((factory) => factory()),
    /** Selects a command the way the palette or a slash command would. */
    select(value) {
      const command = [...commands].flatMap((factory) => factory()).find((c) => c.value === value);
      assert(command, `command ${value} is registered`);
      return command.onSelect({ clear() {} });
    },
  };
}
