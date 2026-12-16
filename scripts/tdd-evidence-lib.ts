/**
 * Dev only (not shipped): the TDD evidence record. For each commit in a range that adds or changes
 * test files, its tests run twice: against the parent's code (a temporary worktree at the parent,
 * with the commit's test files and the test helpers they import laid over it), then at the commit.
 * A test is red when it did not pass against the parent (failed, or its file failed to load, e.g.
 * because the module it tests did not exist yet), green when it passed at the commit.
 *
 * Every run goes through the test preload (setup.ts) so no test touches the real ~/.claude.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

export type Verdict = "red-then-green" | "tests already passed without the change" | "tests did not pass at the commit" | "inconclusive: a test run hung" | "no tests";

export type CommitEvidence = {
  hash: string;
  subject: string;
  /** Test files the commit added or changed that were run. */
  files: string[];
  /** Test files changed but not run (browser UI tests). */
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

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_DIR = new Set(["test", "tests", "__tests__"]);
const REPORTER = join(dirname(fileURLToPath(import.meta.url)), "tdd-evidence-reporter.ts");

/** A test file this script runs (UI tests, *.ui.ts, need a browser and are left out). */
export const isTestFile = (p: string): boolean => TEST_FILE.test(p);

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

const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<{ code: number; stdout: string }> =>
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
  const env = { ...process.env };
  for (const k of ["NODE_TEST_CONTEXT", "NODE_V8_COVERAGE", "NODE_OPTIONS"]) delete env[k];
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

/** Temporary folders in use, so an interrupted run can still remove them (removeLive). */
const live = new Map<string, string>();

