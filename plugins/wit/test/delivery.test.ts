import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS, globRe, loadConfig, matches, normalise } from "../src/core/config.ts";
import { bandOf, ciSummary, dora, doraRange, failures, histogram } from "../src/analyze/dora.ts";
import { ghRunner, ingestGh, normaliseStatus } from "../src/collect/gh.ts";
import { git, gitDeploys, gitOut, ingestGit, readHistory, isAI, isHotfix, leadFrom, mainBranch, parseLog, readRefs, resolveDeploy, deployFor, revertOf, type Commit } from "../src/collect/git.ts";
import { getMeta, MAIN_BRANCH_KEY, openStore, setMeta } from "../src/core/store.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { codeAnalysis } from "../src/analyze/codeAnalysis.ts";
import { DAY, HOUR, lines, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);
const cfg = (over: Partial<typeof DEFAULTS> = {}) => ({ ...DEFAULTS, ...over });

// @req DATA-3
test("wit.json settings are validated: good values kept, bad shapes fall back to defaults", () => {
  assert.deepEqual(normalise(null), DEFAULTS);
  assert.deepEqual(normalise([1]), DEFAULTS);
  const c = normalise({
    deploy: "tag:v*", mainBranch: "trunk", gh: true, incidentLabel: "sev1", failureWindowHours: 24,
    layers: { e2e: ["e2e/**"] }, features: { auth: ["src/auth/**"] },
    coverageReports: ["lcov.info", { path: "int.xml", layer: "integration" }, { path: "x.json" }, 5, { nope: 1 }],
    testReports: ["junit.xml", 3], sampleSeconds: 2, unknown: "ignored",
  });
  assert.equal(c.deploy, "tag:v*");
  assert.equal(c.mainBranch, "trunk");
  assert.equal(c.gh, true);
  assert.equal(c.incidentLabel, "sev1");
  assert.equal(c.failureWindowHours, 24);
  assert.deepEqual(c.layers, { e2e: ["e2e/**"] });
  assert.deepEqual(c.features, { auth: ["src/auth/**"] });
  assert.deepEqual(c.coverageReports, [{ path: "lcov.info" }, { path: "int.xml", layer: "integration" }, { path: "x.json" }]);
  assert.deepEqual(c.testReports, ["junit.xml"]);
  assert.equal(c.sampleSeconds, 2);
  const bad = normalise({ deploy: "sometimes", mainBranch: "", gh: "yes", incidentLabel: "", failureWindowHours: -1, layers: { a: [1] }, features: ["x"], coverageReports: "x", testReports: {}, sampleSeconds: 0 });
  assert.deepEqual(bad, DEFAULTS);
  for (const d of ["main", "gh-deployments", "gh-workflow:deploy"]) assert.equal(normalise({ deploy: d }).deploy, d);
});

// @req DATA-3
test("wit.json is read from the project's .claude folder; a broken file means defaults", () => {
  const root = tmp();
  assert.deepEqual(loadConfig(root), DEFAULTS);
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "wit.json"), '{"gh": true}');
  assert.equal(loadConfig(root).gh, true);
  writeFileSync(join(root, ".claude", "wit.json"), "{not json");
  assert.deepEqual(loadConfig(root), DEFAULTS);
});

// @req DATA-3
test("globs match paths: ** folders, * one segment, ? a character, {a,b} either, bare names anywhere", () => {
  assert.ok(globRe("src/**/*.ts").test("src/a/b/c.ts"));
  assert.ok(globRe("src/**/*.ts").test("src/c.ts"));
  assert.ok(!globRe("src/*.ts").test("src/a/c.ts"));
  assert.ok(globRe("a?c.py").test("x/abc.py"));
  assert.ok(globRe("*.{js,ts}").test("deep/x.ts"));
  assert.ok(globRe("x{y").test("x{y"));
  assert.ok(globRe("**").test("anything/at/all"));
  assert.ok(globRe("a.b+c").test("a.b+c") && !globRe("a.b+c").test("aXb+c"));
  assert.ok(matches("e2e/login.spec.ts", ["unit/**", "e2e/**"]));
  assert.ok(!matches("src/x.ts", []));
});

// @req DATA-3
test("git log -z output becomes commits with files, renames, binaries, odd paths, AI co-authorship and reverts", () => {
  const RS = "\x1e";
  const US = "\x1f";
  const files = ["3\t1\tsrc/a.ts", "-\t-\timg.png", "2\t0\t", "src/old/b.ts", "src/new/b.ts", "1\t1\t", "c.ts", "d.ts", "4\t0\tsrc/é x\ty\nz.ts", ""].join("\0");
  const text = [
    "",
    `abc1234${US}p1 p2${US}1700000100${US}1700000000${US}Dev${US}Revert "x"${US}This reverts commit deadbeef1.\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>${US}\0\n${files}`,
    `def5678${US}${US}1700000200${US}1700000200${US}Dev${US}empty${US}${US}\0`,
    `fed9876${US}${US}1700000300${US}1700000300${US}Dev${US}cut short${US}${US}\0\n5\t0\t\0only-old`,
    `nothex${US}${US}1${US}1${US}x${US}s${US}b${US}\0`,
    "too short",
  ].join(RS);
  const [c, empty, cut, ...rest] = parseLog(text);
  assert.equal(rest.length, 0);
  assert.equal(c!.sha, "abc1234");
  assert.deepEqual(c!.parents, ["p1", "p2"]);
  assert.equal(c!.at, 1700000100000);
  assert.equal(c!.authoredAt, 1700000000000);
  assert.deepEqual(c!.files, [
    { path: "src/a.ts", added: 3, deleted: 1 },
    { path: "img.png", added: 0, deleted: 0 },
    { path: "src/new/b.ts", added: 2, deleted: 0 },
    { path: "d.ts", added: 1, deleted: 1 },
    { path: "src/é x\ty\nz.ts", added: 4, deleted: 0 },
  ]);
  assert.deepEqual([empty!.sha, empty!.parents, empty!.files], ["def5678", [], []]);
  assert.deepEqual(cut!.files, [], "a rename whose new path was cut off is dropped");
  assert.ok(isAI(c!.body));
  assert.ok(isAI("🤖 Generated with [Claude Code](https://claude.com/claude-code)"));
  assert.ok(!isAI("Co-Authored-By: Pat <pat@example.com>"));
  assert.equal(revertOf(c!.subject, c!.body), "deadbeef1");
  assert.equal(revertOf('Revert "thing"', ""), "?");
  assert.equal(revertOf("Add thing", ""), null);
  assert.ok(isHotfix("hotfix: login") && isHotfix("Roll back the cache") && !isHotfix("Add hot sauce"));
});

