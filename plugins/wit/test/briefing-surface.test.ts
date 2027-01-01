// wit_briefing's reads (OVER-1): the rate from rates.json (the project's winning, $100/h when none),
// testsNotWeakened over HEAD's diff once per sha, CI per workflow on the branch Wit records as main,
// local tests at a commit on main, spend over 30 days and the 30 before; and the tool itself, listed
// over MCP, with the instructions starting there.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStore, setMeta, MAIN_BRANCH_KEY } from "../src/core/store.ts";
import { slug, witHome } from "../src/core/paths.ts";
import { ciMain, headGuardrails, headWorkedOut, readRates, setRate, spendWindows, testsOnMain } from "../src/surfaces/briefing.ts";
import { answer, briefingFull, codebaseFigures, codebaseView, project, TOOLS } from "../src/surfaces/api.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { briefingWithoutAsks, RANGED_TOOLS, snapshot, snapshotKey, SNAPSHOT_TOOLS } from "../src/surfaces/export.ts";
import { WARM_INPUTS } from "../src/surfaces/warm.ts";
import { definition } from "../src/core/definitions.ts";
import { snapshotKey as pageKey } from "../web/src/lens.js";
import { handle } from "../src/surfaces/mcp.ts";
import { serveWeb } from "../src/surfaces/server.ts";
import { MAX_BYTES } from "../src/analyze/briefing.ts";
import { targetsWorkedOut } from "../src/analyze/targets.ts";
import { judgedWorkedOut } from "../src/surfaces/improvements.ts";
import { normalise } from "../src/core/config.ts";

const NOW = Date.UTC(2026, 11, 22, 22, 14);
const MIN = 60_000;
const DAY = 86_400_000;
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Ada Sim", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "Ada Sim", GIT_COMMITTER_EMAIL: "a@x" } }).trim();
const repo = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-brief-")));
  git(root, "init", "-q", "-b", "main");
  return root;
};
const commit = (root: string, file: string, text: string) => {
  writeFileSync(join(root, file), text);
  git(root, "add", file);
  git(root, "commit", "-q", "-m", `change ${file}`);
  return git(root, "rev-parse", "HEAD");
};

// @req OVER-1
test("the rate: rates.json's machine rate, this project's winning, nothing set or a broken file read as unset", () => {
  const file = join(witHome(), "rates.json");
  mkdirSync(witHome(), { recursive: true });
  rmSync(file, { force: true });
  assert.deepEqual(readRates("/p"), {});
  writeFileSync(file, JSON.stringify({ developerHourUsd: 80, projects: { [slug("/p")]: { developerHourUsd: 150 } } }));
  assert.deepEqual([readRates("/p"), readRates("/q")], [{ developerHourUsd: 80, projectUsd: 150 }, { developerHourUsd: 80, projectUsd: null }]);
  writeFileSync(file, JSON.stringify({ developerHourUsd: "lots", projects: { [slug("/p")]: { developerHourUsd: -3 } } }));
  assert.deepEqual(readRates("/p"), { developerHourUsd: null, projectUsd: null }, "only a positive number is a rate");
  writeFileSync(file, JSON.stringify({ projects: null }));
  assert.deepEqual(readRates("/p"), { developerHourUsd: null, projectUsd: null });
  writeFileSync(file, "{ not json");
  assert.deepEqual(readRates("/p"), {});
  for (const broken of ["null", "3", '"text"']) {
    writeFileSync(file, broken);
    assert.deepEqual(readRates("/p"), { developerHourUsd: null, projectUsd: null }, `${broken}: JSON, but not a rates file`);
  }
  rmSync(file);
});

