// Code › Delivery's server side (2.16 slice 6): each deploy's own commits (FLOW-15), the figures recent
// deploys carry from them, time to restore's values, review per landing, CI's weekly sums (CI-9), CI on
// main's last green run (FLOW-14) and the wait each hook caused (FLOW-9).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "../src/core/config.ts";
import { dora } from "../src/analyze/dora.ts";
import { ciView, criticalPaths, weekly, type Job } from "../src/analyze/ci.ts";
import { quality } from "../src/analyze/quality.ts";
import { ingestGh } from "../src/collect/gh.ts";
import { ingestGit } from "../src/collect/git.ts";
import { getMeta, KEPT, openStore, setMeta, TABLES } from "../src/core/store.ts";
import { ciMain } from "../src/surfaces/briefing.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { DAY, HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);
const cfg = (over: Partial<typeof DEFAULTS> = {}) => ({ ...DEFAULTS, ...over });
const commitsOf = (db: ReturnType<typeof openStore>, id: string) => (db.prepare("select sha from deploy_commits where deploy_id = ? order by sha").all(id) as { sha: string }[]).map((r) => r.sha);

// @req FLOW-15
test("each deploy's own commits are kept: a landing's its commit, a release tag's those since the tag before it; never KEPT, and an old store fills them", () => {
  assert.ok(TABLES.includes("deploy_commits"));
  assert.ok(!KEPT.includes("deploy_commits"));
  const r = new Repo();
  const db = openStore(":memory:");
  const one = r.commit("one", { "a.txt": "1" }, T0);
  r.tag("v1.0.0", T0 + HOUR);
  const two = r.commit("two", { "a.txt": "2" }, T0 + DAY);
  const three = r.commit("three", { "b.txt": "3" }, T0 + 2 * DAY);
  r.tag("v1.1.0", T0 + 3 * DAY, true);
  ingestGit(db, r.root, cfg({ deploy: "tag:v*" }));
  assert.deepEqual(commitsOf(db, "tag:v1.0.0"), [one]);
  assert.deepEqual(commitsOf(db, "tag:v1.1.0"), [two, three].sort());
  // A landing per commit under "main", the tags' rows gone with their deploys.
  ingestGit(db, r.root, cfg({ deploy: "main" }));
  assert.deepEqual(commitsOf(db, `git:${three}`), [three]);
  assert.deepEqual(commitsOf(db, "tag:v1.1.0"), []);
  assert.equal((db.prepare("select count(*) as n from deploy_commits").get() as { n: number }).n, 3);
  // A store read before the table existed (nothing in it, no mark) fills it on its next read, with no new commit.
  db.exec("delete from deploy_commits; delete from meta where key = 'git:deployCommits'");
  ingestGit(db, r.root, cfg({ deploy: "main" }));
  assert.equal((db.prepare("select count(*) as n from deploy_commits").get() as { n: number }).n, 3);
  assert.equal(getMeta(db, "git:deployCommits"), "1");
});

function fakeGh(responses: Record<string, unknown>) {
  return (args: string[]) => {
    const key = Object.keys(responses).find((k) => args.join(" ").startsWith(k));
    const v = key ? responses[key] : undefined;
    return v === undefined ? null : JSON.stringify(v);
  };
}

