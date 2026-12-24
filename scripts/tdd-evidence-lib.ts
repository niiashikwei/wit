/**
 * Dev only (not shipped): the TDD evidence record. For each commit in a range that adds or changes
 * test files, its tests run twice: against the parent's code (a temporary worktree at the parent,
 * with the commit's test files and the test helpers they import laid over it), then at the commit.
 * A test is red when it did not pass against the parent (failed, or its file failed to load, e.g.
 * because the module it tests did not exist yet), green when it passed at the commit.
 * Browser specs (E2E_DIR) run in Playwright (tdd-evidence.playwright.config.ts): only the tests whose body
 * the commit changed, chosen by file and line, the parent's run limited by the commit side's time.
 *
 * Every run goes through the test preload (setup.ts) so no test touches the real ~/.claude.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { isolatedGitEnv } from "../plugins/wit/src/core/gitenv.ts";
import { E2E_DIR } from "../plugins/wit/test/e2e/launch.ts";

export type Verdict = "red-then-green" | "tests already passed without the change" | "tests did not pass at the commit" | "inconclusive: a test run hung" | "no tests";

export type CommitEvidence = {
  hash: string;
  subject: string;
  /** Test files the commit added or changed that were run. */
  files: string[];
  /** Browser specs changed but not run (no Chrome). */
  skipped: string[];
  /** Every test in those files at the commit, as "file > name path". */
  tests: string[];
  /** Tests whose name is new in the commit (absent from the parent's version of the file). */
  added: string[];
  /** Tests that did not pass against the parent's code. */
  red: string[];
  /** Tests that passed at the commit. */
  green: string[];
  /** Test files that failed to load against the parent's code. */
  unloaded: string[];
  /** Test files stopped at the time limit (against the parent or at the commit): tests they had not reported are neither red nor green. */
  hung: string[];
  verdict: Verdict;
};

export type TestEvent = { type: string; name: string; nesting: number; file: string; kind?: string; skip?: boolean; todo?: boolean };

/** Where the browser specs live (playwright.config.ts testDir, from launch.ts), repo-relative: changed specs there run in Playwright, not node --test. */
export { E2E_DIR };
/** Where a temporary worktree's Playwright run writes its JSON report (scripts/tdd-evidence.playwright.config.ts). */
export const SPEC_REPORT = "test-results/tdd-evidence.json";

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_DIR = new Set(["test", "tests", "__tests__"]);
const REPORTER = join(dirname(fileURLToPath(import.meta.url)), "tdd-evidence-reporter.ts");
const PW_CONFIG = join(dirname(fileURLToPath(import.meta.url)), "tdd-evidence.playwright.config.ts");

/** A browser spec: a *.spec.* file under E2E_DIR, run in Playwright. */
export const isBrowserSpec = (p: string): boolean => p.startsWith(`${E2E_DIR}/`) && /\.spec\.[cm]?[jt]sx?$/.test(p);

/** A test file this script runs under node --test: *.test.* anywhere, and *.spec.* outside E2E_DIR. */
export const isTestFile = (p: string): boolean => TEST_FILE.test(p) && !isBrowserSpec(p);

/** Belongs to the tests rather than the code: a test file, or anything under a test folder (helpers, fixtures). */
export const isTestSide = (p: string): boolean => isTestFile(p) || p.split("/").slice(0, -1).some((s) => TEST_DIR.has(s));

/** Relative module specifiers a source file imports or re-exports, sorted and unique. */
export const relativeImports = (src: string): string[] => {
  const out = new Set<string>();
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) out.add(m[1]!);
  return [...out].sort();
};

