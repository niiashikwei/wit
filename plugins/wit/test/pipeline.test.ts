import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { pipelineSummary } from "../src/analyze/pipeline.ts";
import { dora } from "../src/analyze/dora.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { MAIN_BRANCH_KEY, openStore, setMeta } from "../src/core/store.ts";
import { DAY, HOUR } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);
const NOW = T0 + 14 * DAY;
const FROM = T0;
const WEEKS = 2;

// The collector writes each run once by its id, replacing it when a rerun's attempt is read.
function run(db: DatabaseSync, id: string, at: number, ms: number | null, conclusion: string, branch: string | null = "main", attempt = 1) {
  db.prepare("insert or replace into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event, attempt) values (?, 'ci', ?, ?, ?, null, ?, 'push', ?)")
    .run(id, at, ms, conclusion, branch, attempt);
}
function commit(db: DatabaseSync, sha: string, at: number, landed: number) {
  db.prepare("insert into commits (sha, at, authored_at, subject, landed) values (?, ?, ?, 's', ?)").run(sha, at, at, landed);
}

// @req FLOW-10
test("pipeline: an empty store has no builds, no build time, no success rate and no commit rate", () => {
  const db = openStore(":memory:");
  assert.deepEqual(pipelineSummary(db, FROM, NOW, WEEKS), { mainBranch: null, builds: 0, buildSuccess: null, buildDurationP50: null, commitsToMainPerWeek: null });
});

// @req FLOW-10
test("pipeline: only finished runs on the main branch count; feature branches, a missing branch and unfinished runs don't", () => {
  const db = openStore(":memory:");
  run(db, "1", T0 + HOUR, 60_000, "success");
  run(db, "2", T0 + 2 * HOUR, 90_000, "failure");
  run(db, "3", T0 + 3 * HOUR, 10_000, "success", "feature/x");
  run(db, "4", T0 + 4 * HOUR, 10_000, "success", null);
  run(db, "5", T0 + 5 * HOUR, null, "in_progress");
  run(db, "6", T0 + 6 * HOUR, null, "queued");
  run(db, "7", T0 + 7 * HOUR, 30_000, "cancelled");
  run(db, "8", T0 + 8 * HOUR, 40_000, "timed_out");
  run(db, "9", T0 - DAY, 1000, "success", "main");
  run(db, "10", NOW + DAY, 1000, "success", "main");
  const p = pipelineSummary(db, FROM, NOW, WEEKS);
  assert.equal(p.builds, 4, "success, failure, cancelled and timed out on main, in the range");
  assert.equal(p.buildSuccess, 1 / 4);
  assert.equal(p.buildDurationP50, 60_000, "only the green run's time");
});

// @req FLOW-10
test("pipeline: a run counts once at its latest attempt; a failed attempt rerun green is one green build", () => {
  const db = openStore(":memory:");
  run(db, "1", T0 + HOUR, 50_000, "failure", "main", 1);
  run(db, "1", T0 + HOUR, 70_000, "success", "main", 2);
  run(db, "2", T0 + 2 * HOUR, 20_000, "success");
  run(db, "3", T0 + 3 * HOUR, 99_000, "failure");
  const p = pipelineSummary(db, FROM, NOW, WEEKS);
  assert.equal(p.builds, 3);
  assert.equal(p.buildSuccess, 2 / 3);
  assert.equal(p.buildDurationP50, 20_000, "the (lower) median of the two green runs, failed durations left out");
});

// @req FLOW-10
test("pipeline: the main branch the git collector recorded wins; without one, main, master and trunk count", () => {
  const db = openStore(":memory:");
  run(db, "1", T0 + HOUR, 1000, "success", "main");
  run(db, "2", T0 + 2 * HOUR, 1000, "failure", "master");
  run(db, "3", T0 + 3 * HOUR, 1000, "success", "trunk");
  run(db, "4", T0 + 4 * HOUR, 1000, "success", "develop");
  const fallback = pipelineSummary(db, FROM, NOW, WEEKS);
  assert.equal(fallback.mainBranch, null, "not known: main, master and trunk all count");
  assert.equal(fallback.builds, 3);
  setMeta(db, MAIN_BRANCH_KEY, "trunk");
  const recorded = pipelineSummary(db, FROM, NOW, WEEKS);
  assert.equal(recorded.mainBranch, "trunk");
  assert.equal(recorded.builds, 1);
  assert.equal(recorded.buildSuccess, 1);
  setMeta(db, MAIN_BRANCH_KEY, "develop");
  assert.equal(pipelineSummary(db, FROM, NOW, WEEKS).builds, 1);
});

// @req FLOW-10
test("pipeline: commits landed on main in the range a week, to one decimal; unlanded and out-of-range commits left out", () => {
  const db = openStore(":memory:");
  commit(db, "a", T0 - DAY, 1);
  assert.equal(pipelineSummary(db, FROM, NOW, WEEKS).commitsToMainPerWeek, 0, "git data, none in the range");
  commit(db, "b", T0 + HOUR, 1);
  commit(db, "c", T0 + DAY, 1);
  commit(db, "d", T0 + 2 * DAY, 1);
  commit(db, "e", T0 + 3 * DAY, 0);
  commit(db, "f", NOW + HOUR, 1);
  assert.equal(pipelineSummary(db, FROM, NOW, WEEKS).commitsToMainPerWeek, 1.5);
  assert.equal(pipelineSummary(db, FROM, NOW, 3).commitsToMainPerWeek, 1);
  assert.equal(pipelineSummary(db, FROM, NOW, 7).commitsToMainPerWeek, 0.4);
});

// @req FLOW-10
test("the DORA answer carries the delivery pipeline over its own range", () => {
  const db = openStore(":memory:");
  run(db, "1", NOW - DAY, 60_000, "success");
  commit(db, "a", NOW - DAY, 1);
  commit(db, "b", NOW - 2 * DAY, 1);
  const d = dora(db, "7d", NOW, { ...DEFAULTS });
  assert.deepEqual(d.delivery, { mainBranch: null, builds: 1, buildSuccess: 1, buildDurationP50: 60_000, commitsToMainPerWeek: 2 });
});
