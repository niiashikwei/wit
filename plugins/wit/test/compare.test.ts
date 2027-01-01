// The one compare engine (CMP): a seeded bootstrap with Wit's labels, a minimum effect, and
// confounders always listed; and what it judges: products, experiments, practices and Actions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apply } from "../src/collect/write.ts";
import { bootstrap, comparableTools, comparePeriods, compareProducts, compareTool, compareUnits, compareValues, judge, median, PERIOD_CONFOUNDER, seeded, VERDICT_LABEL } from "../src/improve/compare.ts";
import { contrast, verdictOf } from "../src/analyze/practices.ts";
import { decide } from "../src/improve/experiments.ts";
import { measure } from "../src/improve/actions.ts";
import { openStore } from "../src/core/store.ts";
import { quality } from "../src/analyze/quality.ts";
import { measures } from "../src/analyze/targets.ts";

const one = (n: number) => ({ num: n, den: 1 });
const DAY = 86_400_000;
const T = Date.UTC(2026, 10, 1);

// @req CMP-1
test("the difference between two ratios of sums gets a seeded 90% bootstrap interval", () => {
  const A = [1, 2, 3, 4, 5, 6].map(one), B = [11, 12, 13, 14, 15, 16].map(one);
  const r = bootstrap(A, B);
  assert.deepEqual([r.a, r.b, r.delta, r.nA, r.nB], [3.5, 13.5, 10, 6, 6]);
  assert.ok(r.lo! > 7 && r.hi! < 13 && r.lo! <= 10 && r.hi! >= 10, `${r.lo}..${r.hi}`);
  assert.ok(r.rlo! > 2 && r.rhi! < 7, "and one for the ratio");
  assert.deepEqual(bootstrap(A, B), r, "the same data, the same answer");
  assert.notDeepEqual(bootstrap(A, B, { seed: 7 }), r, "the seed is what makes it repeatable");
  const rates = bootstrap([{ num: 1, den: 2 }, { num: 0, den: 0 }, ...Array(5).fill({ num: 1, den: 2 })], Array(5).fill({ num: 1, den: 4 }));
  assert.deepEqual([rates.a, rates.b, rates.nA], [0.5, 0.25, 6], "a unit with nothing to count drops out");
  const few = bootstrap(A.slice(0, 4), B);
  assert.deepEqual([few.lo, few.hi, few.rlo, few.rhi, few.delta], [null, null, null, null, 11], "too few units: no interval");
  const empty = bootstrap([], B);
  assert.deepEqual([empty.a, empty.delta], [null, null]);
  const zero = bootstrap(Array(5).fill(one(0)), Array(5).fill(one(0)));
  assert.deepEqual([zero.rlo, zero.rhi], [1, 1], "nothing against nothing is a ratio of one");
  const fromZero = bootstrap(Array(5).fill(one(0)), Array(5).fill(one(2)));
  assert.deepEqual([fromZero.rlo, fromZero.rhi], [Infinity, Infinity]);
  const r1 = seeded(3), r2 = seeded(3);
  assert.deepEqual([r1(), r1()], [r2(), r2()]);
});

// @req CMP-1 PERF-7
test("a side whose every unit counts none or all of its den draws that same ratio every time: the interval is the estimate, exactly", () => {
  const none = Array(6).fill(one(0)), all = [{ num: 2, den: 2 }, { num: 1, den: 1 }, { num: 3, den: 3 }, { num: 1, den: 1 }, { num: 5, den: 5 }];
  for (const [A, B, delta, r] of [[none, all, 1, Infinity], [all, none, -1, 0], [all, all, 0, 1], [none, none, 0, 1]] as const) {
    const got = bootstrap([...A], [...B]);
    assert.deepEqual([got.delta, got.lo, got.hi, got.rlo, got.rhi], [delta, delta, delta, r, r]);
  }
  const mixed = bootstrap(none, [...all, one(0)]);
  assert.ok(mixed.lo! < mixed.hi!, "a side with some and not all is resampled");
  // A unit with no den is left out before anything is drawn, so it changes neither answer.
  const blank = { num: 0, den: 0 };
  assert.deepEqual(bootstrap([...none, blank], [...all, blank]), { ...bootstrap(none, all), nA: 6, nB: 5 });
  // A side with no units at all (only when minUnits is 0) is drawn as before: 0/0 each time, so no number.
  const empty = bootstrap([], none, { minUnits: 0 });
  assert.deepEqual([empty.delta, empty.lo, empty.hi, empty.rlo, empty.rhi], [null, NaN, NaN, 1, 1]);
});

