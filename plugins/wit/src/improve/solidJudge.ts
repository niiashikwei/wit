/**
 * The blind SOLID judge (PRAC-9): on request, Claude (Sonnet, through your own `claude` CLI login)
 * reads the source files a sample of recent coding tasks changed and scores each of the five
 * principles 0-100. It is never told which arm the session was in, so the with/without comparison
 * stays fair. It spends tokens and sends code to Claude (PRIV-5), so it only runs when asked.
 * Scores go to practices/solid.jsonl, which the Practices report reads.
 */
import { budgetStatus, fits, recordSpend } from "../core/budget.ts";
import { costOf } from "../core/pricing.ts";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isSource, solidCandidates } from "../analyze/practices.ts";
import { baseOf, classifyPath, sessionFile } from "../core/paths.ts";
import { practicesDir } from "../hooks/practices.ts";
import { claudeRunner, REPLY_TOKENS } from "./promptJudge.ts";

export const SAMPLE = 20;
const FILES = 3;
const LINES = 150;

export const solidPrompt = (files: { path: string; text: string }[]) =>
  "Score this code against the five SOLID principles, each 0-100 (100 = exemplary): " +
  "S single responsibility, O open/closed, L Liskov substitution, I interface segregation, D dependency inversion. " +
  'Answer with only one JSON object: {"S":n,"O":n,"L":n,"I":n,"D":n}.\n\n' +
  files.map((f) => `--- ${f.path}\n${f.text}`).join("\n\n");

/** The five scores and their mean from the judge's answer, or null when it isn't a score. */
export function parseScores(out: string): { principles: Record<string, number>; score: number } | null {
  const m = /\{[^{}]*\}/.exec(out);
  if (!m) return null;
  try {
    const raw = JSON.parse(m[0]);
    const principles: Record<string, number> = {};
    for (const k of ["S", "O", "L", "I", "D"]) {
      if (typeof raw[k] !== "number") return null;
      principles[k] = Math.max(0, Math.min(100, raw[k]));
    }
    return { principles, score: Math.round(Object.values(principles).reduce((a, b) => a + b, 0) / 5) };
  } catch {
    return null;
  }
}

/**
 * Judges up to SAMPLE untried coding tasks; returns how many were scored, how many were skipped (no
 * readable code, or no score) and, when Wit's budget has nothing left, why it stopped. A skipped task
 * is recorded with why, so it isn't tried (or billed) again. A task's files are already as each call
 * wrote them (buildTasks); one still relative (git's view) is read from the session's folder. Which files are code is judged by their path in the project (`root`,
 * else the session's folder), never by the folders above it.
 */
export function judgeSolid(db: DatabaseSync, now: number, root: string | null, run: (input: string) => string = (i) => claudeRunner(i, undefined, "sonnet"), project?: string) {
  let judged = 0;
  let skipped = 0;
  const cwdOf = db.prepare("select cwd from runs where session = ? and cwd is not null order by started_at desc limit 1");
  const record = (line: object) => {
    mkdirSync(practicesDir(), { recursive: true });
    appendFileSync(join(practicesDir(), "solid.jsonl"), JSON.stringify({ ...line, at: now }) + "\n");
  };
  const sample = solidCandidates(db, now, root).slice(0, SAMPLE);
  for (let i = 0; ; i++) {
    const blocked = fits(null, budgetStatus(now));
    if (blocked) return { judged, skipped, blocked };
    if (i === sample.length) break;
    const { task, arm } = sample[i]!;
    const cwd = (cwdOf.get(task.session) as { cwd: string } | undefined)?.cwd;
    const base = baseOf(root, cwd);
    const files = task.files
      .filter((f) => isSource(classifyPath(base, f)))
      .slice(0, FILES)
      .flatMap((path) => {
        try {
          return [{ path, text: readFileSync(sessionFile(cwd, path), "utf8").split("\n").slice(0, LINES).join("\n") }];
        } catch {
          return [];
        }
      });
    const input = files.length ? solidPrompt(files) : null;
    const scored = input === null ? null : parseScores(run(input));
    // Wit's own spend (BUD-2): an estimate at Sonnet's list price for each prompt sent.
    if (input !== null) recordSpend({ at: now, part: "solid", usd: costOf("claude-sonnet-4-5", { tokensIn: Math.ceil(input.length / 4), tokensOut: REPLY_TOKENS, tokensCached: 0 }), count: 1, tokens: Math.ceil(input.length / 4) + REPLY_TOKENS, est: true, ...(project ? { project } : {}) });
    if (!scored) {
      skipped++;
      record({ task: task.id, session: task.session, arm, skipped: input === null ? "unreadable" : "unscored" });
      continue;
    }
    record({ task: task.id, session: task.session, arm, ...scored });
    judged++;
  }
  return { judged, skipped, blocked: null };
}