// @req PRAC-10 OVER-1
test("wit_rate_set writes your rate machine-wide or for this project (which wins), keeps the rest of the file, clears with 0 and refuses a bad one", () => {
  const file = join(witHome(), "rates.json");
  rmSync(file, { force: true });
  assert.deepEqual(setRate("/p", { usd: 90 }), { developerHourUsd: 90, projectUsd: null });
  assert.deepEqual(setRate("/p", { usd: 150, scope: "project" }), { developerHourUsd: 90, projectUsd: 150 });
  assert.deepEqual(setRate("/q", { usd: 70, scope: "project" }), { developerHourUsd: 90, projectUsd: 70 });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { developerHourUsd: 90, projects: { [slug("/p")]: { developerHourUsd: 150 } , [slug("/q")]: { developerHourUsd: 70 } } }, "never in the repo: Wit's data home, keyed by project");
  assert.deepEqual(setRate("/p", { usd: 0, scope: "project" }), { developerHourUsd: 90, projectUsd: null }, "0 clears the project's own");
  assert.deepEqual(setRate("/p", { usd: "0" }), { developerHourUsd: null, projectUsd: null });
  assert.deepEqual(readRates("/q"), { developerHourUsd: null, projectUsd: 70 });
  for (const bad of [{ usd: -1 }, { usd: "lots" }, { usd: 1e9 }]) assert.throws(() => setRate("/p", bad), /dollars an hour/);
  assert.throws(() => setRate("/p", { usd: 5, scope: "team" }), /machine or project/);
  // A file that isn't a rates object is started afresh; a broken projects list too.
  for (const broken of ["[1]", "null", '{"projects": [3]}', "{ not json"]) {
    writeFileSync(file, broken);
    assert.deepEqual(setRate("/p", { usd: 40, scope: "project" }), { developerHourUsd: null, projectUsd: 40 }, broken);
  }
  rmSync(file);
  const tool = TOOLS.find((t) => t.name === "wit_rate_set")!;
  assert.ok(tool.write && tool.mcp === false, "written only by the page's POST or the CLI, never over MCP");
  const root = repo();
  assert.deepEqual(answer("wit_rate_set", { usd: 120, scope: "project" }, { root, now: NOW }), { rates: { developerHourUsd: null, projectUsd: 120 } });
  rmSync(file);
});