// @req DATA-3
test("a path with spaces, accents or a rename is stored as written, and a store read before that is re-read once", () => {
  const r = new Repo();
  r.commit("one", { "src/é x.ts": "a\n", "b.ts": "b\n" }, T0);
  r.git("mv", "b.ts", "src/c d.ts");
  const two = r.commit("two", {}, T0 + HOUR);
  const db = openStore(":memory:");
  // A store an older Wit wrote: quoted paths, and the head already read.
  setMeta(db, "git:head", two);
  db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, 1, 0)").run(two, '"src/\\303\\251 x.ts"');
  assert.equal(ingestGit(db, r.root, cfg()), 2, "read again from the start");
  const paths = (db.prepare("select path from commit_files order by path").all() as { path: string }[]).map((x) => x.path);
  assert.deepEqual(paths, ["b.ts", "src/c d.ts", "src/é x.ts"]);
  assert.ok(getMeta(db, "git:paths-z"));
  assert.equal(ingestGit(db, r.root, cfg()), 0, "only once");
});

// @req DATA-3
test("a git read that fails is never taken for 'not an ancestor' or empty history: nothing is deleted and the head stays", () => {
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, r.root, cfg()), 1);
  const head = getMeta(db, "git:head");
  r.commit("two", { "a.txt": "2" }, T0 + HOUR);
  const failing = (what: string) => (root: string, args: string[]) => (args.join(" ").startsWith(what) ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  for (const what of ["merge-base", "log", "rev-list", "rev-parse --verify", "rev-parse --verify --quiet refs/heads", "rev-parse --verify --quiet refs/remotes", "symbolic-ref", "rev-parse refs/heads/main"]) {
    assert.equal(ingestGit(db, r.root, cfg(), { run: failing(what) }), 0, what);
    assert.equal(getMeta(db, "git:head"), head, what);
    assert.equal((db.prepare("select count(*) as n from commits").get() as { n: number }).n, 1, what);
  }
  assert.equal(ingestGit(db, r.root, cfg()), 1, "the next read catches up");
});

// @req DATA-3
test("a merge's lead time starts at the earliest commit it brought in, stopping at the main line", () => {
  const mk = (sha: string, parents: string[], authoredAt: number): Commit => ({ sha, parents, at: authoredAt, authoredAt, author: "", subject: "", body: "", files: [] });
  const base = mk("base", [], 100);
  const f1 = mk("f1", ["base"], 50);
  const f2 = mk("f2", ["f1", "f1"], 70);
  const merge = mk("m", ["base", "f2", "gone"], 200);
  const by = new Map([base, f1, f2, merge].map((c) => [c.sha, c]));
  assert.equal(leadFrom(merge, by, new Set(["base", "m"])), 50);
  assert.equal(leadFrom(f1, by, new Set()), 50);
});

// @req DATA-3
test("git outside a repository answers null, and the main branch is found or configured", () => {
  assert.equal(git(tmp(), ["rev-parse", "HEAD"]), null);
  assert.equal(gitOut(tmp(), ["rev-parse", "HEAD"]), "");
  const r = new Repo("master");
  r.commit("init", { "a.txt": "a" }, T0);
  assert.equal(mainBranch(r.root, { mainBranch: null }), "refs/heads/master");
  assert.equal(mainBranch(r.root, { mainBranch: "develop" }), null);
  assert.equal(mainBranch(tmp(), { mainBranch: null }), null);
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, tmp(), cfg()), 0);
  assert.equal(getMeta(db, MAIN_BRANCH_KEY), null, "no main branch, nothing recorded");
});

// @req DATA-3 QUAL-5
test("a hostile global git config changes nothing Wit reads, a report's commit over uncommitted code included", () => {
  const r = new Repo();
  r.commit("one", { "src/é x.ts": lines(3), "b.ts": lines(2), "c.ts": lines(40) }, T0);
  r.git("mv", "b.ts", "src/b2.ts");
  r.write("copy.ts", lines(4));
  r.commit("two\n\nCo-Authored-By: Claude <noreply@anthropic.com>", { "src/é x.ts": lines(5) }, T0 + HOUR);
  r.tag("v1.0.0", T0 + 2 * HOUR, true);
  r.tag("v1.0.1", T0 + 3 * HOUR);
  // Uncommitted changes far apart in one file and in another: their diff's hash tags the report's code.
  r.write("c.ts", lines(40).replace("line 2\n", "two\n").replace("line 30\n", "thirty\n"));
  r.write("copy.ts", "brace {\n" + lines(4) + "}\n");
  r.write("junit.xml", '<testsuite><testcase name="t"/></testsuite>');
  utimesSync(join(r.root, "junit.xml"), (T0 + 4 * HOUR) / 1000, (T0 + 4 * HOUR) / 1000);
  const rows = (db: ReturnType<typeof openStore>) =>
    ["select * from commits order by sha", "select * from commit_files order by sha, path", "select * from tags order by name", "select * from deploys order by id", "select * from report_commits order by report", "select report, sha from test_cases order by report"].map((q) => db.prepare(q).all());
  const read = (db: ReturnType<typeof openStore>) => (ingestGit(db, r.root, cfg()), ingestReports(db, r.root, cfg()));
  const clean = openStore(":memory:");
  read(clean);
  assert.match((clean.prepare("select sha from report_commits").get() as { sha: string }).sha, /^[0-9a-f]{40}\+[0-9a-f]{12}$/, "the report ran over uncommitted code");
  const conf = join(tmp(), "gitconfig");
  const order = join(tmp(), "order");
  writeFileSync(order, "copy.ts\nc.ts\n");
  // A global attributes file that marks every file binary would empty line counts and the diff.
  const attributes = join(tmp(), "attributes");
  writeFileSync(attributes, "* binary\n");
  writeFileSync(conf, "[color]\n\tui = always\n[log]\n\tshowSignature = true\n\tdecorate = full\n\tabbrevCommit = true\n\tshowRoot = false\n[core]\n\tquotepath = on\n\tabbrev = 12\n\tattributesFile = " + attributes + "\n[diff]\n\texternal = /nonexistent/difftool\n\tnoprefix = true\n\tmnemonicPrefix = true\n\tcontext = 30\n\tinterHunkContext = 40\n\talgorithm = patience\n\tindentHeuristic = false\n\tsuppressBlankEmpty = true\n\trenames = copies\n\trelative = true\n\torderFile = " + order + "\n[i18n]\n\tlogOutputEncoding = ISO-8859-1\n");
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = conf;
  const hostile = openStore(":memory:");
  try {
    read(hostile);
  } finally {
    if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = was;
  }
  assert.deepEqual(rows(hostile), rows(clean));
});

