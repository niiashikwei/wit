// The compare engine at its edges (CMP): verdicts exactly on the threshold and on zero, exact
// per-call ratios, and confounders that appear only past their limits.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apply } from "../src/collect/write.ts";
import { bootstrap, comparableTools, comparePeriods, compareProducts, compareValues, judge, seeded } from "../src/improve/compare.ts";
import { openStore } from "../src/core/store.ts";

const DAY = 86_400_000;
const T = Date.UTC(2026, 10, 1);
type Db = ReturnType<typeof openStore>;
type Run = { kind: "tool" | "skill"; outcome: "ok" | "error" | "block" };

/** One session of a product: its prompts, its replies (model and tokens in, cached) and its runs. */
function session(db: Db, product: string, s: string, at: number, replies: [string, number, number, number?][], runs: Run[] = [], prompts = 1) {
  apply(db, {
    runs: runs.map((r, i) => ({ id: `${s}r${i}`, kind: r.kind, name: "x", detail: null, session: s, branch: null, cwd: null, startedAt: at, durationMs: 1, outcome: r.outcome, toolUseId: null, trigger: null, output: null })),
    results: [],
    prompts: Array.from({ length: prompts }, (_, i) => ({ session: s, at: at + i, text: `do ${s} ${i}` })),
    usage: replies.map(([model, tokensIn, tokensCached, tokensOut = 0], i) => ({ session: s, messageId: `${s}m${i}`, model, branch: null, tokensIn, tokensOut, tokensCached, work: 0, orchestration: 0, text: 0 })),
    lastText: null,
    at,
  }, undefined, undefined, product);
}

// threshold 5 throughout (the caller's minimum, above 5% of a = 0.5)
const at = (lo: number, hi: number, delta: number) => ({ a: 10, b: 10 + delta, delta, lo, hi, rlo: 0, rhi: 0, nA: 9, nB: 9, kA: 9, kB: 9 });
const o = { better: "higher", minEffect: 5 } as const;

// @req CMP-2
test("an interval that starts exactly at zero has not cleared it", () => {
  assert.deepEqual(judge(at(0, 20, 10), o), { verdict: "none", unclear: true, threshold: 5 });
});

// @req CMP-2
test("an interval reaching exactly the threshold on either side is not confidently tiny", () => {
  assert.deepEqual(judge(at(-5, 4, -0.5), o), { verdict: "none", unclear: true, threshold: 5 });
  assert.deepEqual(judge(at(-4, 5, 0.5), o), { verdict: "none", unclear: true, threshold: 5 });
  assert.deepEqual(judge(at(-4.9, 4.9, 0), o), { verdict: "none", unclear: false, threshold: 5 }, "just inside both is");
});

// @req CMP-2
test("a difference exactly at the threshold counts", () => {
  assert.deepEqual(judge(at(1, 9, 5), o), { verdict: "helping", unclear: false, threshold: 5 });
  assert.equal(judge(at(1, 9, 4.99), o).verdict, "none");
});

// @req CMP-10
test("clustered plain values are still means: each value is one unit of one", () => {
  const c = compareValues([1, 2, 3, 4, 5], [11, 12, 13, 14, 15], { better: "higher" }, [], { a: ["s1", "s2", "s3", "s4", "s5"], b: ["t1", "t2", "t3", "t4", "t5"] });
  assert.deepEqual([c.a, c.b, c.delta, c.kA, c.kB], [3, 13, 10, 5, 5]);
});

