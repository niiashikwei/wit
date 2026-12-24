// The task linker: which landed commit each task's edits went into (PRAC-7), kept in task_commits.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { buildTasks, taskAt, taskOf } from "../src/analyze/tasks.ts";
import { ingestGit } from "../src/collect/git.ts";
import { runGit, type GitRun } from "../src/collect/gitrun.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { project, refresh, refreshSdlc } from "../src/surfaces/api.ts";
import { Repo, tmp } from "./sdlc-helpers.ts";
import { linkCommit, linkTasks, relPath } from "../src/collect/tasklink.ts";
import { getMeta, openStore, OVERLAY_SEQ, raiseOverlay } from "../src/core/store.ts";
import { isSource } from "../src/core/code.ts";

const ROOT = "/repo";
const S = 1000;
let n = 0;

const prompt = (db: DatabaseSync, session: string, at: number) => db.prepare("insert into prompts (session, at, text) values (?, ?, 'do it')").run(session, at);
const run = (db: DatabaseSync, session: string, at: number, name: string, trigger: string) =>
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values (?, 'tool', ?, ?, ?, 'ok', ?)").run(`r${++n}`, name, session, at, trigger);
const edit = (db: DatabaseSync, session: string, at: number, file: string) => run(db, session, at, "Edit", file);
const commit = (db: DatabaseSync, sha: string, at: number, files: string[], landed = 1) => {
  db.prepare("insert into commits (sha, at, authored_at, landed) values (?, ?, ?, ?)").run(sha, at, at, landed);
  for (const f of files) db.prepare("insert into commit_files (sha, path) values (?, ?)").run(sha, f);
};
const links = (db: DatabaseSync) =>
  (db.prepare("select task, sha, confidence, rule from task_commits order by sha, task").all() as { task: string; sha: string; confidence: number; rule: string }[]).map((r) => [r.sha, r.task, r.confidence, r.rule]);
const seq = (db: DatabaseSync) => getMeta(db, OVERLAY_SEQ);
/** No tags and no deploys: a landed commit is a deploy under "main", which raises overlay:seq too, so these count the links alone. */
const QUIET = { ...DEFAULTS, deploy: "tag:none-*" };
const changes = (db: DatabaseSync) => (db.prepare("select total_changes() as n").get() as { n: number }).n;

// @req PRAC-7
test("a landed commit links to each task that edited its code after the previous landed commit touching that file, with confidence overlap ÷ its code files", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 50 * S);
  edit(db, "s1", 60 * S, "/repo/src/a.ts"); // before P: P's
  commit(db, "P", 100 * S, ["src/a.ts"]);
  prompt(db, "s4", 90 * S);
  edit(db, "s4", 100 * S + 400, "/repo/src/a.ts"); // in P's second: before P, so P's
  prompt(db, "s1", 150 * S);
  edit(db, "s1", 160 * S, "/repo/src/a.ts");
  edit(db, "s1", 170 * S, "/repo/src/b.ts");
  edit(db, "s1", 175 * S, "/repo/README.md");
  prompt(db, "s2", 120 * S);
  edit(db, "s2", 180 * S, "/repo/.claude/worktrees/w/src/c.ts"); // a worktree's file is the repo's
  run(db, "s2/agent-x", 185 * S, "Bash", "sed -i 's/x/y/' /repo/src/a.ts"); // an agent's edit is its session's task's
  edit(db, "s2", 186 * S, "/elsewhere/src/b.ts"); // another folder's file is not this repo's
  edit(db, "s5", 187 * S, "/repo/src/b.ts"); // before its session's first prompt: no task
  prompt(db, "s5", 188 * S);
  prompt(db, "s3", 190 * S);
  edit(db, "s3", 200 * S + 500, "/repo/src/d.ts"); // in C's second: counts as before C
  commit(db, "C", 200 * S, ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "README.md"]);
  commit(db, "D", 210 * S, ["docs/x.md", "README.md"]); // no code: nothing to link
  commit(db, "M", 215 * S, []); // a merge: git lists no files for it
  edit(db, "s3", 205 * S, "/repo/src/e.ts");
  commit(db, "E", 220 * S, ["src/e.ts"], 0); // not landed (a side commit): never linked
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [
    ["C", "s1:150000", 0.5, "edits"],
    ["C", "s2:120000", 0.5, "edits"],
    ["C", "s3:190000", 0.25, "edits"],
    ["P", "s1:50000", 1, "edits"],
    ["P", "s4:90000", 1, "edits"],
  ]);
  assert.equal(seq(db), "1", "the writer raised overlay:seq");
});

