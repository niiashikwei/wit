// The event findings History's fold writes (ARCH-30, §3): git-proxy TDD (no test, test after), the
// guardrails read from blobs (assertions kept, tests not skipped) and the S design breach (new lines
// in a file of LARGE_FILE lines or more), each one event per commit and rule naming its files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LARGE_FILE, largeChanges } from "../src/analyze/design.ts";
import { filesAt } from "../src/analyze/history/fold.ts";
import { type Commit, eventsOf, REFACTOR, type Seen, see, type Touch } from "../src/analyze/history/events.ts";
import { asOfCoverage, type Candidate, type Flag, newestFirst, NO_RED, noRed, observedAt, PRECEDENCE, refactorOf, REPLAYED, replayed, resolve, type Source, type Verdict, withoutRefactors, workItem } from "../src/analyze/history/evidence.ts";
import { editStep, runStep, type Step } from "../src/analyze/tdd.ts";
import { stepsOf } from "../src/analyze/practices.ts";
import { workStart } from "../src/analyze/tasks.ts";
import { inputsVersion } from "../src/analyze/history/inputs.ts";
import { asOf, evidenceOf } from "../src/analyze/history/overlay.ts";
import { ingestGit } from "../src/collect/git.ts";
import { linkTasks } from "../src/collect/tasklink.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { endRun, startRun } from "../src/core/replayRuns.ts";
import { openStore } from "../src/core/store.ts";
import { type Covered, fullyCovered } from "../src/core/code.ts";
import type { DatabaseSync } from "node:sqlite";
import { hashFid, isSource } from "../src/analyze/history/findings.ts";
import { corpus as solidS } from "./corpus/solid-s/scenario.ts";
import { corpus as tddGit } from "./corpus/tdd-git/scenario.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const code = (lines = 1, shape = "s") => ({ lines, skips: 0, asserts: 0, shape });
const spec = (asserts = 1, skips = 0) => ({ lines: 5, skips, asserts, shape: "t" });
const file = (path: string, blob: number, scan: Touch["after"] extends infer F ? (F extends { scan: infer S } ? S : never) : never) => ({ path, blob, scan });
const at = (pos: number, more: Partial<Commit> = {}): Commit => ({ pos, sha: `sha${pos}`, subject: "feat: x", merge: false, ...more });
const seen = (last: [number, number][] = [], noTest: [number, number][] = []): Seen => ({ last: new Map(last), noTest: new Map(noTest) });
/** Each event as rule: subjects. */
const brief = (es: ReturnType<typeof eventsOf>) => es.map((e) => `${e.rule}: ${e.subjects.join(",")}`);

// @req ARCH-30
test("a commit that changes code and no test is one no-test event naming its code files; a test changed with it, a refactor prefix, a merge, docs, an exact rename or an import-path edit is none", () => {
  const none = { testsOf: () => [], importsOf: () => [] };
  const edit = (id: number, before = code(), after = code(1, "s2")): [number, Touch] => [id, { before: file(`src/f${id}.ts`, 1, before), after: file(`src/f${id}.ts`, 2, after) }];
  const s = seen([[1, 0], [2, 0]]);
  const e = eventsOf(at(3), new Map([edit(1), edit(2)]), s, none);
  assert.deepEqual(brief(e), ["no-test: 1,2"]);
  assert.deepEqual(brief(eventsOf(at(3, { subject: null }), new Map([edit(1)]), s, none)), ["no-test: 1"], "a commit with no subject read");
  assert.deepEqual(e[0], { id: hashFid("no-test", "sha3"), rule: "no-test", family: "tdd", source: "proxy", confidence: "likely", subjects: [1, 2] });
  const test_: [number, Touch] = [9, { before: file("test/f.test.ts", 3, spec()), after: file("test/f.test.ts", 4, spec()) }];
  assert.deepEqual(eventsOf(at(3), new Map([edit(1), test_]), seen(), none), [], "a test changed in the same commit");
  for (const subject of ["refactor: tidy", "refactor(core): tidy", "Refactor!: tidy"]) assert.deepEqual(eventsOf(at(3, { subject }), new Map([edit(1)]), seen(), none), [], subject);
  assert.deepEqual(eventsOf(at(3, { merge: true }), new Map([edit(1)]), seen(), none), [], "a merge");
  const docs: [number, Touch] = [5, { before: file("README.md", 1, null), after: file("README.md", 2, null) }];
  assert.deepEqual(eventsOf(at(3), new Map([docs]), seen(), none), [], "docs");
  const renamed: [number, Touch] = [6, { before: file("src/old.ts", 7, code()), after: file("src/new.ts", 7, code()) }];
  assert.deepEqual(eventsOf(at(3), new Map([renamed, edit(1, code(), code())]), seen(), none), [], "the same blob, and an edit to import paths only");
  const gone: [number, Touch] = [7, { before: file("src/gone.ts", 8, code()), after: null }];
  assert.deepEqual(eventsOf(at(3), new Map([gone]), seen(), none), [], "a deletion");
  const added: [number, Touch] = [8, { before: null, after: file("src/new.ts", 9, code()) }];
  assert.deepEqual(brief(eventsOf(at(3), new Map([added]), seen(), none)), ["no-test: 8"], "a new file with no test");
});

// @req ARCH-30
test("code is test-first when a test importing it changed after the code last did; test-after is the commit that brings the test to code whose last change had no test", () => {
  const edit = (id: number): [number, Touch] => [id, { before: file(`src/f${id}.ts`, 1, code()), after: file(`src/f${id}.ts`, 2, code(1, "s2")) }];
  const tests = new Map([[1, [10]], [2, [20]]]);
  const deps = { testsOf: (id: number) => tests.get(id) ?? [], importsOf: (id: number) => (id === 10 ? [1] : id === 20 ? [2, 3] : []) };
  // f1's test changed at 2, after f1's last change at 1: test-first; f2's test last changed with it, at 1.
  const s = seen([[1, 1], [10, 2], [2, 1], [20, 1]]);
  assert.deepEqual(brief(eventsOf(at(3), new Map([edit(1), edit(2)]), s, deps)), ["no-test: 2"]);
  assert.deepEqual(brief(eventsOf(at(3), new Map([edit(1)]), s, deps)), [], "all test-first");
  // f2 had no test at 3 and f3 none at 2; the test importing both lands at 5.
  const t20: [number, Touch] = [20, { before: file("test/f2.test.ts", 5, spec()), after: file("test/f2.test.ts", 6, spec()) }];
  assert.deepEqual(brief(eventsOf(at(5), new Map([t20]), seen([[20, 1], [2, 3], [3, 2]], [[2, 3], [3, 2]]), deps)), ["test-after: 2,3"]);
  assert.deepEqual(brief(eventsOf(at(5), new Map([t20]), seen([[20, 3], [2, 3]], [[2, 3]]), deps)), [], "the code's no-test came before the test last changed");
  const born: [number, Touch] = [20, { before: null, after: file("test/f2.test.ts", 6, spec()) }];
  assert.deepEqual(brief(eventsOf(at(5), new Map([born]), seen([[2, 3]], [[2, 3]]), deps)), ["test-after: 2"], "a new test");
});