/** Leaf tests from reporter events, keyed "file > parent > test" relative to root; skipped tests, suites and parents drop out. */
export const leafResults = (events: TestEvent[], root: string): { tests: Map<string, boolean>; unloaded: Set<string> } => {
  const tests = new Map<string, boolean>();
  const unloaded = new Set<string>();
  const pending = new Map<string, { path: string[]; pass: boolean }[]>();
  for (const e of events) {
    const file = relative(root, e.file).split("\\").join("/");
    const children = pending.get(`${file}\t${e.nesting + 1}`) ?? [];
    pending.delete(`${file}\t${e.nesting + 1}`);
    const here = pending.get(`${file}\t${e.nesting}`) ?? [];
    pending.set(`${file}\t${e.nesting}`, here);
    if (children.length) here.push(...children.map((c) => ({ path: [e.name, ...c.path], pass: c.pass })));
    else if (e.nesting === 0 && e.type === "test:fail" && (e.name === e.file || e.file.endsWith(`/${e.name}`))) unloaded.add(file);
    else if (e.kind !== "suite" && !e.skip && !e.todo) here.push({ path: [e.name], pass: e.type === "test:pass" });
    if (e.nesting === 0) {
      for (const t of here) {
        const key = [file, ...t.path].join(" > ");
        tests.set(key, (tests.get(key) ?? true) && t.pass);
      }
      pending.delete(`${file}\t0`);
    }
  }
  return { tests, unloaded };
};

export const verdictOf = (c: { tests: string[]; red: string[]; green: string[]; files?: string[]; hung?: string[] }): Verdict => {
  const green = new Set(c.green);
  if (c.red.some((t) => green.has(t))) return "red-then-green";
  if (c.hung?.length) return "inconclusive: a test run hung";
  if (!c.tests.length) return c.files?.length ? "tests did not pass at the commit" : "no tests";
  return c.green.length ? "tests already passed without the change" : "tests did not pass at the commit";
};

/** The parts of Playwright's JSON report (node_modules/playwright/types/testReporter.d.ts) read here. */
export type PwResult = { status?: string; duration: number; startTime?: string };
export type PwTest = { status: string; results: PwResult[] };
export type PwSpec = { title: string; file: string; line: number; tests: PwTest[] };
export type PwSuite = { title: string; file: string; line: number; specs: PwSpec[]; suites?: PwSuite[] };
export type PwReport = { suites: PwSuite[]; errors: { message: string }[] };
/** One browser test: its key ("file > describe > title"), its spec file (repo-relative) and the line its `test(` starts on. */
export type SpecTest = { key: string; file: string; line: number };

/** The new-side line ranges a `git diff -U0` touches; a pure deletion counts as the line it follows. */
export const newLines = (diff: string): [number, number][] =>
  [...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].map((m) => {
    const start = Math.max(1, Number(m[1])), count = Number(m[2] ?? 1);
    return [start, start + Math.max(count, 1) - 1];
  });

/** Every test a report lists, each with its spec and the titles of the describes around it. `dir` is the report's testDir, repo-relative. */
const specsOf = (report: PwReport, dir: string): (SpecTest & { spec: PwSpec })[] => {
  const out: (SpecTest & { spec: PwSpec })[] = [];
  const walk = (suite: PwSuite, path: string[]) => {
    for (const spec of suite.specs) {
      const file = posix.join(dir, spec.file);
      out.push({ key: [file, ...path, spec.title].join(" > "), file, line: spec.line, spec });
    }
    for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
  };
  for (const s of report.suites) walk(s, []);
  return out;
};

/**
 * The tests a commit changed in its browser specs: those whose body a touched line falls in. A body runs
 * from its `test(` line to the line before the next test's line in the file, or to the end of the file.
 * Tests are picked by file and line (looped tests share one line and all run), never by title.
 */