// @req DATA-3
test("when the local and remote main can't be compared, the main branch is unknown rather than the local copy", () => {
  const r = new Repo();
  const a = r.commit("one", { "a.txt": "1" }, T0);
  r.commit("two", { "a.txt": "2" }, T0 + HOUR);
  r.git("update-ref", "refs/remotes/origin/main", "HEAD");
  r.git("reset", "-q", "--hard", a);
  const failing = (root: string, args: string[]) => (args[0] === "merge-base" ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  assert.equal(mainBranch(r.root, { mainBranch: null }, failing), null);
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, r.root, cfg()), 2);
  assert.equal(ingestGit(db, r.root, cfg(), { run: failing }), 0);
  assert.equal((db.prepare("select count(*) as n from commits").get() as { n: number }).n, 2, "the stale local copy didn't replace history");
});

// @req DATA-3 PRIV-5
test("in a blobless clone, history is read with its files but no line counts, and nothing is fetched", () => {
  const src = new Repo();
  src.git("config", "uploadpack.allowFilter", "true");
  src.commit("one", { "a.txt": lines(3), "b.txt": lines(2) }, T0);
  src.git("mv", "b.txt", "c.txt");
  src.commit("two", { "a.txt": lines(5) }, T0 + HOUR);
  const dir = join(tmp(), "clone");
  src.git("clone", "-q", "--filter=blob:none", `file://${src.root}`, dir);
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, dir, cfg()), 2);
  const files = (db.prepare("select f.path, f.added, f.deleted from commit_files f join commits c using (sha) order by c.at, f.path").all() as any[]).map((f) => [f.path, f.added, f.deleted]);
  assert.deepEqual(files, [["a.txt", 0, 0], ["b.txt", 0, 0], ["a.txt", 0, 0], ["c.txt", 0, 0]]);
  assert.equal(getMeta(db, "git:lines"), "not counted");
  assert.equal(runGit(dir, ["cat-file", "-e", "HEAD~1:a.txt"]).ok, false, "the old file is still missing: nothing was fetched");
  assert.ok(codeAnalysis(db, { from: 0, now: T0 + DAY, pyramid: null }).notes.some((n) => /line counts/i.test(n)), "the line-based numbers say they weren't counted");
  // Once every old file is local, a counted read of new commits leaves the older zeros flagged; only a full read clears it.
  src.commit("three", { "a.txt": lines(6) }, T0 + 2 * HOUR);
  src.git("-C", dir, "pull", "-q", "--ff-only");
  src.git("-C", dir, "log", "-q", "--numstat"); // plain git fetches the missing files on demand
  ingestGit(db, dir, cfg());
  assert.equal((db.prepare("select f.added from commit_files f join commits c using (sha) where c.subject = 'three'").get() as { added: number }).added, 1, "the new commit is counted");
  assert.equal(getMeta(db, "git:lines"), "not counted");
  db.prepare("delete from meta where key = 'git:head'").run();
  src.git("-C", dir, "log", "-q", "--numstat", "origin/main");
  ingestGit(db, dir, cfg());
  assert.equal(getMeta(db, "git:lines"), null);
});

