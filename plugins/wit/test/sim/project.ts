/**
 * A simulated project that gives every Wit feature and view something to show: a year (or a month) of
 * git history with branches, merges, release tags, a revert and a hotfix; TypeScript, Python and Java
 * code with classes, an import cycle, a hub and tests; Claude Code, Codex CLI and Gemini CLI sessions
 * with agents, skills, MCP calls, failures and several models; hook runs; CI runs read through a
 * stand-in `gh`; test and coverage reports; goals, Wit's own spend and the router's log.
 *
 * It is built on the e2e fixture's seeded project (fixtures.ts seedProject, which calls it as `extra`)
 * and composes each feature's own seed (req-*-seed.ts), merging the JSON files they share. Everything
 * is at fixed times before the e2e clock's NOW and comes from a seeded random sequence, so the same
 * size always gives the same project.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { projectHash } from "../../src/collect/products/gemini-cli/source.ts";
import { isolatedGitEnv } from "../../src/core/gitenv.ts";
import { coachSeed, holdoutSeed } from "../e2e/req-coach-seed.ts";
import { projectDir, reviewRun, Session, writeSession } from "../e2e/req-flow-seed.ts";
import { richSessions } from "../e2e/req-cost-seed.ts";
import { seedQuality } from "../e2e/req-flow-quality-seed.ts";
import { compareSeed } from "../e2e/req-shell-compare-seed.ts";
import { improveSeed } from "../e2e/req-shell-improve-seed.ts";
import { type Call, claudeSession, codexSession, DAY, HOUR, hookRuns, MIN, NOW } from "../e2e/req-shell-seed.ts";
import { uiSeed } from "../e2e/req-shell-ui-seed.ts";
import { build } from "./build/scenario.ts";
import type { Truth } from "./scenario-types.ts";
import { headTruth } from "./truth.ts";
import { XL, XL4, type XlSize, xlScenario } from "./scenarios/xl.ts";

export type { Truth };

export type Size = "small" | "large" | "xl" | "xl/4";
/**
 * How big each size is: days of history, sessions, commits, and source modules (each with a test).
 * xl is history at scale: its `tree` (code files, paths, commits and a flat folder, scenarios/xl.ts) is
 * written through the fast-import stream, in place of the modules and their history; xl/4 is the same
 * tree over a quarter of the commits, for PERF-8's linearity row.
 */
export const SIZES: Record<Size, { days: number; sessions: number; commits: number; modules: number; tree?: XlSize }> = {
  small: { days: 30, sessions: 40, commits: 120, modules: 24 },
  large: { days: 365, sessions: 3000, commits: 5000, modules: 700 },
  xl: { days: 30, sessions: 40, commits: XL.commits, modules: 100, tree: XL },
  "xl/4": { days: 30, sessions: 40, commits: XL4.commits, modules: 100, tree: XL4 },
};

/** A size as part of a folder's name: xl/4 → xl-4. */
export const folderName = (size: Size) => size.replace("/", "-");

/** A size named on a command line (`fallback` when none is), or an error naming the sizes there are. */
export function parseSize(arg: string | undefined, fallback: Size): Size {
  const size = arg ?? fallback;
  const names = Object.keys(SIZES);
  if (!Object.hasOwn(SIZES, size)) throw new Error(`size is ${names.slice(0, -1).join(", ")} or ${names.at(-1)}, not ${size}`);
  return size as Size;
}

/** A seeded random sequence (mulberry32): the same seed, the same project. */
export function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]! };
}

/** The JSON files more than one feature seed writes: each seed's keys are merged in, none overwritten. */
const SHARED = (root: string, tmp: string) => [join(root, ".claude", "settings.json"), join(root, ".claude", "wit.json"), join(tmp, "claude", "settings.json")];

const readJson = (p: string): unknown => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined);

/** Objects merge key by key, arrays join (without repeats), anything else: the later value. */
export function merge(a: unknown, b: unknown): unknown {
  if (Array.isArray(a) && Array.isArray(b)) {
    const seen = new Set(a.map((x) => JSON.stringify(x)));
    return [...a, ...b.filter((x) => !seen.has(JSON.stringify(x)))];
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
    for (const [k, v] of Object.entries(b)) out[k] = k in out ? merge(out[k], v) : v;
    return out;
  }
  return b === undefined ? a : b;
}

