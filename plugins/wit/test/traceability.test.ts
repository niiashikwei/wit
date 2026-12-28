// Every requirement is tested; every test cites a real requirement (PKG-4).
import assert from "node:assert/strict";
import { test } from "node:test";
import { E2E_STRICT, e2eByRequirement, e2eProblems, e2eTests, notE2e, requirements, tests, testsByRequirement, traceReport } from "../build/trace.ts";

// @req PKG-4
test("every requirement has a test", () => {
  const reqs = requirements();
  const by = testsByRequirement();
  assert.ok(reqs.size >= 93);
  assert.ok([...reqs.keys()].every((r) => /^(HOOK|PRIV|TUNE|SAVE|DATA|PROD|PRICE|INV|TIME|CMP|TARGET|BUD|SNAP|DISC|TRIAL|BENCH|FLOW|CI|QUAL|COST|IMPR|COACH|MODEL|ACT|ROUTE|PRAC|UI|OVER|DEF|PKG|PERF|UPD|UX|CODE|ARCH|PYR)-\d+$/.test(r)), "IDs use a known domain prefix");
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

// ---------- The e2e gate: every user-visible requirement in a Playwright spec (test/e2e/*.spec.ts) ----------

// @req PKG-4
test("e2e specs are read: each test with the // @req line above it, every one tagged with known requirements", () => {
  const reqs = requirements();
  const found = e2eTests();
  assert.ok(found.length >= 50, `${found.length} e2e tests`);
  assert.ok(found.some(([f, name, ids]) => f === "smoke.spec.ts" && name.startsWith("Why? and details levels") && ids.join() === "UI-9,UI-11"), "a plain test");
  assert.ok(found.some(([f, name, ids]) => f === "paradigms.spec.ts" && name.startsWith("${id}: every view") && ids.includes("UX-2")), "a test in a loop, its name a template");
  assert.deepEqual(found.filter(([, , ids]) => !ids.length).map(([f, name]) => `${f}: ${name}`), [], "e2e tests without // @req");
  assert.deepEqual([...e2eByRequirement().keys()].filter((r) => !reqs.has(r)), [], "e2e tests citing unknown requirements");
});

// @req PKG-4
test("not-e2e.json lists only known cli or internal requirements, each with a reason, none of them tagged in an e2e spec", () => {
  const listed = notE2e();
  assert.ok(listed.length >= 100, `${listed.length} listed`);
  assert.deepEqual(e2eProblems({ reqs: requirements(), tagged: e2eByRequirement(), listed }, E2E_STRICT), []);
});

// @req PKG-4
test("the e2e gate: a listed id that is also tagged, an unknown or badly listed id fail in both modes; a user-visible id with no e2e test fails only when strict", () => {
  const reqs = new Map([["UI-1", "a"], ["UI-2", "b"], ["HOOK-1", "c"], ["PKG-4", "d"]]);
  const tagged = new Map([["UI-1", ["smoke.spec.ts: x"]], ["HOOK-1", ["smoke.spec.ts: y"]]]);
  const listed = [
    { id: "HOOK-1", layer: "internal", reason: "in a hook" },
    { id: "PKG-4", layer: "cli", reason: "a script" },
    { id: "NOPE-9", layer: "internal", reason: "gone" },
    { id: "PKG-4", layer: "cli", reason: "twice" },
    { id: "UI-1", layer: "dashboard", reason: "" },
  ];
  const both = [
    "HOOK-1 is in not-e2e.json and tagged in an e2e spec (smoke.spec.ts: y)",
    "NOPE-9 in not-e2e.json is not a requirement",
    "PKG-4 is listed twice in not-e2e.json",
    "UI-1 in not-e2e.json has layer dashboard, not cli or internal",
    "UI-1 in not-e2e.json has no reason",
    "UI-1 is in not-e2e.json and tagged in an e2e spec (smoke.spec.ts: x)",
  ];
  assert.deepEqual(e2eProblems({ reqs, tagged, listed }, false), both);
  assert.deepEqual(e2eProblems({ reqs, tagged, listed }, true), [...both, "UI-2 is user-visible and has no e2e test"]);
  assert.deepEqual(e2eProblems({ reqs, tagged, listed: listed.slice(0, 2).map((l) => ({ ...l, id: l.id === "HOOK-1" ? "UI-2" : l.id })) }, true), [], "clean when strict");
  assert.equal(E2E_STRICT, true, "every user-visible requirement must have an e2e test");
});

// @req PKG-4
test("npm run trace prints each requirement's unit and e2e tests and the user-visible summary line", () => {
  const out = traceReport();
  assert.match(out, /^UI-9 +\d+ unit +\d+ e2e /m);
  assert.match(out, /^ +- e2e smoke\.spec\.ts: Why\? and details levels/m);
  const listed = new Set(notE2e().map((l) => l.id));
  const visible = [...requirements().keys()].filter((r) => !listed.has(r));
  const without = visible.filter((r) => !e2eByRequirement().has(r));
  assert.match(out, new RegExp(`^${visible.length} user-visible requirements, ${without.length} without an e2e test$`, "m"));
});