// @req DATA-3
test("in a full clone a failed line count is a failed read: nothing is stored with zero lines, and the next read counts them", () => {
  const r = new Repo();
  r.commit("one", { "a.txt": lines(3) }, T0);
  const db = openStore(":memory:");
  const calls: string[] = [];
  const numstatFails = (root: string, args: string[]) => (calls.push(args.join(" ")), args.includes("--numstat") ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  assert.equal(ingestGit(db, r.root, cfg(), { run: numstatFails }), 0);
  assert.equal((db.prepare("select count(*) as n from commits").get() as { n: number }).n, 0, "no commit stored");
  assert.equal(getMeta(db, "git:head"), null);
  assert.equal(getMeta(db, "git:lines"), null, "not flagged as a partial clone");
  assert.ok(!calls.some((c) => c.includes("--raw")), "the files-only read is for partial clones");
  // A config that can't be read is no proof of a partial clone either.
  const configFails = (root: string, args: string[]) => (args[0] === "config" ? { ok: false, code: 128, stdout: "" } : numstatFails(root, args));
  assert.equal(ingestGit(db, r.root, cfg(), { run: configFails }), 0);
  assert.equal(ingestGit(db, r.root, cfg()), 1);
  assert.equal((db.prepare("select added from commit_files").get() as { added: number }).added, 3);
  // A promisor remote named in the config is a partial clone, whichever way it is named.
  for (const [key, value, partial] of [["extensions.partialclone", "origin", true], ["remote.origin.promisor", "true", true], ["remote.origin.promisor", "false", false]] as const) {
    const p = new Repo();
    p.commit("one", { "a.txt": lines(3) }, T0);
    p.git("config", key, value);
    const pdb = openStore(":memory:");
    assert.equal(ingestGit(pdb, p.root, cfg(), { run: numstatFails }), partial ? 1 : 0, `${key} ${value}`);
    assert.equal(getMeta(pdb, "git:lines"), partial ? "not counted" : null, `${key} ${value}`);
  }
});

// @req DATA-3
test("a history read gives the range's commits, the ones on the first-parent line and whether lines were counted, or null when git fails", () => {
  const r = new Repo();
  const a = r.commit("one", { "a.txt": lines(2) }, T0);
  r.git("checkout", "-q", "-b", "feat");
  const f = r.commit("side", { "b.txt": lines(1) }, T0 + HOUR);
  r.git("checkout", "-q", "main");
  const m = r.merge("feat", "Merge feat", T0 + 2 * HOUR);
  const h = readHistory(r.root, m, runGit)!;
  assert.deepEqual(h.commits.map((c) => c.sha).sort(), [a, f, m].sort());
  assert.deepEqual([...h.landed].sort(), [a, m].sort());
  assert.equal(h.counted, true);
  assert.equal(h.commits.find((c) => c.sha === a)!.files[0]!.added, 2);
  assert.deepEqual(readHistory(r.root, `${a}..${m}`, runGit)!.commits.map((c) => c.sha).sort(), [f, m].sort(), "only the range");
  const failing = (when: (args: string[]) => boolean) => (root: string, args: string[]) => (when(args) ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  const numstat = failing((args) => args.includes("--numstat"));
  assert.equal(readHistory(r.root, m, numstat), null, "a full clone's failed count");
  assert.equal(readHistory(r.root, m, failing((args) => args[0] === "rev-list")), null);
  r.git("config", "extensions.partialclone", "origin");
  assert.equal(readHistory(r.root, m, numstat)!.counted, false, "a partial clone's files without lines");
  assert.equal(readHistory(r.root, m, failing((args) => args[0] === "log")), null, "both reads fail");
});

// @req FLOW-10
test("the git collector records the main branch's name it read, for analysis that does not run git", () => {
  const r = new Repo("master");
  r.commit("init", { "a.txt": "a" }, T0);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  assert.equal(getMeta(db, MAIN_BRANCH_KEY), "master");
  r.git("update-ref", "refs/remotes/origin/trunk", "HEAD");
  ingestGit(db, r.root, cfg({ mainBranch: "trunk" }));
  assert.equal(getMeta(db, MAIN_BRANCH_KEY), "trunk", "a remote copy's name, without refs/remotes/origin/");
});

// @req DATA-3 FLOW-1
test("git history is read incrementally into commits and main-branch deploys, and re-read after a rewrite", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  const a = r.commit("Add a", { "src/a.ts": lines(10) }, T0);
  r.commit("Add b\n\nCo-Authored-By: Claude <noreply@anthropic.com>", { "src/b.ts": lines(5), "tests/test_b.py": lines(3) }, T0 + HOUR, T0);
  assert.equal(ingestGit(db, r.root, cfg()), 2);
  assert.equal(ingestGit(db, r.root, cfg()), 0, "nothing new");
  const rows = db.prepare("select sha, ai, landed, added, files, lead_from from commits order by at").all() as any[];
  assert.deepEqual(rows.map((x) => [x.ai, x.landed, x.added, x.files]), [[0, 1, 10, 1], [1, 1, 8, 2]]);
  assert.equal(rows[1].lead_from, T0);
  const deploys = db.prepare("select id, lead_ms from deploys order by at").all() as any[];
  assert.deepEqual(deploys.map((d) => d.lead_ms), [0, HOUR]);
  // A feature branch merged with --no-ff: the merge is the deploy, its lead time the branch's start.
  r.git("checkout", "-q", "-b", "feat");
  r.commit("feat 1", { "src/f.ts": lines(4) }, T0 + 2 * HOUR);
  r.commit("feat 2", { "src/f.ts": lines(6) }, T0 + 3 * HOUR);
  r.git("checkout", "-q", "main");
  const m = r.merge("feat", "Merge feat", T0 + 5 * HOUR);
  assert.equal(ingestGit(db, r.root, cfg()), 3);
  const merged = db.prepare("select is_merge, landed, lead_from from commits where sha = ?").get(m) as any;
  assert.deepEqual([merged.is_merge, merged.landed, merged.lead_from], [1, 1, T0 + 2 * HOUR]);
  assert.equal((db.prepare("select count(*) as n from commits where landed = 0").get() as any).n, 2);
  // Rewrite history: everything is read again.
  r.git("reset", "-q", "--hard", a);
  r.commit("Other", { "o.ts": "o\n" }, T0 + 6 * HOUR);
  assert.equal(ingestGit(db, r.root, cfg()), 2);
  assert.equal((db.prepare("select count(*) as n from commits").get() as any).n, 2);
});

// @req FLOW-1
test("tag deploys: matching tags are deploys, each with the median lead time of what it shipped", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  r.commit("one", { "a.txt": "1" }, T0);
  r.tag("v1.0.0", T0 + HOUR);
  r.commit("two", { "a.txt": "2" }, T0 + DAY);
  r.commit("three", { "a.txt": "3" }, T0 + 2 * DAY);
  r.tag("v1.1.0", T0 + 3 * DAY, true);
  r.tag("nightly", T0 + 3 * DAY);
  ingestGit(db, r.root, cfg({ deploy: "tag:v*" }));
  const d = db.prepare("select id, lead_ms from deploys order by at").all() as any[];
  assert.deepEqual(d.map((x) => x.id), ["tag:v1.0.0", "tag:v1.1.0"]);
  assert.ok(d[1].lead_ms >= DAY && d[1].lead_ms <= 2 * DAY);
  // Changing the rule remakes the deploys without new commits.
  ingestGit(db, r.root, cfg({ deploy: "main" }));
  assert.equal((db.prepare("select count(*) as n from deploys").get() as any).n, 3);
  ingestGit(db, r.root, cfg({ deploy: "main" }));
  // A GitHub rule leaves no git deploys; an unknown tag commit leaves the lead time empty.
  gitDeploys(db, r.root, cfg({ deploy: "gh-deployments" }));
  assert.equal((db.prepare("select count(*) as n from deploys").get() as any).n, 0);
  db.exec("delete from commits");
  gitDeploys(db, r.root, cfg({ deploy: "tag:v1.0.0" }));
  assert.equal((db.prepare("select lead_ms from deploys").get() as any).lead_ms, null);
});

// @req DATA-3
test("a failure while storing commits rolls back and is reported", () => {
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  const db = openStore(":memory:");
  db.exec("drop table commit_files");
  assert.throws(() => ingestGit(db, r.root, cfg()));
  assert.equal(getMeta(db, "git:head"), null);
});

// @req FLOW-1
test("DORA bands follow the State of DevOps thresholds", () => {
  assert.deepEqual([2, 0.5, 0.1, 0.01, null].map(bandOf.frequency), ["elite", "high", "medium", "low", null]);
  assert.deepEqual([HOUR, 2 * DAY, 10 * DAY, 40 * DAY, null].map(bandOf.leadTime), ["elite", "high", "medium", "low", null]);
  assert.deepEqual([0.05, 0.1, 0.15, 0.5, null].map(bandOf.failureRate), ["elite", "high", "medium", "low", null]);
  assert.deepEqual([HOUR / 2, 2 * HOUR, 2 * DAY, 9 * DAY, null].map(bandOf.restore), ["elite", "high", "medium", "low", null]);
  assert.equal(doraRange("1h"), "7d");
  assert.equal(doraRange("today"), "7d");
  assert.equal(doraRange("30d"), "30d");
  assert.deepEqual(histogram([HOUR / 2, 2 * HOUR, 2 * DAY, 9 * DAY, 99 * DAY]).map((b) => b.count), [1, 1, 1, 1, 1]);
  // Each bucket carries its upper bound (null for the open-ended last), so the page can mark the median and p90 (FLOW-14).
  assert.deepEqual(histogram([]).map((b) => b.upTo), [HOUR, DAY, 7 * DAY, 30 * DAY, null]);
});

