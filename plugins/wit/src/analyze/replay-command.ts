/**
 * What Replay TDD runs (PRAC-31, §7): `wit.json`'s `"replay"` command, else the stack's default over
 * the commit's changed test files. Test files are chosen by `isTestFile` (every one is laid over the
 * parent) and narrowed by the runner to those it runs. The stack is read from the working tree's
 * top-level files, which also name its lockfiles and the dependency folders linked into the clone.
 * The argv is shown and hashed with the placeholder `<tmp>` for the run's own output folder. Pure.
 */
import { createHash } from "node:crypto";
import { isTestFile } from "../core/code.ts";
import type { ReplayConfig } from "../core/config.ts";

/** Stands in the argv for the run's own output folder, so what is shown and hashed never names a temporary path. */
export const TMP = "<tmp>";

export type Stack = "node" | "python" | "maven" | "gradle" | "dotnet" | "go";

/**
 * A commit's replay: its stack (null when none Wit knows), the changed test files laid over the parent,
 * the argv (null: nothing to run), where its report is (relative to the clone, `<tmp>` for the run's
 * folder, a glob, or null: its output), the lockfiles that must match, the dependency folders to link.
 */
export type ReplayPlan = { stack: Stack | null; files: string[]; argv: string[] | null; report: string | null; lockfiles: string[]; deps: string[] };

type Row = {
  stack: Stack;
  /** Whether the working tree's top-level files say it is this stack. */
  is: (top: readonly string[]) => boolean;
  /** The changed test files this runner runs. */
  runs: RegExp;
  lockfiles: string[];
  deps: string[];
  command: (run: string[], top: readonly string[]) => { argv: string[]; report: string | null };
};

const has = (...names: string[]) => (top: readonly string[]) => names.some((n) => top.includes(n));
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.\w+$/, "");
const dir = (p: string) => (p.includes("/") ? `./${p.slice(0, p.lastIndexOf("/"))}` : ".");
const uniq = (xs: string[]) => [...new Set(xs)].sort();

/** The stacks, in the order the first with a changed test file is chosen. */
const STACKS: Row[] = [
  {
    stack: "node", is: has("package.json"), runs: /\.(test|spec)\.[cm]?[jt]sx?$/,
    lockfiles: ["bun.lock", "bun.lockb", "npm-shrinkwrap.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"], deps: ["node_modules"],
    command: (run) => ({ argv: ["node", "--test", "--test-reporter=junit", `--test-reporter-destination=${TMP}/junit.xml`, ...run], report: `${TMP}/junit.xml` }),
  },
  {
    stack: "python", is: has("pyproject.toml", "setup.py", "setup.cfg", "pytest.ini", "tox.ini", "requirements.txt", "Pipfile"), runs: /(^|\/)test_[^/]*\.py$|_test\.py$/,
    lockfiles: ["Pipfile.lock", "pdm.lock", "poetry.lock", "requirements.txt", "uv.lock"], deps: [".venv", "venv"],
    command: (run) => ({ argv: ["pytest", `--junitxml=${TMP}/junit.xml`, ...run], report: `${TMP}/junit.xml` }),
  },
  {
    stack: "maven", is: has("pom.xml"), runs: /(Test|Tests|IT)\.(java|kt)$/, lockfiles: [], deps: [],
    command: (run) => ({ argv: ["mvn", "-q", "test", `-Dtest=${uniq(run.map(base)).join(",")}`], report: "target/surefire-reports/*.xml" }),
  },
  {
    stack: "gradle", is: has("build.gradle", "build.gradle.kts"), runs: /(Test|Tests|IT)\.(java|kt|groovy)$/, lockfiles: ["gradle.lockfile"], deps: [],
    command: (run, top) => ({ argv: [top.includes("gradlew") ? "./gradlew" : "gradle", "test", ...uniq(run.map(base)).flatMap((c) => ["--tests", c])], report: "build/test-results/test/*.xml" }),
  },
  {
    stack: "dotnet", is: (top) => top.some((n) => /\.(sln|csproj|fsproj|vbproj)$/.test(n)), runs: /\.(cs|fs|vb)$/, lockfiles: ["packages.lock.json"], deps: [],
    command: () => ({ argv: ["dotnet", "test", "--logger", `trx;LogFileName=${TMP}/r.trx`], report: `${TMP}/r.trx` }),
  },
  {
    stack: "go", is: has("go.mod"), runs: /_test\.go$/, lockfiles: ["go.sum"], deps: [],
    command: (run) => ({ argv: ["go", "test", "-json", ...uniq(run.map(dir))], report: null }),
  },
];

/**
 * The replay of a commit whose changed files (added, modified, renamed or copied) are `changed`, in a
 * working tree whose top-level files are `top`: `cfg.command` when set, else the default of the first
 * stack (STACKS' order) the tree is and that runs one of them. Nothing to run when no test file changed.
 */
export function replayPlan(top: readonly string[], changed: readonly string[], cfg: ReplayConfig): ReplayPlan {
  const files = changed.filter(isTestFile).sort();
  const stacks = STACKS.filter((s) => s.is(top));
  const chosen = stacks.find((s) => files.some((f) => s.runs.test(f))) ?? null;
  const row = chosen ?? (cfg.command ? (stacks[0] ?? null) : null);
  const deps = { lockfiles: row ? row.lockfiles.filter((l) => top.includes(l)) : [], deps: row ? row.deps : [] };
  if (!files.length) return { stack: null, files, argv: null, report: null, lockfiles: [], deps: [] };
  if (cfg.command) return { stack: row?.stack ?? null, files, argv: [...cfg.command], report: cfg.report, ...deps };
  if (!chosen) return { stack: null, files, argv: null, report: null, lockfiles: [], deps: [] };
  return { stack: chosen.stack, files, ...chosen.command(files.filter((f) => chosen.runs.test(f)), top), ...deps };
}

/** The sha-256 of an argv as shown: the dialog's POST carries it, and a run whose argv differs is refused. */
export const argvHash = (argv: readonly string[]): string => createHash("sha256").update(JSON.stringify(argv)).digest("hex");

/** An argv or a report path at run time: `<tmp>` replaced by the run's output folder. */
export function atRun(v: string, out: string): string;
export function atRun(v: readonly string[], out: string): string[];
export function atRun(v: string | readonly string[], out: string): string | string[] {
  return typeof v === "string" ? v.split(TMP).join(out) : v.map((a) => a.split(TMP).join(out));
}