/** Runs each seed in turn, keeping what earlier seeds wrote to the shared JSON files. */
export function compose(root: string, tmp: string, seeds: ((root: string, tmp: string) => void)[]) {
  for (const seed of seeds) {
    const before = SHARED(root, tmp).map(readJson);
    seed(root, tmp);
    SHARED(root, tmp).forEach((p, i) => {
      const was = before[i];
      if (was === undefined) return;
      writeFileSync(p, JSON.stringify(merge(was, readJson(p))));
    });
  }
}

const put = (root: string, p: string, text: string) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), text);
};

const MODULE_DIRS = ["core", "ui", "api", "store", "billing", "auth"] as const;

/** One TypeScript module: a cohesive class, a loose one (its methods share no field), a branchy function; it imports the hub and, for core and ui, each other (a cycle). */
function tsModule(dir: string, i: number): string {
  const other = dir === "core" ? `import { View${i} } from "../ui/m${i}.ts";\n` : dir === "ui" ? `import { Model${i} } from "../core/m${i}.ts";\n` : "";
  const cls = dir === "ui" ? `View${i}` : dir === "core" ? `Model${i}` : `Svc${i}`;
  // The api and store modules read the registry: with the billing and auth modules it reads, it is a hub.
  const reg = dir === "api" || dir === "store" ? `import { registry } from "../shared/registry.ts";\nexport const services = registry.length;\n` : "";
  return `import { log } from "../shared/hub.ts";
${other}${reg}
export class ${cls} {
  private total = 0;
  private items: number[] = [];
  constructor(private readonly name: string) {}
  add(n: number) { this.items.push(n); this.total += n; log(this.name); }
  sum() { return this.total + this.items.length; }
  clear() { this.items = []; this.total = 0; }
}

export class Loose${i} {
  private a = 0;
  private b = "";
  bumpA() { this.a++; return this.a; }
  setB(s: string) { this.b = s; return this.b; }
}

export function route${i}(kind: string, n: number): string {
  if (kind === "a" && n > 1) return "a1";
  else if (kind === "a") return "a0";
  if (kind === "b") { for (let k = 0; k < n; k++) if (k % 3 === 0 && n > 9) return "b" + k; return "b"; }
  switch (n) { case 1: return "one"; case 2: return "two"; case 3: return n > 2 && kind !== "c" ? "three" : "3"; default: return kind || "none"; }
}
`;
}

const tsTest = (dir: string, i: number) => `import assert from "node:assert/strict";
import { test } from "node:test";
import { route${i} } from "../src/${dir}/m${i}.ts";

test("route${i} picks a branch", () => {
  assert.equal(route${i}("a", 2), "a1");
  assert.equal(route${i}("b", 1), "b");
});
`;

const pyModule = (i: number) => `from shared import hub


class Ledger${i}:
    def __init__(self):
        self.rows = []

    def add(self, row):
        self.rows.append(row)
        hub.log(row)

    def total(self):
        return sum(self.rows)


def classify${i}(x):
    if x > 10:
        return "big"
    elif x > 5:
        return "mid"
    return "small"
`;

const javaModule = (i: number) => `package app;

public class Report${i} {
    private int count;
    private String title;

    public Report${i}(String title) { this.title = title; }

    public void inc() { count++; }
    public int count() { return count; }
    public String title() { return title; }

    public static String grade(int n) {
        if (n > 90) return "A";
        if (n > 70) return "B";
        return n > 50 ? "C" : "D";
    }
}
`;