function seed(db: ReturnType<typeof openStore>) {
  const c = db.prepare("insert into commits (sha, at, authored_at, subject, ai, landed, revert_of) values (?, ?, ?, ?, ?, 1, ?)");
  const d = db.prepare("insert into deploys (id, at, source, sha, status, lead_ms) values (?, ?, ?, ?, ?, ?)");
  // d1 ok; d2 reverted by r1; d3 followed by a hotfix; d4 failed by status, restored by d5; d6 hit by an incident.
  c.run("a1", T0, T0, "feature", 1, null);
  d.run("git:a1", T0, "git", "a1", "success", HOUR);
  c.run("a2", T0 + DAY, T0 + DAY, "risky", 0, null);
  d.run("git:a2", T0 + DAY, "git", "a2", "success", 2 * HOUR);
  c.run("r1", T0 + DAY + 2 * HOUR, T0 + DAY + 2 * HOUR, 'Revert "risky"', 1, "a2");
  d.run("git:r1", T0 + DAY + 2 * HOUR, "git", "r1", "success", 0);
  c.run("a3", T0 + 2 * DAY, T0 + 2 * DAY, "thing", 0, null);
  d.run("git:a3", T0 + 2 * DAY, "git", "a3", "success", null);
  c.run("h1", T0 + 2 * DAY + 30 * 60_000, T0 + 2 * DAY, "hotfix: thing", 0, null);
  d.run("git:h1", T0 + 2 * DAY + 30 * 60_000, "git", "h1", "success", 10);
  d.run("git:a4", T0 + 3 * DAY, "git", null, "failure", null);
  d.run("git:a5", T0 + 3 * DAY + 3 * HOUR, "git", "zzz", "success", null);
  d.run("git:a6", T0 + 5 * DAY, "git", "a1", "success", null);
  db.prepare("insert into incidents (id, opened_at, resolved_at, source) values (?, ?, ?, 'gh')").run("i1", T0 + 5 * DAY + HOUR, T0 + 5 * DAY + 5 * HOUR);
  // Ignored: an unresolvable revert, a revert with no target, a stale incident, one before any deploy.
  c.run("r2", T0 + 6 * DAY, T0 + 6 * DAY, "Revert nothing", 0, "ffffff");
  db.prepare("insert into incidents (id, opened_at, resolved_at, source) values (?, ?, ?, 'gh')").run("i2", T0 + 20 * DAY, null);
  db.prepare("insert into incidents (id, opened_at, resolved_at, source) values (?, ?, ?, 'gh')").run("i0", T0 - DAY, null);
}

// @req FLOW-1
test("deploy failures: reverts, hotfixes, failed statuses and incidents, each with its time to restore", () => {
  const db = openStore(":memory:");
  seed(db);
  const all = db.prepare("select * from deploys").all() as any[];
  const f = failures(db, all, 72 * HOUR);
  assert.deepEqual(f.get("git:a2"), { cause: "revert", by: "r1", restoreMs: 2 * HOUR });
  assert.deepEqual(f.get("git:a3"), { cause: "hotfix", by: "h1", restoreMs: 30 * 60_000 });
  assert.deepEqual(f.get("git:a4"), { cause: "status", by: "git:a5", restoreMs: 3 * HOUR });
  assert.deepEqual(f.get("git:a6"), { cause: "incident", by: "i1", restoreMs: 4 * HOUR });
  assert.equal(f.size, 4);
  // A bare "Revert" with no sha marks the deploy before it.
  db.prepare("insert into commits (sha, at, authored_at, subject, landed, revert_of) values ('r3', ?, ?, 'Revert', 1, '?')").run(T0 + 5 * DAY + 10, T0);
  assert.equal(failures(db, all, 72 * HOUR).get("git:a6")!.cause, "revert");
  // A failed deploy never followed by a good one has no restore time yet.
  assert.deepEqual(failures(db, [{ id: "x", at: 1, source: "git", sha: null, status: "failure", lead_ms: null }], HOUR).get("x"), { cause: "status", by: null, restoreMs: null });
  // An open incident after a deploy fails it with no restore time yet.
  db.prepare("insert into incidents (id, opened_at, resolved_at, source) values ('i3', ?, null, 'gh')").run(T0 + 6 * DAY + HOUR);
  db.prepare("insert into deploys (id, at, source, sha, status) values ('git:a7', ?, 'git', null, 'success')").run(T0 + 6 * DAY);
  const all2 = db.prepare("select * from deploys").all() as any[];
  assert.deepEqual(failures(db, all2, 72 * HOUR).get("git:a7"), { cause: "incident", by: "i3", restoreMs: null });
  // Outside the window, nothing counts.
  assert.equal(failures(db, all, 1).size, 1);
});