// @req CMP-5 CMP-3
test("per prompt and per call: tokens, cache share and tool errors are exact ratios of sums, counting only tool calls that ran or failed", () => {
  const db = openStore(":memory:");
  const runs: Run[] = [{ kind: "tool", outcome: "ok" }, { kind: "tool", outcome: "ok" }, { kind: "tool", outcome: "ok" }, { kind: "tool", outcome: "error" }, { kind: "skill", outcome: "ok" }, { kind: "tool", outcome: "block" }];
  for (let i = 0; i < 5; i++) {
    session(db, "p", `p${i}`, T + i * DAY, [["claude-opus-5", 200, 800, 100]], runs);
    session(db, "q", `q${i}`, T + i * DAY, [["claude-opus-5", 200, 800, 100]], runs);
  }
  const r = compareProducts(db, "p", "q", T, T + 30 * DAY, undefined, { resamples: 100 });
  const by = Object.fromEntries(r.metrics.map((m) => [m.id, m]));
  assert.deepEqual([by.tokensPerPrompt!.a, by.tokensPerPrompt!.b], [1100, 1100], "in, out and cached, over one prompt each");
  assert.deepEqual([by.cacheHit!.a, by.cacheHit!.b], [0.8, 0.8], "4,000 cached of 5,000 read");
  assert.deepEqual([by.cacheHit!.threshold, by.toolErrors!.threshold, by.tokensPerPrompt!.threshold], [0.02, 0.02, 0.05 * 1100], "two points for a share, 5% of A for the rest");
  assert.deepEqual([by.toolErrors!.a, by.toolErrors!.b], [0.25, 0.25], "1 failed of 4 tool calls: the skill and the blocked call are not calls");
  assert.deepEqual(r.confounders, ["The two products may have been used for different kinds of work."], "alike in time, model and size: only the kind of work");
});

// @req CMP-3
test("sessions count as more recent only past 14 days apart", () => {
  const db = openStore(":memory:");
  for (let i = 0; i < 5; i++) {
    session(db, "a", `a${i}`, T, []);
    session(db, "b", `b${i}`, T + 14 * DAY, []);
    session(db, "c", `c${i}`, T + 14 * DAY + 1, []);
  }
  const recent = (b: string) => compareProducts(db, "a", b, T, T + 30 * DAY, undefined, { resamples: 10 }).confounders.filter((c) => c.startsWith(`Sessions in ${b} are mostly`));
  assert.deepEqual(recent("b"), [], "exactly 14 days is not past it");
  assert.equal(recent("c").length, 1);
  assert.match(recent("c")[0]!, /more recent \(by about 14 days\)/);
});

// @req CMP-3
test("the model mix names each side's biggest model by tokens and its share", () => {
  const db = openStore(":memory:");
  for (let i = 0; i < 5; i++) {
    session(db, "a", `a${i}`, T, [["claude-haiku-4-5", 100, 0], ["claude-opus-5", 300, 0]]);
    session(db, "b", `b${i}`, T, [["gpt-5", 100, 0]]);
  }
  const r = compareProducts(db, "a", "b", T, T + DAY, undefined, { resamples: 10 });
  assert.ok(r.confounders.some((c) => c.startsWith("The model mix differs: in a it is 75% claude-opus-5, in b 100% gpt-5.")), r.confounders.join("\n"));
});

// @req CMP-3
test("a side whose replies carried no tokens has no model mix to compare", () => {
  const db = openStore(":memory:");
  for (let i = 0; i < 5; i++) {
    session(db, "a", `a${i}`, T, [["claude-opus-5", 0, 0]]);
    session(db, "b", `b${i}`, T, [["gpt-5", 100, 0]]);
  }
  const r = compareProducts(db, "a", "b", T, T + DAY, undefined, { resamples: 10 });
  assert.ok(!r.confounders.some((c) => c.startsWith("The model mix differs")), r.confounders.join("\n"));
});

/** The 90% percentile bootstrap of CMP-1 written out plainly: draw A then B, n times each, per resample. */
function reference(A: number[], B: number[], seed = 1, R = 1000) {
  const rand = seeded(seed);
  const draw = (xs: number[]) => {
    let sum = 0;
    for (let i = 0; i < xs.length; i++) sum += xs[Math.floor(rand() * xs.length)]!;
    return sum / xs.length;
  };
  const diffs: number[] = [], ratios: number[] = [];
  for (let r = 0; r < R; r++) {
    const xa = draw(A), xb = draw(B);
    diffs.push(xb - xa);
    ratios.push(xb / xa);
  }
  const up = (x: number, y: number) => x - y;
  diffs.sort(up);
  ratios.sort(up);
  const lowAt = Math.floor(0.05 * (R - 1)), highAt = Math.ceil(0.95 * (R - 1));
  return [diffs[lowAt], diffs[highAt], ratios[lowAt], ratios[highAt]];
}