/** Removes the worktrees of runs still in flight (for SIGINT/SIGTERM). */
export const removeLive = (): void => {
  for (const [tmp, repo] of live) {
    for (const d of ["parent", "commit"]) {
      try { execFileSync("git", ["worktree", "remove", "--force", join(tmp, d)], { cwd: repo, stdio: "ignore" }); } catch { /* not created yet */ }
    }
    rmSync(tmp, { recursive: true, force: true });
    try { execFileSync("git", ["worktree", "prune"], { cwd: repo, stdio: "ignore" }); } catch { /* best effort */ }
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

/** One commit's evidence. Its worktrees live in a temporary folder and are removed whatever happens. */
export const commitEvidence = async (repo: string, hash: string, opts: { setup?: string; nodeModules?: string; runLimitMs?: number } = {}): Promise<CommitEvidence> => {
  const limit = opts.runLimitMs ?? RUN_LIMIT_MS;
  const [short, subject, parents] = (await git(repo, "show", "-s", "--format=%h%x00%s%x00%P", hash)).split("\0") as [string, string, string];
  const parent = parents.split(" ")[0];
  const changed = (await git(repo, "diff-tree", "--no-commit-id", "-r", "--name-only", "--diff-filter=AMRC", "--root", hash)).split("\n").filter(Boolean);
  const files = changed.filter(isTestFile).sort();
  const skipped = changed.filter((p) => !isTestFile(p) && /\.ui\.[cm]?[jt]sx?$/.test(p)).sort();
  const base = { hash: short, subject, files, skipped };
  if (!files.length || !parent) return { ...base, tests: [], added: [], red: [], green: [], unloaded: [], hung: [], verdict: "no tests" };

  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-tdd-evidence-")));
  const before = join(tmp, "parent"), at = join(tmp, "commit");
  live.set(tmp, repo);
  try {
    await Promise.all([worktree(repo, before, parent, opts.nodeModules), worktree(repo, at, hash, opts.nodeModules)]);
    const atCommit = runTests(at, files, opts.setup, limit);
    // The parent's own tests first (for which names are new), then the commit's tests laid over its code.
    const own = await runTests(before, files.filter((f) => existsSync(join(before, f))), opts.setup, limit);
    for (const p of await overlayOf(repo, hash, changed)) {
      mkdirSync(dirname(join(before, p)), { recursive: true });
      writeFileSync(join(before, p), (await run("git", ["show", `${hash}:${p}`], repo)).stdout);
    }
    const [red0, green0] = [await runTests(before, files, opts.setup, limit), await atCommit];
    const hung = [...new Set([...red0.hung, ...green0.hung])].sort();
    const tests = [...green0.tests.keys()].sort();
    // A test the parent run never reported is red only if its file ended (not stopped at the limit).
    const red = tests.filter((t) => {
      const v = red0.tests.get(t);
      return v === undefined ? !red0.hung.has(t.slice(0, t.indexOf(" > "))) : !v;
    });
    const green = tests.filter((t) => green0.tests.get(t));
    const c = { ...base, tests, added: tests.filter((t) => !own.tests.has(t)), red, green, unloaded: [...red0.unloaded].sort(), hung };
    return { ...c, verdict: verdictOf(c) };
  } finally {
    for (const d of [before, at]) await oneAtATime(repo, () => run("git", ["worktree", "remove", "--force", d], repo));
    rmSync(tmp, { recursive: true, force: true });
    await oneAtATime(repo, () => run("git", ["worktree", "prune"], repo));
    live.delete(tmp);
  }
};

/** Evidence for every non-merge commit in a range, oldest first, a few commits at a time. */
export const evidence = async (opts: { repo: string; range: string; setup?: string; nodeModules?: string; concurrency?: number; runLimitMs?: number }): Promise<CommitEvidence[]> => {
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

const code = (xs: string[]) => xs.map((x) => `\`${x}\``).join(", ");
const short = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);
const LIST_CAP = 25;
const list = (xs: string[]) =>
  [...xs.slice(0, LIST_CAP).map((x) => `  - \`${x}\``), ...(xs.length > LIST_CAP ? [`  - and ${xs.length - LIST_CAP} more`] : [])].join("\n");

/** The Markdown record: a summary table, then per commit its tests, which were red against the parent and green after, and a verdict. */
export const renderEvidence = (commits: CommitEvidence[], range: string): string => {
  const verdicts: Verdict[] = ["red-then-green", "tests already passed without the change", "tests did not pass at the commit", "inconclusive: a test run hung", "no tests"];
  const lines = [
    "# TDD evidence",
    "",
    `Range \`${range}\`, generated by \`npm run tdd:evidence -- ${range}\` (scripts/tdd-evidence.ts). For each commit that adds or changes test files, those tests were run against the parent's code (the commit's test files and the test helpers they import laid over the parent) and then at the commit. A test is red when it did not pass against the parent (a failed assertion, or a file that failed to load because what it tests did not exist yet), green when it passed at the commit. Browser UI tests (*.ui.ts) are not run.`,
    "",
    "| Verdict | Commits |",
    "| --- | --- |",
    ...verdicts.map((v) => `| ${v} | ${commits.filter((c) => c.verdict === v).length} |`),
    "",
    `Added tests red against the parent, over all commits: ${commits.reduce((n, c) => n + c.added.filter((t) => c.red.includes(t)).length, 0)} of ${commits.reduce((n, c) => n + c.added.length, 0)}. A commit is red-then-green when at least one of its tests was; the columns below say how many.`,
    "",
    "| Commit | Verdict | Red of its tests | Red of the tests it added |",
    "| --- | --- | --- | --- |",
    ...commits.map((c) =>
      c.files.length
        ? `| ${c.hash} | ${c.verdict} | ${c.red.length} of ${c.tests.length} | ${c.added.filter((t) => c.red.includes(t)).length} of ${c.added.length} |`
        : `| ${c.hash} | ${c.verdict} | - | - |`,
    ),
    "",
  ];
  for (const c of commits) {
    lines.push(`## ${c.hash} ${short(c.subject)}`, "");
    if (c.files.length) lines.push(`- Test files: ${code(c.files)}`);
    if (c.skipped.length) lines.push(`- Test files not run (UI): ${code(c.skipped)}`);
    if (c.files.length) {
      lines.push(c.added.length ? `- Tests added: ${c.added.length} of ${c.tests.length}` : `- Tests added: none (${c.tests.length} changed)`);
      if (c.added.length) lines.push(list(c.added));
      lines.push(`- Red against the parent: ${c.red.length} of ${c.tests.length}`);
      if (c.red.length) lines.push(list(c.red));
      if (c.unloaded.length) lines.push(`- Test files that failed to load against the parent: ${code(c.unloaded)}`);
      lines.push(`- Green at the commit: ${c.green.length} of ${c.tests.length}`);
      if (c.hung.length) lines.push(`- Test files that did not exit within the time limit (stopped; tests they had not reported are neither red nor green): ${code(c.hung)}`);
    }
    lines.push("", `Verdict: ${c.verdict}`, "");
  }
  return lines.join("\n");
};