// @req FLOW-1
test("with release deploys, service is restored when a deploy ships the fix: time to restore runs to that deploy, and waits while none has", () => {
  const db = openStore(":memory:");
  const c = db.prepare("insert into commits (sha, at, authored_at, subject, ai, landed, revert_of) values (?, ?, ?, ?, 0, 1, ?)");
  const d = db.prepare("insert into deploys (id, at, source, sha, status, lead_ms) values (?, ?, 'git', ?, 'success', null)");
  // v1 ships b1 five minutes after it; b1 is reverted at 30 minutes; v2 ships the revert at 50.
  c.run("b1", T0, T0, "feat: bad", null);
  d.run("tag:v1", T0 + 5 * 60_000, "b1");
  c.run("rb", T0 + 30 * 60_000, T0 + 30 * 60_000, 'Revert "feat: bad"', "b1");
  const before = db.prepare("select * from deploys").all() as any[];
  // No release has shipped the revert yet: failed, not yet restored.
  assert.deepEqual(failures(db, before, 72 * HOUR).get("tag:v1"), { cause: "revert", by: "rb", restoreMs: null });
  d.run("tag:v2", T0 + 50 * 60_000, "rb");
  const after = db.prepare("select * from deploys").all() as any[];
  assert.deepEqual(failures(db, after, 72 * HOUR).get("tag:v1"), { cause: "revert", by: "rb", restoreMs: 45 * 60_000 });
  // Only a successful deploy restores service: a queued or skipped one (pending) or a failed one after the fix does not.
  const db2 = openStore(":memory:");
  const c2 = db2.prepare("insert into commits (sha, at, authored_at, subject, ai, landed, revert_of) values (?, ?, ?, ?, 0, 1, ?)");
  const d2 = db2.prepare("insert into deploys (id, at, source, sha, status, lead_ms) values (?, ?, 'gh', ?, ?, null)");
  c2.run("b1", T0, T0, "feat: bad", null);
  d2.run("gh:1", T0 + 5 * 60_000, "b1", "success");
  c2.run("h1", T0 + 30 * 60_000, T0 + 30 * 60_000, "hotfix: bad", null);
  d2.run("gh:2", T0 + 35 * 60_000, "h1", "pending");
  d2.run("gh:3", T0 + 40 * 60_000, "h1", "failure");
  const waiting = db2.prepare("select * from deploys").all() as any[];
  assert.deepEqual(failures(db2, waiting, 72 * HOUR).get("gh:1"), { cause: "hotfix", by: "h1", restoreMs: null }, "not restored while no deploy of the fix has succeeded");
  d2.run("gh:4", T0 + 5 * HOUR, "h1", "success");
  const done = db2.prepare("select * from deploys").all() as any[];
  assert.equal(failures(db2, done, 72 * HOUR).get("gh:1")!.restoreMs, 5 * HOUR - 5 * 60_000);
  // A hotfix commit counts the same way: from the failed release to the release that ships it.
  c.run("h2", T0 + DAY, T0 + DAY, "hotfix: crash", null);
  d.run("tag:v3", T0 + DAY + 2 * HOUR, "h2");
  const later = db.prepare("select * from deploys").all() as any[];
  assert.deepEqual(failures(db, later, 72 * HOUR).get("tag:v2"), { cause: "hotfix", by: "h2", restoreMs: DAY + 2 * HOUR - 50 * 60_000 });
});

// @req FLOW-1
test("DORA metrics over a range: frequency, lead time, failure rate, restore time, weeks and recent deploys", () => {
  const db = openStore(":memory:");
  seed(db);
  const now = T0 + 7 * DAY;
  const d = dora(db, "30d", now, cfg());
  assert.equal(d.source, "git");
  assert.equal(d.deploys, 8);
  assert.equal(d.failureRate.failed, 4);
  assert.equal(d.failureRate.rate, 0.5);
  assert.equal(d.failureRate.band, "low");
  assert.equal(d.leadTime.samples, 4);
  assert.equal(d.restore.samples, 4);
  assert.ok(d.frequency.perDay > 0.2);
  assert.ok(d.weeks.length >= 4);
  assert.equal(d.recent[0]!.id, "git:a6");
  assert.equal(d.recent.find((r) => r.id === "git:a4")!.sha, null);
  assert.equal(d.recent.find((r) => r.id === "git:a5")!.subject, null);
  assert.equal(d.recent.find((r) => r.id === "git:a1")!.ai, true);
  const all = dora(db, "all", now, cfg());
  assert.equal(all.deploys, 8);
  const hour = dora(db, "1h", now, cfg());
  assert.equal(hour.range, "7d");
  const gh = dora(db, "all", now, cfg({ deploy: "gh-deployments" }));
  assert.equal(gh.source, "gh");
  assert.equal(gh.deploys, 0);
  assert.equal(gh.frequency.band, null);
  assert.equal(gh.failureRate.rate, null);
});

// @req FLOW-1 DATA-4
test("CI summary: pass rate, median time and the workflows that fail most", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion) values (?, ?, ?, ?, ?)");
  put.run("1", "tests", T0, 60_000, "success");
  put.run("2", "tests", T0 + 1, 120_000, "failure");
  put.run("3", "lint", T0 + 2, null, "success");
  put.run("4", "lint", T0 + 3, 1000, "in_progress");
  put.run("5", "docs", T0 + 4, 1000, "success");
  put.run("6", "docs", T0 + 5, 1000, "success");
  const s = ciSummary(db, 0, T0 + DAY);
  assert.equal(s.runs, 5);
  assert.equal(s.passRate, 4 / 5);
  assert.equal(s.p50, 1000);
  assert.deepEqual(s.workflows.map((w) => [w.workflow, w.runs, w.failed]), [["tests", 2, 1], ["docs", 2, 0], ["lint", 1, 0]]);
  assert.equal(ciSummary(db, T0 + DAY, T0 + 2 * DAY).passRate, null);
});

function fakeGh(responses: Record<string, unknown>, calls: string[][] = []) {
  return (args: string[], cwd: string) => {
    calls.push([cwd, ...args]);
    const key = Object.keys(responses).find((k) => args.join(" ").startsWith(k));
    const v = key ? responses[key] : undefined;
    return v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v);
  };
}

// @req DATA-4
test("GitHub is read only when opted in, at most every ten minutes, through gh in the project folder", () => {
  const db = openStore(":memory:");
  const calls: string[][] = [];
  const run = fakeGh({}, calls);
  assert.equal(ingestGh(db, "/p", cfg(), T0, run), 0);
  assert.equal(calls.length, 0, "no gh process when off");
  ingestGh(db, "/p", cfg({ gh: true }), T0, run);
  assert.ok(calls.length > 0 && calls.every((c) => c[0] === "/p"));
  const n = calls.length;
  assert.equal(ingestGh(db, "/p", cfg({ gh: true }), T0 + 60_000, run), 0);
  assert.equal(calls.length, n, "not due yet");
  assert.equal(getMeta(db, "gh:at"), String(T0));
});

