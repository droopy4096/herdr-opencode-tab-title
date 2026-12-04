// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlaceholderTitle, slugify } from "../src/slug.js";

test("slugify keeps the first two meaningful words", () => {
  const cases = [
    ["Rename herdr tab to opencode session", "rename-herdr"],
    ["Release checklist and rollout planning", "release-checklist"],
    ["Database migration cleanup", "database-migration"],
    ["  Fix: the  Café_menu!! ", "fix-cafe"],
  ];
  for (const [title, want] of cases) assert.equal(slugify(title), want, title);
});

test("slugify honors maxWords and falls back to stopwords when nothing else is left", () => {
  assert.equal(slugify("Rename herdr tab to opencode session", 3), "rename-herdr-tab");
  assert.equal(slugify("Rename herdr tab", 1), "rename");
  assert.equal(slugify("to be or", 2), "to-be");
  assert.equal(slugify("anything", 0), "anything");
});

test("slugify returns empty for placeholder and empty titles", () => {
  for (const title of ["", "   ", undefined, null, "New session - 2026-12-04T10:35:00.000Z", "Child session - 2026-12-04T10:35:00.000Z", "!!!"]) {
    assert.equal(slugify(title), "", String(title));
  }
  assert.equal(isPlaceholderTitle("New session - 2026-12-04T10:35:00.000Z"), true);
  assert.equal(isPlaceholderTitle("New session ideas"), false);
});
