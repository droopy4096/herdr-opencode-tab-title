// SPDX-License-Identifier: GPL-3.0-only

import net from "node:net";

const REQUEST_TIMEOUT_MS = 1_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

function endpoint(socketPath) {
  return process.platform === "win32" ? `\\\\.\\pipe\\${socketPath}` : socketPath;
}

/**
 * Sends one request to the herdr socket API and resolves with its `result`.
 * Rejects on connection errors, timeouts, and API error responses.
 */
export function request(socketPath, method, params = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const id = `herdr-opencode-tab-title:${Date.now()}:${Math.floor(Math.random() * 1e6)}`;
  return new Promise((resolve, reject) => {
    let buffer = "";
    let settled = false;
    const client = net.createConnection(endpoint(socketPath), () => {
      client.write(`${JSON.stringify({ id, method, params })}\n`);
    });
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      client.destroy();
      fn(value);
    };
    client.setTimeout(timeoutMs, () => settle(reject, new Error(`herdr ${method} timed out`)));
    client.on("error", (err) => settle(reject, err));
    client.on("close", () => settle(reject, new Error(`herdr ${method}: connection closed`)));
    client.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const newline = buffer.indexOf("\n");
      if (newline === -1) return;
      try {
        const response = JSON.parse(buffer.slice(0, newline));
        if (response.error) {
          settle(reject, new Error(`herdr ${method}: ${response.error.message ?? JSON.stringify(response.error)}`));
        } else {
          settle(resolve, response.result);
        }
      } catch (err) {
        settle(reject, err);
      }
    });
  });
}

/**
 * Subscribes to herdr events and calls `onEvent(name, data)` for each one.
 * Reconnects with exponential backoff when the connection drops and calls
 * `onConnect` after every successful (re)subscription so callers can resync
 * anything they missed. Returns a function that stops the subscription.
 */
export function subscribe(socketPath, types, { onEvent, onConnect }) {
  let closed = false;
  let client;
  let timer;
  let delay = RECONNECT_MIN_MS;

  const scheduleReconnect = () => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      connect();
    }, delay);
    timer.unref?.();
    delay = Math.min(delay * 2, RECONNECT_MAX_MS);
  };

  const connect = () => {
    let buffer = "";
    const conn = net.createConnection(endpoint(socketPath), () => {
      const subscriptions = types.map((type) => ({ type }));
      conn.write(`${JSON.stringify({ id: "herdr-opencode-tab-title:subscribe", method: "events.subscribe", params: { subscriptions } })}\n`);
    });
    client = conn;
    conn.on("error", () => {});
    conn.on("close", () => {
      if (client === conn) scheduleReconnect();
    });
    conn.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message.result?.type === "subscription_started") {
          delay = RECONNECT_MIN_MS;
          onConnect?.();
        } else if (typeof message.event === "string") {
          onEvent(message.event, message.data);
        }
      }
    });
  };

  connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    client?.destroy();
  };
}