// @req PRAC-7
test("the rule alone: per file the window is (previous landed commit, this one], at git's one-second resolution", () => {
  const editsOf = (p: string) => (p === "src/a.ts" ? [{ at: 10 * S, task: "t1" }, { at: 20 * S + 999, task: "t2" }, { at: 21 * S, task: "t3" }] : [{ at: 5 * S, task: "t1" }]);
  const prev = (p: string) => (p === "src/a.ts" ? 10 * S : -Infinity);
  assert.deepEqual(linkCommit({ sha: "C", at: 20 * S, files: ["src/a.ts", "src/b.ts", "x.md"] }, prev, editsOf), [
    { task: "t1", sha: "C", confidence: 0.5 },
    { task: "t2", sha: "C", confidence: 0.5 },
  ]);
  assert.deepEqual(linkCommit({ sha: "C", at: 20 * S, files: ["x.md"] }, prev, editsOf), []);
  assert.equal(relPath(ROOT, "src/a.ts"), "src/a.ts");
  assert.equal(relPath(ROOT, "./src/a.ts"), "src/a.ts");
  assert.equal(relPath(ROOT, "/repo/.claude/worktrees/w/src/a.ts"), "src/a.ts");
  assert.equal(relPath(ROOT, "/repository/src/a.ts"), null);
});

// @req PRAC-7
test("tests are not source: a commit's test files are not in its confidence's denominator, and a task that edited only tests links to nothing", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  edit(db, "s1", 21 * S, "/repo/src/a.test.ts");
  prompt(db, "s2", 15 * S);
  edit(db, "s2", 22 * S, "/repo/test/b.test.ts"); // only C's tests: not linked to C
  commit(db, "C", 30 * S, ["src/a.ts", "src/a.test.ts", "test/b.test.ts"]);
  edit(db, "s2", 35 * S, "/repo/test/c.test.ts");
  commit(db, "T", 40 * S, ["test/c.test.ts"]); // tests alone: no source, so no links
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:10000", 1, "edits"]]);
  const editsOf = () => [{ at: 5 * S, task: "t1" }];
  assert.deepEqual(linkCommit({ sha: "T", at: 10 * S, files: ["src/a.test.ts"] }, () => -Infinity, editsOf), [], "the rule alone counts source only");
});

// @req PRAC-7
test("git-only tasks own no edits: a task that only committed, or whose files buildTasks takes from git's view, links to nothing", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  prompt(db, "s1", 30 * S);
  run(db, "s1", 31 * S, "Bash", "git add -A && git commit -m 'a'");
  prompt(db, "s2", 40 * S);
  run(db, "s2", 41 * S, "Bash", "npm run generate");
  commit(db, "C", 41 * S, ["src/a.ts", "src/gen.ts"]); // landed while the generator ran
  const gen = buildTasks(db, { range: "all" }, 100 * S).find((t) => t.id === "s2:40000")!;
  assert.deepEqual(gen.files.sort(), ["src/a.ts", "src/gen.ts"], "buildTasks gives the generator task the commit's files");
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:10000", 0.5, "edits"]]);
});

// @req PRAC-7
test("the linker runs from a meta watermark per side: nothing new writes nothing, a new commit is linked, and a later edit links nothing until its commit lands", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  commit(db, "C1", 30 * S, ["src/a.ts"]);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C1", "s1:10000", 1, "edits"]]);
  const before = changes(db);
  linkTasks(db, ROOT);
  assert.equal(changes(db), before, "nothing new: not a row or a meta key written");
  // An edit after the last commit: a transcript line that changes no link leaves overlay:seq alone.
  edit(db, "s1", 40 * S, "/repo/src/a.ts");
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values ('h1', 'hook', 'h', 's1', 1, 'ok')").run();
  linkTasks(db, ROOT);
  assert.equal(seq(db), "1");
  const max = (t: string) => (db.prepare(`select max(rowid) as m from ${t}`).get() as { m: number }).m;
  assert.equal(getMeta(db, "tasklink:transcripts"), `${max("runs")}:${max("prompts")}`, "the transcript side's watermark moved past the hook run too");
  // Its commit lands: linked, and overlay:seq raised once more.
  commit(db, "C2", 50 * S, ["src/a.ts"]);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C1", "s1:10000", 1, "edits"], ["C2", "s1:10000", 1, "edits"]]);
  assert.equal(seq(db), "2");
});