// @req ARCH-30
test("guardrails: a test file whose assertions drop (one deleted counts as none) or whose skipped tests grow is an event naming it, as certain", () => {
  const none = { testsOf: () => [], importsOf: () => [] };
  const t = (id: number, before: ReturnType<typeof spec> | null, after: ReturnType<typeof spec> | null): [number, Touch] => [id, { before: before && file(`test/t${id}.test.ts`, 1, before), after: after && file(`test/t${id}.test.ts`, 2, after) }];
  const e = eventsOf(at(4), new Map([t(1, spec(3), spec(2)), t(2, spec(3), null), t(3, spec(1, 0), spec(1, 1)), t(4, spec(1), spec(4)), t(5, null, spec(0, 1))]), seen(), none);
  assert.deepEqual(brief(e), ["tests.assertions-kept: 1,2", "tests.not-skipped: 3,5"]);
  assert.deepEqual([e[0]!.family, e[0]!.source, e[0]!.confidence, e[0]!.id], ["tests", "guardrail", "certain", hashFid("tests.assertions-kept", "sha4")]);
  assert.deepEqual(eventsOf(at(4, { merge: true }), new Map([t(1, spec(3), spec(2))]), seen(), none), [], "not on a merge");
});

// @req ARCH-30
test("guardrails don't count a test whose blob isn't scanned on either side (missing from git, or not read): its assertions and skips aren't known", () => {
  const none = { testsOf: () => [], importsOf: () => [] };
  const unread: Touch = { before: file("test/t1.test.ts", 1, spec(3)), after: file("test/t1.test.ts", 2, null) };
  const unreadBefore: Touch = { before: file("test/t2.test.ts", 3, null), after: file("test/t2.test.ts", 4, spec(1, 2)) };
  assert.deepEqual(eventsOf(at(4), new Map([[1, unread], [2, unreadBefore]]), seen(), none), []);
});

// @req ARCH-30
test("the design breach: a commit that grows a source file of LARGE_FILE lines or more; one just below, a shrink, a new file, a test or a merge is none", () => {
  const none = { testsOf: () => [], importsOf: () => [] };
  const grow = (id: number, before: number, after: number, path = `src/f${id}.ts`): [number, Touch] => [id, { before: file(path, 1, code(before)), after: file(path, 2, code(after, "s2")) }];
  const changes = new Map([grow(1, LARGE_FILE, LARGE_FILE + 3), grow(2, LARGE_FILE - 1, LARGE_FILE + 5), grow(3, 900, 850), grow(4, 700, 701, "test/f4.test.ts"), grow(5, 800, 820)]);
  const e = eventsOf(at(4, { subject: "refactor: the design breach is no TDD event" }), changes, seen(), none);
  assert.deepEqual(brief(e), ["large-file: 1,5"]);
  assert.deepEqual([e[0]!.family, e[0]!.source, e[0]!.confidence], ["solid", "proxy", "likely"]);
  assert.deepEqual(eventsOf(at(4, { merge: true }), changes, seen(), none), []);
});

// @req ARCH-30
test("what a commit leaves for the next: each file it changed last changed there, gone when deleted; its no-test code waits for a test, and a test-after or another change clears it", () => {
  const s = seen([[1, 0], [2, 0], [3, 0], [4, 0]], [[3, 1], [4, 1]]);
  const touches = new Map<number, Touch>([
    [1, { before: file("src/a.ts", 1, code()), after: file("src/a.ts", 2, code()) }],
    [2, { before: file("src/b.ts", 3, code()), after: null }],
    [3, { before: file("src/c.ts", 4, code()), after: file("src/c2.ts", 4, code()) }],
    [5, { before: file("test/a.test.ts", 5, spec()), after: file("test/a.test.ts", 6, spec()) }],
  ]);
  see(s, at(7), touches, [
    { id: "x", rule: "no-test", family: "tdd", source: "proxy", confidence: "likely", subjects: [1] },
    { id: "y", rule: "test-after", family: "tdd", source: "proxy", confidence: "likely", subjects: [4] },
  ]);
  assert.deepEqual([...s.last].sort(), [[1, 7], [3, 0], [4, 0], [5, 7]], "a rename keeps its last change");
  assert.deepEqual([...s.noTest].sort(), [[1, 7], [3, 1]]);
});

// ---------------------------------------------------------------- the corpora, folded