// @req OVER-1
test("HEAD's diff goes through testsNotWeakened once per sha: a skipped test at HEAD is a broken guardrail until a new commit", () => {
  const root = repo();
  commit(root, "a.test.ts", "test('x', () => { assert.ok(1); });\n");
  const skipped = commit(root, "a.test.ts", "test.skip('x', () => { assert.ok(1); });\n");
  const before = headWorkedOut();
  const r = headGuardrails(root);
  assert.equal(r.sha, skipped);
  assert.deepEqual(r.results.map((x) => [x.rule, x.ok]), [["tests.assertions-kept", false], ["tests.not-skipped", false]]);
  assert.deepEqual(headGuardrails(root), r, "the same sha, the same answer");
  assert.equal(headWorkedOut() - before, 1, "worked out once for the sha");
  commit(root, "b.ts", "export const b = 1;\n");
  assert.deepEqual(headGuardrails(root).results.map((x) => [x.rule, x.ok]), [["tests.not-weakened", true]]);
  assert.equal(headWorkedOut() - before, 2);
  const first = repo();
  commit(first, "a.test.ts", "test('x', () => {});\n");
  assert.deepEqual(headGuardrails(first).results.map((x) => x.ok), [true], "a first commit is diffed against nothing");
  const empty = repo();
  assert.deepEqual(headGuardrails(empty), { sha: null, results: [] }, "no commit, no diff");
  // A merge at HEAD: its diff against its first parent, so a test weakened on the branch is seen (a combined diff of a clean merge is empty).
  git(root, "checkout", "-q", "-b", "side");
  commit(root, "c.test.ts", "test.skip('y', () => { assert.ok(1); });\n");
  git(root, "checkout", "-q", "main");
  commit(root, "d.ts", "export const d = 1;\n");
  git(root, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(headGuardrails(root).results.map((x) => [x.rule, x.ok]), [["tests.not-skipped", false]], "a merge's weakened test is caught");
  rmSync(root, { recursive: true, force: true });
  rmSync(first, { recursive: true, force: true });
  rmSync(empty, { recursive: true, force: true });
});

// @req OVER-1
test("CI on main per workflow: push runs on the branch Wit records as main, the newest finished one failing, from the first failure after the last success, with its failed jobs, their stage, the commits behind it and the tests failing there", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event) values (?, ?, ?, 60000, ?, ?, ?, ?)");
  const job = db.prepare("insert into ci_jobs (run_id, attempt, job_id, name, created_at, started_at, completed_at, conclusion) values (?, 1, ?, ?, 0, 0, 1, ?)");
  const put = db.prepare("insert into commits (sha, at, authored_at, author, subject) values (?, ?, ?, 'Ada Sim', 's')");
  ["aaa", "bbb", "ccc", "ddd", "eee"].forEach((sha, k) => put.run(sha, NOW - (10 - k) * MIN, NOW - (10 - k) * MIN));
  run.run("1", "CI", NOW - 9 * MIN, "success", "aaa", "trunk", "push");
  run.run("2", "CI", NOW - 8 * MIN, "failure", "bbb", "trunk", "push");
  run.run("3", "CI", NOW - 7 * MIN, "failure", "ccc", "trunk", "push");
  run.run("4", "CI", NOW - 6 * MIN, "in_progress", "ddd", "trunk", "push");
  run.run("5", "CI", NOW - 5 * MIN, "success", "eee", "feature", "push");
  run.run("6", "CI", NOW - 5 * MIN, "success", "eee", "trunk", "pull_request");
  run.run("7", "Docs", NOW - 5 * MIN, "success", "eee", "trunk", null);
  run.run("8", "Nightly", NOW - 4 * MIN, "failure", "zzz", "trunk", "schedule");
  run.run("9", "Lint", NOW - 3 * MIN, "failure", "eee", "trunk", "push");
  job.run("3", "j1", "integration", "failure");
  job.run("3", "j2", "build", "success");
  job.run("3", "j3", "unit tests", "failure");
  const tc = db.prepare("insert into test_cases (report, id, name, status, at, sha) values ('r', ?, ?, ?, 0, ?)");
  tc.run("t1", "one", "failed", "bbb");
  tc.run("t2", "two", "failed", "bbb");
  tc.run("t3", "three", "passed", "bbb");
  // The same failing test in a rerun's report at the same commit is still one test.
  db.prepare("insert into test_cases (report, id, name, status, at, sha) values ('r2', 't1', 'one', 'failed', 0, 'bbb')").run();
  // No main branch recorded: main, master or trunk.
  assert.deepEqual(ciMain(db), [
    { workflow: "CI", failing: true, sha: "bbb", since: NOW - 8 * MIN, jobs: ["integration", "unit tests"], stage: "integration", behind: 3, tests: 2, green: "aaa", subject: "s" },
    { workflow: "Docs", failing: false, sha: null, since: null, jobs: [], stage: null, behind: 0, tests: null, green: null, subject: null },
    { workflow: "Lint", failing: true, sha: "eee", since: NOW - 3 * MIN, jobs: [], stage: null, behind: 0, tests: null, green: null, subject: "s" },
  ], "a run with no event counts as a push; a schedule doesn't; a run still going isn't the newest finished one");
  setMeta(db, MAIN_BRANCH_KEY, "feature");
  assert.deepEqual(ciMain(db).map((c) => [c.workflow, c.failing]), [["CI", false]], "the branch Wit records as main");
  setMeta(db, MAIN_BRANCH_KEY, "trunk");
  db.prepare("delete from ci_runs where id in ('1', '7')").run();
  db.prepare("delete from ci_jobs").run();
  db.prepare("delete from commits").run();
  assert.deepEqual(ciMain(db).map((c) => [c.workflow, c.sha, c.since, c.jobs, c.stage, c.behind, c.tests]), [["CI", "bbb", NOW - 8 * MIN, [], null, 0, 2], ["Lint", "eee", NOW - 3 * MIN, [], null, 0, null]], "no success before it: from its first run; no jobs read; a sha git hasn't read has nothing behind it");
});