// @req PRAC-7
test("late transcripts still link: an edit or a prompt read after its commit was linked relinks that commit", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  commit(db, "C", 60 * S, ["src/a.ts", "src/b.ts"]);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:10000", 0.5, "edits"]]);
  // Another session's transcript is read late: its edit went into C.
  prompt(db, "s2", 30 * S);
  edit(db, "s2", 40 * S, "/repo/src/b.ts");
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:10000", 0.5, "edits"], ["C", "s2:30000", 0.5, "edits"]]);
  assert.equal(seq(db), "2");
  // A prompt read late splits s1's task: the edit after it is the new task's.
  prompt(db, "s1", 15 * S);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:15000", 0.5, "edits"], ["C", "s2:30000", 0.5, "edits"]]);
  assert.equal(seq(db), "3");
  // A late line that changes no link (a docs edit) relinks C to the same rows: overlay:seq stays.
  edit(db, "s2", 41 * S, "/repo/README.md");
  linkTasks(db, ROOT);
  assert.equal(seq(db), "3");
});

// @req PRAC-7
test("the one-time backfill links every commit made before the upgrade, under its meta key, and never runs again", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  commit(db, "C1", 30 * S, ["src/a.ts"]);
  prompt(db, "s1", 40 * S);
  edit(db, "s1", 50 * S, "/repo/src/a.ts");
  commit(db, "C2", 60 * S, ["src/a.ts"]);
  // Watermarks some other code left: the backfill reads everything regardless.
  db.prepare("insert into meta (key, value) values ('tasklink:git', '99'), ('tasklink:transcripts', '99:99')").run();
  assert.equal(getMeta(db, "tasklink:backfill"), null);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C1", "s1:10000", 1, "edits"], ["C2", "s1:40000", 1, "edits"]]);
  assert.equal(getMeta(db, "tasklink:backfill"), "1");
  db.exec("delete from task_commits");
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [], "done once: with nothing new it doesn't run again");
});

// @req PRAC-7
test("overlay:seq counts up from nothing", () => {
  const db = openStore(":memory:");
  assert.equal(seq(db), null);
  raiseOverlay(db);
  raiseOverlay(db);
  assert.equal(seq(db), "2");
});

// @req PRAC-7
test("a link that can't be written rolls the linker back: no watermark moves, so the next run tries again", () => {
  const db = openStore(":memory:");
  prompt(db, "s1", 10 * S);
  edit(db, "s1", 20 * S, "/repo/src/a.ts");
  commit(db, "C", 30 * S, ["src/a.ts"]);
  db.exec("drop table task_commits");
  assert.throws(() => linkTasks(db, ROOT), /task_commits/);
  assert.deepEqual([getMeta(db, "tasklink:backfill"), getMeta(db, "tasklink:git"), seq(db)], [null, null, null]);
  db.exec("create table task_commits (task text not null, sha text not null, confidence real not null, rule text not null, primary key (task, sha))");
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:10000", 1, "edits"]]);
});

const T0 = Date.UTC(2026, 9, 1, 12);
const H = 3_600_000;

