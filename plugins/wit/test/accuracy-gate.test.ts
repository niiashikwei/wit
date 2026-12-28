// The one accuracy gate (DEF-6, plan §Accuracy): every detector family's held-out result, and the sim's
// accuracy checks, call `accuracyGate` rather than restating its numbers. A detector passes when the
// Wilson 95% lower bounds of recall (TP / positives) and precision (TP / (TP + FP), at n = TP + FP) are
// both at least 0.90, with n at least 150 or it reads "not enough predictions", a fail and not a skip.
// A "likely" proxy passes at precision ≥ 0.8 and recall ≥ 0.7 once it has 40 positives and 40 negatives.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { accuracyGate, scoreCorpus, wilsonLower } from "../build/accuracy.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 5e-4, `${a} ≈ ${b}`);

// @req DEF-6
test("160 positives with FP 0: TP 151 (Wilson lower 0.897) fails and TP 152 (0.904) passes", () => {
  const at151 = accuracyGate({ positives: 160, tp: 151, fp: 0 });
  near(at151.recall.lower, 0.897);
  assert.equal(at151.recall.pass, false);
  assert.equal(at151.precision.pass, true);
  assert.equal(at151.pass, false);
  assert.deepEqual(at151.reasons, ["recall's 95% lower bound 0.897 is below 0.90"]);
  const at152 = accuracyGate({ positives: 160, tp: 152, fp: 0 });
  near(at152.recall.lower, 0.904);
  assert.equal(at152.recall.pass, true);
  assert.equal(at152.pass, true);
  assert.deepEqual(at152.reasons, []);
});

// @req DEF-6
test("TP + FP = 149 reads \"not enough predictions\": a fail, not a skip", () => {
  const g = accuracyGate({ positives: 149, tp: 149, fp: 0 });
  assert.equal(g.recall.pass, true, "recall alone would pass");
  assert.equal(g.precision.n, 149);
  assert.equal(g.precision.pass, false);
  assert.equal(g.pass, false);
  assert.deepEqual(g.reasons, ["not enough predictions: 149 of the 150 precision needs"]);
  const split = accuracyGate({ positives: 160, tp: 140, fp: 9 });
  assert.equal(split.precision.n, 149);
  assert.ok(split.reasons.includes("not enough predictions: 149 of the 150 precision needs"));
});

// @req DEF-6
test("150 predictions with FP 0 pass precision", () => {
  const g = accuracyGate({ positives: 160, tp: 150, fp: 0 });
  assert.equal(g.precision.n, 150);
  assert.equal(g.precision.value, 1);
  near(g.precision.lower, 0.975);
  assert.equal(g.precision.pass, true);
});

// @req DEF-6
test("precision's bound is taken at n = TP + FP: false positives pull it under 0.90 even with recall perfect", () => {
  const g = accuracyGate({ positives: 150, tp: 150, fp: 10 });
  assert.equal(g.recall.pass, true);
  near(g.precision.value, 150 / 160);
  near(g.precision.lower, 0.889);
  assert.deepEqual(g.reasons, ["precision's 95% lower bound 0.889 is below 0.90"]);
});

// @req DEF-6
test("a detector with no labelled positives or no predictions fails, saying so, with nulls where nothing can be measured", () => {
  const g = accuracyGate({ positives: 0, tp: 0, fp: 0 });
  assert.deepEqual(g, {
    kind: "detector",
    pass: false,
    recall: { value: null, lower: null, pass: false },
    precision: { value: null, lower: null, n: 0, pass: false },
    reasons: ["no labelled positives", "not enough predictions: 0 of the 150 precision needs"],
  });
});

