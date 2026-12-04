// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { TOGGLE_COMMAND, resolveConfig, tui } from "../src/index.js";
import { fakeApi, startFakeHerdr, tab, waitFor } from "./helpers.js";

let herdr;
let fake;
const ENV_KEYS = ["HERDR_ENV", "HERDR_SOCKET_PATH", "HERDR_TAB_ID", "HERDR_WORKSPACE_ID", "OPENCODE_HERDR_TAB_TITLE_SCOPE", "OPENCODE_HERDR_TAB_TITLE_WORDS", "OPENCODE_HERDR_TAB_TITLE_DISABLE", "OPENCODE_HERDR_TAB_TITLE_INDEX"];

beforeEach(async () => {
  for (const key of ENV_KEYS) delete process.env[key];
  herdr = await startFakeHerdr([tab("w1:t1", "1:first"), tab("w1:t2", "2:second"), tab("w1:t3", "3"), tab("w2:t1", "1:other-workspace", "w2")]);
  process.env.HERDR_ENV = "1";
  process.env.HERDR_SOCKET_PATH = herdr.socketPath;
  process.env.HERDR_TAB_ID = "w1:t3";
  fake = fakeApi();
});

afterEach(async () => {
  fake.dispose();
  await herdr.stop();
});

test("resolveConfig applies defaults, options, and env overrides", () => {
  const defaults = { disabled: false, scope: "self", words: 2, index: true };
  assert.deepEqual(resolveConfig({}, {}), defaults);
  assert.deepEqual(resolveConfig({ scope: "workspace", words: 3, index: false }, {}), {
    disabled: false,
    scope: "workspace",
    words: 3,
    index: false,
  });
  assert.deepEqual(
    resolveConfig(
      { scope: "workspace", words: 3, index: false },
      { OPENCODE_HERDR_TAB_TITLE_SCOPE: "self", OPENCODE_HERDR_TAB_TITLE_WORDS: "1", OPENCODE_HERDR_TAB_TITLE_INDEX: "1" },
    ),
    { disabled: false, scope: "self", words: 1, index: true },
  );
  assert.deepEqual(resolveConfig({ scope: "bogus", words: "x", index: "maybe" }, {}), defaults);
  assert.equal(resolveConfig({ words: 99 }, {}).words, 6);
  assert.equal(resolveConfig({}, { OPENCODE_HERDR_TAB_TITLE_DISABLE: "1" }).disabled, true);
  assert.equal(resolveConfig({}, { OPENCODE_HERDR_TAB_TITLE_DISABLE: "0" }).disabled, false);
  for (const value of ["0", "false", "off", "no", "FALSE"]) {
    assert.equal(resolveConfig({}, { OPENCODE_HERDR_TAB_TITLE_INDEX: value }).index, false, value);
  }
  assert.equal(resolveConfig({}, { HERDR_TAB_TITLE_SCOPE: "workspace" }).scope, "self", "old unprefixed names are ignored");
});

test("does nothing outside herdr or when disabled", async () => {
  delete process.env.HERDR_ENV;
  await tui(fake.api, {});
  assert.equal(fake.handlerCount(), 0);

  process.env.HERDR_ENV = "1";
  process.env.OPENCODE_HERDR_TAB_TITLE_DISABLE = "1";
  await tui(fake.api, {});
  assert.equal(fake.handlerCount(), 0);
  assert.equal(herdr.state.subscribers.size, 0);
});

test("labels the own tab with the slug once the session has a title", async () => {
  fake.setSession({ id: "s1", title: "New session - 2026-12-04T10:35:00.000Z" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.state.subscribers.size === 1, "subscription");
  assert.deepEqual(herdr.state.renames, []);

  fake.setSession({ id: "s1", title: "Rename herdr tab to opencode session" });
  fake.emit("session.updated");
  await waitFor(() => herdr.label("w1:t3") === "3:rename-herdr", "slug label");
  assert.equal(herdr.label("w1:t1"), "1:first");
  assert.equal(herdr.label("w2:t1"), "1:other-workspace");
});

test("relabels when the TUI switches to another session, and ignores child sessions", async () => {
  fake.setSession({ id: "a", title: "Database migration cleanup" });
  fake.setSession({ id: "b", title: "Release checklist and rollout planning" });
  fake.setSession({ id: "child", parentID: "b", title: "Explore codebase (@explore subagent)" });
  fake.openSession("a");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "first session label");

  fake.openSession("b");
  await waitFor(() => herdr.label("w1:t3") === "3:release-checklist", "switched session label");

  fake.openSession("child");
  fake.setSession({ id: "child", parentID: "b", title: "Something else entirely" });
  fake.emit("session.updated");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(herdr.label("w1:t3"), "3:release-checklist");
});