// @req PRAC-7
test("ingest's orphan prune: a rewrite deletes the links of commits it orphaned, raising overlay:seq, and the linker then links the new line", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  prompt(db, "s1", T0 - H);
  edit(db, "s1", T0 - 1000, `${r.root}/src/a.ts`);
  const a = r.commit("a", { "src/a.ts": "a\n" }, T0);
  edit(db, "s1", T0 + 1000, `${r.root}/src/b.ts`);
  const b = r.commit("b", { "src/b.ts": "b\n" }, T0 + H);
  ingestGit(db, r.root, QUIET);
  linkTasks(db, r.root);
  assert.deepEqual(links(db).map((l) => l[0]), [a, b].sort());
  assert.equal(seq(db), "1");
  // An incremental read orphans nothing: the links and overlay:seq stay.
  edit(db, "s1", T0 + H + 1000, `${r.root}/src/c.ts`);
  r.commit("c", { "src/c.ts": "c\n" }, T0 + 2 * H);
  ingestGit(db, r.root, QUIET);
  assert.equal(links(db).length, 2);
  assert.equal(seq(db), "1");
  // A rewrite back to a: b's and c's links go with them, in ingest's own transaction.
  r.git("reset", "-q", "--hard", a);
  edit(db, "s1", T0 + 3 * H, `${r.root}/src/d.ts`);
  const d = r.commit("d", { "src/d.ts": "d\n" }, T0 + 4 * H);
  ingestGit(db, r.root, QUIET);
  assert.deepEqual(links(db).map((l) => l[0]), [a]);
  assert.equal(seq(db), "2");
  assert.equal(getMeta(db, "tasklink:git"), null, "the git side is read again from the start");
  linkTasks(db, r.root);
  assert.deepEqual(links(db).map((l) => l[0]), [a, d].sort());
  assert.equal(seq(db), "3");
});

// @req PRAC-7
test("the orphan prune keys on landed: a rewrite that keeps a linked commit only as a merged side commit deletes its link", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  prompt(db, "s1", T0 - H);
  edit(db, "s1", T0 - 1000, `${r.root}/src/a.ts`);
  const a = r.commit("a", { "src/a.ts": "a\n" }, T0);
  edit(db, "s1", T0 + 1000, `${r.root}/src/b.ts`);
  const b = r.commit("b", { "src/b.ts": "b\n" }, T0 + H);
  edit(db, "s1", T0 + H + 1000, `${r.root}/src/c.ts`);
  const c = r.commit("c", { "src/c.ts": "c\n" }, T0 + 2 * H);
  ingestGit(db, r.root, QUIET);
  linkTasks(db, r.root);
  assert.deepEqual(links(db).map((l) => l[0]), [a, b, c].sort());
  // Main goes back to a and merges b: c is gone, and b is read again, but as a side commit.
  r.git("reset", "-q", "--hard", a);
  const m = r.merge(b, "merge b", T0 + 3 * H);
  ingestGit(db, r.root, QUIET);
  assert.equal((db.prepare("select landed from commits where sha = ?").get(b) as { landed: number }).landed, 0, "b is stored, not landed");
  assert.deepEqual(links(db).map((l) => l[0]), [a], "b's link goes with c's");
  assert.equal(seq(db), "2");
  linkTasks(db, r.root);
  assert.deepEqual(links(db).map((l) => l[0]), [a, m].sort(), "and the linker links the merge that landed b's work, never the side commit");
});

// @req PRAC-7
test("a git read that fails leaves task_commits and overlay:seq as they were, even on a rewrite that would prune", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  prompt(db, "s1", T0 - H);
  edit(db, "s1", T0 - 1000, `${r.root}/src/a.ts`);
  const a = r.commit("a", { "src/a.ts": "a\n" }, T0);
  edit(db, "s1", T0 + 1000, `${r.root}/src/b.ts`);
  const b = r.commit("b", { "src/b.ts": "b\n" }, T0 + H);
  ingestGit(db, r.root, QUIET);
  linkTasks(db, r.root);
  const state = () => ({ links: links(db), seq: seq(db), git: getMeta(db, "tasklink:git"), head: getMeta(db, "git:head") });
  const was = state();
  assert.deepEqual(was.links.map((l) => l[0]), [a, b].sort());
  // A rewrite back to a: a merge-base that exits 128 is not "no longer an ancestor", and a log that fails reads nothing.
  r.git("reset", "-q", "--hard", a);
  r.commit("d", { "src/d.ts": "d\n" }, T0 + 2 * H);
  const failing = (what: string): GitRun => (root, args, opts) => (args[0] === what ? { ok: false, code: 128, stdout: "" } : runGit(root, args, opts));
  assert.equal(ingestGit(db, r.root, QUIET, { run: failing("merge-base") }), 0);
  assert.deepEqual(state(), was);
  assert.equal(ingestGit(db, r.root, QUIET, { run: failing("log") }), 0);
  assert.deepEqual(state(), was);
  // The next good read prunes.
  ingestGit(db, r.root, QUIET);
  assert.deepEqual(links(db).map((l) => l[0]), [a]);
  assert.equal(seq(db), "2");
});