/** The corpus's history.db folded over its whole first-parent line, and each event as (rule, sha, the paths it names at its commit). */
async function folded(dir: string, fresh = false) {
  const db = await prepared(dir);
  const last = (db.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
  foldAll(db, dir, 0, last, fresh);
  const rows = db.prepare("select e.id, e.rule, e.sha, e.pos, e.source, e.confidence, s.lineage from finding_events e join finding_event_subjects s on s.event_id = e.id order by e.pos, e.rule, s.lineage").all() as {
    id: string; rule: string; sha: string; pos: number; source: string; confidence: string; lineage: number;
  }[];
  const paths = new Map<number, Map<number, string>>();
  const pathAt = (pos: number, l: number) => (paths.get(pos) ?? paths.set(pos, filesAt(db, pos)).get(pos)!).get(l) ?? filesAt(db, pos - 1).get(l)!;
  return { db, events: rows.map((r) => ({ ...r, path: pathAt(r.pos, r.lineage) })) };
}

// @req ARCH-30 DEF-6
test("folded, the git-proxy TDD corpus gives every label its verdict: no-test and test-after where flagged (a test-after commit known by the later commit that brings its test), none on the named negatives, and the fully covered refactors no-test until the report-based exclusion", async () => {
  const labels = (JSON.parse(readFileSync(join(import.meta.dirname, "corpus", "tdd-git", "expect.json"), "utf8")) as { labels: Record<string, { label: string; rule?: string }> }).labels;
  const { dir, shas } = buildCached(tddGit);
  const { events } = await folded(dir);
  const stepOf = new Map(Object.entries(shas).map(([id, sha]) => [sha, id]));
  const verdict = new Map<string, string>();
  for (const e of events.filter((x) => x.rule === "no-test")) verdict.set(stepOf.get(e.sha)!, "no-test");
  // A test-after names code whose no-test was the latest before it: that commit is test-after.
  for (const e of events.filter((x) => x.rule === "test-after")) {
    const was = events.filter((x) => x.rule === "no-test" && x.lineage === e.lineage && x.pos < e.pos).at(-1)!;
    verdict.set(stepOf.get(was.sha)!, "test-after");
  }
  const wrong = Object.entries(labels).filter(([id, l]) => (verdict.get(id) ?? null) !== (l.rule ?? (l.label === "refactor-covered" ? "no-test" : null)));
  assert.deepEqual(wrong.map(([id, l]) => `${id} ${l.label}: ${verdict.get(id) ?? "none"}`), []);
  assert.ok(events.every((e) => e.source === "proxy" && e.confidence === "likely"));
  assert.deepEqual([...new Set(events.map((e) => e.rule))].sort(), ["no-test", "test-after"], "no guardrail or breach in the corpus");
});

// @req ARCH-30 DEF-6
test("folded, the S corpus breaches exactly where labelled, at the 399/400 boundary and through a merge's single side commit, and equals the changes design.ts's walk-back marks large with lines added", async () => {
  const labels = (JSON.parse(readFileSync(join(import.meta.dirname, "corpus", "solid-s", "expect.json"), "utf8")) as { labels: Record<string, { breach: boolean; file?: string }> }).labels;
  const { dir, shas } = buildCached(solidS);
  const { events } = await folded(dir);
  const breaches = events.filter((e) => e.rule === "large-file");
  assert.deepEqual([...new Set(events.map((e) => e.rule))].sort(), ["large-file", "no-test"], "the corpus has no tests: its code changes are no-test too");
  const want = Object.entries(labels).filter(([, l]) => l.breach).map(([id, l]) => `${shas[id]} ${l.file}`).sort();
  assert.deepEqual(breaches.map((e) => `${e.sha} ${e.path}`).sort(), want);
  assert.ok(breaches.every((e) => e.source === "proxy" && e.confidence === "likely"));
  // design.ts over git's own numstat, every non-merge commit oldest first, sizes today counted physically.
  const log = execFileSync("git", ["log", "--no-merges", "--reverse", "--numstat", "--format=@%H", "main"], { cwd: dir, encoding: "utf8" });
  const rows = log.split("@").slice(1).flatMap((c) => {
    const [sha, ...lines] = c.trim().split("\n");
    return lines.filter(Boolean).map((l) => {
      const [added, deleted, path] = l.split("\t");
      return { sha: sha!, path: path!, added: Number(added), deleted: Number(deleted) };
    });
  }).filter((r) => isSource(r.path));
  const physical = (p: string) => {
    try {
      const t = readFileSync(join(dir, p), "utf8");
      return t.split("\n").length - 1;
    } catch {
      return 0;
    }
  };
  const large = [...largeChanges(rows, physical)].filter((r) => r.added > 0).map((r) => `${r.sha} ${r.path}`).sort();
  assert.deepEqual(large, want);
});

// @req ARCH-30
test("folded, a merge that brings in one side commit has that commit's events under its sha, and one that brings in several has none", async () => {
  const r = new Repo();
  const T0 = Date.UTC(2026, 3, 1);
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  r.git("checkout", "-q", "-b", "one");
  const side = r.commit("feat: b", { "src/b.ts": "export const b = 1;\n" }, T0 + HOUR);
  r.git("checkout", "-q", "main");
  const merged = r.merge("one", "Merge branch 'one'", T0 + 2 * HOUR);
  r.git("checkout", "-q", "-b", "two");
  r.commit("feat: c", { "src/c.ts": "export const c = 1;\n" }, T0 + 3 * HOUR);
  r.commit("feat: d", { "src/d.ts": "export const d = 1;\n" }, T0 + 4 * HOUR);
  r.git("checkout", "-q", "main");
  const several = r.merge("two", "Merge branch 'two'", T0 + 5 * HOUR);
  const { db, events } = await folded(r.root);
  const posOf = (sha: string) => (db.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  assert.deepEqual(events.map((e) => `${e.pos} ${e.rule} ${e.sha} ${e.path}`), [`${posOf(merged)} no-test ${side} src/b.ts`]);
  assert.equal(posOf(several), posOf(merged) + 1, "the merge of two side commits was folded, with no events");
});

// @req ARCH-30
test("a fold stopped after every transaction writes the same events: what the events so far leave is read back from the rows", async () => {
  const { dir } = buildCached(tddGit);
  const [straight, restarted] = [await folded(dir), await folded(dir, true)];
  const rows = (x: Awaited<ReturnType<typeof folded>>) => x.events.map(({ lineage: _, ...e }) => JSON.stringify(e));
  assert.deepEqual(rows(restarted), rows(straight));
});

// ---------------------------------------------------------------- the overlay, resolved per request (pure)

const S = 1000;
const flag = (pos: number, rule: string, source: Source, subjects: number[], more: Partial<Candidate> = {}): Candidate => ({
  id: `${rule}@${pos}`, rule, family: rule === "large-file" ? "solid" : rule.startsWith("tests.") ? "tests" : "tdd", pos, sha: `sha${pos}`, source,
  confidence: source === "observed" ? "high" : source === "guardrail" ? "certain" : "likely", subjects, ...more,
});
const said = (pos: number, subject: number, source: Source, family = "tdd"): Verdict => ({ pos, family, subject, source });
const brief2 = (fs: readonly Flag[]) => fs.map((f) => `${f.pos} ${f.source} ${f.rule}: ${f.subjects.join(",")}`);

// @req ARCH-30 PRAC-31
test("precedence is observed > replayed > guardrail > proxy: a stronger source's verdict on a file's change, flagged or not, takes that file from a weaker one's flag; a flag left with no file goes", () => {
  assert.deepEqual(PRECEDENCE, ["observed", "replayed", "guardrail", "proxy"]);
  const flags = [
    flag(3, "no-test", "proxy", [1, 2, 3]),
    flag(3, NO_RED, "observed", [2], { basis: "observed in session s1" }),
    flag(3, "large-file", "proxy", [2]),
    flag(4, "no-test", "proxy", [5]),
    flag(2, "tests.not-skipped", "guardrail", [9]),
  ];
  // Session s1 was seen changing 1 (red first: no flag) and 2 (no red); nothing was seen of 3 or of commit 4.
  const out = resolve(flags, [said(3, 1, "observed"), said(3, 2, "observed")]);
  assert.deepEqual(brief2(out), ["2 guardrail tests.not-skipped: 9", "3 observed no-red: 2", "3 proxy large-file: 2", "3 proxy no-test: 3", "4 proxy no-test: 5"], "by commit, strongest first; design evidence is another question");
  assert.equal(out[1]!.basis, "observed in session s1");
  assert.ok(out.every((f) => !("origins" in f)));
  assert.deepEqual(brief2(resolve([flag(3, "no-test", "proxy", [1])], [said(3, 1, "observed")])), [], "every file seen: the proxy flag goes");
  assert.deepEqual(brief2(resolve([flag(3, "no-test", "proxy", [1])], [said(3, 1, "guardrail", "tests"), said(2, 1, "observed"), said(3, 1, "proxy")])), ["3 proxy no-test: 1"], "another family, another commit or the same source: it stays");
  assert.deepEqual(brief2(resolve([flag(3, "tests.not-skipped", "guardrail", [1])], [said(3, 1, "observed", "tests")])), [], "a stronger source in the same family");
  const two = resolve([flag(3, NO_RED, "observed", [1], { id: "b" }), flag(3, NO_RED, "observed", [2], { id: "a" })], []);
  assert.deepEqual(two.map((f) => f.id), ["a", "b"], "two sessions' flags at one commit, by id");
});

// @req PRAC-31
test("replay verdicts as evidence: red-then-green clears the commit's git-proxy TDD flags, already passed and did not pass are a filled replayed flag, the rest no flag; observed outranks it", () => {
  const flags = [
    flag(3, "no-test", "proxy", [1, 2]),
    flag(3, "test-after", "proxy", [7], { origins: new Map([[7, 1]]) }),
    flag(3, "large-file", "proxy", [2]),
    flag(3, "tests.not-skipped", "guardrail", [9], { family: "tests" }),
    flag(4, "no-test", "proxy", [5]),
    flag(5, "no-test", "proxy", [6]),
    flag(6, "no-test", "proxy", [8]),
  ];
  const run = (pos: number, verdict: string, subjects: number[]) => ({ pos, sha: `s${pos}`, verdict, subjects });
  const out = replayed(flags, [run(3, "red-then-green", [1, 2]), run(4, "tests already passed without the change", [5, 4]), run(5, "inconclusive: a test run hung", [6]), run(6, "not runnable: dependencies differ", [8])]);
  assert.deepEqual(brief2(out.flags), ["3 proxy large-file: 2", "3 guardrail tests.not-skipped: 9", "5 proxy no-test: 6", "6 proxy no-test: 8", "4 replayed replayed: 4,5"], "the TDD proxies at 3 and 4 go; the design and guardrail evidence stays; 5 and 6 are no flag");
  const filled = out.flags.at(-1)!;
  assert.deepEqual([filled.id, filled.family, filled.confidence, filled.basis], [hashFid(REPLAYED, "s4"), "tdd", "high", "replayed: tests already passed without the change"]);
  assert.deepEqual(out.verdicts, [said(3, 1, "replayed"), said(3, 2, "replayed"), said(4, 4, "replayed"), said(4, 5, "replayed")]);
  assert.deepEqual(brief2(replayed([], [run(2, "tests did not pass at the commit", [3])]).flags), ["2 replayed replayed: 3"]);
  assert.deepEqual(replayed([], [run(2, "tests did not pass at the commit", [])]).flags, [], "a commit with no code: nothing to flag");
  // Observed outranks it: a session seen making commit 4's change of 5 takes 5 from the replayed flag.
  assert.deepEqual(brief2(resolve(out.flags, [...out.verdicts, said(4, 5, "observed")]).filter((f) => f.pos === 4)), ["4 replayed replayed: 4"]);
  assert.deepEqual(brief2(resolve([flag(3, "no-test", "proxy", [1]), flag(3, NO_RED, "observed", [1])], [said(3, 1, "replayed"), said(3, 1, "observed")])), ["3 observed no-red: 1"], "an observed flag stays over a replayed verdict");
});

// @req PRAC-31
test("a replay of a commit with a test-after keeps that evidence as the replayed flag: its files join the flag with their origins, so a test-only commit replayed as already passed is still flagged", () => {
  const run = (pos: number, verdict: string, subjects: number[]) => ({ pos, sha: `s${pos}`, verdict, subjects });
  const after = flag(3, "test-after", "proxy", [7, 8], { origins: new Map([[7, 1]]) });
  // A test-only commit: no code changed, so the run's own subjects are empty.
  const out = replayed([after], [run(3, "tests already passed without the change", [])]);
  assert.deepEqual(brief2(out.flags), ["3 replayed replayed: 7,8"], "the proxy goes, its files stay flagged as replayed");
  assert.deepEqual([...(out.flags[0] as Candidate).origins!], [[7, 1]], "each file keeps the change its test-after speaks to");
  assert.deepEqual(out.verdicts, [], "the replay says nothing of the earlier changes themselves");
  // Its origin's observed evidence still outranks it there, as it does the test-after.
  assert.deepEqual(brief2(resolve(out.flags, [said(1, 7, "observed")])), ["3 replayed replayed: 8"]);
  // With code changed too, and did not pass: one flag on both.
  const both = replayed([after, flag(3, "no-test", "proxy", [2])], [run(3, "tests did not pass at the commit", [2])]);
  assert.deepEqual(brief2(both.flags), ["3 replayed replayed: 2,7,8"]);
  assert.deepEqual(both.verdicts, [said(3, 2, "replayed")]);
  // A file both changed here and named by the test-after is named once; a test-after whose no-test is below the horizon has no origins.
  const unknown = replayed([flag(3, "test-after", "proxy", [2, 9])], [run(3, "tests already passed without the change", [2])]);
  assert.deepEqual(brief2(unknown.flags), ["3 replayed replayed: 2,9"]);
  assert.equal("origins" in unknown.flags[0]!, false);
  // Red-then-green clears it as before.
  assert.deepEqual(replayed([after], [run(3, "red-then-green", [])]).flags, []);
});

// @req ARCH-30
test("a test-after speaks to the change its code's no-test was made in: that commit's stronger evidence and its refactor exclusion take the file from it", () => {
  const after = flag(9, "test-after", "proxy", [1, 2, 3], { origins: new Map([[1, 4], [2, 5], [3, 6]]) });
  assert.deepEqual(brief2(resolve([after], [said(4, 1, "observed"), said(9, 2, "observed")])), ["9 proxy test-after: 2,3"], "seen at 4 (its origin), not at 9");
  const kept = withoutRefactors([flag(5, "no-test", "proxy", [2]), flag(6, "no-test", "proxy", [3]), after], (pos) => pos === 5);
  assert.deepEqual(brief2(resolve(kept, [])), ["6 proxy no-test: 3", "9 proxy test-after: 1,3"], "5 was a refactor: its no-test goes, and so does the test-after of its code");
  assert.deepEqual(brief2(withoutRefactors([flag(5, "no-test", "proxy", [2]), flag(5, "large-file", "proxy", [2]), flag(5, "tests.not-skipped", "guardrail", [7])], () => true)), ["5 proxy large-file: 2", "5 guardrail tests.not-skipped: 7"], "the exclusion is the TDD proxies' alone");
  assert.deepEqual(withoutRefactors([flag(9, "test-after", "proxy", [1], { origins: new Map([[1, 5]]) })], (pos) => pos === 5), [], "a test-after left with no file goes");
  assert.deepEqual(brief2(resolve(withoutRefactors([flag(9, "test-after", "proxy", [1])], () => true), [])), ["9 proxy test-after: 1"], "with its no-test unknown (below the horizon), no refactor takes it");
});

// @req ARCH-30
test("the refactor exclusion: every changed source file fully covered in the as-of report (lines, and branches when measured), or a refactor subject prefix", () => {
  const full = { linesTotal: 10, linesHit: 10, branchesTotal: 4, branchesHit: 4 };
  assert.equal(fullyCovered(full), true);
  assert.equal(fullyCovered({ ...full, branchesTotal: 0, branchesHit: 0 }), true, "branches not measured");
  assert.equal(fullyCovered({ ...full, linesHit: 9 }), false);
  assert.equal(fullyCovered({ ...full, branchesHit: 3 }), false);
  const covered = (p: string) => p !== "src/b.ts";
  assert.equal(refactorOf("change a", ["src/a.ts"], covered), true);
  assert.equal(refactorOf("change a and b", ["src/a.ts", "src/b.ts"], covered), false, "one file short of full");
  assert.equal(refactorOf("refactor(core)!: b", ["src/b.ts"], covered), true, "the prefix");
  assert.equal(refactorOf(null, [], covered), false, "no source file: nothing to judge");
  assert.equal(REFACTOR.test("Refactor: x"), true);
});

// @req ARCH-30 PRAC-7
test("a task's work item: its steps from the prompt after the session's last code change before it, to its own next prompt", () => {
  const steps: Step[] = [editStep(1 * S, "test/a.test.ts"), editStep(2 * S, "src/a.ts"), editStep(4 * S, "test/b.test.ts"), runStep(5 * S, false), editStep(7 * S, "src/b.ts"), runStep(8 * S, true), editStep(10 * S, "src/c.ts")];
  const at = (xs: Step[]) => xs.map((s) => s.at / S);
  // Prompts at 0, 3, 6 and 9: the task at 6 began its work item at 3 (the task at 0 changed code; the one at 3 didn't).
  assert.deepEqual(at(workItem(steps, [0, 3 * S, 6 * S, 9 * S], 6 * S)), [4, 5, 7, 8]);
  assert.deepEqual(at(workItem(steps, [0, 3 * S, 6 * S, 9 * S], 0)), [1, 2], "the session's first task");
  assert.deepEqual(at(workItem(steps, [0, 3 * S, 6 * S, 9 * S], 9 * S)), [10], "the last task runs on");
});

// @req ARCH-30 PRAC-7
test("observed TDD at a commit: the episodes that changed its source files in their windows, each file flagged when an episode changing it had no failing test first", () => {
  const steps: Step[] = [
    editStep(1 * S, "test/a.test.ts"), runStep(2 * S, false), editStep(3 * S, "src/a.ts"), // red first
    editStep(4 * S, "test/b.test.ts"), editStep(5 * S, "src/b.ts"), editStep(5 * S + 500, "src/a.ts"), runStep(6 * S, true), // a test first, never seen failing
    runStep(7 * S, true), editStep(8 * S, "src/c.ts"), runStep(9 * S, true), // under green, ends green: a refactor
    editStep(10 * S, "src/d.ts"), editStep(11 * S, "docs/x.md"), // under green, never verified: no refactor
  ];
  const c = { at: 20 * S, files: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"] };
  assert.deepEqual(observedAt(steps, c, () => -Infinity), [
    { path: "src/a.ts", flagged: true },
    { path: "src/b.ts", flagged: true },
    { path: "src/c.ts", flagged: false },
    { path: "src/d.ts", flagged: true },
  ], "a's second episode had no red; e was never changed");
  // a's window starts after its previous landed commit: at 5 s, both its edits are before it (5.5 s is in second 5); at 4 s, the second is in it.
  assert.deepEqual(observedAt(steps, { ...c, files: ["src/a.ts"] }, () => 5 * S), [], "5.5 s is in second 5: not after the commit at 5");
  assert.deepEqual(observedAt(steps, { ...c, files: ["src/a.ts"] }, () => 4 * S), [{ path: "src/a.ts", flagged: true }]);
  assert.deepEqual(observedAt(steps, { at: 3 * S, files: ["src/a.ts"] }, () => -Infinity), [{ path: "src/a.ts", flagged: false }], "only edits up to the commit's second");
  assert.deepEqual(observedAt(steps, { at: 20 * S, files: ["src/b.ts"] }, () => -Infinity), [{ path: "src/b.ts", flagged: true }]);
});

// ---------------------------------------------------------------- the overlay over the stores

/** The main store as ingest and the task linker leave it for `root`. */
function storeOf(root: string, cfg = { ...DEFAULTS, deploy: "tag:none-*" }) {
  const db = openStore(":memory:");
  ingestGit(db, root, cfg);
  ingestReports(db, root, cfg);
  linkTasks(db, root);
  return db;
}
const lastPos = (h: DatabaseSync) => (h.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
const eventRows = (h: DatabaseSync) => h.prepare("select count(*) as n, max(rowid) as id from finding_events").get();

// @req ARCH-30
test("the as-of report: at a commit, each report's newest version mapped to it or earlier on the first-parent line; a working-tree run (no mapped commit) and a later version are never used", () => {
  const db = openStore(":memory:");
  const version = (path: string, hash: string, at: number, mapped: string | null, files: [string, number, number][]) => {
    db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, 'coverage')").run(path, hash, at);
    db.prepare("insert into report_commits (report, sha, mapped_sha) values (?, ?, ?)").run(`${path}@${hash.slice(0, 12)}`, mapped ? null : "w+abc", mapped);
    for (const [file, total, hit] of files) db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values (?, ?, ?, ?, ?)").run(`${path}@${hash.slice(0, 12)}`, file, total, hit, at);
  };
  version("unit.info", "aaaaaaaaaaaaaaaa", 1, "c1", [["src/a.ts", 10, 10], ["src/b.ts", 10, 5]]);
  version("unit.info", "bbbbbbbbbbbbbbbb", 2, "c3", [["src/a.ts", 10, 9], ["src/b.ts", 10, 10]]);
  version("unit.info", "cccccccccccccccc", 3, "c3", [["src/a.ts", 10, 8]]);
  version("unit.info", "dddddddddddddddd", 4, null, [["src/a.ts", 10, 10]]);
  version("e2e.info", "eeeeeeeeeeeeeeee", 5, "c2", [["src/c.ts", 4, 4]]);
  version("unit.info", "ffffffffffffffff", 6, "gone", [["src/a.ts", 10, 10]]);
  db.prepare("insert into test_reports (path, hash, at, kind) values ('junit.xml', '0000000000000000', 7, 'tests')").run();
  db.prepare("insert into report_commits (report, sha, mapped_sha) values ('junit.xml@000000000000', 'c4', 'c4')").run();
  const pos = new Map([["c1", 1], ["c2", 2], ["c3", 3], ["c4", 4]]);
  const at = asOf(db, (sha) => pos.get(sha) ?? null);
  const hit = (p: number, f: string) => at(p, f)?.linesHit ?? null;
  assert.deepEqual([hit(0, "src/a.ts"), hit(1, "src/a.ts"), hit(2, "src/a.ts"), hit(3, "src/a.ts"), hit(9, "src/a.ts")], [null, 10, 10, 8, 8], "c3's newest version, not the working-tree run or a commit History doesn't hold");
  assert.deepEqual([hit(2, "src/b.ts"), hit(3, "src/b.ts")], [5, null], "a file the as-of version doesn't list isn't covered there");
  assert.deepEqual([hit(1, "src/c.ts"), hit(2, "src/c.ts"), hit(4, "src/c.ts")], [null, 4, 4], "each report path has its own as-of version");
  assert.deepEqual(at(4, "src/c.ts"), { linesTotal: 4, linesHit: 4, branchesTotal: 0, branchesHit: 0 });
});

// @req ARCH-30 DEF-6
test("the overlay over the git-proxy TDD corpus: the refactor exclusion, at request time, takes the fully covered refactors' no-test and only theirs; finding_events and inputs_version stay as they were", async () => {
  const labels = (JSON.parse(readFileSync(join(import.meta.dirname, "corpus", "tdd-git", "expect.json"), "utf8")) as { labels: Record<string, { label: string; rule?: string }> }).labels;
  const { dir, shas } = buildCached(tddGit);
  const { db: h } = await folded(dir);
  const store = storeOf(dir);
  const [rows, version] = [eventRows(h), inputsVersion(store, h)];
  const flags = evidenceOf(store, h, dir, { from: 0, to: lastPos(h) });
  const stepOf = new Map(Object.entries(shas).map(([id, sha]) => [sha, id]));
  const verdict = new Map<string, string>();
  for (const f of flags.filter((x) => x.rule === "no-test")) verdict.set(stepOf.get(f.sha)!, "no-test");
  for (const f of flags.filter((x) => x.rule === "test-after"))
    for (const s of f.subjects) {
      const was = flags.filter((x) => x.rule === "no-test" && x.subjects.includes(s) && x.pos < f.pos).at(-1)!;
      verdict.set(stepOf.get(was.sha)!, "test-after");
    }
  const wrong = Object.entries(labels).filter(([id, l]) => (verdict.get(id) ?? null) !== (l.rule ?? null));
  assert.deepEqual(wrong.map(([id, l]) => `${id} ${l.label}: ${verdict.get(id) ?? "none"}`), [], "every label, the refactor-covered ones none now");
  assert.ok(flags.every((f) => f.source === "proxy" && f.confidence === "likely"), "no session was observed");
  assert.deepEqual(eventRows(h), rows, "nothing written to finding_events");
  assert.equal(inputsVersion(store, h), version);
});

// @req ARCH-30 PRAC-7
test("observed TDD through task_commits: a session seen making a commit speaks for its files over the git proxies (its no-test and the later test-after go), and one seen changing code with no failing test first is a flag, high, \"observed in session …\"", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 3, 1);
  const spec = (k: string, rev: number) => `import { ${k} } from "../src/${k}.ts";\nexport const t${rev} = ${k};\n`;
  r.commit("feat: a, b and c", { "src/a.ts": "export const a = 0;\n", "src/b.ts": "export const b = 0;\n", "src/c.ts": "export const c = 0;\n", "test/a.test.ts": spec("a", 0) }, T);
  const c1 = r.commit("feat: a is 1", { "src/a.ts": "export const a = 1;\n" }, T + HOUR);
  const c2 = r.commit("test: a is 1", { "test/a.test.ts": spec("a", 1) }, T + 2 * HOUR);
  const c3 = r.commit("feat: b is 1, and d, with b's test", { "src/b.ts": "export const b = 1;\n", "src/d.ts": "export const d = 1;\n", "test/b.test.ts": spec("b", 1) }, T + 3 * HOUR);
  const c4 = r.commit("feat: c is 1", { "src/c.ts": "export const c = 1;\n" }, T + 4 * HOUR);
  r.git("rm", "-q", "src/d.ts");
  const c5 = r.commit("chore: d goes", {}, T + 5 * HOUR);
  const h = await prepared(r.root);
  foldAll(h, r.root, 0, lastPos(h));
  const quiet = evidenceOf(storeOf(r.root), h, r.root, { from: 0, to: lastPos(h) });
  const pathsOf = (f: Flag) => f.subjects.map((s) => filesAt(h, f.pos).get(s)).sort().join(",");
  const name = new Map([[c1, "c1"], [c2, "c2"], [c3, "c3"], [c4, "c4"], [c5, "c5"]]);
  const said = (fs: Flag[]) => fs.map((f) => `${name.get(f.sha)} ${f.source} ${f.rule}: ${pathsOf(f)}`);
  assert.deepEqual(said(quiet), ["c1 proxy no-test: src/a.ts", "c2 proxy test-after: src/a.ts", "c4 proxy no-test: src/c.ts"], "with no session seen, the proxies");
  // s1: a failing test, then a's code, then green; the test is committed later (c2). s2: b's code first, then its test.
  const store = storeOf(r.root);
  let n = 0;
  const runAt = (session: string, at: number, name: string, trigger: string, outcome = "ok") =>
    store.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values (?, 'tool', ?, ?, ?, ?, ?)").run(`r${++n}`, name, session, at, outcome, trigger);
  store.prepare("insert into prompts (session, at, text) values ('s1', ?, 'a should be 1'), ('s2', ?, 'b should be 1')").run(T + HOUR - 600_000, T + 3 * HOUR - 600_000);
  runAt("s1", T + HOUR - 500_000, "Edit", `${r.root}/test/a.test.ts`);
  runAt("s1", T + HOUR - 400_000, "Bash", "npm test", "error");
  runAt("s1/agent-x", T + HOUR - 300_000, "Write", `${r.root}/src/a.ts`);
  runAt("s1", T + HOUR - 200_000, "Bash", "npm test");
  runAt("s1", T + HOUR - 150_000, "Bash", "npm test | tail -3", "error"); // its result can't be known: no step
  runAt("s2", T + 3 * HOUR - 500_000, "Edit", `${r.root}/src/b.ts`);
  runAt("s2", T + 3 * HOUR - 450_000, "Write", `${r.root}/src/d.ts`); // a new file: no landed commit before it
  runAt("s2", T + 3 * HOUR - 400_000, "Edit", `${r.root}/test/b.test.ts`);
  runAt("s2", T + 3 * HOUR - 300_000, "Bash", "npm test");
  runAt("s2", T + 3 * HOUR - 250_000, "Edit", "/elsewhere/src/b.ts"); // another folder's file: not this repo's
  // s3 changes d, then d goes in c5: a deleted file has no identity at c5 to speak of.
  store.prepare("insert into prompts (session, at, text) values ('s3', ?, 'd goes')").run(T + 5 * HOUR - 600_000);
  runAt("s3", T + 5 * HOUR - 500_000, "Edit", `${r.root}/src/d.ts`);
  linkTasks(store, r.root);
  assert.deepEqual(store.prepare("select sha, task from task_commits order by sha").all().map((x) => (x as { sha: string }).sha).sort(), [c1, c3, c5].sort());
  // A coverage report mapped to a commit History doesn't hold is never the as-of report.
  store.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', '0123456789abcdef', 1, 'coverage')").run();
  store.prepare("insert into report_commits (report, sha, mapped_sha) values ('lcov.info@0123456789ab', 'x', 'not-in-history')").run();
  const flags = evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) });
  assert.deepEqual(said(flags), ["c3 observed no-red: src/b.ts,src/d.ts", "c4 proxy no-test: src/c.ts"]);
  const seen = flags[0]!;
  assert.deepEqual([seen.confidence, seen.basis], ["high", "observed in session s2"]);
  // The range asked for: (A, B]. Only c2 in it: its test-after still speaks to c1's change, which s1 was seen making red first.
  const pos2 = (h.prepare("select pos from commits_pos where sha = ?").get(c2) as { pos: number }).pos;
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: pos2 - 1, to: pos2 })), []);
  assert.deepEqual(said(evidenceOf(storeOf(r.root), h, r.root, { from: pos2 - 1, to: pos2 })), ["c2 proxy test-after: src/a.ts"]);
  // With c1's no-test below the horizon (gone from history.db), nothing tells what c2's test-after speaks to: it stays.
  h.exec(`delete from finding_event_subjects where event_id in (select id from finding_events where rule = 'no-test' and sha = '${c1}'); delete from finding_events where rule = 'no-test' and sha = '${c1}'`);
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: pos2 - 1, to: pos2 })), ["c2 proxy test-after: src/a.ts"]);
  // A commit the main store no longer holds (past its 20,000): no subject or files to call it a refactor, so its no-test stays.
  store.prepare("delete from commits where sha = ?").run(c4);
  store.prepare("delete from commit_files where sha = ?").run(c4);
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: pos2, to: lastPos(h) })), ["c3 observed no-red: src/b.ts,src/d.ts", "c4 proxy no-test: src/c.ts"]);
});