// @req CMP-1 PERF-7
test("sides that each draw one ratio draw nothing at all; a side with some and not all is drawn (the work guard that runs under coverage)", (t) => {
  // Math.imul is the seeded generator's step, and nothing else on bootstrap's path calls it: its calls count the draws.
  const imul = t.mock.method(Math, "imul");
  bootstrap(Array(500).fill(one(0)), Array(500).fill({ num: 3, den: 3 }), { resamples: 50 });
  assert.equal(imul.mock.callCount(), 0, "one-ratio sides: no draw");
  bootstrap(Array(500).fill(one(0)), [...Array(499).fill(one(0)), one(1)], { resamples: 50 });
  assert.ok(imul.mock.callCount() > 0, "a mixed side is resampled");
});

// @req CMP-1 PERF-7
test("a side of one unit draws one ratio too: nothing is drawn for it", (t) => {
  const imul = t.mock.method(Math, "imul");
  const r = bootstrap([one(0)], [one(1)], { resamples: 50, minUnits: 1 });
  assert.equal(imul.mock.callCount(), 0);
  assert.deepEqual([r.lo, r.hi, r.rlo, r.rhi], [1, 1, Infinity, Infinity]);
});

// Timing is meaningless under coverage (instrumented, files in parallel); the work guard above still runs there.
const timing = process.env.NODE_V8_COVERAGE ? "timings are meaningless under coverage" : false;

// @req CMP-1 PERF-7
test("a comparison of sides that each draw one ratio (a long history with no reverts) is not resampled: 5,000 commits a side at 200,000 resamples in well under a second", { skip: timing }, () => {
  const A = Array.from({ length: 5000 }, () => one(0)), B = Array.from({ length: 5000 }, () => one(0));
  const t0 = performance.now();
  const r = bootstrap(A, B, { resamples: 200_000 });
  assert.ok(performance.now() - t0 < 1000, `${Math.round(performance.now() - t0)} ms`);
  assert.deepEqual([r.lo, r.hi, r.rlo, r.rhi], [0, 0, 1, 1]);
});

// @req CMP-2
test("Helping or Hurting needs an interval clear of zero and a difference that matters; else No difference or Too early", () => {
  const at = (lo: number, hi: number, a = 100, delta = (lo + hi) / 2) => ({ a, b: a + delta, delta, lo, hi, rlo: 0, rhi: 0, nA: 9, nB: 9, kA: 9, kB: 9 });
  assert.deepEqual(judge({ ...at(1, 2), lo: null }, { better: "higher" }), { verdict: "early", unclear: false, threshold: null });
  assert.deepEqual(judge(at(10, 20), { better: "higher" }), { verdict: "helping", unclear: false, threshold: 5 });
  assert.equal(judge(at(10, 20), { better: "lower" }).verdict, "hurting");
  assert.equal(judge(at(-20, -10), { better: "lower" }).verdict, "helping");
  assert.deepEqual(judge(at(-4, 4), { better: "higher" }), { verdict: "none", unclear: false, threshold: 5 }, "confidently tiny");
  assert.deepEqual(judge(at(-20, 30), { better: "higher" }), { verdict: "none", unclear: true, threshold: 5 }, "spans zero: not shown yet");
  assert.equal(judge(at(1, 9, 100, 4), { better: "higher" }).verdict, "none", "clear of zero but too small");
  assert.equal(judge(at(10, 20), { better: "higher", minEffect: 30 }).verdict, "none", "the caller's own minimum");
  assert.equal(judge(at(0.03, 0.05, 0.5), { better: "higher", rate: true }).threshold, 0.02, "two points for a rate");
  assert.deepEqual(Object.values(VERDICT_LABEL), ["Helping", "No difference", "Hurting", "Too early"]);
  const c = compareValues([1, 2, 3, 4, 5], [11, 12, 13, 14, 15], { better: "higher" });
  assert.deepEqual([c.verdict, c.label, c.level, c.confounders], ["helping", "Helping", 0.9, []]);
});