// @req PRAC-7
test("the linker runs after the git ingest (refreshSdlc) and after the transcript ingest (refresh)", () => {
  const r = new Repo();
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  prompt(p.db, "s1", T0 - H);
  edit(p.db, "s1", T0 - 1000, `${p.root}/src/a.ts`);
  const a = r.commit("a", { "src/a.ts": "a\n", "src/b.ts": "b\n" }, T0);
  refreshSdlc(p, Date.now(), 0);
  assert.deepEqual(links(p.db), [[a, "s1:" + (T0 - H), 0.5, "edits"]]);
  // A transcript read late: the next transcript read links it.
  prompt(p.db, "s2", T0 - H);
  edit(p.db, "s2", T0 - 2000, `${p.root}/src/b.ts`);
  refresh(p, 0);
  assert.deepEqual(links(p.db).map((l) => l[1]), ["s1:" + (T0 - H), "s2:" + (T0 - H)]);
});

// @req PRAC-7
test("source is one rule in core/code.ts, code that isn't a test, which the linker and design.ts both read", () => {
  assert.deepEqual(["src/a.ts", "lib/b.py", "src/a.test.ts", "test/c.ts", "README.md", "test/fixtures/users.json", "src/Foo.java", "src/FooTest.java"].filter(isSource), ["src/a.ts", "lib/b.py", "src/Foo.java"]);
  const db = openStore(":memory:");
  prompt(db, "s1", 50 * S);
  edit(db, "s1", 60 * S, "/repo/src/FooTest.java");
  edit(db, "s1", 61 * S, "/repo/src/Foo.java");
  commit(db, "C", 100 * S, ["src/Foo.java", "src/FooTest.java"]);
  linkTasks(db, ROOT);
  assert.deepEqual(links(db), [["C", "s1:50000", 1, "edits"]]);
});

// @req PRAC-7
test("work landed by a merge links to the merge, whose files are its side commits' own, and a store read before merges had files is read again once", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  prompt(db, "s1", T0 - H);
  r.commit("a", { "src/a.ts": "a\n" }, T0);
  r.git("checkout", "-q", "-b", "feature");
  edit(db, "s1", T0 + 1000, `${r.root}/src/b.ts`);
  r.commit("b", { "src/b.ts": "b\n" }, T0 + H);
  r.commit("c", { "src/b.test.ts": "t\n", "docs/c.md": "c\n" }, T0 + H + 1000);
  r.git("checkout", "-q", "main");
  const m = r.merge("feature", "merge feature", T0 + 2 * H);
  ingestGit(db, r.root, QUIET);
  const files = () => db.prepare("select sha, path from merge_files order by path").all().map((x) => Object.values(x));
  assert.deepEqual(files(), [[m, "docs/c.md"], [m, "src/b.test.ts"], [m, "src/b.ts"]]);
  linkTasks(db, r.root);
  assert.deepEqual(links(db), [[m, "s1:" + (T0 - H), 1, "edits"]], "its one source file, src/b.ts, was the task's");
  // A store that read the merge before merges had files reads history again, once.
  db.exec("delete from merge_files; delete from meta where key = 'git:merge-files'");
  ingestGit(db, r.root, QUIET);
  assert.equal(files().length, 3);
  assert.equal(ingestGit(db, r.root, QUIET), 0, "and then reads only what is new");
});

// @req PRAC-7
test("a task id is minted and read in one place: taskOf reads back the session (an agent's counting for its session) and prompt time taskAt gives", () => {
  const times = new Map([["s:1", [10 * S, 20 * S]]]);
  const id = taskAt(times, "s:1/agent-x", 25 * S)!;
  assert.equal(id, `s:1:${20 * S}`);
  assert.deepEqual(taskOf(id), { session: "s:1", at: 20 * S }, "a session id with a colon in it");
  assert.equal(taskAt(times, "s:1", 5 * S), null);
});