// @req PRAC-31
test("replayed TDD through replay_runs: per commit its newest finished run, read per request as source replayed over the git proxies, never written to finding_events", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 3, 1);
  const spec = (k: string, rev: number) => `import { ${k} } from "../src/${k}.ts";\nexport const t${rev} = ${k};\n`;
  r.commit("feat: a, b and c", { "src/a.ts": "export const a = 0;\n", "src/b.ts": "export const b = 0;\n", "src/c.ts": "export const c = 0;\n", "test/a.test.ts": spec("a", 0) }, T);
  const c1 = r.commit("feat: a is 1", { "src/a.ts": "export const a = 1;\n" }, T + HOUR);
  const c2 = r.commit("test: a is 1", { "test/a.test.ts": spec("a", 1) }, T + 2 * HOUR);
  const c3 = r.commit("feat: b is 1, and d, with b's test", { "src/b.ts": "export const b = 1;\n", "src/d.ts": "export const d = 1;\n", "test/b.test.ts": spec("b", 1) }, T + 3 * HOUR);
  const c4 = r.commit("feat: c is 1", { "src/c.ts": "export const c = 1;\n" }, T + 4 * HOUR);
  r.git("rm", "-q", "src/d.ts");
  const c5 = r.commit("feat: c is 2, and d goes", { "src/c.ts": "export const c = 2;\n", "test/c.test.ts": spec("c", 2) }, T + 5 * HOUR);
  const h = await prepared(r.root);
  foldAll(h, r.root, 0, lastPos(h));
  const store = storeOf(r.root);
  const name = new Map([[c1, "c1"], [c2, "c2"], [c3, "c3"], [c4, "c4"], [c5, "c5"]]);
  const said = (fs: Flag[]) => fs.map((f) => `${name.get(f.sha)} ${f.source} ${f.rule}: ${f.subjects.map((s) => filesAt(h, f.pos).get(s)).sort().join(",")}`);
  const before = [eventRows(h), inputsVersion(store, h)];
  const ran = (sha: string, verdict: string, command = "c") => {
    const key = { sha, commandHash: command.repeat(64), lockfileHash: "" };
    startRun(h, key, T);
    endRun(h, key, { state: "done", verdict, red: 0, green: 0, tests: 1 }, T);
  };
  ran(c2, "tests did not pass at the commit");
  ran(c2, "red-then-green", "d");
  ran(c3, "tests already passed without the change");
  ran(c4, "not runnable: dependencies differ");
  ran(c5, "tests did not pass at the commit");
  startRun(h, { sha: c1, commandHash: "c".repeat(64), lockfileHash: "" }, T);
  const flags = evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) });
  assert.deepEqual(said(flags), ["c1 proxy no-test: src/a.ts", "c3 replayed replayed: src/b.ts,src/d.ts", "c4 proxy no-test: src/c.ts", "c5 replayed replayed: src/c.ts"], "c2's newest run is red-then-green: its test-after goes; c3 already passed; c4 can't run; c5's tests didn't pass (the d it deleted has no identity there); c1's run is still running");
  assert.equal(flags[1]!.basis, "replayed: tests already passed without the change");
  assert.deepEqual(eventRows(h), before[0], "nothing written to finding_events");
  assert.notEqual(inputsVersion(store, h), before[1], "the runs moved inputs_version");
});


