// The sim's declared scenarios and their truth (DEF-6): report retention (DATA-5), late reports
// (QUAL-5) and the canvas seed. Each scenario's expectation is written by hand; the truth functions
// (test/sim/truth.ts) must agree with it, and the scenario must build into a repository that
// matches its declaration. The ingest code these scenarios check is not here: they define its
// right answers first.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { runGit } from "./sim/build/fastimport.ts";
import { type Built, buildCached } from "./sim/build/scenario.ts";
import { type Report, type Scenario, scenario, type Step, taggedSteps } from "./sim/scenario-types.ts";
import { canvasHistorySeed, canvasSeed } from "./sim/scenarios/canvas.ts";
import { lateDirty } from "./sim/scenarios/late-dirty.ts";
import { lateIngest } from "./sim/scenarios/late-ingest.ts";
import { lateWorktree } from "./sim/scenarios/late-worktree.ts";
import { retention } from "./sim/scenarios/retention.ts";
import { MIN, NOW } from "./sim/time.ts";
import { failing, headTruth, reportTruth, retained } from "./sim/truth.ts";

const junit = (id: string, at: number, failed = 0, more: object = {}) => ({ id, path: "junit.xml", at, kind: "junit" as const, cases: [{ name: "a", status: "passed" as const }, ...Array.from({ length: failed }, (_, i) => ({ name: `f${i}`, status: "failed" as const }))], ...more });
const T = (k: number) => NOW - 10 * 60 * MIN + k * 60 * MIN;

