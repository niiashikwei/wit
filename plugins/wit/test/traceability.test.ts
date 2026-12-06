// Every requirement is tested; every test cites a real requirement (R74).
import assert from "node:assert/strict";
import { test } from "node:test";
import { requirements, tests, testsByRequirement } from "../build/trace.ts";

// @req R74
test("every requirement has a test", () => {
  const reqs = requirements();
  const by = testsByRequirement();
  assert.ok(reqs.size >= 74);
  assert.deepEqual([...reqs.keys()].filter((r) => !by.has(r)), [], "requirements without tests");
});

// @req R74
test("no test cites an unknown requirement", () => {
  const reqs = requirements();
  assert.deepEqual([...testsByRequirement().keys()].filter((r) => !reqs.has(r)), []);
});

// @req R74
test("every test is tagged with the requirements it verifies", () => {
  const found = tests();
  assert.ok(found.length >= 150);
  assert.deepEqual(found.filter(([, , reqs]) => !reqs.length).map(([f, name]) => `${f}: ${name}`), [], "tests without // @req");
});