// @req ARCH-30 PRAC-7
test("observed TDD reaches work landed by a merge: the merge is linked through its side commits' files, and its session's verdict takes the side commit's proxy flag", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 4, 1);
  r.commit("feat: a", { "src/a.ts": "export const a = 0;\n" }, T);
  r.git("checkout", "-q", "-b", "feature");
  const b = r.commit("feat: b", { "src/b.ts": "export const b = 0;\n" }, T + HOUR);
  r.git("checkout", "-q", "main");
  const m = r.merge("feature", "merge feature", T + 2 * HOUR);
  const h = await prepared(r.root);
  foldAll(h, r.root, 0, lastPos(h));
  const store = storeOf(r.root);
  assert.deepEqual(evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) }).map((f) => [f.sha, f.source, f.rule]), [[b, "proxy", "no-test"]], "the side commit's own events, at the merge");
  store.prepare("insert into prompts (session, at, text) values ('s1', ?, 'add b')").run(T + HOUR - 600_000);
  store.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values ('r1', 'tool', 'Write', 's1', ?, 'ok', ?)").run(T + HOUR - 500_000, `${r.root}/src/b.ts`);
  linkTasks(store, r.root);
  assert.deepEqual(evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) }).map((f) => [f.sha, f.source, f.rule]), [[m, "observed", "no-red"]]);
});