// @req DEF-6
test("a report's commit is its checkout's code when written at or after that checkout's HEAD (HEAD+ over uncommitted code, coverage too), and a main commit's state only clean and on main; a late one maps by time on main and to none off it; failing counts and retention follow the main commit", () => {
  const steps: Step[] = [
    { id: "c0", at: T(0), msg: "start", files: { "a.ts": "a\n" }, tag: "v0.1", reports: [junit("r0", T(0) + MIN, 1), junit("r1", T(0) + 2 * MIN, 3, { dirty: { "a.ts": "b\n" } })] },
    { id: "w1", at: T(0) + 5 * MIN, msg: "side", branch: "feature/w", worktree: "w", files: { "w.ts": "w\n" }, reports: [junit("r2", T(1) + MIN / 2, 4, { worktree: "w" })] },
    { id: "c1", at: T(1), msg: "one", files: { "a.ts": "c\n" } },
    { id: "c2", at: T(2), msg: "two", files: { "a.ts": "d\n" }, reports: [junit("r4", T(2) + MIN, 0), junit("r6", T(2) + 2 * MIN, 0), junit("r7", T(0) + 3 * MIN, 5, { worktree: "w" })] },
    { id: "c3", at: T(3), msg: "three", files: { "a.ts": "e\n" }, reports: [junit("r3", T(1) + MIN, 2), { id: "r5", path: "coverage/lcov.info", at: T(3) + MIN, kind: "lcov", files: [{ file: "a.ts", lines: 2, hit: 1 }] }] },
  ];
  const s = scenario({ name: "oracle", steps, expect: {} });
  const truth = reportTruth(s);
  const rows = Object.fromEntries(Object.entries(truth).map(([id, r]) => [id, [r.sha, r.mapped]]));
  assert.deepEqual(rows, {
    r0: ["c0", "c0"], // clean, on main, at or after HEAD
    r1: ["c0+", null], // over uncommitted code: HEAD plus its hash, no commit's state
    r2: ["w1", null], // a worktree on a feature branch: its own code
    r4: ["c2", "c2"],
    r6: ["c2", "c2"],
    r7: [null, null], // late, in a worktree off main
    r3: [null, "c1"], // late on main: by time
    r5: ["c3", "c3"], // coverage gets its checkout's code too
  });
  assert.deepEqual(failing(s), { c0: 1, c1: 2, c2: 0, c3: null }, "the newest report of a commit counts; a coverage report has no tests");
  assert.deepEqual(retained(s, { keep: 1, cap: 3 })["junit.xml"], { kept: ["r6", "r0", "r3"], dropped: ["r1", "r7", "r2", "r4"] });
  assert.deepEqual(retained(s, { keep: 1, cap: 2 })["junit.xml"], { kept: ["r6", "r0"], dropped: ["r1", "r7", "r2", "r3", "r4"] }, "a release's version comes before other commits' at the cap");
  assert.deepEqual(retained(s)["coverage/lcov.info"], { kept: ["r5"], dropped: [] });
  // A tag not named like a release is a plain commit, unless the deploy rule's glob names it.
  const nightly = (config?: Record<string, unknown>) => scenario({ name: "nightly", steps: steps.map((st) => (st.id === "c0" ? { ...st, tag: "nightly", ...(config ? { config } : {}) } : st)), expect: {} });
  assert.deepEqual(retained(nightly(), { keep: 1, cap: 2 })["junit.xml"]!.kept, ["r6", "r3"]);
  assert.deepEqual(retained(nightly({ deploy: "tag:night*" }), { keep: 1, cap: 2 })["junit.xml"]!.kept, ["r6", "r0"]);
  // Under "auto", two release tags make the rule their glob: a v-tag not named like a release is one then.
  const auto = scenario({ name: "auto", steps: [{ ...steps[0]!, tag: "v-first" }, ...steps.slice(1, 3), { ...steps[3]!, tag: "v1.0" }, { ...steps[4]!, tag: "v1.1" }], expect: {} });
  assert.deepEqual(retained(auto, { keep: 1, cap: 2 })["junit.xml"]!.kept, ["r6", "r0"], "v* names v-first a release");
  // Releases and commits are taken newest commit first, by the commit's time.
  // c0's version (written after c1 was made, before c1 was checked out) is newer than c1's, but c1's release comes first.
  const later = steps.map((st) => (st.id === "c0" ? { ...st, reports: [junit("r0", T(1) + 30 * MIN, 1), st.reports![1]!] } : st.id === "c1" ? { ...st, tag: "v0.2" } : st));
  assert.deepEqual(retained(scenario({ name: "later", steps: later, expect: {} }), { keep: 1, cap: 2 })["junit.xml"]!.kept, ["r6", "r3"], "c1's release before c0's");
  // The project's own checkout on another branch is off main too.
  const off = scenario({ name: "off", head: "feature/w", steps: [steps[0]!, { ...steps[1]!, worktree: undefined, reports: [junit("o1", T(0) + 6 * MIN, 0), junit("o2", T(0) + 4 * MIN, 0)] }], expect: {} });
  assert.deepEqual(Object.fromEntries(Object.entries(reportTruth(off)).map(([id, r]) => [id, [r.sha, r.mapped]])), { r0: [null, null], r1: [null, null], o1: ["w1", null], o2: [null, null] }, "before its branch had a commit it held nothing; then its own code, never main's");
});

/** Runs git in a built scenario. */
const git = (dir: string, ...args: string[]) => runGit(dir, args).trim();

// @req DEF-6
test("the retention scenario: 75 test-report versions across three release tags (one written in a worktree over uncommitted code) and 201 coverage versions each mapped to its own commit; its hand-written drops are what the retention rule gives", () => {
  const s = retention;
  const byId = reportTruth(s);
  const truth = Object.values(byId);
  const junitV = truth.filter((r) => r.report.path === "junit.xml");
  assert.equal(junitV.length, 75);
  assert.deepEqual(junitV.filter((r) => r.report.worktree !== undefined).map((r) => [r.report.id, !!r.report.dirty]), [["wt", true]]);
  const tags = s.steps.filter((st) => st.tag);
  assert.equal(tags.length, 3);
  assert.ok(tags.every((st) => junitV.some((r) => r.sha === st.id)), "each release has test reports");
  const cov = truth.filter((r) => r.report.path === "coverage/lcov.info");
  assert.equal(cov.length, 201);
  assert.equal(new Set(cov.map((r) => r.mapped)).size, 201, "every coverage version is mapped to its own commit");
  const kept = retained(s);
  assert.deepEqual(Object.fromEntries(Object.entries(kept).map(([p, k]) => [p, k.dropped])), s.expect.dropped);
  assert.deepEqual([kept["junit.xml"]!.kept.length, kept["coverage/lcov.info"]!.kept.length], [64, 200]);
  for (const [id, state] of Object.entries(s.expect.stateOf!)) assert.equal(byId[id]!.mapped, state, id);
});