// @req CMP-1
test("by default the interval is the 5th to 95th percentile of 1,000 seeded resamples, from seed 1", () => {
  const A = [3, 1, 4, 1, 5, 9, 2, 6], B = [5, 3, 5, 8, 9, 7, 9, 3, 2];
  const r = bootstrap(A.map((num) => ({ num, den: 1 })), B.map((num) => ({ num, den: 1 })));
  assert.ok(r.lo! < r.delta! && r.delta! < r.hi!, "the estimate is inside, so the ends are the percentiles themselves");
  assert.deepEqual([r.lo, r.hi, r.rlo, r.rhi], reference(A, B));
  // 22 resamples: the 5th percentile is the second smallest (21 × 0.05 rounds down to 1), not the smallest.
  const few = bootstrap(A.map((num) => ({ num, den: 1 })), B.map((num) => ({ num, den: 1 })), { resamples: 22 });
  assert.deepEqual([few.lo, few.hi, few.rlo, few.rhi], reference(A, B, 1, 22));
});

// @req CMP-1
test("the generator is mulberry32: the same first outputs for a seed, read as 32 bits", () => {
  const one = seeded(1);
  assert.deepEqual([one(), one(), one()], [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
  const big = seeded(0xdeadbeef);
  assert.deepEqual([big(), big()], [0.9413696140982211, 0.26719574979506433]);
  assert.deepEqual(seeded(-1)(), 0.8964226141106337, "a negative seed is read as its 32 bits");
});

// @req CMP-1
test("every resample draws exactly as many units as the side has", () => {
  // Every unit the same: any other number of draws, or a sum not starting at zero, moves the ends.
  const r = bootstrap(Array(5).fill({ num: 2, den: 1 }), Array(6).fill({ num: 4, den: 1 }), { resamples: 50 });
  assert.deepEqual([r.lo, r.hi, r.rlo, r.rhi], [2, 2, 2, 2]);
});

// @req CMP-10
test("a caller's minimum of units holds for each side on its own", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ num: i, den: 1 }));
  const r = bootstrap(ten, ten.slice(0, 5), { minObs: 6 });
  assert.deepEqual([r.lo, r.hi], [null, null]);
  assert.notEqual(bootstrap(ten, ten.slice(0, 6), { minObs: 6 }).lo, null);
});

// @req CMP-2
test("an interval that ends exactly at zero has not cleared it either", () => {
  assert.deepEqual(judge(at(-20, 0, -10), o), { verdict: "none", unclear: true, threshold: 5 });
});

// @req CMP-2
test("clear of zero but smaller than the threshold is a confident No difference, not an unclear one", () => {
  assert.deepEqual(judge(at(1, 9, 4), o), { verdict: "none", unclear: false, threshold: 5 });
});

// @req CMP-3
test("the model mix counts only when the top model differs or its share moves by more than 30 points", () => {
  const db = openStore(":memory:");
  for (let i = 0; i < 5; i++) {
    session(db, "a", `a${i}`, T, [["claude-opus-5", 75, 0], ["claude-haiku-4-5", 25, 0]]);
    session(db, "b", `b${i}`, T, [["claude-opus-5", 45, 0], ["claude-haiku-4-5", 35, 0], ["claude-sonnet-4-5", 20, 0]]);
    session(db, "c", `c${i}`, T, [["claude-opus-5", 60, 0], ["claude-haiku-4-5", 40, 0]]);
    session(db, "d", `d${i}`, T, [["claude-opus-5", 100, 0]]);
  }
  const mix = (a: string, b: string) => compareProducts(db, a, b, T, T + DAY, undefined, { resamples: 10 }).confounders.filter((c) => c.startsWith("The model mix differs"));
  assert.deepEqual(mix("a", "b"), [], "75% against 45%: exactly 30 points");
  assert.deepEqual(mix("d", "c"), ["The model mix differs: in d it is 100% claude-opus-5, in c 60% claude-opus-5. The model changes cost and quality as much as anything compared here."]);
});