/** The code base: modules spread over six folders (TS), some Python and Java, a hub everyone imports, an orphan and a CLI. */
function code(root: string, modules: number): string[] {
  const paths: string[] = [];
  put(root, "src/shared/hub.ts", `export function log(s: string) { return s.length; }\n`);
  put(root, "src/tools/orphan.ts", `export const unused = 1;\n`);
  put(root, "src/tools/cli.ts", `#!/usr/bin/env node\nimport { route0 } from "../core/m0.ts";\nconsole.log(route0("a", 1));\n`);
  put(root, "py/shared/hub.py", `def log(row):\n    return row\n`);
  for (let i = 0; i < modules; i++) {
    const dir = MODULE_DIRS[i % MODULE_DIRS.length]!;
    // core and ui keep the same numbers, so core/mN and ui/mN import each other.
    const n = dir === "core" || dir === "ui" ? Math.floor(i / MODULE_DIRS.length) : i;
    const p = `src/${dir}/m${n}.ts`;
    put(root, p, tsModule(dir, n));
    paths.push(p);
    if (i % 2 === 0) put(root, `test/${dir}-m${n}.test.ts`, tsTest(dir, n));
    if (i % 5 === 0) put(root, `py/ledger${i}.py`, pyModule(i));
    if (i % 7 === 0) put(root, `java/app/Report${i}.java`, javaModule(i));
  }
  // A registry hub: many files import it (api, store) and it imports many (billing, auth).
  const served = paths.filter((p) => /src\/(billing|auth)\//.test(p)).slice(0, 6);
  put(root, "src/shared/registry.ts", served.map((p, k) => `import * as s${k} from "../${p.slice(4)}";`).join("\n") + `\nexport const registry = [${served.map((_, k) => `s${k}`).join(", ")}];\n`);
  // The ui modules need the core ones they import, and the reverse: keep the numbers matched.
  for (let n = 0; n * MODULE_DIRS.length < modules; n++) {
    if (!existsSync(join(root, `src/core/m${n}.ts`))) put(root, `src/core/m${n}.ts`, tsModule("core", n));
    if (!existsSync(join(root, `src/ui/m${n}.ts`))) put(root, `src/ui/m${n}.ts`, tsModule("ui", n));
  }
  return paths;
}

export const emptyTruth = (): Truth => ({ tags: [], mainCommits: [], failed: null, ci: [], gemini: { sessions: 0, prompts: 0, tokens: 0, at: [] } });

const AUTHORS = [["Ada", "ada@example.invalid"], ["Grace", "grace@example.invalid"], ["Linus", "linus@example.invalid"]] as const;
const KINDS = ["feat", "fix", "refactor", "test", "docs", "chore"] as const;

/**
 * The git history, from scratch: commits spread over the days (some AI co-authored), a feature branch
 * merged every few commits, a release tag a week, a revert two minutes after the change it reverts and
 * a hotfix release after it, so deploys, lead time, change failure and time to restore all have data.
 */
function history(root: string, tmp: string, size: (typeof SIZES)[Size], files: string[], rnd: ReturnType<typeof random>, truth: Truth): string[] {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  const base = { ...isolatedGitEnv(process.env), HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1" };
  const git = (args: string[], at: number, who: (typeof AUTHORS)[number] = AUTHORS[0]) => {
    const when = new Date(at).toISOString();
    // No background gc or maintenance: thousands of quick commits would start one that races the next command.
    return String(execFileSync("git", ["-c", "gc.auto=0", "-c", "maintenance.auto=false", ...args], { cwd: root, env: { ...base, GIT_AUTHOR_NAME: who[0], GIT_AUTHOR_EMAIL: who[1], GIT_COMMITTER_NAME: who[0], GIT_COMMITTER_EMAIL: who[1], GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } }));
  };
  const start = NOW - size.days * DAY;
  // The last commit lands an hour before NOW.
  const step = (size.days * DAY - HOUR) / size.commits;
  git(["init", "-q", "-b", "main"], start);
  git(["add", "-A"], start);
  git(["commit", "-q", "-m", "chore: start the project"], start);
  truth.mainCommits.push({ at: start, ai: null });
  const tagAt = (name: string, at: number) => {
    // Annotated, as releases are: the tag carries its own time.
    git(["tag", "-a", name, "-m", `Release ${name}`], at);
    truth.tags.push({ name, at });
  };
  const branches: string[] = [];
  let tag = 0;
  let lastTag = start;
  let reverted = false;
  for (let c = 1; c <= size.commits; c++) {
    const at = start + Math.round(c * step);
    const who = rnd.pick(AUTHORS);
    const kind = rnd.pick(KINDS);
    const file = rnd.pick(files);
    // Most changes AI co-authored: by Claude Code mostly, some by Codex.
    const by = rnd.next() < 0.6 ? (rnd.next() < 0.8 ? "claude" : "codex") : null;
    const ai = by === "claude" ? "\n\nCo-Authored-By: Claude <noreply@anthropic.com>" : by === "codex" ? "\n\nCo-authored-by: Codex <codex@openai.com>" : "";
    if (c % 6 === 0) {
      // A short-lived feature branch: two commits, then merged with a merge commit.
      const b = `feature/f${c}`;
      branches.push(b);
      git(["checkout", "-q", "-b", b], at - 30 * MIN);
      writeFileSync(join(root, file), readFileSync(join(root, file), "utf8") + `// ${b} 1\n`);
      git(["commit", "-qam", `${kind}: ${b} first step`], at - 25 * MIN, who);
      writeFileSync(join(root, file), readFileSync(join(root, file), "utf8") + `// ${b} 2\n`);
      git(["commit", "-qam", `${kind}: ${b} second step${ai}`], at - 10 * MIN, who);
      git(["checkout", "-q", "main"], at - 5 * MIN);
      git(["merge", "-q", "--no-ff", "-m", `Merge branch '${b}' (#${c})`, b], at, who);
      truth.mainCommits.push({ at, ai: null });
    } else {
      writeFileSync(join(root, file), readFileSync(join(root, file), "utf8") + `// change ${c}\n`);
      git(["commit", "-qam", `${kind}: change ${c} in ${file}${ai}`], at, who);
      truth.mainCommits.push({ at, ai: by });
    }
    // A revert of the change just made (not a merge), two minutes on, once, two thirds of the way through.
    // Once, two thirds of the way through: a change (not a merge) is released, found bad and reverted,
    // and a hotfix release ships the revert: one failed deploy, restored 45 minutes after it.
    if (!reverted && c > (size.commits * 2) / 3 && kind === "feat" && c % 6 !== 0) {
      reverted = true;
      const sha = git(["rev-parse", "HEAD"], at).trim();
      const bad = `v1.${tag}.5`;
      tagAt(bad, at + 5 * MIN);
      git(["revert", "--no-edit", sha], at + 30 * MIN, who);
      truth.mainCommits.push({ at: at + 30 * MIN, ai: null });
      const fix = `v1.${tag}.6`;
      tagAt(fix, at + 50 * MIN);
      truth.failed = { tag: bad, at: at + 5 * MIN, hotfix: fix, hotfixAt: at + 50 * MIN };
      continue;
    }
    if (at - lastTag >= 7 * DAY) {
      tagAt(`v1.${++tag}.0`, at + MIN);
      lastTag = at;
    }
  }
  // Packed, as git keeps a real repository (its own upkeep is off while the history is written).
  git(["gc", "-q"], NOW);
  return branches;
}

/** Every file in a checkout but git's own, relative to it. */
function filesIn(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const p = dir ? `${dir}/${e.name}` : e.name;
    return p === ".git" ? [] : e.isDirectory() ? filesIn(root, p) : [p];
  });
}

