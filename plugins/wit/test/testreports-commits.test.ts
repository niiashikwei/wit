import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS } from "../src/core/config.ts";
import { ingestGit } from "../src/collect/git.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { reportCommit } from "../src/collect/reportCommits.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { allTests, flakyTests } from "../src/analyze/pyramid.ts";
import { openStore } from "../src/core/store.ts";
import { DAY, HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);
const cfg = () => ({ ...DEFAULTS, deploy: "main" });
const junit = (ok: boolean) => `<testsuite><testcase name="t">${ok ? "" : "<failure/>"}</testcase></testsuite>`;
function write(root: string, path: string, text: string, mtime: number) {
  const full = join(root, path);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, text);
  utimesSync(full, mtime / 1000, mtime / 1000);
}
const one = <T>(db: ReturnType<typeof openStore>, sql: string) => ({ ...db.prepare(sql).get() }) as T;

// @req QUAL-5
test("a report's commit: the code of the checkout it was written in when written after its HEAD, else the newest main commit before it; the state of a main commit only from a clean checkout on main; off main, or when git can't say, none", () => {
  const co = { tag: "h", head: "h", at: 100 };
  const mainAt = (at: number) => (at >= 50 ? "c1" : null);
  const on = (at: number, onMain = true) => ({ at, onMain });
  assert.deepEqual(reportCommit(on(100), co, mainAt), { sha: "h", mapped: "h" }, "written at HEAD, on main");
  assert.deepEqual(reportCommit(on(150), { ...co, tag: "h+abc" }, mainAt), { sha: "h+abc", mapped: null }, "uncommitted changes: never a commit's state");
  assert.deepEqual(reportCommit(on(99), co, mainAt), { sha: null, mapped: "c1" }, "late: written before HEAD was made, mapped by time");
  assert.deepEqual(reportCommit(on(40), co, mainAt), { sha: null, mapped: null }, "older than every commit");
  assert.deepEqual(reportCommit(on(150, false), co, mainAt), { sha: "h", mapped: null }, "a checkout on a feature branch: its own code, no main commit");
  assert.deepEqual(reportCommit(on(99, false), co, mainAt), { sha: null, mapped: null }, "late in a checkout off main: none");
  assert.deepEqual(reportCommit(on(150), null, mainAt), { sha: null, mapped: null }, "git can't say what the checkout holds");
});

// @req QUAL-5 DATA-5
test("a store an older Wit wrote keeps its reports, and a report ingested after the next commit maps to the commit it ran on", () => {
  const r = new Repo();
  const c1 = r.commit("one", { "src/a.ts": "1\n" }, T0);
  const file = join(tmp(), "wit.db");
  let db = openStore(file);
  // A 2.11.1 store: no tags or report_commits tables, git already read, 60 versions of one report.
  db.exec("drop table tags; drop table report_commits");
  db.prepare("insert into meta (key, value) values ('git:head', ?)").run(c1);
  for (let i = 0; i < 60; i++) {
    db.prepare("insert into test_reports (path, hash, at, kind, framework) values ('junit.xml', ?, ?, 'tests', 'junit')").run(`h${i}`, T0 + i);
    db.prepare("insert into test_cases (report, id, name, status, at, sha) values (?, 't', 't', 'passed', ?, ?)").run(`junit.xml@h${i}`, T0 + i, c1);
  }
  db.close();
  db = openStore(file);
  assert.equal(one<{ n: number }>(db, "select count(*) as n from test_cases").n, 60, "opened without a rebuild");
  assert.equal(one<{ n: number }>(db, "select count(*) as n from report_commits").n, 0, "the new table is made empty");
  // The run happened at T0 + 1 h on c1, but the report is read only after c2 landed.
  const c2 = r.commit("two", { "src/a.ts": "2\n" }, T0 + 2 * HOUR);
  write(r.root, "junit.xml", junit(false), T0 + HOUR);
  ingestGit(db, r.root, cfg());
  assert.equal(ingestReports(db, r.root, cfg()), 1);
  const row = one<{ sha: string | null; mapped_sha: string | null }>(db, "select c.sha, rc.mapped_sha from test_cases c join report_commits rc on rc.report = c.report where c.status = 'failed'");
  assert.deepEqual(row, { sha: null, mapped_sha: c1 });
  // Written after c2: the checkout's own commit.
  write(r.root, "junit.xml", junit(true), T0 + 3 * HOUR);
  ingestReports(db, r.root, cfg());
  assert.deepEqual(one(db, "select c.sha, rc.mapped_sha from test_cases c join report_commits rc on rc.report = c.report where c.status = 'passed' and c.sha is not null"), { sha: c2, mapped_sha: c2 });
  assert.equal(one<{ n: number }>(db, "select count(*) as n from test_cases").n, 60, "the oldest two versions were dropped for the two new ones");
  assert.equal(one<{ n: number }>(db, "select count(*) as n from report_commits where report not in (select report from test_cases)").n, 0, "with their commit rows");
});