test("renumbers after an earlier tab closes", async () => {
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "initial label");

  herdr.closeTab("w1:t1");
  await waitFor(() => herdr.label("w1:t3") === "2:database-migration", "renumbered label");
  assert.equal(herdr.label("w1:t2"), "2:second", "scope self leaves other tabs alone");
});

test("scope workspace renumbers other tabs and converges", async () => {
  process.env.OPENCODE_HERDR_TAB_TITLE_SCOPE = "workspace";
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "initial label");

  herdr.closeTab("w1:t1");
  await waitFor(() => herdr.label("w1:t2") === "1:second" && herdr.label("w1:t3") === "2:database-migration", "workspace renumbered");

  const settled = herdr.state.renames.length;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(herdr.state.renames.length, settled, "no rename loop");
});

test("dispose stops listening", async () => {
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "initial label");

  fake.dispose();
  assert.equal(fake.handlerCount(), 0);
  await waitFor(() => herdr.state.subscribers.size === 0, "subscription closed");
});

test("index off labels the tab with the bare slug and ignores tab layout changes", async () => {
  process.env.OPENCODE_HERDR_TAB_TITLE_INDEX = "0";
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "database-migration", "bare slug label");
  assert.equal(herdr.state.subscribers.size, 0, "no tab subscription needed without an index");

  const settled = herdr.state.renames.length;
  herdr.closeTab("w1:t1");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(herdr.state.renames.length, settled);
  assert.equal(herdr.label("w1:t2"), "2:second", "scope self leaves other tabs alone");
});

test("index off with scope workspace strips the index from every labeled tab", async () => {
  process.env.OPENCODE_HERDR_TAB_TITLE_INDEX = "0";
  process.env.OPENCODE_HERDR_TAB_TITLE_SCOPE = "workspace";
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(
    () => herdr.label("w1:t1") === "first" && herdr.label("w1:t2") === "second" && herdr.label("w1:t3") === "database-migration",
    "bare labels",
  );
  assert.equal(herdr.label("w2:t1"), "1:other-workspace");
});

test("toggle command pauses labeling, restores the previous label, and resumes", async () => {
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "initial label");

  const [command] = fake.commands();
  assert.equal(command.value, TOGGLE_COMMAND);
  assert.equal(command.slash.name, "herdr-tab");
  assert.equal(command.title, "Toggle herdr tab title");

  await fake.select(TOGGLE_COMMAND);
  await waitFor(() => herdr.label("w1:t3") === "3", "label restored to the one before the plugin");
  assert.match(fake.toasts.at(-1).message, /paused/);

  // While paused, neither title changes nor tab layout changes touch the tab.
  const paused = herdr.state.renames.length;
  fake.setSession({ id: "s1", title: "Release checklist and rollout planning" });
  fake.emit("session.updated");
  herdr.closeTab("w1:t1");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(herdr.state.renames.length, paused);

  await fake.select(TOGGLE_COMMAND);
  await waitFor(() => herdr.label("w1:t3") === "2:release-checklist", "resumed with the current title and position");
  assert.match(fake.toasts.at(-1).message, /resumed/);
});

test("pausing leaves a label alone when someone else changed it", async () => {
  fake.setSession({ id: "s1", title: "Database migration cleanup" });
  fake.openSession("s1");
  await tui(fake.api, {});
  await waitFor(() => herdr.label("w1:t3") === "3:database-migration", "initial label");

  herdr.state.tabs.find((t) => t.tab_id === "w1:t3").label = "hand-picked";
  await fake.select(TOGGLE_COMMAND);
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(herdr.label("w1:t3"), "hand-picked");
});

test("two instances in one tab: pausing one leaves the other in charge", async () => {
  const other = fakeApi();
  try {
    fake.setSession({ id: "a", title: "Database migration cleanup" });
    fake.openSession("a");
    other.setSession({ id: "b", title: "Release checklist and rollout planning" });
    other.openSession("b");
    await tui(fake.api, {});
    await tui(other.api, {});
    await waitFor(() => herdr.label("w1:t3") !== "3", "some instance labeled the tab");

    await fake.select(TOGGLE_COMMAND);
    await waitFor(() => herdr.label("w1:t3") === "3:release-checklist", "remaining instance owns the label");
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(herdr.label("w1:t3"), "3:release-checklist", "paused instance stays quiet");
  } finally {
    other.dispose();
  }
});

test("dispose unregisters the toggle command", async () => {
  await tui(fake.api, {});
  assert.equal(fake.commands().length, 1);
  fake.dispose();
  assert.equal(fake.commands().length, 0);
});