// @req FLOW-15
test("a GitHub deploy's commits are the landed commits after the deploy before it, and its lead time their median", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into commits (sha, at, authored_at, landed, lead_from) values (?, ?, ?, 1, ?)");
  put.run("s1", T0 - 10 * HOUR, T0 - 11 * HOUR, null);
  put.run("s2", T0 - 6 * HOUR, T0 - 9 * HOUR, T0 - 8 * HOUR);
  put.run("s3", T0 - 4 * HOUR, T0 - 5 * HOUR, null);
  put.run("s4", T0 - 2 * HOUR, T0 - 3 * HOUR, null);
  db.prepare("insert into commits (sha, at, authored_at, landed) values ('side', ?, ?, 0)").run(T0 - 5 * HOUR, T0 - 5 * HOUR);
  const at1 = Date.parse("2026-10-01T03:00:00Z");
  const at2 = Date.parse("2026-10-01T11:00:00Z");
  const run = fakeGh({
    "run list": [],
    "api repos/{owner}/{repo}/deployments?": [{ id: 2, sha: "s4", created_at: "2026-10-01T11:00:00Z" }, { id: 1, sha: "s1", created_at: "2026-10-01T03:00:00Z" }, { id: 3, sha: "unknown", created_at: "2026-10-01T11:30:00Z" }, { id: 4, created_at: "2026-10-01T11:40:00Z" }, { id: 5, sha: "s4", created_at: "2026-10-01T12:00:00Z" }],
    "api repos/{owner}/{repo}/deployments/": [{ state: "success" }],
  });
  ingestGh(db, "/p", cfg({ gh: true, deploy: "gh-deployments" }), T0, run);
  assert.deepEqual(commitsOf(db, "gh:1"), ["s1"]);
  assert.deepEqual(commitsOf(db, "gh:2"), ["s2", "s3", "s4"]);
  assert.deepEqual(commitsOf(db, "gh:3"), [], "a commit git hasn't read: none");
  const lead = (id: string) => (db.prepare("select lead_ms from deploys where id = ?").get(id) as { lead_ms: number | null }).lead_ms;
  assert.equal(lead("gh:1"), at1 - (T0 - 11 * HOUR));
  // s2 from its first commit (lead_from), s3 and s4 from their authoring: the middle one.
  assert.equal(lead("gh:2"), at2 - (T0 - 5 * HOUR));
  assert.equal(lead("gh:3"), null);
  assert.deepEqual([commitsOf(db, "gh:4"), lead("gh:4")], [[], null], "a deploy with no commit named: none");
  // A redeploy of a commit already shipped ships nothing new: its own commit, its lead from that commit.
  assert.deepEqual([commitsOf(db, "gh:5"), lead("gh:5")], [["s4"], Date.parse("2026-10-01T12:00:00Z") - (T0 - 3 * HOUR)]);
  // A workflow as the deploy: the same, and a new read replaces the old rows.
  ingestGh(db, "/p", cfg({ gh: true, deploy: "gh-workflow:deploy" }), T0 + DAY, fakeGh({ "run list": [{ databaseId: 9, workflowName: "deploy", createdAt: "2026-10-01T11:00:00Z", updatedAt: "2026-10-01T11:00:00Z", status: "completed", conclusion: "success", headSha: "s3" }] }));
  assert.deepEqual(commitsOf(db, "gh:1"), []);
  assert.deepEqual(commitsOf(db, "gh:run:9"), ["s1", "s2", "s3"]);
});