// @req QUAL-5
test("coverage reports and worktree reports get a commit row too; a worktree on a feature branch maps to no main commit", () => {
  const r = new Repo();
  const c1 = r.commit("one", { "src/a.ts": "1\n" }, T0);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  write(r.root, "coverage/lcov.info", "SF:src/a.ts\nLF:2\nLH:1\nend_of_record\n", T0 + HOUR);
  const feat = join(r.root, ".claude", "worktrees", "feat");
  r.git("worktree", "add", "-q", "-b", "feat", feat);
  r.env = { GIT_AUTHOR_DATE: `@${(T0 + HOUR) / 1000} +0000`, GIT_COMMITTER_DATE: `@${(T0 + HOUR) / 1000} +0000` };
  r.git("-C", feat, "commit", "-q", "--allow-empty", "-m", "feature work");
  const f1 = r.git("-C", feat, "rev-parse", "HEAD").trim();
  r.env = {};
  write(feat, "junit.xml", junit(true), T0 + DAY);
  const onMain = join(r.root, ".claude", "worktrees", "fix");
  r.git("worktree", "add", "-q", "--detach", onMain, c1);
  write(onMain, "reports/junit.xml", junit(true), T0 + DAY);
  assert.equal(ingestReports(db, r.root, { ...cfg(), testReports: ["reports/junit.xml"] }), 3);
  const rows = (db.prepare("select report, sha, mapped_sha from report_commits order by report").all() as any[]).map((x) => [x.report.split("@")[0], x.sha, x.mapped_sha]);
  assert.deepEqual(rows, [
    ["coverage/lcov.info", c1, c1],
    ["junit.xml", f1, null],
    ["reports/junit.xml", c1, c1],
  ]);
});

// @req QUAL-5
test("the project's own checkout on a feature branch follows the worktrees' rule: its own code fresh, no main commit fresh or late", () => {
  const r = new Repo();
  const c1 = r.commit("one", { "src/a.ts": "1\n" }, T0);
  r.git("checkout", "-q", "-b", "feat");
  const f1 = r.commit("feature work", { "src/a.ts": "f\n" }, T0 + 2 * HOUR);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  write(r.root, "junit.xml", junit(true), T0 + 3 * HOUR);
  write(r.root, "coverage/lcov.info", "SF:src/a.ts\nLF:2\nLH:1\nend_of_record\n", T0 + HOUR);
  assert.equal(ingestReports(db, r.root, cfg()), 2);
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report like 'junit%'"), { sha: f1, mapped_sha: null }, "fresh: the branch's code, no main commit's state");
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report like 'coverage%'"), { sha: null, mapped_sha: null }, "late: written during c1's time, but on the branch");
  // Back on main, the same rule makes it main's again.
  r.git("checkout", "-q", "main");
  write(r.root, "junit.xml", junit(false), T0 + 4 * HOUR);
  ingestReports(db, r.root, cfg());
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report in (select report from test_cases where status = 'failed')"), { sha: c1, mapped_sha: c1 });
});

