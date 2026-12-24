// History's overlay key (ARCH-30, §6): inputs_version, a hash of the main store's overlay:seq (raised in
// the same transaction by every writer of what the overlay reads), the Coach's reset point (COACH-7),
// history.db's newest replay run and finding event. Transcript lines never move it.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { resetPrompts } from "../src/analyze/coach.ts";
import { inputsVersion } from "../src/analyze/history/inputs.ts";
import { GH_EVERY_MS, ingestGh } from "../src/collect/gh.ts";
import { onHistory } from "../src/collect/signal.ts";
import { ingestGit } from "../src/collect/git.ts";
import { type GitRun, runGit } from "../src/collect/gitrun.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { DEFAULTS, type WitConfig } from "../src/core/config.ts";
import { openHistory } from "../src/core/history.ts";
import { slug } from "../src/core/paths.ts";
import { getMeta, openStore, OVERLAY_SEQ, overlaid } from "../src/core/store.ts";
import { project, refresh, refreshSdlc } from "../src/surfaces/api.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);
const cfg = (over: Partial<WitConfig> = {}): WitConfig => ({ ...DEFAULTS, ...over });
const seq = (db: ReturnType<typeof openStore>) => getMeta(db, OVERLAY_SEQ) ?? "0";

// @req ARCH-30
test("every writer of what the overlay reads raises overlay:seq in its own transaction, and only when it changed something: tags and git's deploys, a report version, GitHub's runs and deploys", () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  const db = openStore(":memory:");
  const git = (c = cfg({ deploy: "tag:v*" })) => ingestGit(db, r.root, c);
  git();
  assert.equal(seq(db), "0", "no tag and no deploy: nothing the overlay reads changed");
  r.tag("v1", T0 + HOUR);
  git();
  assert.equal(seq(db), "1", "a tag (and the deploy it makes)");
  git();
  assert.equal(seq(db), "1", "nothing new: no raise");
  r.commit("feat: b", { "src/b.ts": "export const b = 1;\n" }, T0 + 2 * HOUR);
  git();
  assert.equal(seq(db), "1", "a commit no tag names leaves the tags and the tag deploys as they were");
  r.git("tag", "-f", "v1", "HEAD");
  git();
  assert.equal(seq(db), "2", "a moved tag");
  r.commit("feat: c", { "src/c.ts": "export const c = 1;\n" }, T0 + 3 * HOUR);
  git(cfg({ deploy: "main" }));
  assert.equal(seq(db), "3", "under deploy=main a landed commit is a deploy");

  // A report version: always new rows (its old versions' retention in the same transaction).
  r.write("coverage/lcov.info", "SF:src/a.ts\nLF:1\nLH:1\nend_of_record\n");
  assert.equal(ingestReports(db, r.root, cfg()), 1);
  assert.equal(seq(db), "4");
  assert.equal(ingestReports(db, r.root, cfg()), 0);
  assert.equal(seq(db), "4", "the same version again reads nothing");

  // GitHub: its CI runs and its deploys.
  const runs = [{ databaseId: 1, workflowName: "ci", createdAt: "2026-04-01T12:00:00Z", updatedAt: "2026-04-01T12:05:00Z", status: "completed", conclusion: "success", headSha: "s" }];
  const gh = (list: unknown[]) => (args: string[]) => (args[0] === "run" ? JSON.stringify(list) : "[]");
  const on = cfg({ gh: true, deploy: "gh-workflow:ci" });
  ingestGh(db, r.root, on, T0, gh(runs));
  assert.equal(seq(db), "5", "a new run, and the deploy it is");
  ingestGh(db, r.root, on, T0 + GH_EVERY_MS, gh(runs));
  assert.equal(seq(db), "5", "the same runs again");
  ingestGh(db, r.root, cfg({ gh: true, deploy: "main" }), T0 + 2 * GH_EVERY_MS, gh([...runs, { ...runs[0], databaseId: 2, status: "in_progress" }]));
  assert.equal(seq(db), "6", "another run");
});

// @req ARCH-30
test("a write that fails raises nothing: the raise is rolled back with it", () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  r.tag("v1", T0 + HOUR);
  const db = openStore(":memory:");
  // The tag deploy's walk fails after the tags were rewritten: the whole write goes.
  const failing: GitRun = (root, args, o) => (args[0] === "rev-list" && !args.includes("--first-parent") ? { ok: false, code: 128, stdout: "" } : runGit(root, args, o));
  assert.equal(ingestGit(db, r.root, cfg({ deploy: "tag:v*" }), { run: failing }), 0);
  assert.equal(seq(db), "0");
  assert.equal((db.prepare("select count(*) as n from tags").get() as { n: number }).n, 0);
  // GitHub's write in one transaction: an incident that can't be stored takes the runs with it.
  db.exec("drop table incidents");
  const gh = (args: string[]) => (args[0] === "run" ? '[{"databaseId":1,"createdAt":"2026-04-01T12:00:00Z","status":"queued"}]' : args[0] === "issue" ? '[{"number":1,"createdAt":"2026-04-01T12:00:00Z"}]' : "[]");
  assert.throws(() => ingestGh(db, r.root, cfg({ gh: true }), T0, gh), /no such table: incidents/);
  assert.equal(seq(db), "0");
  assert.equal((db.prepare("select count(*) as n from ci_runs").get() as { n: number }).n, 0);
});

