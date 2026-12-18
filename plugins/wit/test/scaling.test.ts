// What Wit computes per prompt or task grows with the history, not with its square (PERF-7): eight
// times the prompts, tool errors, tasks and commits take well under 24 times as long (a linear pass
// takes about eight; one that compares every pair, 64). Ratios, so a slow or busy machine still passes.
import assert from "node:assert/strict";
import test from "node:test";
import { coached, savePrompt } from "../src/analyze/coach.ts";
import { buildTasks } from "../src/analyze/tasks.ts";
import { openStore } from "../src/core/store.ts";

const MIN = 60_000;
const NOW = Date.UTC(2026, 5, 1);

/** n sessions of four prompts each, three tool errors after every prompt, and as many commits as prompts, each of two files. */
function history(n: number) {
  const db = openStore(":memory:");
  const err = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values (?, 'tool', 'Bash', ?, ?, ?, ?)");
  const commit = db.prepare("insert into commits (sha, at, authored_at, subject, landed) values (?, ?, ?, 'x', 1)");
  const file = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, 1, 0)");
  db.exec("begin");
  for (let s = 0; s < n; s++)
    for (let p = 0; p < 4; p++) {
      const at = NOW - 20 * 86_400_000 + s * 20 * MIN + p * 4 * MIN;
      savePrompt(db, `s${s}`, at, `fix the parser bug number ${p} in the date handling of module ${s}`);
      for (let e = 0; e < 3; e++) err.run(`r${s}-${p}-${e}`, `s${s}`, at + (e + 1) * 10_000, "error", "npm run build");
      commit.run(`c${s}-${p}`, at + MIN, at + MIN);
      file.run(`c${s}-${p}`, `src/m${s}.ts`);
      file.run(`c${s}-${p}`, `test/m${s}.test.ts`);
    }
  db.exec("commit");
  return db;
}

/** How much longer f takes on 8× the history: the best of five runs of each, taken in turn so a busy moment slows both alike. */
const ratio = (f: (db: ReturnType<typeof openStore>) => unknown) => {
  const small = history(250);
  const large = history(2000);
  f(small); // warm the code paths
  let s = Infinity, l = Infinity;
  for (let i = 0; i < 5; i++) {
    let t0 = performance.now();
    f(small);
    s = Math.min(s, performance.now() - t0);
    t0 = performance.now();
    f(large);
    l = Math.min(l, performance.now() - t0);
  }
  return l / Math.max(0.5, s);
};

// @req PERF-7
test("scoring every prompt for the coach is linear in the prompts and tool errors", () => {
  const r = ratio((db) => coached(db));
  assert.ok(r < 24, `8× the history took ${r.toFixed(1)}× as long`);
});

// @req PERF-7
test("building the task list is linear in the tasks and commits", () => {
  const r = ratio((db) => buildTasks(db, { range: "30d" } as never, NOW));
  assert.ok(r < 24, `8× the history took ${r.toFixed(1)}× as long`);
});