// @req OVER-1
test("local tests on main: the newest report's failures, at its commit when that commit is on main; spend over the last 30 days and the 30 before", () => {
  const db = openStore(":memory:");
  assert.deepEqual(testsOnMain(db), { failed: 0, sha: null });
  db.prepare("insert into commits (sha, at, authored_at) values ('m1', 1, 1)").run();
  const rep = db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, 'tests')");
  const tc = db.prepare("insert into test_cases (report, id, name, status, at, sha) values (?, ?, 'n', ?, 0, ?)");
  rep.run("junit.xml", "h1aaaaaaaaaaaa", NOW - DAY);
  tc.run("junit.xml@h1aaaaaaaaaa", "a", "failed", "m1");
  rep.run("junit.xml", "h2aaaaaaaaaaaa", NOW - MIN);
  tc.run("junit.xml@h2aaaaaaaaaa", "a", "failed", null);
  tc.run("junit.xml@h2aaaaaaaaaa", "b", "failed", null);
  tc.run("junit.xml@h2aaaaaaaaaa", "c", "passed", null);
  assert.deepEqual(testsOnMain(db), { failed: 2, sha: null }, "the newest report, at no known commit");
  db.prepare("insert into report_commits (report, sha, mapped_sha) values ('junit.xml@h2aaaaaaaaaa', 'm1', 'm1')").run();
  assert.deepEqual(testsOnMain(db), { failed: 2, sha: "m1" }, "mapped to a commit on main");
  db.prepare("update report_commits set mapped_sha = 'branch-only'").run();
  assert.deepEqual(testsOnMain(db), { failed: 2, sha: null });

  assert.deepEqual(spendWindows(db, NOW), { usd: null, before: null }, "no usage, nothing priced");
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in) values ('s', ?, ?, ?, 1000000)");
  u.run("m1", NOW - DAY, "claude-sonnet-4-5");
  u.run("m2", NOW - 40 * DAY, "claude-sonnet-4-5");
  u.run("m3", NOW - 41 * DAY, "claude-sonnet-4-5");
  u.run("m4", NOW - 2 * DAY, "no-such-model");
  u.run("m5", NOW - 45 * DAY, "no-such-model");
  const w = spendWindows(db, NOW);
  assert.ok(w.usd! > 0 && Math.abs(w.before! - 2 * w.usd!) < 1e-9, JSON.stringify(w));
  db.prepare("delete from usage where model != 'no-such-model'").run();
  assert.deepEqual(spendWindows(db, NOW), { usd: null, before: null }, "only unpriced replies: no figure, never $0");
});

// @req OVER-1 UI-5
test("wit_briefing answers over the API and MCP in at most 8 KB, with the rate it used; MCP's instructions start with it and wit_overview's description points to it", () => {
  const root = repo();
  commit(root, "README.md", "hi\n");
  project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) });
  mkdirSync(witHome(), { recursive: true });
  writeFileSync(join(witHome(), "rates.json"), JSON.stringify({ projects: { [slug(root)]: { developerHourUsd: 120 } } }));
  const b = answer("wit_briefing", {}, { root, now: NOW }) as { v: number; range: string; rate: unknown; items: unknown[]; tabs: unknown[]; more: unknown };
  assert.deepEqual([b.v, b.range, b.rate, b.more], [1, "7d", { usdPerHour: 120, isDefault: false }, { count: 0 }]);
  assert.equal((answer("wit_briefing", { range: "30d" }, { root, now: NOW }) as { range: string }).range, "30d");
  assert.ok(Buffer.byteLength(JSON.stringify(b)) <= MAX_BYTES);
  rmSync(join(witHome(), "rates.json"));
  const tool = TOOLS.find((t) => t.name === "wit_briefing")!;
  assert.ok(!tool.write && tool.mcp !== false);
  const call = (name: string, args: Record<string, unknown>) => answer(name, args, { root, now: NOW });
  const listed = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call }) as { result: { tools: { name: string; description: string }[] } }).result.tools;
  assert.ok(listed.some((t) => t.name === "wit_briefing"));
  assert.match(listed.find((t) => t.name === "wit_overview")!.description, /wit_briefing/);
  assert.doesNotMatch(listed.find((t) => t.name === "wit_overview")!.description, /ranked/, "the briefing is the one ranking");
  const init = handle({ jsonrpc: "2.0", id: 2, method: "initialize", params: {} }, { call }) as { result: { instructions: string } };
  assert.match(init.result.instructions, /^Start with wit_briefing/);
  rmSync(root, { recursive: true, force: true });
});