export const changedSpecTests = (report: PwReport, touched: Map<string, [number, number][]>, dir: string): SpecTest[] => {
  const all = specsOf(report, dir).map(({ key, file, line }) => ({ key, file, line }));
  return all
    .filter((t) => {
      const next = Math.min(...all.filter((o) => o.file === t.file && o.line > t.line).map((o) => o.line));
      return (touched.get(t.file) ?? []).some(([a, b]) => a < next && b >= t.line);
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
};

/**
 * A browser run's results, keyed as changedSpecTests keys them. Retries are 0, so a test passed only if it
 * was "expected"; a failure or a timeout ("timedOut") is red; a skipped test drops out. A file the run
 * asked for that the report lists no test of, when the report has errors, did not load.
 */
export const specResults = (report: PwReport, dir: string, files: string[]): { tests: Map<string, boolean>; unloaded: Set<string> } => {
  const tests = new Map<string, boolean>();
  for (const { key, spec } of specsOf(report, dir)) {
    for (const t of spec.tests.filter((t) => t.status !== "skipped")) tests.set(key, (tests.get(key) ?? true) && t.status === "expected");
  }
  const listed = new Set(specsOf(report, dir).map((t) => t.file));
  return { tests, unloaded: new Set(report.errors.length ? files.filter((f) => !listed.has(f)) : []) };
};

/** The tests that did not pass against the parent: failed there, or never reported by a file that ended (a file stopped at the limit proves nothing). */
export const redTests = (tests: string[], parent: { tests: Map<string, boolean>; hung: Set<string> }): string[] =>
  tests.filter((t) => {
    const v = parent.tests.get(t);
    return v === undefined ? !parent.hung.has(t.slice(0, t.indexOf(" > "))) : !v;
  });

/**
 * A browser spec's setup time on the commit side: the run's wall time outside its tests, plus the
 * first test to start, which ran the worker-scoped fixtures (seeding, the server) inside its own time.
 */
export const setupMs = (report: PwReport, wallMs: number): number => {
  const results = specsOf(report, "").flatMap((t) => t.spec.tests.flatMap((x) => x.results)).sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  return wallMs - results.slice(1).reduce((n, r) => n + r.duration, 0);
};

/** Time a red test may take beyond its setup: Playwright's action timeout. */
export const ACTION_MS = 30_000;

/**
 * How long a browser spec may run against the parent: 2 × its time at the commit, plus for each chosen
 * test its setup and ACTION_MS (Playwright restarts the worker after every failed test, so the
 * worker-scoped fixtures run again for each red test).
 */
export const specLimitMs = (c: { tCommit: number; n: number; tSetup: number }): number => 2 * c.tCommit + c.n * (c.tSetup + ACTION_MS);

/** How long one test file's run may take by default. */
export const RUN_LIMIT_MS = 2 * 60_000;

/**
 * Runs node --test in its own process group and kills the whole group at the limit: the runner
 * ignores SIGTERM while it waits on a stuck file process, so the runner and its file process both get SIGKILL.
 */
const runGroup = (args: string[], cwd: string, env: NodeJS.ProcessEnv, limitMs: number): Promise<{ stdout: string; killed: boolean }> =>
  new Promise((done, fail) => {
    const child = spawn(process.execPath, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already gone */ }
    }, limitMs);
    child.stdout.on("data", (b: Buffer) => chunks.push(b));
    child.on("error", (e) => (clearTimeout(timer), fail(e)));
    child.on("close", () => (clearTimeout(timer), done({ stdout: Buffer.concat(chunks).toString(), killed })));
  });

const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = isolatedGitEnv(process.env)): Promise<{ code: number; stdout: string }> =>
  new Promise((done, fail) =>
    execFile(cmd, args, { cwd, env, maxBuffer: 256 * 1024 * 1024 }, (err, stdout) => {
      if (err && typeof err.code !== "number") fail(err);
      else done({ code: err ? Number(err.code) : 0, stdout: stdout.toString() });
    }),
  );

const git = async (cwd: string, ...args: string[]): Promise<string> => {
  const r = await run("git", args, cwd);
  if (r.code !== 0) throw new Error(`git ${args[0]} failed (${r.code})`);
  return r.stdout.trim();
};

const exists = async (repo: string, rev: string, path: string): Promise<boolean> => (await run("git", ["cat-file", "-e", `${rev}:${path}`], repo)).code === 0;

