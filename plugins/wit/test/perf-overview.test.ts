// Overview stays fast and its daily series costs the same number of queries however long the range (PERF-4).
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { overview } from "../src/analyze/metrics.ts";
import { openStore } from "../src/core/store.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 10, 12);
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "overview.json");
const skip = process.env.NODE_V8_COVERAGE ? "timings are meaningless under coverage" : false;

/** A deterministic history: hooks (timed and transcript-only), skill loads, agents, over `days` days, a few branches and products. */
function seed(days: number, perDay: number) {
  const db = openStore(":memory:");
  const ins = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, source, branch, product) values (?, ?, ?, ?, ?, ?, 'ok', ?, ?, ?)");
  db.exec("begin");
  let n = 0;
  for (let d = 0; d < days; d++)
    for (let i = 0; i < perDay; i++) {
      const at = NOW - d * DAY - ((i * 7919) % DAY);
      const kind = i % 5 === 0 ? "skill" : "hook";
      ins.run(`r${n++}`, kind, kind === "skill" ? `skill${i % 4}` : `hook${i % 6}`, `s${d % 9}`, at, i % 3 === 0 ? null : 5 + (i % 40), i % 2 ? "timing" : "transcript", i % 4 ? "main" : "feat/x", i % 3 ? "claude-code" : "codex");
    }
  db.exec("commit");
  return db;
}

// @req PERF-4
test("the daily series costs the same number of queries for a week as for three months", () => {
  const db = seed(90, 20);
  const count = (range: string) => {
    let n = 0;
    const real = db.prepare.bind(db);
    (db as { prepare: unknown }).prepare = (sql: string) => (n++, real(sql));
    overview(db, { range } as never, NOW);
    (db as { prepare: unknown }).prepare = real;
    return n;
  };
  assert.equal(count("7d"), count("90d"));
});

// @req PERF-4
test("overview's output is unchanged: pinned on a seeded history, for every scope that narrows the runs", () => {
  const db = seed(60, 30);
  const out = {
    all: overview(db, { range: "all" }, NOW),
    week: overview(db, { range: "7d" }, NOW),
    branch: overview(db, { range: "30d", branch: "feat/x" }, NOW),
    product: overview(db, { range: "30d", product: "codex" }, NOW),
    session: overview(db, { range: "30d", session: "s3" }, NOW),
  };
  if (process.env.WIT_UPDATE_FIXTURE || !existsSync(FIXTURE)) writeFileSync(FIXTURE, JSON.stringify(out, null, 1));
  assert.deepEqual(JSON.parse(JSON.stringify(out)), JSON.parse(readFileSync(FIXTURE, "utf8")));
});

// @req PERF-4
test("a long history answers within the budget", { skip }, () => {
  const db = seed(90, 1000);
  overview(db, { range: "90d" }, NOW);
  const t = performance.now();
  overview(db, { range: "90d" }, NOW);
  const ms = performance.now() - t;
  assert.ok(ms < Number(process.env.WIT_PERF_OVERVIEW_MS ?? 300), `${ms.toFixed(0)} ms`);
});