/**
 * xl's history: the declared tree and commits (scenarios/xl.ts), written by one fast-import stream,
 * with the checkout's own files (the seeds' settings) in the first commit, as history() commits them.
 * Returns the code files.
 */
function declaredHistory(root: string, tree: XlSize, truth: Truth): string[] {
  const s = xlScenario(tree);
  const own = Object.fromEntries(filesIn(root).map((p) => [p, readFileSync(join(root, p), "utf8")]));
  const [first, ...rest] = s.steps;
  rmSync(join(root, ".git"), { recursive: true, force: true });
  build({ ...s, steps: [{ ...first!, files: { ...own, ...first!.files } }, ...rest] }, root);
  for (const st of s.steps) truth.mainCommits.push({ at: st.at, ai: null });
  return headTruth(s).files.filter((p) => p.endsWith(".ts"));
}

const TOOLS: Call[] = [
  { name: "Read", input: { file_path: "src/core/m0.ts" } },
  { name: "Grep", input: { pattern: "route" } },
  { name: "Edit", input: { file_path: "src/ui/m1.ts" } },
  { name: "Bash", input: { command: "npm test" } },
  { name: "Bash", input: { command: "npm run build" }, error: true },
  { name: "Skill", input: { skill: "ship" } },
  { name: "Task", input: { subagent_type: "reviewer", prompt: "review the diff", description: "review" } },
  { name: "mcp__github__get_issue", input: { number: 12 } },
  { name: "WebSearch", input: { query: "node test coverage" } },
];
/** The prompts the simulated sessions are made of (SNAP-3's golden export test looks for each). */
export const PROMPTS = [
  "add a retry to the billing client and cover it with a test",
  "fix the failing parser test",
  "why is the build slow? measure it first",
  "refactor the store so the ui doesn't import core directly",
  "write the release notes for this week",
  "no, use the existing helper instead",
  "review the diff before I push",
  "explain how auth tokens are refreshed",
];
const MODELS = ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5", "claude-opus-5-5"];