// @req OVER-1
test("wit_briefing passes on what it reads: CI on main, the report guardrails at their report's commit (HEAD only when it is HEAD), local tests on main and spend", () => {
  const root = repo();
  const old = commit(root, "a.ts", "export const a = 1;\n");
  const head = commit(root, "b.ts", "export const b = 1;\n");
  const p = project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) });
  answer("wit_briefing", {}, { root, now: NOW });
  const db = p.db;
  db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event) values ('1', 'CI', ?, 60000, 'failure', ?, 'main', 'push')").run(NOW - MIN, head);
  const rep = db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, ?)");
  const cov = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values (?, 'a.ts', 100, ?, ?)");
  rep.run("lcov.info", "c1aaaaaaaaaaaa", NOW - 2 * DAY, "coverage");
  cov.run("lcov.info@c1aaaaaaaaaa", 90, NOW - 2 * DAY);
  rep.run("lcov.info", "c2aaaaaaaaaaaa", NOW - DAY, "coverage");
  cov.run("lcov.info@c2aaaaaaaaaa", 70, NOW - DAY);
  rep.run("junit.xml", "j1aaaaaaaaaaaa", NOW - 2 * DAY + MIN, "tests");
  db.prepare("insert into test_cases (report, id, name, status, at, sha) values ('junit.xml@j1aaaaaaaaaa', 't1', 'one', 'failed', 0, null)").run();
  const mapped = db.prepare("insert or replace into report_commits (report, sha, mapped_sha) values (?, ?, ?)");
  for (const r of ["lcov.info@c2aaaaaaaaaa", "junit.xml@j1aaaaaaaaaa"]) mapped.run(r, old, old);
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in) values ('s', ?, ?, 'claude-sonnet-4-5', ?)");
  u.run("m1", NOW - DAY, 2_000_000);
  u.run("m2", NOW - 40 * DAY, 1_000_000);
  const b = briefingFull(p, {}, NOW);
  const item = (x: typeof b, id: string) => x.items.find((i) => i.id === id);
  assert.deepEqual(["ci-main:CI", "guardrail:coverage.lines", "cost.estimated"].map((id) => !!item(b, id)), [true, true, true], b.items.map((x) => x.id).join(", "));
  const g = item(b, "guardrail:coverage.lines")!;
  assert.equal(g.title, "A guardrail is broken: coverage.lines");
  assert.match(g.why, new RegExp(`at ${old.slice(0, 7)}, the newest report's commit, not HEAD`));
  assert.ok(!item(b, "tests-main"), "CI on main already fails: the local tests add nothing");
  db.prepare("delete from ci_runs").run();
  assert.match(item(briefingFull(p, {}, NOW), "tests-main")!.why, new RegExp(`1 test fails locally at ${old.slice(0, 7)}`));
  for (const r of ["lcov.info@c2aaaaaaaaaa", "junit.xml@j1aaaaaaaaaa"]) mapped.run(r, head, head);
  const atHead = item(briefingFull(p, {}, NOW), "guardrail:coverage.lines")!;
  assert.deepEqual([atHead.title, atHead.why], ["A guardrail is broken at HEAD: coverage.lines", `1 problem at HEAD (${head.slice(0, 7)}).`]);
  db.prepare("delete from report_commits where report = 'lcov.info@c2aaaaaaaaaa'").run();
  assert.equal(item(briefingFull(p, {}, NOW), "guardrail:coverage.lines")!.why, "1 problem in the newest reports, at a commit not known.");
  rmSync(root, { recursive: true, force: true });
});

