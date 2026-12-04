// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { test } from "node:test";
import { planRenames, stripIndex } from "../src/labels.js";
import { tab } from "./helpers.js";

test("stripIndex drops the index prefix and treats bare indexes as empty", () => {
  assert.equal(stripIndex("3:review notes"), "review notes");
  assert.equal(stripIndex("review notes"), "review notes");
  assert.equal(stripIndex("3"), "");
  assert.equal(stripIndex("3:"), "");
});

const tabs = [tab("t1", "1:build-fixes"), tab("t2", "4:review notes"), tab("t3", "3"), tab("t4", "9:old-slug")];

test("scope self renames only the own tab, using its position", () => {
  assert.deepEqual(planRenames({ tabs, tabId: "t4", slug: "rename-herdr", scope: "self" }), [
    { tab_id: "t4", label: "4:rename-herdr" },
  ]);
});

test("scope self without a slug renumbers the existing text and skips textless tabs", () => {
  assert.deepEqual(planRenames({ tabs, tabId: "t2", slug: "", scope: "self" }), [{ tab_id: "t2", label: "2:review notes" }]);
  assert.deepEqual(planRenames({ tabs, tabId: "t3", slug: "", scope: "self" }), []);
});

test("scope workspace renumbers every tab that has text", () => {
  assert.deepEqual(planRenames({ tabs, tabId: "t3", slug: "new-title", scope: "workspace" }), [
    { tab_id: "t2", label: "2:review notes" },
    { tab_id: "t3", label: "3:new-title" },
    { tab_id: "t4", label: "4:old-slug" },
  ]);
});

test("renames are a fixed point and unknown tabs plan nothing", () => {
  const settled = [tab("t1", "1:a"), tab("t2", "2:b")];
  assert.deepEqual(planRenames({ tabs: settled, tabId: "t2", slug: "b", scope: "workspace" }), []);
  assert.deepEqual(planRenames({ tabs: settled, tabId: "missing", slug: "b", scope: "workspace" }), []);
});

test("index false drops the position from planned labels", () => {
  assert.deepEqual(planRenames({ tabs, tabId: "t3", slug: "new-title", scope: "workspace", index: false }), [
    { tab_id: "t1", label: "build-fixes" },
    { tab_id: "t2", label: "review notes" },
    { tab_id: "t3", label: "new-title" },
    { tab_id: "t4", label: "old-slug" },
  ]);
  assert.deepEqual(planRenames({ tabs, tabId: "t4", slug: "", scope: "self", index: false }), [{ tab_id: "t4", label: "old-slug" }]);
  const settled = [tab("t1", "a"), tab("t2", "b")];
  assert.deepEqual(planRenames({ tabs: settled, tabId: "t2", slug: "b", scope: "workspace", index: false }), []);
});