// @req ARCH-30 DATA-15
test("an SDLC read that moved the overlay tells History (event: history), and a transcript read that linked nothing doesn't", () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  const projects = tmp();
  const p = project(r.root, { db: ":memory:", projectsDir: projects });
  refreshSdlc(p, Date.now(), 0);
  const heard: string[] = [];
  const stop = onHistory((root) => heard.push(root));
  try {
    r.write("coverage/lcov.info", "SF:src/a.ts\nLF:1\nLH:1\nend_of_record\n");
    refreshSdlc(p, Date.now(), 0);
    assert.deepEqual(heard, [p.root], "a new report version: HEAD and the refs stood still");
    refreshSdlc(p, Date.now(), 0);
    transcript(projects, p.root, Date.now() - HOUR, "s1");
    assert.ok(refresh(p, 0) > 0);
    assert.deepEqual(heard, [p.root], "nothing new, then transcript lines");
  } finally {
    stop();
  }
});

// @req ARCH-30 DATA-15
test("a transcript read that links a task to a commit tells History (event: history)", () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  r.commit("feat: a is 2", { "src/a.ts": "export const a = 2;\n" }, Date.now() - HOUR / 2);
  const projects = tmp();
  const p = project(r.root, { db: ":memory:", projectsDir: projects });
  refreshSdlc(p, Date.now(), 0);
  const heard: string[] = [];
  const stop = onHistory((root) => heard.push(root));
  try {
    transcript(projects, p.root, Date.now() - HOUR, "s1", "Edit");
    assert.ok(refresh(p, 0) > 0);
    assert.equal((p.db.prepare("select count(*) as n from task_commits").get() as { n: number }).n, 1, "s1's edit went into the second commit");
    assert.deepEqual(heard, [p.root]);
  } finally {
    stop();
  }
});

/** A transcript in `projects` for `root`: a prompt and a read (or an edit) of src/a.ts. */
function transcript(projects: string, root: string, at: number, session: string, tool = "Read") {
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  const line = (o: object) => JSON.stringify({ sessionId: session, cwd: root, timestamp: new Date(at).toISOString(), ...o });
  writeFileSync(
    join(dir, `${session}.jsonl`),
    [
      line({ type: "user", message: { role: "user", content: "What does a.ts export?" } }),
      line({ type: "assistant", message: { role: "assistant", model: "claude-opus-4-1", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id: `t-${session}`, name: tool, input: { file_path: `${root}/src/a.ts`, old_string: "1", new_string: "2" } }] } }),
    ].join("\n") + "\n",
  );
}

// @req ARCH-30 DATA-15
test("inputs_version: moving a tag changes it, transcript lines do not; a Coach reset, a replay run and a finding event each do", () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  r.commit("feat: b", { "src/b.ts": "export const b = 1;\n" }, T0 + HOUR);
  r.tag("v1", T0 + 2 * HOUR);
  const projects = tmp();
  const p = project(r.root, { db: ":memory:", projectsDir: projects });
  refreshSdlc(p, Date.now(), 0);
  const v0 = inputsVersion(p.db, null);
  assert.match(v0, /^[0-9a-f]{16}$/);
  transcript(projects, p.root, Date.now() - HOUR, "s1");
  assert.ok(refresh(p, 0) > 0, "the transcript was read");
  assert.ok((p.db.prepare("select count(*) as n from runs").get() as { n: number }).n > 0);
  assert.equal(inputsVersion(p.db, null), v0, "transcript lines don't move it");
  refreshSdlc(p, Date.now(), 0);
  assert.equal(inputsVersion(p.db, null), v0, "nor does reading git again with nothing new");
  r.git("tag", "-f", "v1", "HEAD~1");
  refreshSdlc(p, Date.now(), 0);
  const v1 = inputsVersion(p.db, null);
  assert.notEqual(v1, v0, "a moved tag moves it");
  resetPrompts(p.db, Date.now());
  const v2 = inputsVersion(p.db, null);
  assert.notEqual(v2, v1, "a Coach reset (COACH-7) moves it");
  const h = openHistory(r.root, { path: null, filler: true }).db;
  assert.equal(inputsVersion(p.db, h), v2, "an empty history.db adds nothing");
  h.prepare("insert into replay_runs (sha, command_hash, lockfile_hash, seq) values ('s', 'c', 'l', 3)").run();
  const v3 = inputsVersion(p.db, h);
  h.prepare("insert into finding_events (id, rule, family, pos, sha, source, confidence) values ('e', 'no-test', 'tdd', 1, 's', 'proxy', 'likely')").run();
  assert.equal(new Set([v2, v3, inputsVersion(p.db, h)]).size, 3, "a replay run and a finding event each move it");
});

// @req ARCH-30
test("a writer's change check reads every column of the overlay's tables as the schema has them: a column a later migration adds is in it", () => {
  const db = openStore(":memory:");
  db.prepare("insert into tags (name, sha, at) values ('v1', 'aaa', 1)").run();
  for (const t of ["tags", "deploys", "ci_runs"] as const) db.exec(`alter table ${t} add column later text`);
  db.prepare("insert into deploys (id, at, source) values ('d1', 1, 'tag')").run();
  db.prepare("insert into ci_runs (id, at) values ('r1', 1)").run();
  for (const [i, t] of (["tags", "deploys", "ci_runs"] as const).entries()) {
    overlaid(db, [t], () => db.exec(`update ${t} set later = 'x'`));
    assert.equal(seq(db), String(i + 1), `${t}.later changed`);
  }
  overlaid(db, ["tags", "deploys", "ci_runs"], () => db.exec("update tags set later = 'x'"));
  assert.equal(seq(db), "3", "the same rows again");
});
