/**
 * Builds a declared scenario (../scenario-types.ts) into a real repository: one fast-import stream
 * for every commit, branch and tag, then the worktrees, the newest version of each report at its
 * time (with the uncommitted changes its checkout had when it was written), and .claude/wit.json.
 */
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Files, filesOf, fold, parentsOf, type Report, type Scenario } from "../scenario-types.ts";
import { CACHE_DIR, cached, contentKey } from "./cache.ts";
import { fastImport, runGit, type StreamCommit, type StreamTag, stream } from "./fastimport.ts";

/** A built scenario: its folder and each step's commit. */
export type Built = { dir: string; shas: Record<string, string> };

const MARKS = ".git/sim-marks";

/** The commits and tags of a scenario, as the fast-import stream takes them. */
export function compile(s: Scenario): { commits: StreamCommit[]; tags: StreamTag[] } {
  const parents = parentsOf(s);
  // Each step's changes against its first parent, from one pass that holds only the trees later steps read.
  const delta = new Map<string, Files>();
  fold(s, filesOf, { want: [], onStep: (st, d) => delta.set(st.id, d) });
  const mark = new Map(s.steps.map((st, i) => [st.id, i + 1]));
  const tags: StreamTag[] = [];
  const commits = s.steps.map((st): StreamCommit => {
    for (const field of ["sessions", "ci", "rewrite"] as const) if (st[field] !== undefined) throw new Error(`${st.id}: ${field} is not built yet`);
    const ps = parents.get(st.id)!;
    if (typeof st.tag === "string") tags.push({ name: st.tag, mark: mark.get(st.id)! });
    else if (st.tag) {
      if (st.tag.move || st.tag.delete) throw new Error(`${st.id}: moving or deleting a tag is not built yet`);
      tags.push({ name: st.tag.name, mark: mark.get(st.tag.on ?? st.id)!, ...(st.tag.message === undefined ? {} : { message: st.tag.message, at: st.at }) });
    }
    const trailers = Object.entries({ ...st.trailers, "Scenario-Step": st.id }).map(([k, v]) => `${k}: ${v}`).join("\n");
    return {
      mark: mark.get(st.id)!,
      branch: st.branch ?? "main",
      at: st.at,
      msg: `${st.msg}\n\n${trailers}\n`,
      parents: ps.map((p) => mark.get(p)!),
      files: delta.get(st.id)!,
    };
  });
  return { commits, tags };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A report version's text, as its runner writes it (its id is in it, so every version differs). */
export function reportText(r: Report): string {
  if (r.kind === "lcov") {
    return `TN:${r.id}\n${r.files.map((f) => `SF:${f.file}\n${Array.from({ length: f.lines }, (_, i) => `DA:${i + 1},${i < f.hit ? 1 : 0}\n`).join("")}LF:${f.lines}\nLH:${f.hit}\nend_of_record\n`).join("")}`;
  }
  const failed = r.cases.filter((c) => c.status === "failed").length;
  const cases = r.cases.map((c) => {
    const body = c.status === "failed" ? `<failure message="failed"/>` : c.status === "skipped" ? "<skipped/>" : "";
    return `<testcase name="${esc(c.name)}" classname="${esc(c.suite ?? "sim")}"${c.file ? ` file="${esc(c.file)}"` : ""}>${body}</testcase>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${r.id} -->\n<testsuites>\n<testsuite name="sim" tests="${r.cases.length}" failures="${failed}">\n${cases.join("")}</testsuite>\n</testsuites>\n`;
}

const put = (dir: string, p: string, text: string) => {
  mkdirSync(dirname(join(dir, p)), { recursive: true });
  writeFileSync(join(dir, p), text);
};

/** Writes one report version in its checkout (`dir`: the main checkout or the worktree), with its time. */
export function writeReport(dir: string, r: Report): void {
  put(dir, r.path, reportText(r));
  utimesSync(join(dir, r.path), r.at / 1000, r.at / 1000);
}

/** Lays uncommitted changes over a checkout. */
export function overlay(dir: string, files: Files): void {
  for (const [p, v] of Object.entries(files)) {
    if (v === null) rmSync(join(dir, p), { force: true });
    else put(dir, p, typeof v === "string" ? v : v.content);
  }
}

/** Plain objects merged key by key; anything else: the later value. */
function mergeConfig(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out = { ...a };
  const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  for (const [k, v] of Object.entries(b)) out[k] = plain(out[k]) && plain(v) ? mergeConfig(out[k], v) : v;
  return out;
}

/** Each step's commit, read back from the build's marks. */
function shasOf(dir: string, s: Scenario): Record<string, string> {
  const byMark = new Map(readFileSync(join(dir, MARKS), "utf8").trim().split("\n").map((l) => l.slice(1).split(" ") as [string, string]));
  return Object.fromEntries(s.steps.map((st, i) => [st.id, byMark.get(String(i + 1))!]));
}

/** Builds the scenario in `dir` (a new or empty folder). */
export function build(s: Scenario, dir: string): Built {
  const { commits, tags } = compile(s);
  const head = s.head ?? "main";
  const branchOf = new Map<string, string>();
  for (const st of s.steps) if (st.worktree !== undefined) branchOf.set(st.worktree, st.branch ?? "main");
  const reports = s.steps.flatMap((st) => (st.reports ?? []).map((r) => ({ st, r })));
  for (const { st, r } of reports) if (r.worktree !== undefined && !branchOf.has(r.worktree)) throw new Error(`${st.id}: report ${r.id} is in worktree ${r.worktree}, which no step checks out`);
  fastImport(dir, stream(commits, tags), head, join(dir, MARKS));
  for (const [name, branch] of branchOf) runGit(dir, ["worktree", "add", "-q", "--relative-paths", `.claude/worktrees/${name}`, branch]);
  const where = (r: Report) => (r.worktree === undefined ? dir : join(dir, ".claude", "worktrees", r.worktree));
  // The newest version of each report in each checkout, and the changes that checkout had when its last report was written.
  const newest = new Map<string, Report>();
  const last = new Map<string, Report>();
  for (const { r } of reports) {
    newest.set(`${where(r)}\0${r.path}`, r);
    last.set(where(r), r);
  }
  for (const r of newest.values()) writeReport(where(r), r);
  for (const [at, r] of last) if (r.dirty) overlay(at, r.dirty);
  const config = s.steps.reduce((c, st) => (st.config ? mergeConfig(c, st.config) : c), {} as Record<string, unknown>);
  if (Object.keys(config).length) put(dir, ".claude/wit.json", JSON.stringify(config, null, 2));
  return { dir, shas: shasOf(dir, s) };
}

/** The code a build's output depends on, which its cache key reads. */
export const BUILD_SOURCES = ["fastimport.ts", "scenario.ts", "cache.ts", "../scenario-types.ts", "../infra.ts", "../../../src/core/gitenv.ts"].map((f) => join(import.meta.dirname, f));
/** The cache key of a scenario's build: its declaration and the code that builds it. */
export const keyOf = (s: Scenario) => contentKey(JSON.stringify(s), ...BUILD_SOURCES.map((f) => readFileSync(f, "utf8")));

/** The scenario's build, made once per cache (test-results/sim-cache) and shared: copy it before changing it. */
export function buildCached(s: Scenario, base = CACHE_DIR): Built {
  const dir = cached(keyOf(s), (d) => build(s, d), base);
  return { dir, shas: shasOf(dir, s) };
}
