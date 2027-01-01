// Performance budgets (PERF-2, PERF-3), measured on the built dist/ runner as Claude Code starts it.
// Hook p95 budget: WIT_PERF_BUDGET_MS (default 60). Prints a latency table.
//
// Robust under load without loosening the budget: each measurement runs the built runner alone
// (sequential spawns, a minimal environment, no coverage) after several warm-up runs, nets out
// machine-wide slowdowns against a paired bare `node` start, and a measurement over budget is
// taken once more before failing; the better of the two must still be within the same budget,
// so a hook that is really slow fails both times.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { availableParallelism, loadavg } from "node:os";
import { join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { DIST_HOOK, DIST_TUNER, type Json, PLUGIN, Wit } from "./hooks-helpers.ts";
// The built modules, as Wit runs them (and so mutation testing never picks this timing file for the source).
import { PRACTICES, practiceRules, practicesDir, subagentRules } from "../dist/hooks/practices.js";
import { codebase } from "../dist/analyze/architecture.js";
import { openStore, setMeta } from "../dist/core/store.js";

const RUNS = 30;
const LAUNCHER = join(PLUGIN, "bin", "wit-node");
const WARMUPS = 5;
// Coverage instruments every process and the suite runs files in parallel, so timings there mean
// nothing: `npm test` runs this file again on its own, after the coverage run.
const skip = process.env.NODE_V8_COVERAGE ? "timings are meaningless under coverage" : false;
const BUDGET = Number(process.env.WIT_PERF_BUDGET_MS ?? 60);
const results = new Map<string, [number, number]>();

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.floor(xs.length * 0.95) - 1)]!;
const p50 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

after(() => {
  if (!results.size) return;
  const rows = [...results].map(([name, [a, b]]) => `  ${name.padEnd(34)} p50 ${a.toFixed(1).padStart(6)} ms   p95 ${b.toFixed(1).padStart(6)} ms`);
  process.stderr.write(`\nWit performance\n${rows.join("\n")}\n`);
});

/** The environment the runner sees: the test's data home and paths only, no coverage or inspector flags. */
function isolatedEnv(w: Wit) {
  const keep = (k: string, v: unknown) => v !== undefined && !/^(NODE_V8_COVERAGE|NODE_OPTIONS|NODE_TEST_CONTEXT)$/.test(k);
  return Object.fromEntries(Object.entries(w.env).filter(([k, v]) => keep(k, v))) as Record<string, string>;
}

/**
 * Runs a built script alone, `runs` times after WARMUPS warm-up runs; returns [p50, p95] in ms.
 * Each run is paired with a bare `node` start just before it, and judged as the hook's own time
 * (run − paired bare start) plus the fastest bare start seen: load that slows every process
 * cancels out, while time the hook itself adds still counts in full against the budget.
 */
