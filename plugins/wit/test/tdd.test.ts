// TDD episodes: test-first, red→green and verified, from the order of edits and test runs (PRAC-7).
import assert from "node:assert/strict";
import { test } from "node:test";
import { editStep, runStep, type Step, tddOf, tddSummary } from "../src/analyze/tdd.ts";

type S = ["test" | "code" | "other", string?] | ["red" | "green"];
/** A session's actions, one minute apart. */
const stats = (steps: S[]) =>
  tddOf(steps.map((s, i): Step => (s[0] === "red" || s[0] === "green" ? runStep(i, s[0] === "green") : editStep(i, s[1] ?? (s[0] === "test" ? "test/a.test.ts" : s[0] === "code" ? `src/f${i}.ts` : "README.md")))));

// @req PRAC-7
test("red → green: a test, a failing run, the code, a passing run", () => {
  assert.deepEqual(stats([["test"], ["red"], ["code"], ["green"]]), { episodes: 1, testFirst: 1, redFirst: 1, verified: 1, refactors: 0 });
});

// @req PRAC-7
test("test-after is not test-first; a test never seen failing is test-first, not red-first", () => {
  assert.deepEqual(stats([["code"], ["test"], ["green"]]), { episodes: 1, testFirst: 0, redFirst: 0, verified: 1, refactors: 0 });
  assert.deepEqual(stats([["test"], ["code"]]), { episodes: 1, testFirst: 1, redFirst: 0, verified: 0, refactors: 0 });
});

// @req PRAC-7
test("a red run survives tweaking the test; back-to-back code edits are one episode", () => {
  assert.deepEqual(stats([["test"], ["red"], ["test"], ["code"], ["green"]]), { episodes: 1, testFirst: 1, redFirst: 1, verified: 1, refactors: 0 });
  assert.deepEqual(stats([["test"], ["red"], ["code"], ["code"], ["green"], ["code"], ["test"], ["code"]]), { episodes: 3, testFirst: 2, redFirst: 1, verified: 1, refactors: 0 });
});

// @req PRAC-7
test("a failure before any new test (an already broken suite) is not red; docs and config are not code", () => {
  assert.deepEqual(stats([["red"], ["code"], ["green"]]), { episodes: 1, testFirst: 0, redFirst: 0, verified: 1, refactors: 0 });
  assert.deepEqual(stats([["other", "README.md"], ["test"], ["other", "package.json"], ["code"]]), { episodes: 1, testFirst: 1, redFirst: 0, verified: 0, refactors: 0 });
});

// @req PRAC-7
test("code changed under green tests and green again is a refactor; one that never goes green again is not", () => {
  assert.deepEqual(stats([["green"], ["code"], ["green"]]), { episodes: 1, testFirst: 0, redFirst: 0, verified: 1, refactors: 1 });
  assert.deepEqual(stats([["green"], ["code"], ["red"]]), { episodes: 1, testFirst: 0, redFirst: 0, verified: 0, refactors: 0 });
  assert.deepEqual(stats([["green"], ["test"], ["code"], ["green"]]), { episodes: 1, testFirst: 1, redFirst: 0, verified: 1, refactors: 0 }, "a new test makes it new behaviour");
});

// @req PRAC-7
test("the summary pools episodes; nothing to judge is null, not zero", () => {
  assert.deepEqual(tddSummary([{ episodes: 3, testFirst: 3, redFirst: 2, verified: 3, refactors: 0 }, { episodes: 1, testFirst: 0, redFirst: 0, verified: 0, refactors: 0 }]), { episodes: 4, testFirstRate: 0.75, redGreenRate: 0.5, verifiedRate: 0.75 });
  assert.deepEqual(tddSummary([]), { episodes: 0, testFirstRate: null, redGreenRate: null, verifiedRate: null });
});
