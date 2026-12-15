/**
 * Working practices Wit can switch on (PRAC-1): the list, each one's rule, and the random holdout.
 *
 * Each practice is a one-line rule added to the prompt while it is on, plus (for the testing, design
 * and requirements ones) a read-only reviewer agent. While a practice is on, about one session in
 * five (HOLDOUT_EVERY) runs without it, chosen by a hash of the session and the practice, so Wit has
 * a concurrent control group to measure the practice against (PRAC-4). Local files only: this module
 * is loaded by the UserPromptSubmit hook, so it makes no network calls (PRIV-3).
 *
 *   practices/state.json    { <id>: { on, since } }   what is switched on
 *   practices/history.jsonl one line per switch       { ts, id, on }
 *   practices/arms.jsonl    one line per session and practice  { ts, s, id, arm }  (no prompt text)
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { home, h, loadState, log, recording, saveState } from "./store.ts";

export type Group = "Cost" | "Testing" | "Design" | "Requirements" | "Process";
export type Arm = "with" | "without";

export interface Practice {
  id: string;
  label: string;
  group: Group;
  responsibility: string;
  /** The line added to the prompt while it is on; null for the router, which has its own hook. */
  rule: string | null;
  /** The reviewer agent that checks the finished work, "hook" for the router, null for rule-only. */
  agent: string | null;
  /** What its card measures, for the Glossary and the view. */
  measure: string;
  better: "higher" | "lower";
}

export const HOLDOUT_EVERY = 5;

export const PRACTICES: readonly Practice[] = [
  {
    id: "router", label: "Model router", group: "Cost", agent: "hook", better: "lower", rule: null,
    responsibility: "Sends each prompt to the cheapest model that can do it. Free rules go first, then Haiku classifies.",
    measure: "Spend per task",
  },
  {
    id: "tdd", label: "TDD", group: "Testing", agent: "practice-tests", better: "higher",
    responsibility: "Write a failing test first, then the code. Measured from the order of edits and test runs in each task.",
    rule: "TDD: write a failing test first and watch it fail, then write the code that makes it pass. When the work is done, run the practice-tests reviewer on the diff.",
    measure: "Code episodes (refactors under green tests aside) with a new test seen failing before the code changed",
  },
  {
    id: "coverage", label: "100% coverage, every requirement and path", group: "Testing", agent: "practice-tests", better: "higher",
    responsibility: "Every change ships with tests covering all its requirements and all logical paths (lines and branches).",
    rule: "Coverage: cover every requirement and every logical path (lines and branches) of the code you change with tests; don't call it done below 100% on that code.",
    measure: "Code tasks that end with a passing coverage run, every changed file at 100% where a report shows it",
  },
  {
    id: "pyramid", label: "Healthy testing pyramid", group: "Testing", agent: "practice-tests", better: "higher",
    responsibility: "Mostly unit tests, fewer integration tests, fewest end-to-end. Measured on the tests each task writes or changes.",
    rule: "Testing pyramid: add mostly fast unit tests, fewer integration tests and the fewest end-to-end tests.",
    measure: "Tests written or changed that are unit-level",
  },
  {
    id: "solid", label: "SOLID design", group: "Design", agent: "practice-design", better: "higher",
    responsibility: "Single responsibility, open/closed, Liskov, interface segregation, dependency inversion. A blind judge scores a sample of tasks.",
    rule: "SOLID: apply the SOLID principles when writing code. When the work is done, run the practice-design reviewer on the diff.",
    measure: "Average SOLID score (0-100) from a blind-judged sample",
  },
  {
    id: "requirements", label: "Requirements fully met", group: "Requirements", agent: "practice-requirements", better: "higher",
    responsibility: "Every requirement captured, implemented and tested before a task is called done.",
    rule: "Requirements: before calling work done, confirm every requirement is captured, implemented and tested, and run the practice-requirements reviewer.",
    measure: "Code tasks that end with passing tests named for the files they changed",
  },
  {
    id: "research", label: "Research first", group: "Process", agent: null, better: "higher",
    responsibility: "Read the code and the subject before planning. Measured by research calls before the first edit.",
    rule: "Research first: study the subject and the overall goal (read the code, search) before you plan or edit.",
    measure: "Research calls before the first edit (up to 10)",
  },
  {
    id: "plan", label: "Plan first, then clarify", group: "Process", agent: null, better: "higher",
    responsibility: "Plan before editing and clarify the plan before implementing. Measured by a plan and a question before the first edit.",
    rule: "Plan first: write a plan and clarify it with me before implementing; make no edits until I approve it.",
    measure: "Tasks planned and clarified before the first edit",
  },
  {
    id: "mockup", label: "Playable mockup before UI work", group: "Process", agent: null, better: "higher",
    responsibility: "For visual work, a clickable mockup is approved before any implementation.",
    rule: "Mockups: for visual or UI work, build a playable mockup and get my approval before implementing.",
    measure: "UI tasks with a mockup shown and then approved (a question or plan approval) before the first edit",
  },
  {
    id: "parallel", label: "Parallelise non-conflicting work", group: "Process", agent: null, better: "lower",
    responsibility: "Run independent tasks side by side when they touch different files. Measured by how much the agents' time overlapped.",
    rule: "Parallel: run independent tasks in parallel (separate subagents) when they touch different files and can't conflict; keep conflicting work sequential.",
    measure: "Wall time of a task's agents as a share of their summed time (lower is more parallel)",
  },
];

export const practiceById = (id: string) => PRACTICES.find((p) => p.id === id);

export const practicesDir = () => join(home(), "practices");

export interface Switch {
  on: boolean;
  since: number;
}
export type PracticeState = Record<string, Switch>;

