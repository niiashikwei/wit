// Performance budgets (PERF-2, PERF-3), measured on the built dist/ runner as Claude Code starts it.
// Hook p95 budget: WIT_PERF_BUDGET_MS (default 60). Prints a latency table.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { DIST_HOOK, DIST_TUNER, type Json, Wit } from "./hooks-helpers.ts";

const RUNS = 25;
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

/** Runs a built script with no coverage instrumentation, `runs` times after one warm-up; returns p95 ms. */
function measure(w: Wit, name: string, script: string, args: string[], stdin = "", runs = RUNS) {
  const env = Object.fromEntries(Object.entries(w.env).filter(([k, v]) => v !== undefined && k !== "NODE_V8_COVERAGE")) as Record<string, string>;
  const once = () => {
    const t = performance.now();
    const r = spawnSync(process.execPath, [script, ...args], { input: stdin, encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
    return performance.now() - t;
  };
  once(); // warm the OS file cache
  const times = Array.from({ length: runs }, once);
  results.set(name, [p50(times), p95(times)]);
  return p95(times);
}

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
    "session_end (spawns tuner)": { session_id: "s", transcript_path: tr, cwd: w.work },
  };
}

// @req PERF-2
test("hook latency p95 stays within budget", { skip }, () => {
  const w = new Wit();
  w.setTuning({ bash: { noisy_families: { pytest: 40000 } }, tips: ["a", "b", "c"] });
  for (const [name, payload] of Object.entries(payloads(w))) {
    const worst = measure(w, name, DIST_HOOK, [name.split(" ")[0]!], JSON.stringify(payload));
    assert.ok(worst <= BUDGET, `${name} p95 ${worst.toFixed(0)} ms > ${BUDGET} ms`);
  }
});

// @req PERF-2
test("hooks stay fast with a large metrics history", { skip }, () => {
  const w = new Wit();
  const line = JSON.stringify({ e: "tool", t: "Read", b: 10, s: "s", ts: Math.floor(Date.now() / 1000) }) + "\n";
  writeFileSync(join(w.home, "metrics.jsonl"), line.repeat(20000));
  const worst = measure(w, "session_start (20k-line history)", DIST_HOOK, ["session_start"], JSON.stringify({ session_id: "s", cwd: w.work }));
  assert.ok(worst <= BUDGET, `p95 ${worst.toFixed(0)} ms`);
});

// @req PERF-3
test("the guard stays fast on a huge file", { skip }, () => {
  const w = new Wit();
  const huge = w.makeFile("huge.log", 1_500_000); // ~50 MB
  const worst = measure(w, "pre_read (50 MB file)", DIST_HOOK, ["pre_read"], JSON.stringify({ session_id: "s", tool_input: { file_path: huge } }), 5);
  assert.ok(worst <= 300, `p95 ${worst.toFixed(0)} ms`);
});

// @req PERF-3
test("the tuner handles a full metrics file quickly", { skip }, () => {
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
  const worst = measure(w, "tuner (20k-line metrics)", DIST_TUNER, [], "", 3);
  assert.ok(worst <= 2000, `p95 ${worst.toFixed(0)} ms`);
});