// @req DEF-6
test("the retention scenario builds a repository with its 201 first-parent commits, three annotated release tags, the newest report of each path at its time, and the worktree's report over uncommitted code", () => {
  const { dir, shas } = buildCached(retention);
  const main = retention.steps.filter((st) => !st.branch);
  assert.equal(git(dir, "log", "--first-parent", "--reverse", "--format=%(trailers:key=Scenario-Step,valueonly,separator=)", "main"), main.map((st) => st.id).join("\n"));
  assert.equal(git(dir, "for-each-ref", "--format=%(objecttype) %(refname:short) %(*objectname)", "refs/tags"), ["c000 v1.0.0", "c100 v1.1.0", "c190 v1.2.0"].map((x) => `tag ${x.split(" ")[1]} ${shas[x.split(" ")[0]!]}`).join("\n"));
  const newest = (path: string) => retention.steps.flatMap((st) => st.reports ?? []).filter((r) => r.path === path && !r.worktree).at(-1)!;
  for (const path of ["junit.xml", "coverage/lcov.info"]) {
    assert.ok(readFileSync(join(dir, path), "utf8").includes(newest(path).id), `${path} is its newest version`);
    assert.equal(statSync(join(dir, path)).mtimeMs, newest(path).at);
  }
  const wt = join(dir, ".claude", "worktrees", "check");
  assert.match(readFileSync(join(wt, "junit.xml"), "utf8"), /<!-- wt -->/);
  assert.notEqual(git(wt, "diff", "HEAD"), "", "the worktree's code has uncommitted changes: Wit reads it as HEAD+hash");
});

/** Where a built scenario differs from its declaration: each step's commit (trailer, time, branch), its tags, the newest report in each checkout (its id and time) and whether that checkout has uncommitted code. */
function mismatches(s: Scenario, { dir, shas }: Built): string[] {
  const out: string[] = [];
  for (const st of s.steps) {
    const [step, at] = git(dir, "log", "-1", "--format=%(trailers:key=Scenario-Step,valueonly,separator=) %at", shas[st.id]!).split(" ");
    if (step !== st.id || Number(at) * 1000 !== st.at) out.push(`${st.id}: commit says ${step} at ${at}`);
    if (!git(dir, "branch", "--contains", shas[st.id]!, "--format=%(refname:short)").split("\n").includes(st.branch ?? "main")) out.push(`${st.id}: not on ${st.branch ?? "main"}`);
  }
  for (const t of taggedSteps(s)) if (git(dir, "rev-parse", `${t.name}^{commit}`) !== shas[t.commit]) out.push(`tag ${t.name} is elsewhere`);
  const checkout = (r: Report) => (r.worktree ? join(dir, ".claude", "worktrees", r.worktree) : dir);
  const newest = new Map<string, Report>();
  const last = new Map<string, Report>();
  for (const r of s.steps.flatMap((st) => st.reports ?? [])) (newest.set(`${checkout(r)}\0${r.path}`, r), last.set(checkout(r), r));
  for (const r of newest.values()) {
    const file = join(checkout(r), r.path);
    if (!readFileSync(file, "utf8").includes(r.id) || statSync(file).mtimeMs !== r.at) out.push(`${r.path} in ${checkout(r)} is not ${r.id} at its time`);
  }
  for (const [where, r] of last) if ((git(where, "diff", "HEAD") !== "") !== !!r.dirty) out.push(`${where}: uncommitted code is not as ${r.id} was written`);
  return out;
}

