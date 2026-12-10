/**
 * A benchmark suite (BENCH-1), from `.claude/wit/bench.json` (else the legacy folder's bench.json):
 * the tasks to run, each with a check that says whether it's done, and the arms to run them with
 * (a product, a model, files written first, more arguments). The first arm is the baseline the
 * others are compared with. Every problem is reported at once, named by its field.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LEGACY_DIR } from "../../core/paths.ts";

export interface BenchTask {
  id: string;
  prompt: string;
  /** A shell command run in the sandbox afterwards: exit 0 means done. */
  check: string;
  setup: string | null;
  timeoutMinutes: number;
}

export interface BenchArm {
  id: string;
  product: string;
  model: string | null;
  /** Files written into the sandbox before the run, such as a CLAUDE.md to try. */
  files: Record<string, string>;
  args: string[];
  /** "all" lets the agent run without asking (each product's own skip-permissions switch); "default" accepts edits only. */
  permissions: "default" | "all";
  /** Environment variables set for the agent only, on top of Wit's own (a key file, a base URL). */
  env: Record<string, string>;
}

export interface BenchSuite {
  runs: number;
  /** The commit every run starts from. */
  ref: string;
  maxCostPerRun: number | null;
  tasks: BenchTask[];
  arms: BenchArm[];
}

export const BENCH_FILE = join(".claude", "wit", "bench.json");
export const LEGACY_BENCH_FILE = join(LEGACY_DIR, "bench.json");

const ID = /^[A-Za-z0-9_-]+$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const insideProject = (path: string) => path !== "" && !path.startsWith("/") && !/^[A-Za-z]:/.test(path) && !path.split(/[\\/]/).includes("..");

/** Reads a suite; throws listing every problem. `products` are the families that can run. */
export function parseSuite(text: string, products: string[]): BenchSuite {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`The benchmark suite isn't valid JSON (${(e as Error).message}).`);
  }
  if (!isObject(doc)) throw new Error("The benchmark suite is a JSON object with tasks and arms.");
  const problems: string[] = [];
  const check = (ok: boolean, where: string, want: string) => (ok || problems.push(`${where}: ${want}`), ok);
  const optional = <T>(v: unknown, ok: (v: unknown) => boolean, where: string, want: string, fallback: T): T => (v === undefined || !check(ok(v), where, want) ? fallback : (v as T));
  const list = (v: unknown, name: string, want: string) => (check(Array.isArray(v) && v.length > 0, name, want) ? (v as unknown[]) : []);
  const unique = (ids: string[], name: string) => ids.forEach((id, i) => ids.indexOf(id) < i && problems.push(`${name}: the id "${id}" is used twice`));

  const runs = optional(doc.runs, (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 20, "runs", "a whole number from 1 to 20", 3);
  const ref = optional(doc.ref, isText, "ref", "a git branch, tag or commit", "HEAD");
  const maxCostPerRun = optional<number | null>(doc.maxCostPerRun, (v) => typeof v === "number" && v > 0, "maxCostPerRun", "a number of dollars above 0", null);
  const tasks = list(doc.tasks, "tasks", "at least one task").flatMap((t, i): BenchTask[] => {
    const at = `tasks[${i}]`;
    if (!check(isObject(t), at, "an object")) return [];
    const o = t as Record<string, unknown>;
    check(typeof o.id === "string" && ID.test(o.id), `${at}.id`, "letters, digits, - and _ only");
    check(isText(o.prompt), `${at}.prompt`, "the instruction to give the agent");
    check(isText(o.check), `${at}.check`, "a shell command that exits 0 when the task is done");
    return [{
      id: String(o.id), prompt: String(o.prompt), check: String(o.check),
      setup: optional<string | null>(o.setup, isText, `${at}.setup`, "a shell command, or leave it out", null),
      timeoutMinutes: optional(o.timeoutMinutes, (v) => typeof v === "number" && v > 0 && v <= 120, `${at}.timeoutMinutes`, "minutes, above 0 and at most 120", 15),
    }];
  });
  unique(tasks.map((t) => t.id), "tasks");
  const arms = list(doc.arms, "arms", "at least one arm (the first is the baseline)").flatMap((a, i): BenchArm[] => {
    const at = `arms[${i}]`;
    if (!check(isObject(a), at, "an object")) return [];
    const o = a as Record<string, unknown>;
    check(typeof o.id === "string" && ID.test(o.id), `${at}.id`, "letters, digits, - and _ only");
    check(products.includes(o.product as string), `${at}.product`, `one of ${products.join(", ")}`);
    const files = optional<Record<string, unknown>>(o.files, isObject, `${at}.files`, "an object of path → text", {});
    for (const [path, text] of Object.entries(files)) check(insideProject(path) && typeof text === "string", `${at}.files["${path}"]`, "text, at a path inside the project");
    return [{
      id: String(o.id), product: String(o.product),
      model: optional<string | null>(o.model, isText, `${at}.model`, "a model name, or leave it out", null),
      files: files as Record<string, string>,
      args: optional<string[]>(o.args, (v) => Array.isArray(v) && v.every((x) => typeof x === "string"), `${at}.args`, "a list of arguments", []),
      permissions: optional<"default" | "all">(o.permissions, (v) => v === "default" || v === "all", `${at}.permissions`, '"default" or "all"', "default"),
      env: optional<Record<string, string>>(o.env, (v) => isObject(v) && Object.entries(v).every(([k, x]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof x === "string"), `${at}.env`, "an object of NAME → text", {}),
    }];
  });
  unique(arms.map((a) => a.id), "arms");
  if (problems.length) throw new Error(`The benchmark suite has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  return { runs, ref, maxCostPerRun, tasks, arms };
}

/** The project's suite and where it came from; null when there is none. */
export function loadSuite(root: string, products: string[]): { suite: BenchSuite; from: string } | null {
  for (const f of [BENCH_FILE, LEGACY_BENCH_FILE]) if (existsSync(join(root, f))) return { suite: parseSuite(readFileSync(join(root, f), "utf8"), products), from: f };
  return null;
}

export const EXAMPLE_SUITE = {
  runs: 3,
  ref: "HEAD",
  maxCostPerRun: 0.5,
  tasks: [{ id: "readme-typo", prompt: "Fix any spelling mistakes in README.md. Change nothing else.", check: "git diff --quiet -- . ':!README.md'", timeoutMinutes: 10 }],
  arms: [
    { id: "baseline", product: "claude-code" },
    { id: "haiku", product: "claude-code", model: "claude-haiku-4-5" },
  ],
};

/** Writes an example suite when the project has none; false when one is there. */
export function initSuite(root: string): { path: string; wrote: boolean } {
  const path = join(root, BENCH_FILE);
  if (existsSync(path)) return { path, wrote: false };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(EXAMPLE_SUITE, null, 2)}\n`);
  return { path, wrote: true };
}