/** The test files and test-side helpers to lay over the parent: what the commit changed on the test side, plus test-side files its tests import. */
const overlayOf = async (repo: string, rev: string, changed: string[]): Promise<string[]> => {
  const out = new Set(changed.filter(isTestSide));
  const queue = [...out].filter((p) => /\.[cm]?[jt]sx?$/.test(p));
  while (queue.length) {
    const p = queue.shift()!;
    const src = await git(repo, "show", `${rev}:${p}`);
    for (const spec of relativeImports(src)) {
      const dep = posix.normalize(posix.join(posix.dirname(p), spec));
      if (out.has(dep) || !isTestSide(dep) || !(await exists(repo, rev, dep))) continue;
      out.add(dep);
      queue.push(dep);
    }
  }
  return [...out].sort();
};

/** The environment a checkout's tests run in: this one, outside any test runner, with no git variable a hook or bisect left that would point their git at another repository. */
const childEnv = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
  const env = { ...isolatedGitEnv(process.env), ...extra };
  for (const k of ["NODE_TEST_CONTEXT", "NODE_V8_COVERAGE", "NODE_OPTIONS"]) delete env[k];
  return env;
};

/** Test files run at once within one checkout. */
const FILES_AT_ONCE = 4;

/**
 * Runs the given test files in a checkout, one process each, and returns their leaf results.
 * A test that fails against the parent can leave a server or timer open, so its file never exits: at
 * the limit the file is stopped and listed in `hung`, keeping the results it had already reported
 * (the runner reports each test as it ends). --test-force-exit would end such files, but it was seen
 * to drop reported results under load, so the run would not be deterministic.
 * Files keep the runner's usual subprocess, as npm test runs them (code may check NODE_TEST_CONTEXT).
 */
const runTests = async (cwd: string, files: string[], setup: string | undefined, limitMs: number) => {
  const tests = new Map<string, boolean>(), unloaded = new Set<string>(), hung = new Set<string>();
  const env = childEnv();
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const args = ["--test", "--test-timeout=60000", `--test-reporter=${REPORTER}`, ...(setup ? ["--import", setup] : []), file];
      const { stdout, killed } = await runGroup(args, cwd, env, limitMs);
      if (killed) hung.add(file);
      const r = leafResults(stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l) as TestEvent), cwd);
      for (const [k, v] of r.tests) tests.set(k, v);
      for (const f of r.unloaded) unloaded.add(f);
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, worker));
  return { tests, unloaded, hung };
};

/** How long one browser spec may take at the commit (and to list its tests): each test may take Playwright's 10 minutes. */
export const SPEC_RUN_LIMIT_MS = 30 * 60_000;

/** One Playwright run in a worktree: `--list` the file's tests, or run its tests at the given lines. */
const runSpec = async (cwd: string, side: "parent" | "commit", file: string, lines: number[] | "list", limitMs: number) => {
  const out = join(cwd, SPEC_REPORT);
  rmSync(out, { force: true });
  const env = childEnv({ WIT_TDD_WORKTREE: cwd, WIT_TDD_SIDE: side });
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const targets = lines === "list" ? ["--list", join(cwd, file)] : lines.map((l) => `${join(cwd, file)}:${l}`);
  const start = Date.now();
  const { killed } = await runGroup([cli, "test", "--config", PW_CONFIG, ...targets], cwd, env, limitMs);
  const report: PwReport = existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as PwReport) : { suites: [], errors: [] };
  return { report, killed, wallMs: Date.now() - start };
};

export type SpecRun = { tests: Map<string, boolean>; unloaded: Set<string>; hung: Set<string> };
const emptyRun = (): SpecRun => ({ tests: new Map(), unloaded: new Set(), hung: new Set() });
/** Adds one spec file's Playwright run to `into`: its results, a file that did not load, and the file as hung when the run was stopped at its limit. */
export const absorb = (into: SpecRun, file: string, r: { report: PwReport; killed: boolean }) => {
  const got = specResults(r.report, E2E_DIR, [file]);
  for (const [k, v] of got.tests) into.tests.set(k, v);
  for (const f of got.unloaded) into.unloaded.add(f);
  if (r.killed) into.hung.add(file);
};