// @req DEF-6
test("the three late-report scenarios: a red report over uncommitted code before C+1 leaves C at 0 failing, a red worktree report on a feature branch is no main commit's, and a report read three commits late is mapped by its time to the older commit", () => {
  for (const s of [lateDirty, lateWorktree, lateIngest]) {
    const truth = reportTruth(s);
    assert.deepEqual(Object.fromEntries(Object.keys(s.expect.stateOf!).map((id) => [id, truth[id]!.mapped])), s.expect.stateOf, s.name);
    assert.deepEqual(failing(s), s.expect.failing, s.name);
  }
  assert.ok(lateDirty.steps.flatMap((st) => st.reports ?? []).some((r) => r.dirty && r.kind === "junit" && r.cases.some((c) => c.status === "failed")), "the dirty report is red");
  assert.equal(reportTruth(lateIngest).late!.step, "c4", "read at c4");
  assert.equal(reportTruth(lateIngest).late!.sha, null, "not c4's: written before it");
});

// @req DEF-6
test("each late-report scenario builds a repository whose commits, branches, report files and uncommitted code match its declaration", () => {
  for (const s of [lateDirty, lateWorktree, lateIngest]) assert.deepEqual(mismatches(s, buildCached(s)), [], s.name);
  // The check itself notices a difference.
  const built = buildCached(lateIngest);
  assert.deepEqual(mismatches({ ...lateIngest, steps: lateIngest.steps.map((st) => (st.id === "c2" ? { ...st, at: st.at + 1000 } : st)) }, built), [`c2: commit says c2 at ${(lateIngest.steps[2]!.at) / 1000}`]);
});

// @req DEF-6
test("the canvas seed through time: the files at c0 (v1.0.0), f300 changed at c1, the declared cycle between f301 and f302 at c2, f400 deleted at c3 (v1.1.0); it builds into a HEAD without f400", () => {
  const s = canvasHistorySeed(450);
  assert.equal(s.name, "canvas-history-450");
  assert.deepEqual(s.steps.map((x) => x.id), ["c0", "c1", "c2", "c3"]);
  assert.deepEqual(s.steps.map((x) => (typeof x.tag === "object" ? x.tag.name : x.tag ?? null)), ["v1.0.0", null, null, "v1.1.0"]);
  assert.deepEqual(s.steps[2]!.introduces, [{ id: "k-m3", family: "cycles", rule: "file-cycle", subjects: ["src/m3/f301.ts", "src/m3/f302.ts"] }]);
  assert.equal(s.steps[3]!.files["src/m4/f400.ts"], null);
  const head = headTruth(s);
  assert.equal(head.universe.length, 449);
  assert.ok(!head.universe.includes("src/m4/f400.ts"));
  const built = buildCached(s);
  assert.deepEqual(mismatches(s, built), []);
  assert.deepEqual(git(built.dir, "ls-tree", "-r", "--name-only", "HEAD").split("\n").sort(), head.universe);
  assert.deepEqual(git(built.dir, "tag").split("\n").sort(), ["v1.0.0", "v1.1.0"]);
});

// @req DEF-6
test("the canvas seed has as many code files as asked, a hundred to a module, each with its declared bytes, and builds into a HEAD with exactly those files", () => {
  const s = canvasSeed(250);
  assert.equal(s.name, "canvas-250");
  assert.deepEqual(canvasSeed(250), s, "the same count, the same declaration");
  const head = headTruth(s);
  assert.equal(head.universe.length, 250);
  assert.deepEqual(Object.entries(head.modules).map(([m, x]) => [m, x.files]), [["src/m0", 100], ["src/m1", 100], ["src/m2", 50]]);
  assert.ok(new Set(Object.values(head.area)).size > 1, "files differ in size, so areas differ");
  const built = buildCached(s);
  assert.deepEqual(mismatches(s, built), []);
  assert.deepEqual(git(built.dir, "ls-tree", "-r", "--name-only", "HEAD").split("\n").sort(), head.universe);
});
