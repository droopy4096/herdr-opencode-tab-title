// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { test } from "node:test";
import { currentRootSession } from "../src/session.js";
import { fakeApi } from "./helpers.js";

test("currentRootSession resolves children to their root and ignores non-session routes", () => {
  const fake = fakeApi();
  fake.setSession({ id: "root", title: "Root" });
  fake.setSession({ id: "child", parentID: "root", title: "Child" });
  fake.setSession({ id: "orphan", parentID: "missing", title: "Orphan" });

  assert.equal(currentRootSession(fake.api), undefined);
  fake.openSession("root");
  assert.equal(currentRootSession(fake.api).id, "root");
  fake.openSession("child");
  assert.equal(currentRootSession(fake.api).id, "root");
  fake.openSession("orphan");
  assert.equal(currentRootSession(fake.api), undefined);
  fake.openSession("unloaded");
  assert.equal(currentRootSession(fake.api), undefined);
});