/** At the commit, one spec file at a time: list its tests, choose those the diff touched, run them, and time the run for the parent's limit. */
const specsAtCommit = async (repo: string, parent: string, hash: string, at: string, files: string[]) => {
  const run = emptyRun();
  const chosen = new Map<string, { lines: number[]; limitMs: number }>();
  for (const file of files) {
    const listed = await runSpec(at, "commit", file, "list", SPEC_RUN_LIMIT_MS);
    const touched = newLines(await git(repo, "diff", "-U0", "--no-color", "--no-ext-diff", parent, hash, "--", file));
    const tests = changedSpecTests(listed.report, new Map([[file, touched]]), E2E_DIR);
    if (!tests.length) continue;
    const lines = [...new Set(tests.map((t) => t.line))];
    const r = await runSpec(at, "commit", file, lines, SPEC_RUN_LIMIT_MS);
    absorb(run, file, r);
    chosen.set(file, { lines, limitMs: specLimitMs({ tCommit: r.wallMs, n: tests.length, tSetup: setupMs(r.report, r.wallMs) }) });
  }
  return { run, chosen };
};

/** The names of the tests the parent's own version of each spec has (for which are new). */
const specNames = async (before: string, files: string[]): Promise<Set<string>> => {
  const names = new Set<string>();
  for (const file of files.filter((f) => existsSync(join(before, f)))) {
    for (const { key } of changedSpecTests((await runSpec(before, "parent", file, "list", SPEC_RUN_LIMIT_MS)).report, new Map([[file, [[1, Infinity]]]]), E2E_DIR)) names.add(key);
  }
  return names;
};

/** Against the parent (the commit's specs laid over it): the chosen lines again, each file within its limit. */
const specsAtParent = async (before: string, chosen: Map<string, { lines: number[]; limitMs: number }>): Promise<SpecRun> => {
  const run = emptyRun();
  for (const [file, { lines, limitMs }] of chosen) absorb(run, file, await runSpec(before, "parent", file, lines, limitMs));
  return run;
};

/** Temporary folders in use, so an interrupted run can still remove them (removeLive). */
const live = new Map<string, string>();

/** Removes the worktrees of runs still in flight (for SIGINT/SIGTERM). */
export const removeLive = (): void => {
  // One environment for every git here: a git hook's or bisect's GIT_DIR must not send either call to another repository.
  const env = isolatedGitEnv(process.env);
  for (const [tmp, repo] of live) {
    for (const d of ["parent", "commit"]) {
      try { execFileSync("git", ["worktree", "remove", "--force", join(tmp, d)], { cwd: repo, env, stdio: "ignore" }); } catch { /* not created yet */ }
    }
    rmSync(tmp, { recursive: true, force: true });
    try { execFileSync("git", ["worktree", "prune"], { cwd: repo, env, stdio: "ignore" }); } catch { /* best effort */ }
  }
  live.clear();
};

const queues = new Map<string, Promise<unknown>>();
/**
 * Runs `fn` after every earlier task with the same key has settled: git can't add or remove two
 * worktrees of one repository at once (it fails reading the other's half-written files, exit 128),
 * while different repositories still run in parallel. A failure doesn't hold up the next task.
 */
export const oneAtATime = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  const next = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const settled = next.then(() => undefined, () => undefined);
  queues.set(key, settled);
  void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return next;
};

const worktree = async (repo: string, dir: string, rev: string, nodeModules?: string) => {
  await oneAtATime(repo, () => git(repo, "worktree", "add", "--detach", "-q", dir, rev));
  if (nodeModules && existsSync(nodeModules) && !existsSync(join(dir, "node_modules"))) symlinkSync(nodeModules, join(dir, "node_modules"), "dir");
};

/**
 * One commit's evidence. Its worktrees live in a temporary folder and are removed whatever happens.
 * `browser` says whether Chrome is there: without it, changed browser specs are listed as not run.
 */