function sample(w: Wit, script: string, args: string[], stdin: string, runs: number, via: string[] = []): [number, number] {
  const env = isolatedEnv(w);
  const time = (argv: string[], input: string, cmd = process.execPath) => {
    const t = performance.now();
    const r = spawnSync(cmd, argv, { input, encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
    return performance.now() - t;
  };
  const pair = () => {
    const bare = time(["-e", ""], "");
    return [bare, via.length ? time([...via.slice(1), script, ...args], stdin, via[0]) : time([script, ...args], stdin)] as const;
  };
  for (let i = 0; i < WARMUPS; i++) pair(); // warm the OS file cache and the compile cache
  const pairs = Array.from({ length: runs }, pair);
  const fastest = Math.min(...pairs.map(([bare]) => bare));
  const own = pairs.map(([bare, run]) => Math.max(0, run - bare) + fastest);
  return [p50(own), p95(own)];
}

/**
 * Measures once and, only when over budget, once more (a busy machine can stall one batch); the
 * better p95 is judged against the same budget. Exported shape kept small so it is unit-tested below.
 */
export function retryOnce(take: () => [number, number], budget: number): [number, number] {
  const first = take();
  if (first[1] <= budget) return first;
  const second = take();
  return second[1] < first[1] ? second : first;
}

/**
 * A machine so overloaded that no wall-clock budget means anything: the 1-minute load average is
 * above twice the core count. Only then may an over-budget result (after its retry) be reported
 * as a skip with the numbers, instead of a failure; on a machine with headroom it always fails.
 */
export const overloaded = (load = loadavg()[0]!, cores = availableParallelism()) => load > 2 * cores;

/** Passes, fails, or (only when overloaded) skips with the numbers, for one budgeted measurement. */
function judge(t: TestContext, what: string, p95ms: number, budget: number, busy = overloaded()) {
  if (p95ms <= budget) return;
  const msg = `${what} p95 ${p95ms.toFixed(0)} ms > ${budget} ms`;
  if (busy) return t.skip(`${msg}, but the machine is overloaded (load ${loadavg()[0]!.toFixed(0)} on ${availableParallelism()} cores): rerun when it is quieter`);
  assert.fail(msg);
}

function measure(w: Wit, name: string, script: string, args: string[], stdin = "", runs = RUNS, budget = BUDGET, via: string[] = []) {
  const best = retryOnce(() => sample(w, script, args, stdin, runs, via), budget);
  results.set(name, best);
  return best[1];
}

// @req PERF-2
test("a measurement over budget is retried once and judged on the better p95, never a looser budget", () => {
  const seq = (...xs: [number, number][]) => { let i = 0; return () => xs[i++]!; };
  assert.deepEqual(retryOnce(seq([10, 20], [1, 1]), 60), [10, 20], "within budget: no retry");
  assert.deepEqual(retryOnce(seq([30, 90], [20, 40]), 60), [20, 40], "a stalled batch recovers");
  assert.deepEqual(retryOnce(seq([30, 90], [40, 120]), 60), [30, 90], "really slow stays over budget");
  let calls = 0;
  retryOnce(() => (calls++, [1, 100]), 60);
  assert.equal(calls, 2, "at most one retry");
  assert.deepEqual([overloaded(19, 10), overloaded(21, 10)], [false, true], "only far past the core count");
  const ctx = { skipped: "", skip(m: string) { ctx.skipped = m; } } as unknown as TestContext & { skipped: string };
  judge(ctx, "x", 60, 60, false);
  assert.throws(() => judge(ctx, "x", 90, 60, false), /x p95 90 ms > 60 ms/, "over budget fails on a machine with headroom");
  assert.equal(ctx.skipped, "");
  judge(ctx, "x", 90, 60, true);
  assert.match(ctx.skipped, /x p95 90 ms > 60 ms, but the machine is overloaded/);
});

function payloads(w: Wit): Record<string, Json> {
  const tr = join(w.work, "t.jsonl");
  writeFileSync(tr, Array.from({ length: 200 }, (_, i) => JSON.stringify({ type: "assistant", message: { id: String(i), usage: { input_tokens: 5 } } }) + "\n").join(""));
  return {
    session_start: { session_id: "s", cwd: w.work },
    "pre_read (small file)": { session_id: "s", tool_input: { file_path: w.small } },
    "pre_read (3k-line file, warn)": { session_id: "s", tool_input: { file_path: w.big } },
    pre_bash: { session_id: "s", tool_input: { command: "pytest tests" } },
    "post_tool (100KB output)": { session_id: "s", tool_name: "Bash", tool_input: { command: "ls" }, tool_response: { stdout: "x".repeat(100000) } },
    pre_compact: { session_id: "s" },
    "user_prompt (4 KB prompt)": { session_id: "s", prompt: "Fix the parser. ".repeat(256) },
    subagent_start: { session_id: "s", agent_id: "a1", agent_type: "general-purpose", hook_event_name: "SubagentStart" },
    "session_end (spawns tuner)": { session_id: "s", transcript_path: tr, cwd: w.work },
    "snapshot (spawns the CLI)": { session_id: "s", cwd: w.work },
  };
}

// @req PRAC-6
test("the practice rules are worked out well inside the 60 ms hook budget with every practice on", { skip }, (t) => {
  // In-process, without coverage (timings under coverage mean nothing): 40 sessions after a warm-up,
  // judged on p95 with one retry, like the hook budgets, so a stalled batch can't fail it alone.
  const before = process.env.WIT_HOME;
  process.env.WIT_HOME = mkdtempSync(join(tmpdir(), "wit-perf-rules-"));
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify(Object.fromEntries(PRACTICES.filter((p) => p.rule).map((p) => [p.id, { on: true, since: 1 }]))));
  try {
    let n = 0;
    const batch = (): [number, number] => {
      practiceRules(`warm-${n++}`);
      const times = Array.from({ length: 40 }, () => {
        const at = performance.now();
        practiceRules(`perf-${n++}`);
        return performance.now() - at;
      });
      return [p50(times), p95(times)];
    };
    const best = retryOnce(batch, BUDGET);
    results.set("practice rules (in process)", best);
    judge(t, "practice rules", best[1], BUDGET);
  } finally {
    process.env.WIT_HOME = before;
  }
});

// @req PRAC-6 PRAC-32
test("a subagent's rules are worked out well inside the 60 ms hook budget with every practice on, its run's arms recorded", { skip }, (t) => {
  // In-process, as for the prompt's rules: 40 runs after a warm-up, each a new agent of one session
  // (so each appends its arms), judged on p95 with one retry.
  const before = process.env.WIT_HOME;
  process.env.WIT_HOME = mkdtempSync(join(tmpdir(), "wit-perf-sub-"));
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify(Object.fromEntries(PRACTICES.filter((p) => p.rule).map((p) => [p.id, { on: true, since: 1 }]))));
  try {
    let n = 0;
    practiceRules("perf-session");
    const batch = (): [number, number] => {
      subagentRules("perf-session", `warm-${n++}`);
      const times = Array.from({ length: 40 }, () => {
        const at = performance.now();
        subagentRules("perf-session", `agent-${n++}`);
        return performance.now() - at;
      });
      return [p50(times), p95(times)];
    };
    const best = retryOnce(batch, BUDGET);
    results.set("subagent rules (in process)", best);
    judge(t, "subagent rules", best[1], BUDGET);
  } finally {
    process.env.WIT_HOME = before;
  }
});