// @req ARCH-30 PRAC-7
test("observed no-red at a commit at or below A stays out of (A, B], though it still takes a later test-after there; an unlanded commit of the file between the edit and the commit leaves the file's window as it was", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 5, 1);
  const spec = (rev: number) => `import { a } from "../src/a.ts";\nexport const t${rev} = a;\n`;
  r.commit("feat: a", { "src/a.ts": "export const a = 0;\n", "test/a.test.ts": spec(0) }, T);
  const c1 = r.commit("feat: a is 1", { "src/a.ts": "export const a = 1;\n" }, T + HOUR);
  const c2 = r.commit("test: a is 1", { "test/a.test.ts": spec(1) }, T + 2 * HOUR);
  const h = await prepared(r.root);
  foldAll(h, r.root, 0, lastPos(h));
  const store = storeOf(r.root);
  // s1 changes a's code with no test run at all: no failing test first.
  store.prepare("insert into prompts (session, at, text) values ('s1', ?, 'a should be 1')").run(T + HOUR - 600_000);
  store.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values ('r1', 'tool', 'Edit', 's1', ?, 'ok', ?)").run(T + HOUR - 500_000, `${r.root}/src/a.ts`);
  linkTasks(store, r.root);
  const name = new Map([[c1, "c1"], [c2, "c2"]]);
  const said = (fs: Flag[]) => fs.map((f) => `${name.get(f.sha)} ${f.source} ${f.rule}: ${f.subjects.map((s) => filesAt(h, f.pos).get(s)).join(",")}`);
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) })), ["c1 observed no-red: src/a.ts"], "c2's test-after speaks to c1's change, which s1 was seen making");
  const pos1 = (h.prepare("select pos from commits_pos where sha = ?").get(c1) as { pos: number }).pos;
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: pos1, to: lastPos(h) })), [], "c1 is at A: its no-red isn't in (A, B]");
  // A commit of a.ts on a branch that never landed, after s1's edit and before c1: not the file's previous landed commit.
  store.prepare("insert into commits (sha, at, authored_at, subject, landed) values ('unlanded', ?, ?, 'wip: a', 0)").run(T + HOUR - 100_000, T + HOUR - 100_000);
  store.prepare("insert into commit_files (sha, path) values ('unlanded', 'src/a.ts')").run();
  assert.deepEqual(said(evidenceOf(store, h, r.root, { from: 0, to: lastPos(h) })), ["c1 observed no-red: src/a.ts"]);
});