// @req CMP-3
test("sessions differ in size only when a typical one has more than twice the prompts", () => {
  const db = openStore(":memory:");
  for (let i = 0; i < 5; i++) {
    session(db, "two", `t${i}`, T, [], [], 2);
    session(db, "four", `f${i}`, T, [], [], 4);
    session(db, "five", `v${i}`, T, [], [], 5);
  }
  const size = (a: string, b: string) => compareProducts(db, a, b, T, T + DAY, undefined, { resamples: 10 }).confounders.filter((c) => c.startsWith("Sessions differ in size"));
  assert.deepEqual(size("two", "four"), [], "twice is not more than twice");
  assert.deepEqual(size("four", "two"), []);
  assert.deepEqual(size("two", "two"), []);
  assert.equal(size("five", "two").length, 1, "two and a half times is");
  assert.equal(size("two", "five").length, 1);
});

// @req CMP-5
test("one gain and one loss is mixed, and no difference overall", () => {
  const db = openStore(":memory:");
  const ok: Run = { kind: "tool", outcome: "ok" }, err: Run = { kind: "tool", outcome: "error" };
  for (let i = 0; i < 5; i++) {
    session(db, "a", `a${i}`, T, [["mystery-model", 500, 500]], [ok, ok, ok, ok]);
    session(db, "b", `b${i}`, T, [["mystery-model", 100, 900]], [ok, ok, err, err]);
  }
  const r = compareProducts(db, "a", "b", T, T + DAY, undefined, { resamples: 50 });
  assert.deepEqual([r.gains, r.losses, r.mixed, r.verdict], [["Input served from cache"], ["Tool calls that fail"], true, "none"]);
});

// @req CMP-7
test("before ends the millisecond before the moment, for sessions and commits; each side counts its own commits", () => {
  const db = openStore(":memory:");
  const at = T + 10 * DAY;
  session(db, "p", "before", at - 1, []);
  session(db, "p", "since", at, []);
  const put = db.prepare("insert into commits (sha, at, authored_at, products, tests, is_merge, revert_of) values (?, ?, ?, ?, ?, ?, ?)");
  put.run("aaaaaaa1", at - 1, at - 1, "", 0, 0, null);
  put.run("bbbbbbb1", at, at, "", 0, 0, null);
  put.run("bbbbbbb2", at + 1, at + 1, "", 0, 0, null);
  const r = comparePeriods(db, at, T, T + 20 * DAY, { resamples: 10 });
  assert.deepEqual([r.unitsA, r.unitsB, r.commitsA, r.commitsB], [1, 1, 1, 2]);
});

// @req CMP-9
test("comparable tools rank by their smaller side, then by more sessions with the tool, then by name", () => {
  const db = openStore(":memory:");
  // Sessions s0..s3; x used in one, y in three (both have one on the smaller side); m and n each in two.
  const uses: Record<string, string[]> = { "skill:x": ["s0"], "skill:y": ["s1", "s2", "s3"], "skill:n": ["s0", "s1"], "skill:m": ["s2", "s3"] };
  const runs = Object.entries(uses).flatMap(([tool, ss]) => ss.map((s) => ({ id: `${tool}${s}`, kind: "skill" as const, name: tool.slice(6), detail: null, session: s, branch: null, cwd: null, startedAt: T, durationMs: 1, outcome: "ok" as const, toolUseId: null, trigger: null, output: null })));
  apply(db, { runs, results: [], prompts: [], usage: [], lastText: null, at: T });
  assert.deepEqual(comparableTools(db, T - DAY, T + DAY).map((t) => t.id), ["skill:m", "skill:n", "skill:y", "skill:x"]);
});