// @req FLOW-15 FLOW-14
test("wit_dora's recent deploys carry their commits, files, worst file by CRAP and changed lines covered; restore its values; review per landing", () => {
  const db = openStore(":memory:");
  const now = T0 + 10 * DAY;
  const c = db.prepare("insert into commits (sha, at, authored_at, landed, lead_from, subject, is_merge) values (?, ?, ?, 1, ?, ?, ?)");
  c.run("a1", T0, T0 - HOUR, T0 - HOUR, "feat: one", 0);
  c.run("a2", T0 + DAY, T0 + DAY - HOUR, T0 + DAY - HOUR, "Merge pull request #2", 1);
  c.run("a3", T0 + 2 * DAY, T0 + 2 * DAY - HOUR, T0 + 2 * DAY - HOUR, "fix: hotfix for one", 0);
  const f = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, 0)");
  f.run("a1", "src/a.ts", 30);
  f.run("a1", "src/b.ts", 10);
  f.run("a1", "test/a.test.ts", 50);
  f.run("a1", "src/c.ts", 20);
  f.run("a1", "src/d.ts", 0);
  f.run("a2", "src/b.ts", 5);
  const d = db.prepare("insert into deploys (id, at, source, sha, status, lead_ms) values (?, ?, 'git', ?, 'success', ?)");
  d.run("tag:v1", T0 + HOUR, "a2", HOUR);
  d.run("tag:v2", T0 + 3 * DAY, "a3", 2 * HOUR);
  const dc = db.prepare("insert into deploy_commits (deploy_id, sha) values (?, ?)");
  dc.run("tag:v1", "a1");
  dc.run("tag:v1", "a2");
  dc.run("tag:v2", "a3");
  // Coverage today: a.ts 50%, b.ts 100%; a.ts's worst function has cyclomatic 6: 36 × 0.125 + 6 = 10.5.
  db.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', 'h0000000000000', ?, 'coverage')").run(now - HOUR);
  const cov = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('lcov.info@h00000000000', ?, ?, ?, 0)");
  cov.run("src/a.ts", 100, 50);
  cov.run("src/b.ts", 10, 10);
  // d.ts, only deleted from, is as risky as a.ts: the tie goes to the path, so a.ts stays the worst.
  cov.run("src/d.ts", 100, 50);
  const fn = db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, 1, 2, 2, 0, ?, 0, 0)");
  fn.run("src/a.ts", 0, "big", 6);
  fn.run("src/a.ts", 1, "small", 1);
  fn.run("src/b.ts", 0, "b", 3);
  fn.run("src/d.ts", 0, "dd", 6);
  const r = dora(db, "30d", now, cfg({ deploy: "tag:v*" }));
  const v1 = r.recent.find((x) => x.id === "tag:v1")!;
  assert.equal(v1.commits, 2);
  assert.equal(v1.files, 5);
  assert.deepEqual(v1.worst, { path: "src/a.ts", score: 10.5, fn: "big" });
  // Changed source lines: a.ts 30 at 50%, b.ts 15 at 100% (tests and c.ts, which no report measures, left out): 30 of 45.
  assert.equal(v1.covered, (30 * 0.5 + 15) / 45);
  const v2 = r.recent.find((x) => x.id === "tag:v2")!;
  assert.deepEqual([v2.commits, v2.files, v2.worst, v2.covered], [1, 0, null, null], "nothing measured: no worst file, no coverage");
  // The hotfix after v1 makes it a failure, restored by v2.
  assert.deepEqual(r.restore.values, [3 * DAY - HOUR]);
  assert.deepEqual([r.review.commits, r.review.viaPr, r.review.batches], [3, 1, 3]);
  assert.equal(r.review.reviewedLandings, 1);
  assert.equal(r.review.approvals, 0);
  // With no deploys, no figures are read.
  assert.deepEqual(dora(openStore(":memory:"), "30d", now, cfg()).recent, []);
});

const jb = (runId: string, startedAt: number, stage: string, ms: number): Job => ({ workflow: "CI", runId, attempt: 1, sha: "x", job: stage, stage, createdAt: startedAt, startedAt, completedAt: startedAt + ms, conclusion: "success" });