/** Claude Code, Codex CLI and Gemini CLI sessions over the days, on main and the feature branches. */
function sessions(root: string, tmp: string, size: (typeof SIZES)[Size], branches: string[], rnd: ReturnType<typeof random>, truth: Truth) {
  const span = size.days * DAY - 2 * HOUR;
  const geminiDir = join(tmp, "home", ".gemini", "tmp", projectHash(root), "chats");
  mkdirSync(geminiDir, { recursive: true });
  // The prompts the router decided on: every other Claude session's first one.
  const routed: { at: number; prompt: string }[] = [];
  for (let i = 0; i < size.sessions; i++) {
    const at = NOW - span + Math.round((i / size.sessions) * span) + rnd.int(HOUR);
    const prompts = Array.from({ length: 2 + rnd.int(6) }, () => rnd.pick(PROMPTS));
    const which = rnd.next();
    // Each product's share of the sessions, and how one of its sessions is written.
    const producers: { share: number; write: () => void }[] = [
      { share: 0.7, write: () => {
      const calls = Array.from({ length: 1 + rnd.int(4) }, () => rnd.pick(TOOLS));
      const big = rnd.next() < 0.1;
      if (i % 2 === 0) routed.push({ at, prompt: prompts[0]! });
      claudeSession(tmp, root, {
        id: `sim-c${i}`, at, prompts, model: rnd.pick(MODELS), branch: branches.length && rnd.next() < 0.4 ? rnd.pick(branches) : "main", calls,
        usage: { input: big ? 90_000 : 800 + rnd.int(4000), output: 200 + rnd.int(2000), read: 10_000 + rnd.int(60_000), write: rnd.int(5000) },
      });
      } },
      { share: 0.15, write: () => {
      // Shell calls, about one in five failing, so Codex has a tool error rate to compare.
      const calls = Array.from({ length: 2 + rnd.int(4) }, () => (rnd.next() < 0.2 ? { cmd: "npm test", output: "Exit code: 1\nOutput:\n1 failing" } : { cmd: "rg -n route src", output: "Exit code: 0\nOutput:\nsrc/core/m0.ts:3" }));
      codexSession(tmp, root, { id: `sim-x${i}`, at, prompts, calls, usage: { input: 1000 + rnd.int(3000), output: 300 + rnd.int(900), cached: rnd.int(2000) }, model: rnd.pick(["gpt-5", "gpt-5-codex"]) });
      } },
      { share: 0.15, write: () => {
      const iso = (t: number) => new Date(t).toISOString();
      const messages = prompts.flatMap((p, k) => [
        { id: `u${k}`, timestamp: iso(at + k * 40_000), type: "user", content: p },
        { id: `g${k}`, timestamp: iso(at + k * 40_000 + 20_000), type: "gemini", content: "done", model: "gemini-2.5-pro", tokens: { input: 1500, output: 300, cached: 900, thoughts: 50, tool: 0, total: 1850 } },
      ]);
      truth.gemini.sessions++;
      truth.gemini.prompts += prompts.length;
      truth.gemini.tokens += prompts.length * 1850;
      truth.gemini.at.push(at);
      writeFileSync(join(geminiDir, `session-${iso(at).slice(0, 16).replace(/:/g, "-")}-g${i}.json`), JSON.stringify({ sessionId: `sim-g${i}`, projectHash: projectHash(root), startTime: iso(at), lastUpdated: iso(at + prompts.length * 40_000), messages }));
      } },
    ];
    let edge = 0;
    producers.find((p) => which < (edge += p.share))!.write();
  }
  return routed;
}