// @req OVER-1
test("wit_briefing reads the Code view's figures without drawing its Map: HEAD's tree is never listed, and its change risk, cycles and rule breaks are the Code view's", () => {
  const root = repo();
  for (const d of ["src/a", "src/b"]) mkdirSync(join(root, d), { recursive: true });
  commit(root, "src/a/x.ts", "import { y } from '../b/y';\nexport const x = () => y;\n");
  commit(root, "src/b/y.ts", "import { x } from '../a/x';\nexport const y = () => x;\n");
  const p = project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) });
  p.cfg = normalise({ architecture: { rules: [{ from: "src/a/**", mustNot: "src/b/**" }] } });
  const asked: string[] = [];
  p.git = (at, args, opts) => (asked.push(args[0]!), runGit(at, args, opts));
  briefingFull(p, {}, NOW);
  assert.ok(!asked.includes("ls-tree"), asked.join(", "));
  const view = codebaseView(p, { range: "7d" }, NOW);
  assert.ok(asked.includes("ls-tree"), "the Code view itself lists it");
  assert.equal(view.key.cycles, 1, "src/a and src/b import each other");
  assert.equal(view.key.ruleBreaks, 1, "src/a imports src/b, which wit.json's rule forbids");
  const figures = codebaseFigures(p, { range: "7d" }, NOW);
  assert.deepEqual([figures.key, figures.metrics, figures.map], [view.key, view.metrics, undefined], "the figures are the Code view's, with no Map");
  rmSync(root, { recursive: true, force: true });
});

// @req OVER-1 PERF-5
test("a cold wit_briefing judges the last 30 days' tasks once and works the targets report out once: the first code scan's write comes before every shared read", () => {
  const root = repo();
  mkdirSync(join(root, "src"), { recursive: true });
  commit(root, "src/x.ts", "export const x = () => 1;\n");
  const p = project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) });
  const [judged, targets] = [judgedWorkedOut(), targetsWorkedOut()];
  briefingFull(p, {}, NOW);
  assert.ok(p.codeScanAt === NOW, "the briefing ran the first code scan");
  assert.deepEqual([judgedWorkedOut() - judged, targetsWorkedOut() - targets], [1, 1], "improvements, Discover's improvements and the actions share one judging; health and Discover one targets report");
  rmSync(root, { recursive: true, force: true });
});

