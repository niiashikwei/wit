/**
 * History's TDD and design evidence as one request resolves it (ARCH-30, §4): the events the fold
 * stored (guardrails and proxies), the sessions observed making each commit (observed TDD, from
 * PRAC-7's episodes through task_commits), and the report-based refactor exclusion, none of the last
 * two ever stored. Each flag carries its source and confidence, and where sources speak to the same
 * change the strongest wins: observed > guardrail > proxy (replayed joins after observed in 2.14).
 * Pure: the reads are overlay.ts's.
 */
import { type Covered, fullyCovered } from "../../core/code.ts";
import { taskOf, workStart } from "../tasks.ts";
import { episodesOf, type Step } from "../tdd.ts";
import { REFACTOR } from "./events.ts";
import { hashFid } from "./findings.ts";

/** Where a flag's evidence comes from. */
export type Source = "observed" | "guardrail" | "proxy";
/** The sources, strongest first. */
export const PRECEDENCE: readonly Source[] = ["observed", "guardrail", "proxy"];
export type Confidence = "high" | "certain" | "likely";

/** One flag at a commit (its first-parent position), naming its files by identity. */
export type Flag = {
  id: string;
  rule: string;
  family: string;
  pos: number;
  sha: string;
  source: Source;
  confidence: Confidence;
  subjects: number[];
  /** Observed only: the session it was seen in, as "observed in session <id>". */
  basis?: string;
};
/**
 * A flag before it is resolved: a test-after names code whose change was made at an earlier commit
 * (its origin, by subject), and that commit's evidence is what speaks to it.
 */
export type Candidate = Flag & { origins?: ReadonlyMap<number, number> };
/** What a source said about one file's change at a commit, flagged or not. */
export type Verdict = { pos: number; family: string; subject: number; source: Source };

/** The observed TDD flag's rule: an episode that changed the code with no failing test first. */
export const NO_RED = "no-red";

/** A coverage report's version mapped to a commit on History's line (its position), and when it was written. */
export type ReportVersion = { path: string; report: string; pos: number; at: number };

/** Report versions newest first: by the commit they ran on, then by when they were written. */
export const newestFirst = (a: ReportVersion, b: ReportVersion) => b.pos - a.pos || b.at - a.at;

/**
 * A file's as-of coverage at `pos` (QUAL-5): of each report, its newest version at or before `pos`
 * (`versions` sorted by newestFirst); of those that list the file (`rowOf`), the first that covers it
 * fully, else the newest; null when none lists it.
 */
export function asOfCoverage(versions: readonly ReportVersion[], pos: number, rowOf: (report: string) => Covered | undefined): Covered | null {
  const seen = new Set<string>();
  let newest: Covered | null = null;
  for (const v of versions) {
    if (v.pos > pos || seen.has(v.path)) continue;
    seen.add(v.path);
    const c = rowOf(v.report);
    if (!c) continue;
    if (fullyCovered(c)) return { ...c };
    newest ??= { ...c };
  }
  return newest;
}

/**
 * The observed flag a session's task makes at a commit: one no-red (high) naming the files an episode
 * changed with no failing test first, when there are any and the commit is in (A, B] (`from` is A).
 */
export function noRed(c: { pos: number; sha: string }, task: string, flagged: readonly number[], from: number): Candidate[] {
  if (!flagged.length || c.pos <= from) return [];
  return [{ id: hashFid(NO_RED, c.sha, task), rule: NO_RED, family: "tdd", pos: c.pos, sha: c.sha, source: "observed", confidence: "high", subjects: [...flagged].sort((a, b) => a - b), basis: `observed in session ${taskOf(task).session}` }];
}

/**
 * Whether a commit is a refactor, not "no test" (§4): its subject has a refactor prefix, or every
 * source file it changed is fully covered in the as-of report. A commit with no source file isn't.
 */