// @req PERF-2 PRAC-6 PRAC-32
test("the SubagentStart hook stays within budget with every practice on", { skip }, (t) => {
  const w = new Wit();
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify(Object.fromEntries(PRACTICES.filter((p) => p.rule).map((p) => [p.id, { on: true, since: 1 }]))));
  const name = "subagent_start (every practice on)";
  judge(t, name, measure(w, name, DIST_HOOK, ["subagent_start"], JSON.stringify({ session_id: "s", agent_id: "a1", agent_type: "general-purpose", hook_event_name: "SubagentStart" })), BUDGET);
});

// @req PERF-2
test("hook latency p95 stays within budget", { skip }, (t) => {
  const w = new Wit();
  w.setTuning({ bash: { noisy_families: { pytest: 40000 } }, tips: ["a", "b", "c"] });
  for (const [name, payload] of Object.entries(payloads(w))) {
    judge(t, name, measure(w, name, DIST_HOOK, [name.split(" ")[0]!], JSON.stringify(payload)), BUDGET);
  }
  // The answers that change the session's state under its lock (HOOK-3).
  w.env.WIT_GUARD = "nudge";
  const nudge = "pre_read (3k-line file, nudge)";
  judge(t, nudge, measure(w, nudge, DIST_HOOK, ["pre_read"], JSON.stringify({ session_id: "s", tool_input: { file_path: w.big } })), BUDGET);
  const quiet = "post_tool (a run that limits output)";
  judge(t, quiet, measure(w, quiet, DIST_HOOK, ["post_tool"], JSON.stringify({ session_id: "s", tool_name: "Bash", tool_input: { command: "pytest -q" }, tool_response: "ok" })), BUDGET);
});