// @req OVER-1 DEF-8 UI-26 SNAP-3
test("the dashboard asks wit_briefing for every item in full (full=1, no 8 KB cut); its numbers are defined; it is warmed first, kept in a snapshot per range, and a snapshot leaves out what a waiting session asks", async () => {
  const root = repo();
  commit(root, "README.md", "hi\n");
  project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) });
  const full = answer("wit_briefing", { full: "1" }, { root, now: NOW }) as { more: { count: number }; items: unknown[] };
  assert.deepEqual(full, briefingFull(project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-brief-p-")) }), {}, NOW));
  assert.equal(full.more.count, 0);
  assert.deepEqual(answer("wit_briefing", { full: true }, { root, now: NOW }), full);
  assert.deepEqual(answer("wit_briefing", { full: "0" }, { root, now: NOW }), answer("wit_briefing", {}, { root, now: NOW }), "anything else is the compact answer");
  const tool = TOOLS.find((t) => t.name === "wit_briefing")!;
  assert.ok("full" in (tool.inputSchema as { properties: Record<string, unknown> }).properties);
  assert.deepEqual(tool.metrics, { "totals.critical": "briefing.critical", "flagged": "briefing.flagged", "totals.expectedUsdMonth": "briefing.valueUsdMonth" });
  for (const id of Object.values(tool.metrics!)) {
    const d = definition(id)!;
    assert.equal(d.view, "overview", id);
    assert.equal(d.group, "Briefing", id);
  }
  assert.match(definition("briefing.valueUsdMonth")!.formula, /4\.33/);
  assert.match(definition("briefing.valueUsdMonth")!.definition, /A 0\.9 · B 0\.7 · C 0\.4 · D 0\.2/);
  assert.match(definition("briefing.valueUsdMonth")!.definition, /\$100\/h/);
  assert.match(definition("briefing.valueUsdMonth")!.definition, /switches.*same prompts.*only the one worth most is counted/i);
  assert.match(definition("briefing.critical")!.definition, /a session waiting on you.*failing on main.*guardrail broken at HEAD.*missed target.*bad health stage/);
  assert.deepEqual(WARM_INPUTS[0], ["wit_briefing", { range: "7d", full: "1" }], "Overview's first read");
  assert.ok(SNAPSHOT_TOOLS.includes("wit_briefing") && RANGED_TOOLS.includes("wit_briefing"));
  assert.equal(snapshotKey("wit_briefing", { range: "30d", full: "1" }), "wit_briefing@30d");
  assert.equal(pageKey("wit_briefing", { range: "30d", full: "1" }), "wit_briefing@30d", "the page finds it under the same key");
  const b = { items: [{ id: "waiting:s", rule: "waiting", why: "asks to run rm -rf build", title: "A session waits on you: s" }, { id: "x", rule: "value", why: "kept" }] };
  assert.deepEqual(briefingWithoutAsks(b), { items: [{ id: "waiting:s", rule: "waiting", why: "a session asks you", title: "A session waits on you: s" }, { id: "x", rule: "value", why: "kept" }] });
  assert.deepEqual(briefingWithoutAsks({ error: "x" }), { error: "x" });
  const asked: [string, Record<string, unknown>][] = [];
  const ask = async (name: string, input: Record<string, unknown>) => {
    asked.push([name, input]);
    return name === "wit_briefing" ? { items: [{ id: "waiting:s", rule: "waiting", why: "asks to run rm", title: "t" }] } : {};
  };
  const snap = (await snapshot(ask)).answers;
  assert.deepEqual(asked.filter(([n]) => n === "wit_briefing").map(([, i]) => [i.range, i.full]), [["7d", "1"], ["30d", "1"], ["90d", "1"]]);
  assert.equal((snap["wit_briefing@30d"] as { items: { why: string }[] }).items[0]!.why, "a session asks you");
  assert.equal(((await snapshot(ask, { withPrompts: true })).answers["wit_briefing"] as { items: { why: string }[] }).items[0]!.why, "asks to run rm");
  rmSync(root, { recursive: true, force: true });
});

// @req BUD-18 PRAC-10
test("wit_rate_set is written only by a same-origin POST over HTTP: a GET is refused, a POST without Wit's header or from elsewhere too; a project rate wins over the machine's", async () => {
  const root = repo();
  const file = join(witHome(), "rates.json");
  rmSync(file, { force: true });
  const s = await serveWeb({ root, port: 0 });
  const base = `http://127.0.0.1:${(s.address() as { port: number }).port}/api/`;
  try {
    const url = `${base}wit_rate_set`;
    const hdr = { "content-type": "application/json", "x-wit": "1" };
    assert.equal((await fetch(`${url}?usd=90`)).status, 405);
    assert.equal((await fetch(url, { method: "POST", body: JSON.stringify({ usd: 90 }) })).status, 403);
    assert.equal((await fetch(url, { method: "POST", headers: { ...hdr, origin: "http://evil.example" }, body: JSON.stringify({ usd: 90 }) })).status, 403);
    assert.throws(() => readFileSync(file), "none of those wrote it");
    const post = async (data: object) => (await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ ...data, project: root }) })).json();
    assert.deepEqual(await post({ usd: 90 }), { rates: { developerHourUsd: 90, projectUsd: null } });
    assert.deepEqual(await post({ usd: 150, scope: "project" }), { rates: { developerHourUsd: 90, projectUsd: 150 } });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { developerHourUsd: 90, projects: { [slug(root)]: { developerHourUsd: 150 } } });
    const brief = await (await fetch(`${base}wit_briefing?project=${encodeURIComponent(root)}`)).json();
    assert.deepEqual(brief.rate, { usdPerHour: 150, isDefault: false }, "this project's rate wins");
    assert.equal((await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ usd: -5, project: root }) })).status, 409, "a rate Wit refuses");
  } finally {
    rmSync(file, { force: true });
    await new Promise((ok) => s.close(ok));
  }
});