export function refactorOf(subject: string | null, files: readonly string[], covered: (path: string) => boolean): boolean {
  return REFACTOR.test(subject ?? "") || (files.length > 0 && files.every(covered));
}

/** The git-proxy TDD rules the refactor exclusion applies to. */
const NO_TEST = "no-test";
const TEST_AFTER = "test-after";

/**
 * The flags less what the refactor exclusion takes: a no-test at a refactor, and a test-after's files
 * whose no-test was made at one (one whose no-test isn't known, below the horizon, stays). A flag left
 * with no file goes.
 */
export function withoutRefactors(flags: readonly Candidate[], refactor: (pos: number) => boolean): Candidate[] {
  return flags.flatMap((f) => {
    if (f.rule === NO_TEST) return refactor(f.pos) ? [] : [f];
    if (f.rule !== TEST_AFTER) return [f];
    const subjects = f.subjects.filter((s) => {
      const o = f.origins?.get(s);
      return o === undefined || !refactor(o);
    });
    return subjects.length ? [{ ...f, subjects }] : [];
  });
}

const rank = (s: Source) => PRECEDENCE.indexOf(s);
const key = (pos: number, family: string, subject: number) => `${pos}\0${family}\0${subject}`;

/**
 * The flags as one answer shows them: each file's change keeps only the flags of the strongest source
 * that said anything of it (flagged or not) in the flag's family, and a flag left with no file goes.
 * By commit, strongest source first, then by rule.
 */
export function resolve(flags: readonly Candidate[], verdicts: readonly Verdict[]): Flag[] {
  const strongest = new Map<string, number>();
  for (const v of verdicts) {
    const k = key(v.pos, v.family, v.subject);
    strongest.set(k, Math.min(strongest.get(k) ?? Infinity, rank(v.source)));
  }
  const out: Flag[] = [];
  for (const { origins, ...f } of flags) {
    const subjects = f.subjects.filter((s) => (strongest.get(key(origins?.get(s) ?? f.pos, f.family, s)) ?? Infinity) >= rank(f.source));
    if (subjects.length) out.push({ ...f, subjects });
  }
  return out.sort((a, b) => a.pos - b.pos || rank(a.source) - rank(b.source) || a.rule.localeCompare(b.rule) || a.id.localeCompare(b.id));
}

/**
 * A task's work item, as PRAC-7 reads it: the session's steps from the prompt after its last code
 * change before the task (or its start) up to the task's own next prompt. `prompts` are the session's
 * prompt times, sorted; `task` is one of them.
 */
export function workItem(steps: readonly Step[], prompts: readonly number[], task: number): Step[] {
  const end = prompts.find((p) => p > task) ?? Infinity;
  const from = workStart(prompts, steps.findLast((s) => s.edit === "code" && s.at < task)?.at);
  return steps.filter((s) => s.at >= from && s.at < end);
}

/** A time at git's resolution: its whole second. */
const sec = (t: number) => Math.floor(t / 1000) * 1000;

/**
 * What a session's steps (one work item, in time order) show of commit `c`: each of its files an
 * episode changed in the file's window (after `prev(path)`, its previous landed commit, up to `c`, at
 * git's one-second resolution, as the task linker counts), flagged when any such episode had no
 * failing test before the code change (a refactor under green tests aside). By path.
 */
export function observedAt(steps: readonly Step[], c: { at: number; files: readonly string[] }, prev: (path: string) => number): { path: string; flagged: boolean }[] {
  const episodes = episodesOf(steps);
  const files = new Set(c.files);
  const out = new Map<string, boolean>();
  for (const s of steps) {
    if (s.edit !== "code" || !files.has(s.path) || sec(s.at) <= prev(s.path) || sec(s.at) > c.at) continue;
    const e = episodes.findLast((x) => x.start <= s.at)!;
    out.set(s.path, (out.get(s.path) ?? false) || (!e.redFirst && !e.refactor));
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([path, flagged]) => ({ path, flagged }));
}