// @req ARCH-30
test("the as-of coverage of a file two reports list: the one that covers it fully, though the other's version is newer", () => {
  const db = openStore(":memory:");
  const version = (path: string, hash: string, at: number, mapped: string, file: string, total: number, hit: number) => {
    db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, 'coverage')").run(path, hash, at);
    db.prepare("insert into report_commits (report, sha, mapped_sha) values (?, ?, ?)").run(`${path}@${hash.slice(0, 12)}`, mapped, mapped);
    db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values (?, ?, ?, ?, ?)").run(`${path}@${hash.slice(0, 12)}`, file, total, hit, at);
  };
  version("unit.info", "aaaaaaaaaaaaaaaa", 1, "c1", "src/a.ts", 10, 10);
  version("e2e.info", "bbbbbbbbbbbbbbbb", 2, "c2", "src/a.ts", 10, 4);
  const at = asOf(db, (sha) => ({ c1: 1, c2: 2 })[sha] ?? null);
  assert.equal(at(2, "src/a.ts")?.linesHit, 10, "unit.info covers it fully at c1; e2e.info's newer c2 version only partly");
  assert.equal(at(2, "src/b.ts"), null);
});

// @req PRAC-7 ARCH-30
test("one builder of PRAC-7's steps and one work-item boundary: the practices and History's observed TDD both read a session's calls through stepsOf and start a work item with workStart", () => {
  const calls = [
    { at: 1 * S, name: "Bash", trigger: "npm test", outcome: "error" },
    { at: 1 * S, name: "Edit", trigger: "/r/test/a.test.ts", outcome: "ok" }, // an edit at the same time as a run comes first
    { at: 2 * S, name: "Write", trigger: "/elsewhere/src/x.ts", outcome: "ok" },
    { at: 3 * S, name: "Bash", trigger: "echo 1 > src/b.ts && npm test", outcome: "ok" },
    { at: 4 * S, name: "Bash", trigger: "npm test | tail -1", outcome: "ok" }, // its result can't be known
    { at: 5 * S, name: "Edit", trigger: "/r/test/fixtures/u.json", outcome: "ok" }, // beside the tests, not a test
    { at: 6 * S, name: "Read", trigger: "/r/src/a.ts", outcome: "ok" },
    { at: 7 * S, name: "Edit", trigger: null, outcome: "ok" },
  ];
  const steps = stepsOf(calls, (f) => (f.startsWith("/r/") ? f.slice(3) : f.startsWith("/") ? null : f));
  assert.deepEqual(steps.map((s) => [s.at / S, s.edit ?? `run ${s.passed}`, s.path]), [
    [1, "test", "test/a.test.ts"],
    [1, "run false", null],
    [3, "code", "src/b.ts"],
    [3, "run true", null],
    [5, "other", "test/fixtures/u.json"],
  ]);
  assert.equal(workStart([0, 3 * S, 6 * S], undefined), -Infinity, "no code change before: the session's start");
  assert.equal(workStart([0, 3 * S, 6 * S], 2 * S), 3 * S, "the prompt after the last code change");
  assert.equal(workStart([0, 3 * S, 6 * S], 7 * S), Infinity, "none after it");
});

