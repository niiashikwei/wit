// The 2.12 scenarios read by Wit as their declarations say they are read, checked against their
// truth (test/sim/truth.ts), which is worked out without Wit's code: each scenario is built, its
// history ingested, then every report version is written in its checkout (with that checkout at the
// step's commit and over the version's uncommitted changes) and ingested at its step. Each version's
// commit row (QUAL-5) and the versions retention keeps (DATA-5) must be the truth's.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadConfig } from "../src/core/config.ts";
import { deployFor, ingestGit, readRefs } from "../src/collect/git.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { WORKTREES } from "../src/core/paths.ts";
import { openStore } from "../src/core/store.ts";
import { runGit } from "./sim/build/fastimport.ts";
import { buildCached, overlay, reportText, writeReport } from "./sim/build/scenario.ts";
import type { Report, Scenario } from "./sim/scenario-types.ts";
import { lateDirty } from "./sim/scenarios/late-dirty.ts";
import { lateIngest } from "./sim/scenarios/late-ingest.ts";
import { lateWorktree } from "./sim/scenarios/late-worktree.ts";
import { retention } from "./sim/scenarios/retention.ts";
import { reportTruth, retained } from "./sim/truth.ts";
import { tmp } from "./sdlc-helpers.ts";

/** Wit's id for a report version: its path and the first 12 hex of its text's sha1. */
const idOf = (r: Report) => `${r.path}@${createHash("sha1").update(reportText(r)).digest("hex").slice(0, 12)}`;

/** Each version's commit row as Wit stored it when it was read, in step ids (`+` for a hash of uncommitted changes), and the versions kept at the end. */
function replay(s: Scenario) {
  const built = buildCached(s);
  const dir = join(tmp("wit-sim-ingest-"), "repo");
  cpSync(built.dir, dir, { recursive: true });
  const stepOf = new Map(Object.entries(built.shas).map(([id, sha]) => [sha, id]));
  const step = (sha: string | null) => (sha === null ? null : sha.includes("+") ? `${stepOf.get(sha.split("+")[0]!)}+` : stepOf.get(sha)!);
  const reports = s.steps.flatMap((st) => (st.reports ?? []).map((r) => ({ st, r })));
  // Where each checkout is and which branch it holds; the build's newest report files are cleared first.
  const branchOf = new Map(s.steps.flatMap((st) => (st.worktree === undefined ? [] : [[st.worktree, st.branch ?? "main"] as const])));
  const where = (r: Report) => (r.worktree === undefined ? dir : join(dir, WORKTREES, r.worktree));
  for (const { r } of reports) rmSync(join(where(r), r.path), { force: true });
  const cfg = deployFor(loadConfig(dir), readRefs(dir), undefined);
  const db = openStore(":memory:");
  ingestGit(db, dir, cfg);
  const held = new Map<string, string>();
  const rows: Record<string, [string | null, string | null]> = {};
  for (const [i, st] of s.steps.entries()) {
    for (const r of st.reports ?? []) {
      // The checkout holds its branch's newest commit so far, clean unless this version was written over changes.
      const branch = r.worktree === undefined ? (s.head ?? "main") : branchOf.get(r.worktree)!;
      const head = s.steps.slice(0, i + 1).filter((x) => (x.branch ?? "main") === branch).at(-1)!;
      const co = where(r);
      const want = `${head.id}${r.dirty ? "+dirty" : ""}`;
      if (held.get(co) !== want || r.dirty) runGit(co, ["-c", "advice.detachedHead=false", "checkout", "-q", "-f", "--detach", built.shas[head.id]!]);
      if (r.dirty) overlay(co, r.dirty);
      held.set(co, want);
      writeReport(co, r);
      assert.equal(ingestReports(db, dir, cfg), 1, `${s.name}: ${r.id} is read at ${st.id}`);
      const row = db.prepare("select sha, mapped_sha from report_commits where report = ?").get(idOf(r)) as { sha: string | null; mapped_sha: string | null } | undefined;
      assert.ok(row, `${s.name}: ${r.id} has a commit row`);
      rows[r.id] = [step(row.sha), step(row.mapped_sha)];
    }
  }
  const byId = new Map(reports.map(({ r }) => [idOf(r), r.id]));
  const kept: Record<string, string[]> = {};
  for (const v of db.prepare("select path, hash from test_reports order by path, at").all() as { path: string; hash: string }[])
    (kept[v.path] ??= []).push(byId.get(`${v.path}@${v.hash.slice(0, 12)}`)!);
  return { rows, kept };
}

/** Wit's rows and kept versions against the truth's. */
function check(s: Scenario) {
  const { rows, kept } = replay(s);
  assert.deepEqual(rows, Object.fromEntries(Object.entries(reportTruth(s)).map(([id, t]) => [id, [t.sha, t.mapped]])), s.name);
  const sorted = (by: Record<string, string[]>) => Object.fromEntries(Object.entries(by).map(([p, ids]) => [p, [...ids].sort()]));
  assert.deepEqual(sorted(kept), sorted(Object.fromEntries(Object.entries(retained(s)).map(([p, k]) => [p, k.kept]))), s.name);
}

// @req QUAL-5 DEF-6
test("late-dirty read by Wit: a red run over uncommitted code is HEAD plus a hash and no commit's state", () => check(lateDirty));

// @req QUAL-5 DEF-6
test("late-worktree read by Wit: a red run in a worktree on a feature branch is that branch's code and no main commit's", () => check(lateWorktree));

// @req QUAL-5 DEF-6
test("late-ingest read by Wit: a report read three commits late maps by its time to the commit it ran on", () => check(lateIngest));

// @req DATA-5 QUAL-5 DEF-6
test("retention read by Wit: 75 test and 201 coverage versions keep the newest 60, each release's and each main commit's newest, up to 200", () => check(retention));