// @req CMP-3
test("every verdict carries its confounders; a before/after comparison always names the periods", () => {
  const c = compareUnits([one(1)], [one(2)], { better: "lower" }, ["x"]);
  assert.deepEqual([c.verdict, c.confounders], ["early", ["x"]]);
  assert.deepEqual(decide([1], [1]).confounders, [PERIOD_CONFOUNDER]);
  assert.equal(median([]), null);
  assert.deepEqual([median([3, 1, 2]), median([4, 1, 3, 2])], [2, 2.5]);
});

// @req CMP-4
test("properties: the interval holds the estimate, a verdict needs the threshold, and a seed repeats", () => {
  const rand = seeded(42);
  for (let k = 0; k < 200; k++) {
    const n = 5 + Math.floor(rand() * 20), m = 5 + Math.floor(rand() * 20), shift = (rand() - 0.5) * 40;
    const skew = rand() < 0.5;
    const A = Array.from({ length: n }, () => ({ num: (skew ? rand() ** 4 : rand()) * 100, den: 1 + Math.floor(rand() * 3) }));
    const B = Array.from({ length: m }, () => ({ num: rand() * 100 + shift, den: 1 + Math.floor(rand() * 3) }));
    const o = { better: rand() < 0.5 ? "higher" : "lower", rate: rand() < 0.2, minEffect: rand() * 10, resamples: 200 } as const;
    const c = compareUnits(A, B, o);
    assert.ok(c.lo! <= c.delta! && c.delta! <= c.hi!, `interval holds the estimate (${k})`);
    assert.ok(c.rlo! <= c.rhi!);
    if (c.verdict === "helping" || c.verdict === "hurting") {
      assert.ok(Math.abs(c.delta!) >= c.threshold!, `a verdict needs the threshold (${k})`);
      assert.ok(c.lo! > 0 || c.hi! < 0, "and an interval clear of zero");
    }
    assert.deepEqual(compareUnits(A, B, o), c, `a seed repeats (${k})`);
  }
});