/** CI runs read through a stand-in `gh` first on PATH: one per main commit sample and per branch, some red, each with its jobs. */
function ci(root: string, tmp: string, size: (typeof SIZES)[Size], branches: string[], rnd: ReturnType<typeof random>, truth: Truth) {
  const n = Math.min(400, Math.max(20, Math.round(size.commits / 4)));
  const span = size.days * DAY - 2 * HOUR;
  const runs: Record<string, unknown>[] = [];
  const jobs: Record<string, Record<string, unknown>[]> = {};
  for (let i = 0; i < n; i++) {
    const t0 = NOW - span + Math.round((i / n) * span);
    const branch = i % 4 === 3 && branches.length ? rnd.pick(branches) : "main";
    const red = rnd.next() < 0.12;
    const unit = (3 + rnd.int(6)) * MIN;
    const steps = [["install deps", 30, 90], ["build", 90, 210], ["lint", 90, 150], ["unit tests", 210, 210 + unit / 1000], ["e2e tests", 210 + unit / 1000, 210 + unit / 1000 + 300 + rnd.int(300)]] as const;
    const id = 9000 + i;
    jobs[id] = steps.map(([name, s, e], k) => ({ id: id * 10 + k, name, created_at: new Date(t0).toISOString(), started_at: new Date(t0 + s * 1000).toISOString(), completed_at: new Date(t0 + e * 1000).toISOString(), conclusion: red && k === 3 ? "failure" : "success" }));
    const end = t0 + steps[4][2] * 1000;
    truth.ci.push({ at: t0, end, branch, red });
    runs.push({ databaseId: id, workflowName: "CI", createdAt: new Date(t0).toISOString(), updatedAt: new Date(end).toISOString(), conclusion: red ? "failure" : "success", headSha: (i.toString(16) + "a".repeat(40)).slice(0, 40), headBranch: branch, event: "push", status: "completed", attempt: 1 });
  }
  const bin = join(tmp, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh-data.json"), JSON.stringify({ runs: runs.reverse(), jobs }));
  writeFileSync(join(bin, "gh"), `#!${process.execPath}
const d = JSON.parse(require("node:fs").readFileSync(${JSON.stringify(join(bin, "gh-data.json"))}, "utf8"));
const a = process.argv.slice(2);
if (a[0] === "run" && a[1] === "list") process.stdout.write(JSON.stringify(d.runs));
else if (a[0] === "api" && /actions\\/runs\\/(\\d+)\\/attempts\\/1\\/jobs/.test(a[1])) {
  const jobs = d.jobs[a[1].match(/runs\\/(\\d+)\\//)[1]] || [];
  process.stdout.write(JSON.stringify({ total_count: jobs.length, jobs }));
} else process.stdout.write("[]");
`);
  chmodSync(join(bin, "gh"), 0o755);
  // The server copies the environment after the seed, so the stand-in comes first on its PATH.
  if (!String(process.env.PATH).startsWith(bin)) process.env.PATH = `${bin}:${process.env.PATH}`;
  return bin;
}

const GOALS = `tdd_test_first: 0.8
tdd_red_green: 0.6
tests_verified: 0.9
tests_in_commits: 0.5
focused_changes: 5
large_file_growth: 0.25
new_code_in_new_files: 0.3
ai_survival: 0.85
tool_errors: 0.05
cache_hit:
  target: 0.95
  weight: 3
`;

/** Wit's own state: goals, a budget's spend lines, the router's log and hook runs over the days. */
function witState(root: string, tmp: string, size: (typeof SIZES)[Size], rnd: ReturnType<typeof random>, routed: { at: number; prompt: string }[]) {
  put(root, ".claude/wit/goals.yml", GOALS);
  mkdirSync(join(tmp, "data", "router"), { recursive: true });
  // A monthly budget for Wit's own spend, so its share has a value.
  writeFileSync(join(tmp, "data", "budget.json"), JSON.stringify({ amount: 5, period: "month" }));
  const days = Math.min(size.days, 60);
  const spend = Array.from({ length: days * 2 }, (_, i) => ({ at: NOW - (i / 2) * DAY - HOUR, part: rnd.pick(["judge", "bench", "scan"]), usd: rnd.pick([0.01, 0.02, 0.5, null]), count: 1 }));
  writeFileSync(join(tmp, "data", "spend.jsonl"), spend.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const routes = Array.from({ length: days * 3 }, (_, i) => ({ ts: new Date(NOW - (i / 3) * DAY - HOUR).toISOString(), source: rnd.pick(["llm", "template", "override"]), route: rnd.pick(["haiku", "sonnet", "main"]), prompt: rnd.pick(PROMPTS), confidence: 0.6 + rnd.next() * 0.4, reason: "", ms: rnd.int(400) }));
  // And a decision a second after each prompt the router decided on, so its record can be scored.
  for (const r of routed) routes.push({ ...routes[0]!, ts: new Date(r.at + 1000).toISOString(), source: "llm", route: rnd.pick(["haiku", "sonnet"]), prompt: r.prompt });
  writeFileSync(join(tmp, "data", "router", "route.jsonl"), routes.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const scripts = [["bash .claude/hooks/guard.sh", "PreToolUse", "Bash"], ["bash .claude/hooks/fmt.sh", "PostToolUse", "Edit"], ["bash .claude/hooks/stop-checks.sh", "Stop", undefined]] as const;
  // Sixty runs a day: each hook runs well over a hundred times a week, and the guard (on every Bash call) is slow.
  hookRuns(tmp, root, Array.from({ length: days * 60 }, (_, i) => {
    const [script, event, tool] = rnd.pick(scripts);
    const ms = rnd.next() < 0.05 ? 2500 + rnd.int(3000) : event === "PreToolUse" ? 260 + rnd.int(200) : 20 + rnd.int(200);
    return { script, event, ...(tool ? { tool } : {}), ms, at: NOW - (i / 60) * DAY - HOUR, session: `sim-c${rnd.int(size.sessions)}`, exit: rnd.next() < 0.03 ? 2 : 0 };
  }));
}

/**
 * The last few hours, as a working day looks: a session that asks questions and waits on a plan,
 * runs background tests that fail then pass (one still running), has reviewers approve or ask for
 * changes, and a prompt hook whose skill hint is followed; the token optimizer's savings; branch
 * coverage in an lcov report.
 */
function today(root: string, tmp: string) {
  const dir = projectDir(root, tmp);
  const T = NOW - 5 * HOUR;
  const s = new Session("sim-today", root);
  s.prompt(T, "ship the release");
  s.call(T + MIN, "q1", "AskUserQuestion", { questions: [{ question: "Which version should ship?" }] });
  s.result(T + 21 * MIN, "q1", "1.9");
  s.call(T + 22 * MIN, "p1", "ExitPlanMode", { plan: "Bump, tag, push." });
  s.result(T + 40 * MIN, "p1", "Approved");
  const E2E = "npm run test:e2e 2>&1 | tail -40";
  s.background(T + 41 * MIN, "b1", E2E, "Run e2e tests", { at: T + 44 * MIN, status: "failed" });
  s.background(T + 45 * MIN, "b2", E2E, "Run e2e tests", { at: T + 48 * MIN, status: "completed" });
  s.background(T + 49 * MIN, "b3", "bash scripts/ship.sh", "Ship it", { at: T + 55 * MIN, status: "stopped" });
  s.stopHooks(T + 56 * MIN, "bash .claude/hooks/stop-checks.sh", 40_000, "today-stop");
  (["changes-required", "approve", "approve"] as const).forEach((v, i) => reviewRun(dir, s, T + (60 + 5 * i) * MIN, `t${i}`, "code-reviewer", v));
  // Still running: started ten minutes ago.
  s.background(NOW - 10 * MIN, "b4", E2E, "Run e2e tests", null);
  // A monitor watching the deploy log, with its newest event.
  s.call(NOW - 8 * MIN, "mon1", "Monitor", { description: "Watch the deploy log", command: "tail -f deploy.log" });
  s.result(NOW - 8 * MIN + 1000, "mon1", "Monitor started (task mon-1)");
  s.lines.push(JSON.stringify({ sessionId: "sim-today", cwd: root, gitBranch: "main", timestamp: new Date(NOW - 4 * MIN).toISOString(), uuid: "sim-today-ev", type: "user", message: { role: "user", content: "<task-notification>\n<task-id>mon-1</task-id>\n<status>running</status>\n<event>deploy step 3 of 5 passed</event>\n</task-notification>" } }));
  // A question asked a minute ago and not yet answered.
  s.prompt(NOW - 3 * MIN, "push the tag");
  s.call(NOW - 2 * MIN, "q2", "AskUserQuestion", { questions: [{ question: "Push the tag now?" }] });
  writeSession(dir, s);
  // A prompt hook naming a skill, which the session then loads: a hint followed.
  const h = new Session("sim-hint", root);
  for (let i = 0; i < 3; i++) {
    const at = NOW - (4 - i) * HOUR;
    h.prompt(at, "write the release notes for this week");
    h.lines.push(JSON.stringify({ sessionId: "sim-hint", cwd: root, gitBranch: "main", timestamp: new Date(at + 1000).toISOString(), uuid: `hint-${i}`, type: "attachment", attachment: { type: "hook_additional_context", hookEvent: "UserPromptSubmit", hookName: "UserPromptSubmit", toolUseID: `hint-tu-${i}`, content: "The release-notes skill applies here." } }));
    if (i < 2) { h.call(at + 20_000, `sk${i}`, "Skill", { skill: "release-notes" }); h.result(at + 25_000, `sk${i}`, "Loaded."); }
  }
  writeSession(dir, h);
  mkdirSync(join(tmp, "data"), { recursive: true });
  writeFileSync(join(tmp, "data", "tuning.json"), JSON.stringify({ savings: { last_30d: 48_000, last_session: 1200 } }));
  // Branch coverage: two files' branches, some taken.
  put(root, "coverage/branches.info", ["TN:", "SF:src/core/m0.ts", "DA:16,4", "DA:17,0", "BRDA:16,0,0,4", "BRDA:16,0,1,0", "BRDA:18,1,0,2", "BRDA:18,1,1,1", "LF:2", "LH:1", "BRF:4", "BRH:3", "end_of_record", "SF:src/ui/m0.ts", "DA:16,1", "BRDA:16,0,0,1", "BRDA:16,0,1,0", "LF:1", "LH:1", "BRF:2", "BRH:1", "end_of_record", ""].join("\n"));
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify(merge(readJson(join(root, ".claude", "wit.json")), { coverageReports: [{ path: "coverage/branches.info" }] })));
}

/**
 * Builds the simulated project in `root` (the fixture's seeded project, its throwaway folder `tmp`).
 * Returns what a test or the bench needs to know about it.
 */
/** The feature fixtures the simulated project starts from (compareSeed includes Discover's). */
export const BASE_SEEDS: ((root: string, tmp: string) => void)[] = [coachSeed, holdoutSeed, (r, t) => richSessions(r, t), seedQuality, compareSeed, improveSeed, uiSeed];

export function simulate(root: string, tmp: string, size: Size = "small", seeds = BASE_SEEDS, sizes = SIZES) {
  const s = sizes[size];
  const rnd = random(size === "small" ? 7 : 11);
  compose(root, tmp, seeds);
  const files = s.tree ? [] : code(root, s.modules);
  // Releases are the deploys; GitHub is read through the stand-in.
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify(merge(readJson(join(root, ".claude", "wit.json")), { gh: true, deploy: "auto" })));
  const truth = emptyTruth();
  const branches = s.tree ? (files.push(...declaredHistory(root, s.tree, truth)), []) : history(root, tmp, s, files, rnd, truth);
  const routed = sessions(root, tmp, s, branches, rnd, truth);
  const bin = ci(root, tmp, s, branches, rnd, truth);
  witState(root, tmp, s, rnd, routed);
  today(root, tmp);
  writeFileSync(join(tmp, "truth.json"), JSON.stringify(truth));
  return { size, files: files.length, branches: branches.length, bin, truth };
}