// @req ARCH-30
test("evidence's decisions are pure: the as-of version of each report and the one that wins for a file, and when a session's flagged files make a no-red flag", () => {
  const v = (path: string, pos: number, at: number) => ({ path, pos, at, report: `${path}@${pos}.${at}` });
  const rows: Record<string, Covered> = { "u@1.1": { linesTotal: 2, linesHit: 2, branchesTotal: 0, branchesHit: 0 }, "e@2.5": { linesTotal: 2, linesHit: 1, branchesTotal: 0, branchesHit: 0 }, "u@3.2": { linesTotal: 2, linesHit: 0, branchesTotal: 0, branchesHit: 0 } };
  const versions = [v("u", 1, 1), v("e", 2, 5), v("u", 3, 2), v("u", 3, 3), v("e", 2, 4)].sort(newestFirst);
  assert.deepEqual(versions.map((x) => x.report), ["u@3.3", "u@3.2", "e@2.5", "e@2.4", "u@1.1"], "by commit, then by time");
  const at = (pos: number) => asOfCoverage(versions, pos, (r) => rows[r])?.linesHit ?? null;
  assert.deepEqual([at(0), at(1), at(2), at(3)], [null, 2, 2, 1], "at 3: u's newest version doesn't list the file, e's lists it partly");
  const commit = { pos: 5, sha: "abc" };
  assert.deepEqual(noRed(commit, "s1:7", [3, 1], 4), [{ id: hashFid(NO_RED, "abc", "s1:7"), rule: NO_RED, family: "tdd", pos: 5, sha: "abc", source: "observed", confidence: "high", subjects: [1, 3], basis: "observed in session s1" }]);
  assert.deepEqual(noRed(commit, "s1:7", [], 4), [], "nothing flagged");
  assert.deepEqual(noRed(commit, "s1:7", [1], 5), [], "at or below A");
});