// @req CI-9
test("CI's weekly sums: the stages add up to the mean critical path × runs a week, and the last 7 days are read apart", () => {
  const now = T0 + 28 * DAY;
  const paths = criticalPaths([
    jb("1", T0 + DAY, "unit", 10 * 60_000), jb("2", T0 + 8 * DAY, "unit", 20 * 60_000), jb("3", T0 + 15 * DAY, "e2e", 30 * 60_000),
    jb("4", now - DAY, "e2e", 40 * 60_000), jb("5", now - 2 * DAY, "unit", 4 * 60_000),
  ]);
  const w = weekly(paths, T0, now);
  assert.equal(w.runsPerWeek, 5 / 4);
  assert.equal(w.meanPathMs, (104 * 60_000) / 5);
  assert.deepEqual(weekly([], T0, now), { runsPerWeek: 0, meanPathMs: null });
  const db = openStore(":memory:");
  const v = ciView(db, "30d", now);
  assert.deepEqual([v.meanPathMs, v.runsPerWeek, v.week], [null, 0, []]);
  // Through the store: two runs inside the last 7 days and two before it. The range's stages add up to the
  // mean path × runs a week; the last 7 days hold only their own two runs, a week long (at least one week).
  const run = db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event) values (?, 'CI', ?, 0, 'success', 'x', 'main', 'push')");
  const job = db.prepare("insert into ci_jobs (run_id, attempt, job_id, name, created_at, started_at, completed_at, conclusion) values (?, 1, ?, ?, ?, ?, ?, 'success')");
  for (const [id, at, name, min] of [["r1", now - 20 * DAY, "u", 10], ["r2", now - 10 * DAY, "e", 20], ["r3", now - 3 * DAY, "u", 6], ["r4", now - DAY, "e", 30]] as const) {
    run.run(id, at);
    job.run(id, `${id}j`, name, at, at, at + min * 60_000);
  }
  const s = ciView(db, "30d", now, { u: "unit", e: "e2e" });
  assert.equal(s.runs, 4);
  const sum = s.bottlenecks.reduce((a, b) => a + b.minutesPerWeek, 0);
  assert.ok(Math.abs(sum - (s.meanPathMs! / 60_000) * s.runsPerWeek) <= 0.1 * s.bottlenecks.length, `${sum} vs ${s.meanPathMs} × ${s.runsPerWeek}`);
  assert.deepEqual(s.week.map((b) => [b.stage, b.minutesPerWeek]), [["e2e", 30], ["unit", 6]], "the last 7 days: r3 and r4 only");
  assert.deepEqual(s.bottlenecks.map((b) => b.stage), ["e2e", "unit"]);
  assert.ok(s.bottlenecks.every((b) => b.minutesPerWeek !== s.week.find((w) => w.stage === b.stage)!.minutesPerWeek), "the 7 days are read apart from the range");
});

// @req FLOW-9
test("the wait on hooks is split by hook: each call's wait goes to its longest hook, so the parts add up to the whole", () => {
  const db = openStore(":memory:");
  const NOW = T0;
  const hook = db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome, tool_use_id) values (?, 'hook', ?, ?, 's', ?, ?, 'ok', ?)");
  hook.run("h1", "guard", "PreToolUse:Bash", NOW - 900, 2500, "t1");
  hook.run("h2", "lint", "PreToolUse:Bash", NOW - 900, 1000, "t1");
  hook.run("h3", "lint", "PreToolUse:Edit", NOW - 800, 3000, "t2");
  hook.run("h4", "hints", "UserPromptSubmit", NOW - 700, 500, null);
  hook.run("h5", "after", "PostToolUse:Edit", NOW - 600, 9000, "t2");
  const p = quality(db, tmp(), "7d", NOW).process;
  assert.deepEqual(p.hookWait.byHook, { guard: 2500, lint: 3000, hints: 500 });
  assert.equal(Object.values(p.hookWait.byHook).reduce((a, b) => a + b, 0), p.hookWaitMs);
});

// @req FLOW-14
test("CI on main names the last green commit and the first failing commit's subject; wit_dora carries it", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event) values (?, 'CI', ?, 60000, ?, ?, 'main', 'push')");
  db.prepare("insert into commits (sha, at, authored_at, subject) values ('bbb', 2, 2, 'feat: break it')").run();
  run.run("1", 1, "success", "aaa");
  run.run("2", 2, "failure", "bbb");
  run.run("3", 3, "failure", "ccc");
  const [c] = ciMain(db);
  assert.deepEqual([c!.green, c!.sha, c!.subject], ["aaa", "bbb", "feat: break it"]);
  db.exec("delete from ci_runs where id = '1'; delete from commits");
  assert.deepEqual([ciMain(db)[0]!.green, ciMain(db)[0]!.subject], [null, null], "no green run before it, a commit git hasn't read");
  const p = project(tmp());
  setMeta(p.db, "x", "y");
  const out = TOOLS.find((t) => t.name === "wit_dora")!.run(p, {}, T0) as { ciMain: unknown[] };
  assert.deepEqual(out.ciMain, []);
});