// @req DEF-6
test("a \"likely\" proxy passes at precision 0.8 and recall 0.7 on 40 positives and 40 negatives, and fails just under either, or on fewer labels", () => {
  const ok = accuracyGate({ positives: 40, negatives: 40, tp: 28, fp: 7 }, "proxy");
  assert.equal(ok.kind, "proxy");
  assert.equal(ok.recall.value, 0.7);
  assert.equal(ok.precision.value, 0.8);
  assert.equal(ok.recall.lower, null, "proxies are gated on their point estimates");
  assert.deepEqual([ok.pass, ok.reasons], [true, []]);
  const low = accuracyGate({ positives: 40, negatives: 40, tp: 27, fp: 6 }, "proxy");
  assert.deepEqual(low.reasons, ["recall 0.675 is below 0.70"]);
  const loose = accuracyGate({ positives: 40, negatives: 40, tp: 28, fp: 8 }, "proxy");
  assert.deepEqual(loose.reasons, ["precision 0.778 is below 0.80"]);
  const few = accuracyGate({ positives: 39, negatives: 40, tp: 39, fp: 0 }, "proxy");
  assert.deepEqual([few.pass, few.reasons], [false, ["not enough labels: 39 positives and 40 negatives, of the 40 each a proxy needs"]]);
  const none = accuracyGate({ positives: 40, tp: 0, fp: 0 }, "proxy");
  assert.equal(none.precision.value, null);
  assert.deepEqual(none.reasons, ["not enough labels: 40 positives and 0 negatives, of the 40 each a proxy needs", "recall 0.000 is below 0.70", "no predictions"]);
});

// @req DEF-6
test("wilsonLower is the Wilson score interval's 95% lower bound, 0 for no trials", () => {
  near(wilsonLower(151, 160), 0.8966);
  near(wilsonLower(152, 160), 0.9044);
  near(wilsonLower(150, 150), 0.975);
  near(wilsonLower(0, 10), 0);
  assert.equal(wilsonLower(0, 0), 0);
  near(wilsonLower(8, 10, 1.6448536269514722), 0.5408);
});

const EXPECT = {
  family: "demo",
  gate: "detector" as const,
  positives: [
    { fixture: "fixtures/a.sql", framework: "postgres", key: "table users" },
    { fixture: "fixtures/a.sql", framework: "postgres", key: "column users.id" },
    { fixture: "fixtures/b.sql", framework: "mysql", key: "table users" },
  ],
  negatives: [
    { fixture: "fixtures/a.sql", framework: "postgres", what: "CREATE TABLE in a comment" },
    { fixture: "fixtures/c.sql", framework: "mysql", what: "a string that reads CREATE TABLE" },
  ],
};

// @req DEF-6
test("scoreCorpus counts TP and FP per fixture by match key, so the same key in two fixtures is two entities, and reports each framework's counts and what was missed or extra", () => {
  const s = scoreCorpus(EXPECT, { "fixtures/a.sql": ["table users", "table users", "table comment"], "fixtures/b.sql": ["table users"], "fixtures/c.sql": ["table fake"] });
  assert.deepEqual([s.positives, s.negatives, s.tp, s.fp], [3, 2, 2, 2]);
  assert.deepEqual(s.byFramework, { postgres: { positives: 2, negatives: 1, tp: 1, fp: 1 }, mysql: { positives: 1, negatives: 1, tp: 1, fp: 1 } });
  assert.deepEqual(s.missed, [{ fixture: "fixtures/a.sql", key: "column users.id" }]);
  assert.deepEqual(s.extra, [{ fixture: "fixtures/a.sql", key: "table comment" }, { fixture: "fixtures/c.sql", key: "table fake" }]);
  const g = accuracyGate(s);
  assert.equal(g.pass, false, "the score feeds the gate as it is");
});

// @req DEF-6
test("scoreCorpus counts keys found in a fixture no label names as false positives, under framework \"unlabelled\", and a fixture with nothing found as all missed", () => {
  const s = scoreCorpus(EXPECT, { "fixtures/z.sql": ["table z"] });
  assert.deepEqual([s.tp, s.fp], [0, 1]);
  assert.deepEqual(s.byFramework.unlabelled, { positives: 0, negatives: 0, tp: 0, fp: 1 });
  assert.equal(s.missed.length, 3);
});

// @req DEF-6
test("the test script holds build/accuracy.ts to the line, branch and function gates", () => {
  const script = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8")).scripts.test as string;
  assert.ok(script.includes("--test-coverage-include='plugins/wit/build/accuracy.ts'"));
  assert.match(script, /branch-gate\.ts coverage\/v8 [^&]* plugins\/wit\/build\/accuracy\.ts/);
});

// @req DEF-6
test("scoreCorpus counts a negative listed twice in one fixture with the same what once, so a proxy can't reach its 40 negatives by repeating one", () => {
  const s = scoreCorpus({ ...EXPECT, negatives: [...EXPECT.negatives, { ...EXPECT.negatives[0]! }] }, {});
  assert.equal(s.negatives, 2);
  assert.deepEqual(s.byFramework.postgres, { positives: 2, negatives: 1, tp: 0, fp: 0 });
});