export const commitEvidence = async (repo: string, hash: string, opts: { setup?: string; nodeModules?: string; runLimitMs?: number; browser?: boolean } = {}): Promise<CommitEvidence> => {
  const limit = opts.runLimitMs ?? RUN_LIMIT_MS;
  const [short, subject, parents] = (await git(repo, "show", "-s", "--format=%h%x00%s%x00%P", hash)).split("\0") as [string, string, string];
  const parent = parents.split(" ")[0];
  const changed = (await git(repo, "diff-tree", "--no-commit-id", "-r", "--name-only", "--diff-filter=AMRC", "--root", hash)).split("\n").filter(Boolean);
  const nodeFiles = changed.filter(isTestFile).sort();
  const specs = opts.browser ? changed.filter(isBrowserSpec).sort() : [];
  const files = [...nodeFiles, ...specs].sort();
  const skipped = opts.browser ? [] : changed.filter(isBrowserSpec).sort();
  const base = { hash: short, subject, files, skipped };
  if (!files.length || !parent) return { ...base, tests: [], added: [], red: [], green: [], unloaded: [], hung: [], verdict: "no tests" };

  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-tdd-evidence-")));
  const before = join(tmp, "parent"), at = join(tmp, "commit");
  live.set(tmp, repo);
  try {
    await Promise.all([worktree(repo, before, parent, opts.nodeModules), worktree(repo, at, hash, opts.nodeModules)]);
    const atCommit = runTests(at, nodeFiles, opts.setup, limit);
    const specsAt = specsAtCommit(repo, parent, hash, at, specs);
    // The parent's own tests first (for which names are new), then the commit's tests laid over its code.
    const own = await runTests(before, nodeFiles.filter((f) => existsSync(join(before, f))), opts.setup, limit);
    const ownSpecs = await specNames(before, specs);
    for (const p of await overlayOf(repo, hash, changed)) {
      mkdirSync(dirname(join(before, p)), { recursive: true });
      writeFileSync(join(before, p), (await run("git", ["show", `${hash}:${p}`], repo)).stdout);
    }
    const { run: specGreen, chosen } = await specsAt;
    const [nodeRed, specRed, nodeGreen] = [await runTests(before, nodeFiles, opts.setup, limit), await specsAtParent(before, chosen), await atCommit];
    const red0 = { tests: new Map([...nodeRed.tests, ...specRed.tests]), unloaded: new Set([...nodeRed.unloaded, ...specRed.unloaded]), hung: new Set([...nodeRed.hung, ...specRed.hung]) };
    const green0 = new Map([...nodeGreen.tests, ...specGreen.tests]);
    const hung = [...new Set([...red0.hung, ...nodeGreen.hung, ...specGreen.hung])].sort();
    const tests = [...green0.keys()].sort();
    const red = redTests(tests, red0);
    const green = tests.filter((t) => green0.get(t));
    const c = { ...base, tests, added: tests.filter((t) => !own.tests.has(t) && !ownSpecs.has(t)), red, green, unloaded: [...red0.unloaded].sort(), hung };
    return { ...c, verdict: verdictOf(c) };
  } finally {
    for (const d of [before, at]) await oneAtATime(repo, () => run("git", ["worktree", "remove", "--force", d], repo));
    rmSync(tmp, { recursive: true, force: true });
    await oneAtATime(repo, () => run("git", ["worktree", "prune"], repo));
    live.delete(tmp);
  }
};

/** Evidence for every non-merge commit in a range, oldest first, a few commits at a time. */
export const evidence = async (opts: { repo: string; range: string; setup?: string; nodeModules?: string; concurrency?: number; runLimitMs?: number; browser?: boolean }): Promise<CommitEvidence[]> => {
  const hashes = (await git(opts.repo, "rev-list", "--reverse", "--no-merges", opts.range)).split("\n").filter(Boolean);
  const out: CommitEvidence[] = new Array(hashes.length);
  let next = 0;
  const worker = async () => {
    while (next < hashes.length) {
      const i = next++;
      out[i] = await commitEvidence(opts.repo, hashes[i]!, opts);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 2) }, worker));
  return out;
};
