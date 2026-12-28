// The simulated project's build layer (DEF-6): a declared scenario becomes a real git repository
// through one deterministic `git fast-import` stream, cached by content hash.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { after } from "node:test";
import { CACHE_DIR, cached, contentKey } from "./sim/build/cache.ts";
import { fastImport, type StreamCommit, stream } from "./sim/build/fastimport.ts";
import { BUILD_SOURCES, build, buildCached, keyOf } from "./sim/build/scenario.ts";
import { scenario, type Step } from "./sim/scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "./sim/time.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "wit-sim-build-")));
after(() => rmSync(scratch, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(scratch, `r${n++}`);
const git = (dir: string, ...args: string[]) => String(execFileSync("git", args, { cwd: dir, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } })).trim();

const T0 = NOW - 3 * DAY;
const FEATURE = { "src/f.ts": "export const f = 2;\n", "link": { mode: "120000", content: "src/a.ts" } } as const;
// A merge's tree starts from its first parent: the stream names what the merge brings in.
const COMMITS: StreamCommit[] = [
  { mark: 1, branch: "main", at: T0, msg: "chore: start", parents: [], files: { "src/a.ts": "export const a = 1;\n", "bin/run": { mode: "100755", content: "#!/bin/sh\necho hi\n" }, "src/name with space.ts": "x\n", "src/\"odd\"\\name.ts": "q\n" } },
  { mark: 2, branch: "feature/f", at: T0 + HOUR, msg: "feat: f\n\nCo-Authored-By: Claude <noreply@anthropic.com>", parents: [1], files: FEATURE },
  { mark: 3, branch: "main", at: T0 + 2 * HOUR, msg: "fix: a", parents: [1], files: { "src/a.ts": "export const a = 3;\n", "src/name with space.ts": null, "src/\"odd\"\\name.ts": null } },
  { mark: 4, branch: "main", at: T0 + 3 * HOUR, msg: "Merge branch 'feature/f'", parents: [3, 2], files: FEATURE },
];
const TAGS = [{ name: "v1.0.0", mark: 3, at: T0 + 2 * HOUR + 60_000, message: "Release v1.0.0" }, { name: "light", mark: 1 }];

// @req DEF-6
test("the fast-import stream is deterministic: the same commits, branches and tags give the same HEAD twice, with the declared dates, messages, modes, parents and tags", () => {
  const s = stream(COMMITS, TAGS);
  assert.equal(stream(COMMITS, TAGS), s);
  const [a, b] = [fresh(), fresh()];
  fastImport(a, s);
  fastImport(b, s);
  assert.equal(git(a, "rev-parse", "HEAD"), git(b, "rev-parse", "HEAD"));
  assert.equal(git(a, "symbolic-ref", "HEAD"), "refs/heads/main");
  assert.equal(git(a, "log", "--first-parent", "--format=%at %ct %s", "main"), [T0 + 3 * HOUR, T0 + 2 * HOUR, T0].map((t) => `${t / 1000} ${t / 1000} ${COMMITS.find((c) => c.at === t)!.msg}`).join("\n"));
  assert.equal(git(a, "log", "-1", "--format=%(trailers:key=Co-Authored-By,valueonly)", "feature/f"), "Claude <noreply@anthropic.com>");
  assert.equal(git(a, "rev-list", "--parents", "-1", "main").split(" ").length, 3, "the merge has two parents");
  assert.equal(git(a, "ls-tree", "-r", "main", "--format=%(objectmode) %(path)"), ["100755 bin/run", "120000 link", "100644 src/a.ts", "100644 src/f.ts"].join("\n"));
  assert.equal(git(a, "show", "main:src/a.ts"), "export const a = 3;");
  assert.equal(git(a, "ls-tree", "-r", "--name-only", "main~1", "src"), 'src/a.ts');
  assert.match(git(a, "ls-tree", "-r", "--name-only", "-z", "main~2"), /src\/"odd"\\name\.ts/, "a quoted path is written as named");
  assert.equal(git(a, "cat-file", "-t", "refs/tags/v1.0.0"), "tag", "a tag with a message is annotated");
  assert.equal(git(a, "cat-file", "-t", "refs/tags/light"), "commit", "a tag without one is lightweight");
  assert.equal(git(a, "for-each-ref", "--format=%(taggerdate:unix) %(contents:subject)", "refs/tags/v1.0.0"), `${(T0 + 2 * HOUR + 60_000) / 1000} Release v1.0.0`);
  assert.equal(git(a, "rev-parse", "v1.0.0^{commit}"), git(a, "rev-parse", "main^1"));
  assert.equal(git(a, "status", "--porcelain"), "", "the working tree is HEAD's");
});

// @req DEF-6
test("builds are cached by content hash under test-results/sim-cache: the same key gives the same folder without building again, and a folder appears whole or not at all", () => {
  assert.equal(CACHE_DIR, resolve(import.meta.dirname, "../../../test-results/sim-cache"));
  assert.equal(contentKey("a", "b"), contentKey("a", "b"));
  assert.notEqual(contentKey("a", "b"), contentKey("ab"));
  assert.match(contentKey("x"), /^[0-9a-f]{64}$/);
  const base = fresh();
  let builds = 0;
  const make = (dir: string) => { builds++; writeFileSync(join(dir, "made"), "yes"); };
  const first = cached("k1", make, base);
  assert.equal(cached("k1", make, base), first);
  assert.equal(builds, 1, "the second ask reuses the first build");
  assert.equal(readFileSync(join(first, "made"), "utf8"), "yes");
  assert.deepEqual(readdirSync(base), ["k1"], "nothing half-built is left beside it");
  assert.throws(() => cached("k2", () => { throw new Error("broken build"); }, base), /broken build/);
  assert.deepEqual(readdirSync(base), ["k1"], "a failed build leaves nothing");
  // Another run finished the same build first: its folder is kept and this one dropped.
  const raced = cached("k3", (dir) => { mkdirSync(join(base, "k3")); writeFileSync(join(base, "k3", "made"), "theirs"); make(dir); }, base);
  assert.equal(readFileSync(join(raced, "made"), "utf8"), "theirs");
  assert.deepEqual(readdirSync(base).sort(), ["k1", "k3"]);
  assert.ok(!existsSync(join(base, "k2")));
});

const STEPS: Step[] = [
  { id: "c0", at: T0, msg: "chore: start", files: { "src/a.ts": "export const a = 1;\n", "src/gone.ts": "x\n" }, config: { gh: true, deploy: { rule: "auto" } } },
  { id: "f1", at: T0 + HOUR, msg: "feat: f", branch: "feature/f", worktree: "f", trailers: { "Co-Authored-By": "Claude <noreply@anthropic.com>" }, files: { "src/f.ts": "export const f = 1;\n" },
    reports: [{ id: "wt", path: "junit.xml", at: T0 + HOUR + MIN, worktree: "f", dirty: { "src/f.ts": "export const f = 2;\n" }, kind: "junit", cases: [{ name: "f works", status: "failed" }] }] },
  { id: "c1", at: T0 + 2 * HOUR, msg: "fix: a", files: { "src/a.ts": "export const a = 2;\n", "src/gone.ts": null }, tag: "light",
    reports: [{ id: "j1", path: "junit.xml", at: T0 + 2 * HOUR + MIN, kind: "junit", cases: [{ name: "a works", status: "failed" }] }] },
  { id: "c2", at: T0 + 3 * HOUR, msg: "Merge branch 'feature/f'", parents: ["c1", "f1"], files: { "README.md": "# r\n" }, tag: { name: "v1.0.0", message: "Release v1.0.0" }, config: { deploy: { tags: "v*" } },
    reports: [
      { id: "j2", path: "junit.xml", at: T0 + 3 * HOUR + MIN, kind: "junit", cases: [{ name: "a works", status: "passed" }, { name: "b <works>", status: "skipped", suite: "B", file: "test/b.test.ts" }] },
      { id: "l2", path: "coverage/lcov.info", at: T0 + 3 * HOUR + 2 * MIN, kind: "lcov", files: [{ file: "src/a.ts", lines: 4, hit: 3 }] },
    ] },
];

// @req DEF-6
test("a scenario builds a real repository: its commits, merge, tags, trailers, worktree, report files at their times and config are as declared, and a cached build is reused", () => {
  const sc = scenario({ name: "build", steps: STEPS, expect: {} });
  const { dir, shas } = build(sc, fresh());
  assert.equal(shas.c2, git(dir, "rev-parse", "HEAD"));
  assert.equal(shas.f1, git(dir, "rev-parse", "feature/f"));
  assert.equal(git(dir, "log", "--first-parent", "--format=%at %s %(trailers:key=Scenario-Step,valueonly,separator=)", "main"), `${(T0 + 3 * HOUR) / 1000} Merge branch 'feature/f' c2\n${(T0 + 2 * HOUR) / 1000} fix: a c1\n${T0 / 1000} chore: start c0`);
  assert.equal(git(dir, "log", "-1", "--format=%(trailers:key=Co-Authored-By,valueonly)", "feature/f"), "Claude <noreply@anthropic.com>");
  assert.equal(git(dir, "rev-parse", "HEAD^2"), shas.f1);
  assert.equal(git(dir, "ls-tree", "-r", "--name-only", "HEAD"), "README.md\nsrc/a.ts\nsrc/f.ts", "the merge brings in the branch's file; the deleted one stays gone");
  assert.equal(git(dir, "rev-parse", "light"), shas.c1);
  assert.equal(git(dir, "cat-file", "-t", "v1.0.0"), "tag");
  assert.equal(git(dir, "rev-parse", "v1.0.0^{commit}"), shas.c2);
  // Reports: the newest version of each, at its time; the junit and lcov say what was declared.
  const junit = readFileSync(join(dir, "junit.xml"), "utf8");
  assert.match(junit, /<testcase name="a works" classname="sim"><\/testcase>/);
  assert.match(junit, /<testcase name="b &lt;works&gt;" classname="B" file="test\/b.test.ts"><skipped\/><\/testcase>/);
  assert.equal(statSync(join(dir, "junit.xml")).mtimeMs, T0 + 3 * HOUR + MIN);
  assert.equal(readFileSync(join(dir, "coverage/lcov.info"), "utf8"), "TN:l2\nSF:src/a.ts\nDA:1,1\nDA:2,1\nDA:3,1\nDA:4,0\nLF:4\nLH:3\nend_of_record\n");
  assert.equal(git(dir, "status", "--porcelain", "--untracked-files=no"), "", "the checkout has no uncommitted change");
  // The worktree: on its branch, its report written there while its code was changed (HEAD+hash).
  const wt = join(dir, ".claude/worktrees/f");
  assert.equal(git(wt, "rev-parse", "--abbrev-ref", "HEAD"), "feature/f");
  assert.match(readFileSync(join(wt, "junit.xml"), "utf8"), /<testcase name="f works" classname="sim"><failure message="failed"\/><\/testcase>/);
  assert.equal(statSync(join(wt, "junit.xml")).mtimeMs, T0 + HOUR + MIN);
  assert.match(git(wt, "diff", "HEAD"), /-export const f = 1;\n\+export const f = 2;/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".claude/wit.json"), "utf8")), { gh: true, deploy: { rule: "auto", tags: "v*" } });
  // What the build can't make yet is refused, not skipped.
  for (const more of [{ sessions: [{}] }, { ci: [{}] }, { rewrite: "amend" as const }, { tag: { name: "v1", move: true as const } }, { reports: [{ id: "r", path: "junit.xml", at: NOW, worktree: "nowhere", kind: "junit" as const, cases: [] }] }])
    assert.throws(() => build(scenario({ name: "x", steps: [...STEPS, { id: "c3", at: NOW, msg: "x", files: {}, ...more }], expect: {} }), fresh()), /c3: .* (is not built yet|no step checks out)/);
  // The same declaration is built once and found again; the cached worktree still works after the move into place.
  const base = fresh();
  const one = buildCached(sc, base);
  assert.deepEqual(buildCached(sc, base), one);
  assert.deepEqual(readdirSync(base), [keyOf(sc)]);
  assert.equal(one.shas.c2, shas.c2, "the same HEAD as the uncached build");
  assert.equal(git(join(one.dir, ".claude/worktrees/f"), "rev-parse", "HEAD"), shas.f1);
  assert.notEqual(keyOf(scenario({ ...sc, name: "other" })), keyOf(sc));
});

// @req DEF-6
test("a cached build's key reads every module the build's code imports, so a change to any of them (the infra renderer's too) builds afresh", () => {
  const imported = new Set<string>();
  const visit = (file: string) => {
    if (imported.has(file)) return;
    imported.add(file);
    for (const [, spec] of readFileSync(file, "utf8").matchAll(/^import [^;]*? from "(\.{1,2}\/[^"]+)";/gm)) visit(resolve(dirname(file), spec!));
  };
  visit(resolve(import.meta.dirname, "sim/build/scenario.ts"));
  assert.ok(imported.has(resolve(import.meta.dirname, "sim/infra.ts")), "the walk reaches the infra renderer");
  assert.deepEqual([...BUILD_SOURCES].sort(), [...imported].sort());
});