// @req QUAL-5
test("late results at two different commits are not flaky; at the same commit they are", () => {
  const r = (status: string, sha: string | null) => ({ key: "t", sha, status });
  assert.deepEqual([...flakyTests([r("failed", "c1"), r("passed", "c2")])], []);
  assert.deepEqual([...flakyTests([r("failed", "c1"), r("passed", "c1")])], ["t"]);
  const repo = new Repo();
  repo.commit("one", { "src/a.ts": "1\n" }, T0);
  repo.commit("two", { "src/a.ts": "2\n" }, T0 + 2 * HOUR);
  repo.commit("three", { "src/a.ts": "3\n" }, T0 + 4 * HOUR);
  const db = openStore(":memory:");
  ingestGit(db, repo.root, cfg());
  write(repo.root, "junit.xml", junit(false), T0 + HOUR);
  ingestReports(db, repo.root, cfg());
  write(repo.root, "junit.xml", junit(true), T0 + 3 * HOUR);
  ingestReports(db, repo.root, cfg());
  assert.equal(allTests(db, repo.root, cfg(), []).find((t) => t.name === "t")!.flaky, false, "each late report at its own commit");
  write(repo.root, "junit.xml", junit(false).replace("<testsuite>", '<testsuite name="again">'), T0 + 3 * HOUR + 60_000);
  ingestReports(db, repo.root, cfg());
  assert.equal(allTests(db, repo.root, cfg(), []).find((t) => t.name === "t")!.flaky, true, "a fail and a pass both mapped to the second commit");
});

// @req QUAL-5 DATA-3
test("a git read that fails while tagging a report never reads as a clean tree: the report maps to no commit", () => {
  const r = new Repo();
  const c1 = r.commit("one", { "src/a.ts": "1\n" }, T0);
  r.write("src/a.ts", "uncommitted\n");
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  const failing = (what: string) => (root: string, args: string[]) => (args[0] === what ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  write(r.root, "junit.xml", junit(true), T0 + HOUR);
  ingestReports(db, r.root, cfg(), failing("diff"));
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits"), { sha: null, mapped_sha: null });
  const wt = join(r.root, ".claude", "worktrees", "wt");
  r.git("worktree", "add", "-q", "--detach", wt, c1);
  write(wt, "coverage/lcov.info", "SF:src/a.ts\nLF:2\nLH:1\nend_of_record\n", T0 + HOUR);
  ingestReports(db, r.root, cfg(), failing("log"));
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report like 'coverage/%'"), { sha: null, mapped_sha: null }, "a worktree whose HEAD can't be read is not taken to be on main");
});

// @req QUAL-5
test("a dirty worktree's failure and a clean pass on the same commit are not flaky", () => {
  const r = new Repo();
  r.commit("one", { "src/a.ts": "1\n" }, T0);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  const wt = join(r.root, ".claude", "worktrees", "wt");
  r.git("worktree", "add", "-q", "--detach", wt, "HEAD");
  writeFileSync(join(wt, "src", "a.ts"), "broken\n");
  write(wt, "reports/junit.xml", junit(false), T0 + HOUR);
  write(r.root, "junit.xml", junit(true), T0 + 2 * HOUR);
  ingestReports(db, r.root, { ...cfg(), testReports: ["reports/junit.xml"] });
  assert.equal(allTests(db, r.root, cfg(), []).find((t) => t.name === "t")!.flaky, false);
});

// @req QUAL-5
test("a late report maps to main's own line, never to a side-branch commit made before it", () => {
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  r.git("checkout", "-q", "-b", "feat");
  r.commit("side", { "b.txt": "1" }, T0 + 2 * HOUR);
  r.git("checkout", "-q", "main");
  const c2 = r.commit("two", { "a.txt": "2" }, T0 + HOUR);
  r.merge("feat", "Merge feat", T0 + 3 * HOUR);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  write(r.root, "junit.xml", junit(true), T0 + 2 * HOUR + 30 * 60_000);
  write(r.root, "coverage/lcov.info", "SF:a.txt\nLF:1\nLH:1\nend_of_record\n", T0 - HOUR);
  ingestReports(db, r.root, cfg());
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report like 'junit%'"), { sha: null, mapped_sha: c2 });
  assert.deepEqual(one(db, "select sha, mapped_sha from report_commits where report like 'coverage%'"), { sha: null, mapped_sha: null }, "older than every commit");
});