/** What is switched on; a missing or broken file means everything is off. */
export function readState(): PracticeState {
  try {
    const raw = JSON.parse(readFileSync(join(practicesDir(), "state.json"), "utf8"));
    const out: PracticeState = {};
    for (const p of PRACTICES) {
      const s = raw?.[p.id];
      if (s && typeof s === "object" && s.on === true) out[p.id] = { on: true, since: Number(s.since) || 0 };
    }
    return out;
  } catch {
    return {};
  }
}

/** Which side of the holdout a session is on for a practice: stable for the pair, about 1 in 5 "without". */
export function armOf(session: string, id: string): Arm {
  const n = createHash("sha256").update(`${session}:${id}`).digest().readUInt32BE(0);
  return n % HOLDOUT_EVERY === 0 ? "without" : "with";
}

/**
 * The rules to add to this session's prompt: those of the practices that are on and whose arm for
 * the session is "with". The first prompt that finds a practice on records its arm (once per
 * session), so Wit can later compare tasks with and without it. Null when nothing applies.
 */
export function practiceRules(session: string): string | null {
  const state = readState();
  const on = PRACTICES.filter((p) => p.rule && state[p.id]?.on === true);
  if (!on.length) return null;
  const sid = h(session);
  const s = loadState(sid);
  const had = (s.arms ?? {}) as Record<string, Arm>;
  const arms = { ...had };
  // The session's own state may be gone (cleared, or another process): an arm already in arms.jsonl
  // stands, so it is never recorded twice (PRAC-30). Read only when the state is missing one.
  const missing = on.filter((p) => !Object.hasOwn(had, p.id));
  const recorded = missing.length ? new Map(readArms().filter((a) => a.s === session).map((a) => [a.id, a.arm])) : new Map<string, Arm>();
  for (const p of on) arms[p.id] ??= recorded.get(p.id) ?? armOf(session, p.id);
  const lines = on.filter((p) => arms[p.id] === "with").map((p) => `- ${p.rule}`);
  // Recording the arms, and that the rules went out, must never cost the prompt its rules.
  const fresh = missing.filter((p) => !recorded.has(p.id));
  try {
    if (missing.length) {
      // With metrics off the arm still decides the rules, but no record of it is kept.
      if (fresh.length && recording()) {
        mkdirSync(practicesDir(), { recursive: true });
        const ts = Math.floor(Date.now() / 1000);
        appendFileSync(join(practicesDir(), "arms.jsonl"), fresh.map((p) => JSON.stringify({ ts, s: session, id: p.id, arm: arms[p.id] }) + "\n").join(""));
      }
      s.arms = arms;
      saveState(sid, s);
    }
  } catch {
    /* not recorded: the arm is a hash, so the next prompt records the same one */
  }
  if (lines.length) log({ e: "practices", s: sid, n: lines.length });
  return lines.length ? `Wit practices (switched on):\n${lines.join("\n")}` : null;
}

export interface ArmRecord {
  ts: number;
  s: string;
  id: string;
  arm: Arm;
}

/** Every recorded arm (session, practice, arm), once per session and practice (the first record); broken lines are skipped. */
export function readArms(): ArmRecord[] {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "arms.jsonl"), "utf8");
  } catch {
    return [];
  }
  const out: ArmRecord[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    try {
      const r = JSON.parse(line);
      if (typeof r.s === "string" && typeof r.id === "string" && (r.arm === "with" || r.arm === "without") && !seen.has(`${r.s}|${r.id}`)) {
        seen.add(`${r.s}|${r.id}`);
        out.push(r);
      }
    } catch {
      /* a partial or blank line */
    }
  }
  return out;
}

/** Records one switch in history.jsonl: the one place its line format is written (readHistory reads it). */
export function appendHistory(ts: number, id: string, on: boolean) {
  mkdirSync(practicesDir(), { recursive: true });
  appendFileSync(join(practicesDir(), "history.jsonl"), JSON.stringify({ ts, id, on }) + "\n");
}

/** The recorded switches, oldest first; broken lines are skipped. */
export function readHistory(): { ts: number; id: string; on: boolean }[] {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "history.jsonl"), "utf8");
  } catch {
    return [];
  }
  const out: { ts: number; id: string; on: boolean }[] = [];
  for (const line of text.split("\n")) {
    try {
      const r = JSON.parse(line);
      if (typeof r.ts === "number" && typeof r.id === "string" && typeof r.on === "boolean") out.push(r);
    } catch {
      /* a partial or blank line */
    }
  }
  return out;
}

/** One line of the blind judge's file (practices/solid.jsonl): a score, or a recorded skip (no score). */
export interface JudgedLine {
  task: string;
  session: string;
  arm: Arm;
  score?: unknown;
  at: number;
}

/** Every line of the blind judge's file that names a task and an arm; broken lines are skipped. */
export function readJudgedLines(): JudgedLine[] {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "solid.jsonl"), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((l) => {
    try {
      const r = JSON.parse(l);
      return typeof r.task === "string" && (r.arm === "with" || r.arm === "without") ? [r] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Where the Practices analysis reads what the hook and the switches recorded: the switch history,
 * each session's arms, what is switched on and the blind judge's lines. The analysis takes one as
 * an argument, so it reads no file itself and a test can hand it the records directly.
 */
export interface PracticeSource {
  history(): { ts: number; id: string; on: boolean }[];
  arms(): ArmRecord[];
  state(): PracticeState;
  judged(): JudgedLine[];
}

/** The practice files in Wit's data home. */
export const fileSource: PracticeSource = { history: readHistory, arms: readArms, state: readState, judged: readJudgedLines };
