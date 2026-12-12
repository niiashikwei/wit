// Every requirement is tested; every test cites a real requirement (PKG-4).
import assert from "node:assert/strict";
import { test } from "node:test";
import { requirements, tests, testsByRequirement } from "../build/trace.ts";

// @req PKG-4
test("every requirement has a test", () => {
  const reqs = requirements();
  const by = testsByRequirement();
  assert.ok(reqs.size >= 93);
  assert.ok([...reqs.keys()].every((r) => /^(HOOK|PRIV|TUNE|SAVE|DATA|PROD|PRICE|INV|TIME|CMP|TARGET|BUD|SNAP|DISC|TRIAL|BENCH|FLOW|CI|QUAL|COST|IMPR|COACH|MODEL|ACT|ROUTE|PRAC|UI|DEF|PKG|PERF|UPD|UX|CODE|PYR)-\d+$/.test(r)), "IDs use a known domain prefix");
  assert.deepEqual([...reqs.keys()].filter((r) => !by.has(r)), [], "requirements without tests");
});

// @req PKG-4
test("no test cites an unknown requirement", () => {
  const reqs = requirements();
  assert.deepEqual([...testsByRequirement().keys()].filter((r) => !reqs.has(r)), []);
});

// @req PKG-4
test("every test is tagged with the requirements it verifies", () => {
  const found = tests();
  assert.ok(found.length >= 150);
  assert.deepEqual(found.filter(([, , reqs]) => !reqs.length).map(([f, name]) => `${f}: ${name}`), [], "tests without // @req");
});