// @req PERF-2 PKG-15
test("a hook started as the plugin starts it, through the Node launcher with its pick remembered, stays within budget", { skip }, (t) => {
  const w = new Wit();
  // Remembered as the launcher's first start would leave it: this Node, with the Node's own times.
  const memo = join(w.home, "node-path");
  writeFileSync(memo, `${process.execPath}\n`);
  const node = statSync(process.execPath);
  utimesSync(memo, node.atime, node.mtime);
  // The fast path is what is measured: a start that checked would write node-path again, as a new file.
  const kept = statSync(memo).ino;
  const r = spawnSync("sh", [LAUNCHER, "-e", ""], { env: isolatedEnv(w), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(memo).ino, kept, "the remembered Node ran with no check");
  const name = "session_start (via wit-node)";
  judge(t, name, measure(w, name, DIST_HOOK, ["session_start"], JSON.stringify({ session_id: "s", cwd: w.work }), RUNS, BUDGET, ["sh", LAUNCHER]), BUDGET);
});

// @req PERF-2 MODEL-9
test("the opt-in model hint keeps the prompt hook within budget", { skip }, (t) => {
  const w = new Wit();
  w.env.WIT_MODEL_HINT = "on";
  w.hook("session_start", { session_id: "s", cwd: w.work, model: "claude-opus-5-5" });
  judge(t, "user_prompt (model hint on)", measure(w, "user_prompt (model hint on)", DIST_HOOK, ["user_prompt"], JSON.stringify({ session_id: "s", prompt: "what does this function do?" })), BUDGET);
});

// @req PERF-2
test("hooks stay fast with a large metrics history", { skip }, (t) => {
  const w = new Wit();
  const line = JSON.stringify({ e: "tool", t: "Read", b: 10, s: "s", ts: Math.floor(Date.now() / 1000) }) + "\n";
  writeFileSync(join(w.home, "metrics.jsonl"), line.repeat(20000));
  judge(t, "session_start (20k-line history)", measure(w, "session_start (20k-line history)", DIST_HOOK, ["session_start"], JSON.stringify({ session_id: "s", cwd: w.work })), BUDGET);
});

// @req PERF-3
test("the guard stays fast on a huge file", { skip }, (t) => {
  const w = new Wit();
  const huge = w.makeFile("huge.log", 1_500_000); // ~50 MB
  judge(t, "pre_read (50 MB file)", measure(w, "pre_read (50 MB file)", DIST_HOOK, ["pre_read"], JSON.stringify({ session_id: "s", tool_input: { file_path: huge } }), 5, 300), 300);
});

// @req PERF-3
test("the tuner handles a full metrics file quickly", { skip }, (t) => {
  const w = new Wit();
  const ts = Math.floor(Date.now() / 1000);
  const kinds: Json[] = [
    { e: "tool", t: "Bash", f: "pytest", b: 30000 },
    { e: "read", big: true },
    { e: "guard", r: "read", d: "deny" },
    { e: "saved", k: "read", tok: 100 },
    { e: "session", in: 1, cr: 1, cc: 1, out: 1, models: { m: 1 } },
  ];
  writeFileSync(join(w.home, "metrics.jsonl"), Array.from({ length: 20000 }, (_, i) => JSON.stringify({ ...kinds[i % 5], s: `s${i % 300}`, ts }) + "\n").join(""));
  judge(t, "tuner (20k-line metrics)", measure(w, "tuner (20k-line metrics)", DIST_TUNER, [], "", 3, 2000), 2000);
});

/**
 * A scanned store of `files` files in 20 × 5 folders, each importing five others (one an external
 * package), with symbols, functions, a month of commits and a coverage report: what `codebase` reads.
 */
export function codebaseStore(files = 2000, now = Date.now()) {
  const db = openStore(":memory:");
  const path = (i: number) => `src/m${i % 20}/s${Math.floor(i / 20) % 5}/f${i}.ts`;
  db.exec("begin");
  const file = db.prepare("insert into code_files (path, blob, language, is_test, nloc, functions, max_cyclomatic, scanned_at) values (?, 'b', 'typescript', ?, ?, 3, ?, 1)");
  const fn = db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, ?, ?, 10, 1, ?, ?, 1)");
  const imp = db.prepare("insert into code_imports (path, line, spec, kind, target, external) values (?, ?, ?, 'static', ?, ?)");
  const sym = db.prepare("insert into code_symbols (path, line, name, kind, exported) values (?, 1, ?, 'class', 1)");
  const commitFile = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, 1)");
  db.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', 'abcdef0123456789', ?, 'lcov')").run(now);
  const cov = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('lcov.info@abcdef012345', ?, 100, ?, ?)");
  for (let i = 0; i < files; i++) {
    const p = path(i);
    file.run(p, i % 10 === 0 ? 1 : 0, 50 + (i % 200), 2 + (i % 15));
    for (let k = 0; k < 3; k++) fn.run(p, k, `fn${k}`, 10 * k + 1, 10 * k + 9, 1 + ((i + k) % 15), k);
    for (let k = 1; k <= 4; k++) {
      const t = path((i * 7919 + k * 104729) % files);
      imp.run(p, k, `./${t}`, t, 0);
    }
    imp.run(p, 5, `pkg${i % 40}`, `pkg${i % 40}`, 1);
    sym.run(p, `C${i}`);
    cov.run(p, i % 101, now);
  }
  for (let c = 0; c < 300; c++) {
    db.prepare("insert into commits (sha, at, authored_at) values (?, ?, ?)").run(`c${c}`, now - c * 3_600_000, now - c * 3_600_000);
    for (let k = 0; k < 5; k++) commitFile.run(`c${c}`, path((c * 31 + k * 977) % files), 1 + ((c + k) % 40));
  }
  db.exec("commit");
  setMeta(db, "code.scan", JSON.stringify({ at: now, pending: 0, listed: files }));
  return db;
}

// @req ARCH-14
test("analysing a scanned store of 2,000 files and 10,000 imports stays within the budget (best of three, after a warm-up)", { skip }, (t) => {
  const budget = Number(process.env.WIT_PERF_CODEBASE_MS ?? 1500);
  const now = Date.now();
  const db = codebaseStore(2000, now);
  const root = mkdtempSync(join(tmpdir(), "wit-perf-code-"));
  const opts = { from: now - 30 * 86_400_000, now, architecture: { depth: null, rules: [{ from: "src/m1/**", mustNot: "src/m2/**" }] } };
  const answer = codebase(db, root, {}, opts);
  assert.equal(answer.scanned.files, 2000);
  assert.equal(db.prepare("select count(*) as n from code_imports").get()!.n, 10_000);
  assert.ok(answer.modules.length >= 4 && answer.edges.length > 0 && answer.insights.length > 0);
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    codebase(db, root, {}, opts);
    codebase(db, root, { focus: "src/m3" }, opts);
    codebase(db, root, { focus: "src/m3/s1/f63.ts" }, opts);
    best = Math.min(best, performance.now() - t0);
  }
  results.set("codebase (2,000 files: system, module, file)", [best, best]);
  judge(t, "codebase analysis", best, budget);
});
