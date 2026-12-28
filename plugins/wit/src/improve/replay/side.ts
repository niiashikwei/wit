/**
 * One side of a Replay TDD run (PRAC-31, §7): the command in one clone (the parent with the commit's
 * test files laid over it, or the commit), with no shell, in its own process group, then its report
 * read; and the verdict from both sides (tdd-replay.ts). A test is red when it didn't pass against the
 * parent (a file that didn't load there included), green when it passed at the commit; a side stopped
 * at its time limit proves nothing about the tests it never reported.
 */
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { atRun } from "../../analyze/replay-command.ts";
import { redTests, type Verdict, verdictOf } from "../../analyze/tdd-replay.ts";
import { parseReport, type RunResults, sniffFormat } from "../../collect/replay-reports.ts";
import { findFiles } from "../../collect/testreports.ts";
import type { ProcessRunner } from "../bench/sandbox.ts";

/** What one side gave: its results, and whether it was stopped at its limit, cancelled, or never started. */
export type Side = { results: RunResults; hung: boolean; cancelled: boolean; failed: boolean };

/** The results in `report` (relative to the clone `dir`, `<tmp>` for `out`, possibly a glob), or in the output when there is none; every file's, merged. */
export function readResults(report: string | null, dir: string, out: string, stdout: string): RunResults {
  const texts = report === null ? [stdout] : reportFiles(atRun(report, out), dir).map((f) => readFileSync(f, "utf8"));
  const merged: RunResults = { tests: new Map(), unloaded: new Set() };
  for (const text of texts) {
    const r = parseReport(sniffFormat(text), text, dir);
    for (const [k, v] of r.tests) merged.tests.set(k, (merged.tests.get(k) ?? true) && v);
    for (const u of r.unloaded) merged.unloaded.add(u);
  }
  return merged;
}

/** The files a report path names: itself when it is there, or what its glob matches inside the clone. */
function reportFiles(path: string, dir: string): string[] {
  if (/[*?{]/.test(path)) return findFiles(dir, [path]).map((f) => join(dir, f));
  const full = isAbsolute(path) ? path : join(dir, path);
  return existsSync(full) ? [full] : [];
}

/** Runs `argv` (placeholders filled in) in the clone `dir`, then reads its report. */
export async function runSide(proc: ProcessRunner, argv: readonly string[], report: string | null, dir: string, out: string, o: { timeoutMs: number; env: Record<string, string>; signal: AbortSignal }): Promise<Side> {
  const [cmd, ...args] = atRun(argv, out);
  const r = await proc.run(cmd!, args, { cwd: dir, timeoutMs: o.timeoutMs, env: o.env, cleanEnv: true, group: true, signal: o.signal });
  return { results: readResults(report, dir, out, r.stdout), hung: r.timedOut, cancelled: r.cancelled === true, failed: r.code === null && !r.timedOut && !r.cancelled };
}

/** The verdict and counts of a run from its two sides; `files` are the commit's changed test files. */
export function outcome(parent: Side, commit: Side, files: string[]): { verdict: Verdict; red: number; green: number; tests: number } {
  const tests = [...commit.results.tests.keys()].sort();
  // A side stopped at its limit: no test it didn't report is red (or green).
  const hung = new Set(parent.hung ? tests.map((t) => t.slice(0, t.indexOf(" > "))) : []);
  const red = redTests(tests, { tests: parent.results.tests, hung });
  const green = tests.filter((t) => commit.results.tests.get(t));
  const stopped = [...(parent.hung ? ["parent"] : []), ...(commit.hung ? ["commit"] : [])];
  return { verdict: verdictOf({ tests, red, green, files, hung: stopped }), red: red.length, green: green.length, tests: tests.length };
}