// @req CMP-5
test("one product against another: units are sessions and commits, metrics per prompt, per call and per commit, never per session", () => {
  const db = openStore(":memory:");
  const session = (product: string, s: string, at: number, model: string, tokensIn: number, cached: number, prompts: number, errors: number) => {
    apply(db, {
      runs: Array.from({ length: 4 }, (_, i) => ({ id: `${s}r${i}`, kind: "tool" as const, name: "x", detail: null, session: s, branch: null, cwd: null, startedAt: at, durationMs: 1, outcome: i < errors ? ("error" as const) : ("ok" as const), toolUseId: null, trigger: null, output: null })),
      results: [],
      prompts: Array.from({ length: prompts }, (_, i) => ({ session: s, at: at + i, text: `do ${s} ${i}` })),
      usage: [{ session: s, messageId: `${s}m`, model, branch: null, tokensIn, tokensOut: 100, tokensCached: cached, work: 0, orchestration: 0, text: 0 }],
      lastText: null,
      at,
    }, undefined, undefined, product);
  };
  for (let i = 0; i < 8; i++) {
    session("claude-code", `c${i}`, T + i * DAY, "claude-opus-5", 200_000 + i * 1000, 800_000, 2, 0);
    session("codex", `x${i}`, T + i * DAY, "gpt-5", 50_000 + i * 1000, 100_000, 2, 2);
  }
  const r = compareProducts(db, "claude-code", "codex", T, T + 30 * DAY, { a: "Claude Code", b: "Codex CLI" });
  const by = Object.fromEntries(r.metrics.map((m) => [m.id, m.verdict]));
  assert.deepEqual(by, { costPerPrompt: "helping", tokensPerPrompt: "helping", cacheHit: "hurting", toolErrors: "hurting", filesPerCommit: "early", testsInCommits: "early", revertedCommits: "early" });
  assert.deepEqual(r.metrics.map((m) => m.per), ["session", "session", "session", "session", "commit", "commit", "commit"]);
  assert.deepEqual([r.commitsA, r.commitsB], [0, 0]);
  assert.deepEqual([r.unitsA, r.unitsB, r.verdict, r.label, r.mixed], [8, 8, "none", "No difference", true]);
  assert.deepEqual(r.gains, ["Cost per prompt", "Tokens per prompt"]);
  assert.ok(r.confounders.some((c) => c.startsWith("The model mix differs: in Claude Code it is 100% claude-opus-5, in Codex CLI 100% gpt-5")), r.confounders.join("\n"));
  assert.ok(r.metrics.every((m) => m.confounders === r.confounders), "each metric carries them");
  const early = compareProducts(db, "claude-code", "aider", T, T + 30 * DAY);
  assert.deepEqual([early.verdict, early.labelB, early.unitsB], ["early", "aider", 0]);
  // Later sessions on one side, twice the prompts, an unpriced model.
  for (let i = 0; i < 6; i++) session("gemini-cli", `g${i}`, T + (20 + i) * DAY, "mystery-model", 10_000, 0, 5, 0);
  const g = compareProducts(db, "claude-code", "gemini-cli", T, T + 30 * DAY, undefined, { resamples: 100 });
  assert.equal(g.metrics.find((m) => m.id === "costPerPrompt")!.verdict, "early", "unpriced sessions have no cost to compare");
  assert.ok(g.confounders.some((c) => /^Sessions in gemini-cli are mostly more recent \(by about 19 days\)/.test(c)));
  assert.ok(g.confounders.some((c) => /a typical session has 2 prompts in claude-code and 5 in gemini-cli/.test(c)));
  const back = compareProducts(db, "gemini-cli", "claude-code", T, T + 30 * DAY, undefined, { resamples: 100 });
  assert.ok(back.confounders.some((c) => /mostly earlier/.test(c)));
  const better = compareProducts(db, "codex", "claude-code", T, T + 30 * DAY, undefined, { resamples: 100 });
  assert.deepEqual([better.verdict, better.mixed], ["none", true]);
  const db2 = openStore(":memory:");
  for (let i = 0; i < 6; i++) {
    apply(db2, { runs: [], results: [], prompts: [{ session: `a${i}`, at: T, text: "x" }], usage: [{ session: `a${i}`, messageId: "m", model: "gpt-5", branch: null, tokensIn: 100, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: T }, undefined, undefined, "codex");
    apply(db2, { runs: [], results: [], prompts: [{ session: `b${i}`, at: T, text: "y" }], usage: [{ session: `b${i}`, messageId: "m", model: "gpt-5", branch: null, tokensIn: 50, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: T }, undefined, undefined, "copilot");
  }
  assert.equal(compareProducts(db2, "codex", "copilot", T, T + DAY).verdict, "helping", "better on some and worse on none");
  assert.equal(compareProducts(db2, "copilot", "codex", T, T + DAY).verdict, "hurting");
  // A session with prompts but no replies has no tokens to count; replies with no model are "unknown".
  apply(db2, { runs: [], results: [], prompts: [{ session: "q", at: T, text: "z" }], usage: [], lastText: null, at: T }, undefined, undefined, "codex");
  for (const id of ["m1", "m2"]) apply(db2, { runs: [], results: [], prompts: [], usage: [{ session: "u", messageId: id, model: null, branch: null, tokensIn: 5, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: T }, undefined, undefined, "codex");
  const odd = compareProducts(db2, "copilot", "codex", T, T + DAY);
  assert.deepEqual([odd.unitsB, odd.metrics.find((m) => m.id === "tokensPerPrompt")!.nB], [8, 6]);
});

// @req CMP-5
test("per commit: a commit that changed no code file counts none, whether it changed docs only or has no files recorded", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into commits (sha, at, authored_at, products, tests, is_merge, revert_of) values (?, ?, ?, ?, ?, ?, ?)");
  const file = db.prepare("insert into commit_files (sha, path) values (?, ?)");
  for (let i = 0; i < 6; i++) {
    put.run(`cccc00${i}0`, T + i * DAY, T, "claude-code", 0, 0, null);
    if (i % 2) file.run(`cccc00${i}0`, "README.md");
    put.run(`dddd00${i}0`, T + i * DAY, T, "codex", 0, 0, null);
    file.run(`dddd00${i}0`, "src/b.ts");
  }
  const r = compareProducts(db, "claude-code", "codex", T, T + 30 * DAY, { a: "Claude Code", b: "Codex CLI" }, { resamples: 50 });
  const m = r.metrics.find((x) => x.id === "filesPerCommit")!;
  assert.deepEqual([r.commitsA, m.a, m.b], [6, 0, 1]);
});

// @req CMP-5 CMP-7
test("per commit: each product's commits by its co-author trailer, with code files, tests and reverts", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into commits (sha, at, authored_at, products, tests, is_merge, revert_of) values (?, ?, ?, ?, ?, ?, ?)");
  const file = db.prepare("insert into commit_files (sha, path) values (?, ?)");
  for (let i = 0; i < 8; i++) {
    // Claude Code's commits: one code file and a test each; Codex's: four code files, no tests, two of them reverted.
    put.run(`aaaa00${i}0`, T + i * DAY, T, "claude-code", 1, 0, null);
    file.run(`aaaa00${i}0`, "src/a.ts");
    file.run(`aaaa00${i}0`, "test/a.test.ts");
    put.run(`bbbb00${i}0`, T + i * DAY, T, "codex", 0, 0, null);
    for (const f of ["src/b.ts", "src/c.ts", "src/d.go", "lib/e.py", "README.md"]) file.run(`bbbb00${i}0`, f);
  }
  put.run("rev1", T + 9 * DAY, T, "", 0, 0, "bbbb0000");
  put.run("rev2", T + 9 * DAY, T, "", 0, 0, "bbbb0010");
  put.run("rev3", T + 9 * DAY, T, "", 0, 0, "?");
  put.run("merge", T + 9 * DAY, T, "claude-code,codex", 0, 1, null);
  const r = compareProducts(db, "claude-code", "codex", T, T + 30 * DAY, { a: "Claude Code", b: "Codex CLI" }, { resamples: 200 });
  const m = Object.fromEntries(r.metrics.map((x) => [x.id, x]));
  assert.deepEqual([r.commitsA, r.commitsB], [8, 8], "merges and commits no product co-wrote are left out");
  assert.deepEqual([m.filesPerCommit!.a, m.filesPerCommit!.b, m.filesPerCommit!.verdict], [1, 4, "hurting"], "tests and docs aren't code files");
  assert.deepEqual([m.testsInCommits!.a, m.testsInCommits!.b, m.testsInCommits!.verdict], [1, 0, "hurting"]);
  assert.deepEqual([m.revertedCommits!.a, m.revertedCommits!.b], [0, 0.25], "a revert names a full or short sha");
  assert.equal(r.unitsA, 0, "no sessions: the session metrics are too early, the commit ones aren't");
  assert.equal(r.verdict, "hurting");
  // Before and after a moment: every product's commits on each side.
  const p = comparePeriods(db, T + 4 * DAY, T, T + 9 * DAY - 1, { resamples: 100 });
  assert.deepEqual([p.commitsA, p.commitsB], [8, 8]);
  const one = comparePeriods(db, T + 4 * DAY, T, T + 9 * DAY - 1, { resamples: 100, product: "codex" });
  assert.deepEqual([one.commitsA, one.commitsB], [4, 4]);
});

/** The store with each statement run recorded by its SQL, and the rows each read. */
function counting(db: ReturnType<typeof openStore>) {
  const runs: string[] = [];
  const rows: { sql: string; n: number }[] = [];
  const read = (sql: string, out: unknown) => (Array.isArray(out) && rows.push({ sql, n: out.length }), out);
  const statement = (sql: string, s: object) =>
    new Proxy(s, { get: (t, k) => { const v = Reflect.get(t, k, t); return typeof v === "function" ? (...a: unknown[]) => (runs.push(sql), read(sql, v.apply(t, a))) : v; } });
  const wrapped = new Proxy(db, { get: (t, k) => (k === "prepare" ? (sql: string) => statement(sql, t.prepare(sql)) : ((v) => (typeof v === "function" ? v.bind(t) : v))(Reflect.get(t, k, t))) });
  return { db: wrapped, runs, rows };
}

// @req CMP-5 CMP-7
test("per commit: a side's commits have their files read in one query, however many commits it has (the briefing's Discover reads them at xl)", () => {
  const store = openStore(":memory:");
  const put = store.prepare("insert into commits (sha, at, authored_at, products, tests, is_merge, revert_of) values (?, ?, ?, ?, ?, ?, ?)");
  const file = store.prepare("insert into commit_files (sha, path) values (?, ?)");
  for (let i = 0; i < 40; i++) {
    put.run(`cccc${String(i).padStart(4, "0")}`, T + i * 3_600_000, T, "codex", 0, 0, null);
    for (const f of i % 2 ? ["src/a.ts", "src/b.ts", "test/a.test.ts"] : ["src/a.ts", "README.md"]) file.run(`cccc${String(i).padStart(4, "0")}`, f);
  }
  put.run("merge", T + 3_600_000, T, "codex", 0, 1, null);
  file.run("merge", "src/z.ts");
  const { db, runs } = counting(store);
  const r = comparePeriods(db, T + 20 * 3_600_000, T, T + 2 * DAY, { resamples: 10 });
  assert.deepEqual([r.commitsA, r.commitsB], [20, 20]);
  const files = r.metrics.find((m) => m.id === "filesPerCommit")!;
  assert.deepEqual([files.a, files.b], [1.5, 1.5], "code files only, a merge's left out");
  assert.equal(runs.filter((sql) => sql.includes("commit_files")).length, 2, "one read of the files per side, not one per commit");
});

// @req CMP-5 CMP-7
test("per commit: a product's side reads only the commits its trailer names, and their files", () => {
  const store = openStore(":memory:");
  const put = store.prepare("insert into commits (sha, at, authored_at, products, tests, is_merge, revert_of) values (?, ?, ?, ?, ?, ?, ?)");
  const file = store.prepare("insert into commit_files (sha, path) values (?, ?)");
  // 30 commits no product co-wrote, 6 of Codex's, 4 Codex and Claude Code co-wrote; a product named like another's start.
  const add = (sha: string, products: string, paths: string[]) => (put.run(sha, T, T, products, 0, 0, null), paths.forEach((f) => file.run(sha, f)));
  for (let i = 0; i < 30; i++) add(`dddd${i}`, "", ["src/a.ts", "src/b.ts"]);
  for (let i = 0; i < 6; i++) add(`eeee${i}`, "codex", ["src/c.ts"]);
  for (let i = 0; i < 4; i++) add(`ffff${i}`, "claude-code,codex", ["src/d.ts", "src/e.ts", "src/f.ts"]);
  add("gggg0", "codex-cloud", ["src/g.ts"]);
  const { db, rows } = counting(store);
  const r = compareProducts(db, "claude-code", "codex", T, T + DAY, undefined, { resamples: 10 });
  assert.deepEqual([r.commitsA, r.commitsB], [4, 10], "a co-written commit is on both sides; codex-cloud isn't codex");
  const files = r.metrics.find((m) => m.id === "filesPerCommit")!;
  assert.deepEqual([files.a, files.b], [3, 1.8]);
  const read = (files: boolean) => rows.filter((x) => /\bcommits\b/.test(x.sql) && !x.sql.includes("revert_of") && x.sql.includes("commit_files") === files).map((x) => x.n);
  assert.deepEqual(read(true), [12, 18], "the files of each side's own commits, none of the 30 others'");
  assert.deepEqual(read(false), [4, 10], "and the commits themselves");
});

// @req CMP-9
test("sessions with a tool against sessions without it: skills, agents and MCP servers, never per session", () => {
  const db = openStore(":memory:");
  const session = (s: string, at: number, tools: string[], tokensIn: number) =>
    apply(db, {
      runs: tools.map((t, i) => ({ id: `${s}r${i}`, kind: (t.startsWith("skill:") ? "skill" : t.startsWith("agent:") ? "agent" : "tool") as "tool", name: t.replace(/^(skill|agent):/, ""), detail: null, session: s, branch: null, cwd: null, startedAt: at + i, durationMs: 1, outcome: "ok" as const, toolUseId: null, trigger: null, output: null })),
      results: [],
      prompts: [{ session: s, at, text: `do ${s}` }],
      usage: [{ session: s, messageId: `${s}m`, model: "claude-sonnet-4-5", branch: null, tokensIn, tokensOut: 10, tokensCached: 0, work: 0, orchestration: 0, text: 0 }],
      lastText: null,
      at,
    });
  for (let i = 0; i < 8; i++) {
    session(`w${i}`, T + i * DAY, ["mcp__github__get_pr", "mcp__github__list", "skill:ship", "Read"], 1000);
    session(`o${i}`, T + i * DAY, ["Read", "agent:scout"], 5000);
  }
  const listed = comparableTools(db, T, T + 30 * DAY);
  assert.deepEqual(listed.map((t) => [t.id, t.with, t.without]), [["agent:scout", 8, 8], ["mcp:github", 8, 8], ["skill:ship", 8, 8]], "built-in tools aren't compared; a server counts once");
  const r = compareTool(db, "mcp:github", T, T + 30 * DAY, undefined, { resamples: 200 });
  assert.deepEqual([r.labelA, r.labelB, r.unitsA, r.unitsB, r.commitsA], ["Without github", "With github", 8, 8, null]);
  assert.deepEqual(r.metrics.map((m) => m.id), ["costPerPrompt", "tokensPerPrompt", "cacheHit", "toolErrors"], "no commit metrics: a commit has no tools of its own");
  assert.equal(r.metrics[1]!.verdict, "helping");
  assert.ok(r.confounders.at(-1)!.startsWith("Sessions that used github may have been a different kind of work"));
  // Used in every session: nothing to compare it with.
  const every = openStore(":memory:");
  apply(every, { runs: [{ id: "x", kind: "skill", name: "ship", detail: null, session: "s", branch: null, cwd: null, startedAt: T, durationMs: 1, outcome: "ok", toolUseId: null, trigger: null, output: null }], results: [], prompts: [], usage: [], lastText: null, at: T });
  assert.deepEqual(comparableTools(every, T - DAY, T + DAY), []);
  assert.equal(compareTool(every, "skill:ship", T - DAY, T + DAY, "ship").verdict, "early");
  // Later sessions on one side, a different model: named in their own words.
  for (let i = 0; i < 6; i++) apply(db, { runs: [{ id: `l${i}`, kind: "skill", name: "late", detail: null, session: `l${i}`, branch: null, cwd: null, startedAt: T + (25 + i) * DAY, durationMs: 1, outcome: "ok", toolUseId: null, trigger: null, output: null }], results: [], prompts: [{ session: `l${i}`, at: T + (25 + i) * DAY, text: "x" }], usage: [{ session: `l${i}`, messageId: "m", model: "gpt-5", branch: null, tokensIn: 5, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: T + (25 + i) * DAY });
  const late = compareTool(db, "skill:late", T, T + 40 * DAY, "late", { resamples: 100 });
  assert.ok(late.confounders.some((c) => /^Sessions with late are mostly more recent/.test(c)), late.confounders.join("\n"));
  assert.ok(late.confounders.some((c) => /^The model mix differs: without late it is 100% claude-sonnet-4-5, with late 100% gpt-5/.test(c)), late.confounders.join("\n"));
});

// @req CMP-6
test("practice arms and Actions are judged by the same engine", () => {
  const without = Array.from({ length: 10 }, (_, i) => 10 + i), withVals = without.map((x) => x + 50);
  const c = contrast(withVals, without, "higher");
  assert.deepEqual([c.verdict, c.a, c.b], ["helping", 14.5, 64.5], "A is without, B is with");
  assert.equal(verdictOf(withVals, without, "higher"), c.verdict);
  assert.equal(contrast(Array(10).fill(1), Array(10).fill(0.5), "higher").threshold, 0.05, "never under 0.05");
  const prompts = (from: number, scores: number[]) => scores.map((score, i) => ({ at: from + i, skills: { context: { score } } }));
  const action = { measure: { metric: "coach.skill.context", label: "context score", better: "higher" as const }, impact: { unit: "points" as const, low: 0, high: 0, text: "" } };
  const before = prompts(0, Array(10).fill(50)), noisy = prompts(0, Array.from({ length: 10 }, (_, i) => (i % 2 ? 90 : 10)));
  const up = measure(action, 100, { judged: [], prompts: [...before, ...prompts(100, Array(10).fill(70))] } as never);
  assert.equal(up.status, "worked");
  const unclear = measure(action, 100, { judged: [], prompts: [...noisy, ...prompts(100, Array.from({ length: 10 }, (_, i) => (i % 2 ? 95 : 15)))] } as never);
  assert.equal(unclear.status, "didnt", "a rise inside the noise is not a clear change");
});

// @req CMP-10
test("units of one cluster (a session) are resampled together, and the minimum counts clusters", () => {
  const c = (n: number, cluster: string) => ({ num: n, den: 1, cluster });
  const A = [1, 2, 3, 4, 5, 6].flatMap((s) => [c(s, `a${s}`), c(s + 1, `a${s}`)]);
  const B = [11, 12, 13, 14, 15, 16].flatMap((s) => [c(s, `b${s}`), c(s + 1, `b${s}`)]);
  const r = bootstrap(A, B);
  assert.deepEqual([r.nA, r.nB, r.kA, r.kB, r.delta], [12, 12, 6, 6, 10]);
  assert.ok(r.lo! > 6 && r.hi! < 14, `${r.lo}..${r.hi}`);
  const plain = bootstrap([one(1), one(2)], [one(3)]);
  assert.deepEqual([plain.kA, plain.kB], [2, 1], "a unit with no cluster is a cluster of its own");
  const one30 = Array.from({ length: 30 }, (_, i) => c(i % 7, "s1"));
  const many = Array.from({ length: 30 }, (_, i) => c(20 + (i % 7), `s${i}`));
  const lone = compareUnits(one30, many, { better: "higher" });
  assert.deepEqual([lone.verdict, lone.nA, lone.kA, lone.lo], ["early", 30, 1, null], "thirty tasks of one session are one unit of evidence");
  assert.equal(compareUnits(A, B, { better: "higher", minUnits: 6, minObs: 13 }).verdict, "early", "too few units, though clusters enough");
  assert.equal(compareUnits(A, B, { better: "higher", minUnits: 6, minObs: 12 }).verdict, "helping");
  const v = compareValues([1, 2, 3, 4, 5, 6], [11, 12, 13, 14, 15, 16], { better: "higher" }, [], { a: ["x", "x", "x", "y", "y", "y"], b: ["p", "q", "r", "s", "t", "u"] });
  assert.deepEqual([v.kA, v.kB, v.verdict], [2, 6, "early"], "plain values take their clusters beside them");
});

// @req QUAL-2
test("Compare's tool error rate is the scorecard's and Targets' figure: failed calls out of calls that finished", () => {
  const WEEK = 7 * DAY;
  const db = openStore(":memory:");
  const call = db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values (?, 'tool', 'Bash', 's', ?, ?)");
  // Three calls that passed, one that failed, two with no result yet, and one stamped after the moment asked about.
  ["ok", "ok", "ok", "error", "running", "running"].forEach((outcome, i) => call.run(`c${i}`, T - 60_000 + i, outcome));
  call.run("late", T + 60_000, "error");
  const compared = comparePeriods(db, T - WEEK, T - 2 * WEEK, T).metrics.find((m) => m.id === "toolErrors")!.b;
  assert.equal(compared, 1 / 4);
  assert.deepEqual([quality(db, "/nowhere", "7d", T).process.toolErrorRate, measures(db, "/nowhere", T - WEEK, T, []).toolErrorRate], [compared, compared]);
});
