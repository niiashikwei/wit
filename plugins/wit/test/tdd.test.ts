// TDD episodes: test-first, red→green and verified, from the order of edits and test runs (PRAC-7).
import assert from "node:assert/strict";
import { test } from "node:test";
import { seeded } from "../src/improve/compare.ts";
import { editStep, episodesOf, runStep, type Step, tddOf, tddSummary } from "../src/analyze/tdd.ts";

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

/** tddOf as it was before it folded over episodesOf: the oracle the fold must agree with. */
function reference(steps: readonly Step[]) {
  const s = { episodes: 0, testFirst: 0, redFirst: 0, verified: 0, refactors: 0 };
  let testEdited = false, red = false, inEpisode = false, awaitingGreen = false, green = false, refactoring = false;
  for (const step of steps) {
    if (step.edit === "test") ((testEdited = true), (inEpisode = false));
    else if (step.passed !== null) {
      if (!step.passed && testEdited) red = true;
      if (step.passed && awaitingGreen) ((s.verified++), refactoring && s.refactors++, (awaitingGreen = false));
      green = step.passed;
      inEpisode = false;
    } else if (step.edit === "code" && !inEpisode) {
      s.episodes++;
      if (testEdited) s.testFirst++;
      if (testEdited && red) s.redFirst++;
      refactoring = green && !testEdited;
      testEdited = red = green = false;
      inEpisode = awaitingGreen = true;
    }
  }
  return s;
}

// @req PRAC-7
test("an episode carries its span and the code paths it changed: other files don't end it, a test edit or run does", () => {
  const steps = [
    editStep(1, "test/a.test.ts"), runStep(2, false),
    editStep(3, "src/a.ts"), editStep(4, "README.md"), editStep(5, "src/b.ts"), editStep(6, "src/a.ts"),
    runStep(7, true),
    editStep(8, "src/c.ts"), editStep(9, "test/c.test.ts"), editStep(10, "src/c.ts"),
  ];
  assert.deepEqual(episodesOf(steps), [
    { start: 3, end: 6, codePaths: ["src/a.ts", "src/b.ts"], testFirst: true, redFirst: true, refactor: false, verified: true },
    { start: 8, end: 8, codePaths: ["src/c.ts"], testFirst: false, redFirst: false, refactor: false, verified: false },
    { start: 10, end: 10, codePaths: ["src/c.ts"], testFirst: true, redFirst: false, refactor: false, verified: false },
  ]);
  assert.equal(steps[0]!.path, "test/a.test.ts", "an edit step keeps its path");
  assert.equal(steps[1]!.path, null, "a run has none");
});

// @req PRAC-7
test("an episode under green tests with no new test is a refactor only once it is green again", () => {
  const green = [runStep(1, true), editStep(2, "src/a.ts"), runStep(3, true)];
  assert.deepEqual(episodesOf(green).map((e) => [e.refactor, e.verified]), [[true, true]]);
  const red = [runStep(1, true), editStep(2, "src/a.ts"), runStep(3, false)];
  assert.deepEqual(episodesOf(red).map((e) => [e.refactor, e.verified]), [[false, false]]);
  assert.deepEqual(episodesOf([]), []);
});

// @req PRAC-7
test("tddOf is the fold of episodesOf: over 500 seeded sessions it counts what it counted before", () => {
  const rnd = seeded(213);
  const files = ["src/a.ts", "src/b.ts", "test/a.test.ts", "README.md"];
  for (let n = 0; n < 500; n++) {
    const steps: Step[] = Array.from({ length: Math.floor(rnd() * 14) }, (_, i) =>
      rnd() < 0.35 ? runStep(i, rnd() < 0.5) : editStep(i, files[Math.floor(rnd() * files.length)]!),
    );
    const eps = episodesOf(steps);
    assert.deepEqual(tddOf(steps), reference(steps), JSON.stringify(steps));
    assert.equal(eps.length, reference(steps).episodes);
  }
});