// @req DATA-4
test("GitHub CI runs, deployments with their status, workflow deploys and incident issues are stored", () => {
  const db = openStore(":memory:");
  db.prepare("insert into commits (sha, at, authored_at, landed) values ('s1', ?, ?, 1)").run(T0 - HOUR, T0 - 2 * HOUR);
  const runs = [
    { databaseId: 1, workflowName: "deploy", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:05:00Z", status: "completed", conclusion: "success", headSha: "s1", headBranch: "main", event: "push" },
    { databaseId: 2, workflowName: "deploy", createdAt: "2026-10-02T12:00:00Z", updatedAt: "2026-10-02T12:01:00Z", status: "completed", conclusion: "failure", headSha: "nope" },
    { databaseId: 3, workflowName: "tests", createdAt: "2026-10-02T13:00:00Z", status: "in_progress" },
    { databaseId: 4, workflowName: "deploy", createdAt: "2026-10-03T12:00:00Z", status: "queued" },
    { databaseId: null, createdAt: "2026-10-02T13:00:00Z" },
    { databaseId: 5, createdAt: "never" },
    { databaseId: 6, createdAt: "2026-10-03T13:00:00Z", updatedAt: "2026-10-03T13:00:00Z", status: "completed" },
    { databaseId: 7, workflowName: "deploy", createdAt: "2026-10-03T14:00:00Z", status: "completed", conclusion: "success" },
    { databaseId: 8, workflowName: "deploy", createdAt: "2026-10-03T15:00:00Z" },
  ];
  const run = fakeGh({
    "run list": runs,
    "api repos/{owner}/{repo}/deployments?": [
      { id: 10, sha: "s1", created_at: "2026-10-01T13:00:00Z" },
      { id: 11, sha: 42, created_at: "2026-10-02T13:00:00Z" },
      { id: null, created_at: "2026-10-02T13:00:00Z" },
      { id: 12, created_at: "2026-10-03T13:00:00Z" },
    ],
    "api repos/{owner}/{repo}/deployments/10/statuses": [{ state: "success" }],
    "api repos/{owner}/{repo}/deployments/11/statuses": [{ state: "error" }],
    "issue list": [{ number: 7, createdAt: "2026-10-02T14:00:00Z", closedAt: "2026-10-02T15:00:00Z" }, { number: 8, createdAt: "2026-10-04T14:00:00Z", closedAt: null }, { number: null, createdAt: "x" }],
  });
  const n = ingestGh(db, "/p", cfg({ gh: true, deploy: "gh-deployments" }), T0, run);
  assert.ok(n >= 8);
  const ci = db.prepare("select id, duration_ms, conclusion from ci_runs order by id").all() as any[];
  assert.deepEqual(ci.map((r) => [r.id, r.duration_ms, r.conclusion]), [["1", 300_000, "success"], ["2", 60_000, "failure"], ["3", null, "in_progress"], ["4", null, "queued"], ["6", 0, ""], ["7", null, "success"], ["8", null, "running"]]);
  assert.equal((db.prepare("select workflow from ci_runs where id = '6'").get() as any).workflow, "");
  const dep = db.prepare("select id, status, lead_ms from deploys order by at").all() as any[];
  assert.deepEqual(dep.map((d) => [d.id, d.status]), [["gh:10", "success"], ["gh:11", "failure"], ["gh:12", "pending"]]);
  assert.equal(dep[0].lead_ms, Date.parse("2026-10-01T13:00:00Z") - (T0 - 2 * HOUR));
  assert.equal(dep[1].lead_ms, null);
  const inc = db.prepare("select id, resolved_at from incidents order by id").all() as any[];
  assert.deepEqual(inc.map((i) => i.id), ["gh:7", "gh:8"]);
  // A workflow as the deploy: its completed runs on that workflow.
  const db2 = openStore(":memory:");
  ingestGh(db2, "/p", cfg({ gh: true, deploy: "gh-workflow:deploy" }), T0, run);
  assert.deepEqual((db2.prepare("select id, status from deploys order by at").all() as any[]).map((d) => [d.id, d.status]), [["gh:run:1", "success"], ["gh:run:2", "failure"], ["gh:run:7", "success"]]);
  // Garbage or nothing from gh is skipped quietly.
  const db3 = openStore(":memory:");
  assert.equal(ingestGh(db3, "/p", cfg({ gh: true }), T0, fakeGh({ "run list": "not json", "issue list": '{"a":1}' })), 0);
});

// @req DATA-4
test("GitHub statuses map to success, failure or pending, and a missing gh answers null", () => {
  assert.deepEqual(["success", "inactive", "failure", "error", "timed_out", "in_progress", undefined].map(normaliseStatus), ["success", "success", "failure", "failure", "failure", "pending", "pending"]);
  const old = process.env.PATH;
  process.env.PATH = tmp();
  try {
    assert.equal(ghRunner(["--version"], tmp()), null);
  } finally {
    process.env.PATH = old;
  }
});

// @req DATA-3
test("store notes are kept by key and replaced on write", () => {
  const db = openStore(":memory:");
  assert.equal(getMeta(db, "k"), null);
  setMeta(db, "k", "1");
  setMeta(db, "k", "2");
  assert.equal(getMeta(db, "k"), "2");
});

// @req FLOW-2
test("the main branch is the remote's default branch, read from whichever copy is ahead", () => {
  const r = new Repo("main");
  const a = r.commit("one", { "a.txt": "1" }, T0);
  const b = r.commit("two", { "a.txt": "2" }, T0 + HOUR);
  // Work landed on the remote from another worktree; the local main is behind.
  r.git("update-ref", "refs/remotes/origin/main", b);
  r.git("reset", "-q", "--hard", a);
  r.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  assert.equal(mainBranch(r.root, { mainBranch: null }), "refs/remotes/origin/main");
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, r.root, cfg({ deploy: "main" })), 2, "both commits, though local main has one");
  // Committed locally and not pushed yet: the local copy is ahead.
  r.git("reset", "-q", "--hard", b);
  r.commit("three", { "a.txt": "3" }, T0 + 2 * HOUR);
  assert.equal(mainBranch(r.root, { mainBranch: null }), "refs/heads/main");
  // Only a remote copy, under the configured name.
  r.git("update-ref", "refs/remotes/origin/trunk", b);
  assert.equal(mainBranch(r.root, { mainBranch: "trunk" }), "refs/remotes/origin/trunk");
  // The remote's default comes before the usual names.
  r.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
  assert.equal(mainBranch(r.root, { mainBranch: null }), "refs/remotes/origin/trunk");
});

// @req FLOW-2
test("the deploy rule defaults to auto: release tags when there are two or more, else each change on main", () => {
  assert.equal(DEFAULTS.deploy, "auto");
  assert.equal(normalise({ deploy: "auto" }).deploy, "auto");
  const named = (...n: string[]) => n.map((name) => ({ name }));
  assert.deepEqual([resolveDeploy(cfg(), []).deploy, resolveDeploy(cfg(), []).deployDetected], ["main", true]);
  assert.equal(resolveDeploy(cfg(), named("v1.0.0", "nightly")).deploy, "main", "one release tag is not a habit yet");
  assert.equal(resolveDeploy(cfg(), named("v1.0.0", "nightly", "v1.0.1")).deploy, "tag:v*");
  const kept = resolveDeploy(cfg({ deploy: "gh-deployments" }), named("v1", "v2.0", "v2.1"));
  assert.deepEqual([kept.deploy, kept.deployDetected], ["gh-deployments", undefined], "a rule set in wit.json is kept");
  assert.equal(resolveDeploy(cfg(), named("release-1", "release-2", "3.0.0")).deploy, "tag:release*");
  assert.equal(resolveDeploy(cfg(), named("1.0", "1.1", "v2.0")).deploy, "tag:[0-9]*");
  // Through ingest and DORA: tags become the deploys, and the rule says it was picked.
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  r.tag("v1.0.0", T0 + HOUR);
  r.tag("nightly", T0 + HOUR);
  r.tag("v1.0.1", T0 + 2 * HOUR);
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg());
  assert.deepEqual((db.prepare("select id from deploys order by at").all() as any[]).map((d) => d.id), ["tag:v1.0.0", "tag:v1.0.1"]);
  const d = dora(db, "all", T0 + 3 * HOUR, resolveDeploy(cfg(), readRefs(r.root)!.tags));
  assert.deepEqual([d.rule, d.ruleDetected], ["tag:v*", true]);
  assert.equal(dora(db, "all", T0 + 3 * HOUR, cfg({ deploy: "tag:v*" })).ruleDetected, false);
});

// @req FLOW-2
test("tags are read once into the tags table, so a tag cut, moved or deleted on a commit already read changes the deploys", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  const one = r.commit("one", { "a.txt": "1" }, T0);
  r.tag("v1.0.0", T0 + HOUR);
  const two = r.commit("two", { "a.txt": "2" }, T0 + DAY);
  r.tag("v1.1.0", T0 + DAY + HOUR, true);
  const c = cfg({ deploy: "tag:v*" });
  assert.equal(ingestGit(db, r.root, c), 2);
  const tags = () => (db.prepare("select name, sha, peeled_sha, at from tags order by name").all() as any[]).map((t) => [t.name, t.peeled_sha ?? t.sha, t.at]);
  const deploys = () => (db.prepare("select id, sha from deploys order by at").all() as any[]).map((d) => [d.id, d.sha]);
  // A lightweight tag has no date of its own: it is its commit's. An annotated one keeps the commit it points at.
  assert.deepEqual(tags(), [["v1.0.0", one, T0], ["v1.1.0", two, T0 + DAY + HOUR]]);
  assert.notEqual((db.prepare("select sha from tags where name = 'v1.1.0'").get() as any).sha, two, "and its own object");
  r.tag("v1.1.1", T0 + 2 * DAY, true);
  assert.equal(ingestGit(db, r.root, c), 0, "no new commits");
  assert.deepEqual(deploys(), [["tag:v1.0.0", one], ["tag:v1.1.0", two], ["tag:v1.1.1", two]]);
  r.git("tag", "-d", "v1.0.0");
  r.git("tag", "-f", "v1.1.1", one);
  ingestGit(db, r.root, c);
  assert.deepEqual(tags().map((t) => t.slice(0, 2)), [["v1.1.0", two], ["v1.1.1", one]]);
  assert.deepEqual(deploys().map((d) => d[0]).sort(), ["tag:v1.1.0", "tag:v1.1.1"]);
  const refs = readRefs(r.root)!;
  assert.deepEqual(readRefs(r.root), refs, "the same tags give the same hash");
  assert.equal(readRefs(tmp()), null, "outside a repository");
});

// @req FLOW-2 DATA-3
test("a refresh's deploy rule comes from its one tag read; when that read fails the rule in use is kept", () => {
  const named = (...n: string[]) => ({ tags: n.map((name) => ({ name, sha: "s", peeled: null, at: 0 })), hash: "h" });
  const prev = resolveDeploy(cfg(), named("v1.0", "v2.0").tags);
  assert.equal(deployFor(cfg(), named("v1.0", "v2.0"), undefined).deploy, "tag:v*");
  assert.deepEqual(deployFor(cfg(), null, prev), prev, "a failed read doesn't turn the rule to main");
  assert.equal(deployFor(cfg(), null, undefined).deploy, "main", "outside git, as before");
  assert.equal(deployFor(cfg({ deploy: "tag:rel*", gh: true }), null, prev).deploy, "tag:rel*", "a rule set in wit.json still wins");
  // Tags are read once, before anything else, and not at all when the caller already read them.
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  const calls: string[] = [];
  const recording = (root: string, args: string[]) => (calls.push(args[0]!), runGit(root, args));
  ingestGit(openStore(":memory:"), r.root, cfg(), { run: recording });
  assert.equal(calls[0], "for-each-ref");
  assert.equal(calls.filter((c) => c === "for-each-ref").length, 1);
  calls.length = 0;
  ingestGit(openStore(":memory:"), r.root, cfg(), { run: recording, refs: readRefs(r.root) });
  assert.ok(!calls.includes("for-each-ref"));
  // A head that can't be read leaves nothing behind, not even the main branch's name.
  const db = openStore(":memory:");
  ingestGit(db, r.root, cfg(), { run: (root, args) => (args[0] === "rev-parse" && !args.includes("--verify") ? { ok: false, code: 128, stdout: "" } : runGit(root, args)) });
  assert.equal(getMeta(db, MAIN_BRANCH_KEY), null);
});

// @req FLOW-2 DATA-3
test("a tag read or a deploy's commit walk that fails changes nothing", () => {
  const r = new Repo();
  r.commit("one", { "a.txt": "1" }, T0);
  r.tag("v1.0.0", T0 + HOUR);
  const db = openStore(":memory:");
  const c = cfg({ deploy: "tag:v*" });
  ingestGit(db, r.root, c);
  r.tag("v1.0.1", T0 + 2 * HOUR);
  const before = () => (db.prepare("select id from deploys").all() as any[]).map((d) => d.id);
  const was = before();
  const fail = (when: (args: string[]) => boolean) => (root: string, args: string[]) => (when(args) ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  assert.equal(ingestGit(db, r.root, c, { run: fail((a) => a.includes("for-each-ref")) }), 0);
  assert.equal(ingestGit(db, r.root, c, { run: fail((a) => a.includes("rev-list")) }), 0);
  assert.deepEqual(before(), was);
  assert.equal(getMeta(db, "git:refs") === readRefs(r.root)!.hash, false, "so the next read tries again");
  ingestGit(db, r.root, c);
  assert.deepEqual(before().sort(), ["tag:v1.0.0", "tag:v1.0.1"]);
});

