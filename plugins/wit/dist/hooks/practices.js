/**
 * Working practices Wit can switch on (PRAC-1): the list, each one's rule, and the random holdout.
 *
 * Each practice is a one-line rule added to the prompt while it is on, plus (for the testing, design
 * and requirements ones) a read-only reviewer agent. While a practice is on, about one session in
 * five (HOLDOUT_EVERY) runs without it, chosen by a hash of the session and the practice, so Wit has
 * a concurrent control group to measure the practice against (PRAC-4). Subagents get the rules too,
 * from the SubagentStart hook (PRAC-32); for the practices measured on a subagent's own work each
 * run draws its own arm, by the same hash of the agent and the practice (PRAC-33). Local files only:
 * this module is loaded by the prompt and subagent hooks, so it makes no network calls (PRIV-3).
 *
 *   practices/state.json    { <id>: { on, since } }   what is switched on
 *   practices/history.jsonl one line per switch       { ts, id, on }
 *   practices/arms.jsonl    one line per session and practice  { ts, s, id, arm }  (no prompt text)
 *                           and per subagent run and practice  { ts, s, a, id, arm }
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { home, h, loadState, log, recording, saveState } from "./store.js";

                                                                               
                                     

                           
             
                
               
                         
                                                                                                  
                      
     
                                                                                                     
                                                                                                       
     
                           
                                                                                                                                                    
                       
                                                                                                 
                              
                                                                                                               
                  
                                                                                                     
                       
                                                               
                  
                             
 

export const HOLDOUT_EVERY = 5;

/** A practice as listed: with no `subagentRule`, a subagent gets the rule as it is. */
                                                                                

const LISTED                    = [
  {
    id: "router", label: "Model router", group: "Cost", agent: "hook", better: "lower", rule: null,
    subagentRule: null, perRun: false, names: /rout/i, keyPhrase: null,
    responsibility: "Sends each prompt to the cheapest model that can do it. Free rules go first, then Haiku classifies.",
    measure: "Spend per task",
  },
  {
    id: "tdd", label: "TDD", group: "Testing", agent: "practice-tests", better: "higher",
    perRun: true,
    responsibility: "Write a failing test first, then the code. Measured from the order of edits and test runs in each task.",
    rule: "TDD: write a failing test first and watch it fail, then write the code that makes it pass. When the work is done, run the practice-tests reviewer on the diff.",
    names: /\btdd\b|test-first/i, keyPhrase: /\bfailing tests? first\b|\btests? first\b|\btest-first\b|\bTDD\b|\bred[- ](?:then[- ])?green\b/i,
    measure: "Code episodes (refactors under green tests aside) with a new test seen failing before the code changed",
  },
  {
    id: "coverage", label: "100% coverage, every requirement and path", group: "Testing", agent: "practice-tests", better: "higher",
    perRun: true,
    responsibility: "Every change ships with tests covering all its requirements and all logical paths (lines and branches).",
    rule: "Coverage: cover every requirement and every logical path (lines and branches) of the code you change with tests; don't call it done below 100% on that code.",
    names: /coverage/i, keyPhrase: /\b100\s?%(?:\s+of)?\s+(?:lines?|branch(?:es)?|coverage)\b|\b(?:full|complete)\s+(?:test\s+)?coverage\b|\bcover every\b/i,
    measure: "Code tasks that end with a passing coverage run, every changed file at 100% where a report shows it",
  },
  {
    id: "pyramid", label: "Healthy testing pyramid", group: "Testing", agent: "practice-tests", better: "higher",
    perRun: true,
    responsibility: "Mostly unit tests, fewer integration tests, fewest end-to-end. Measured on the tests each task writes or changes.",
    rule: "Testing pyramid: add mostly fast unit tests, fewer integration tests and the fewest end-to-end tests.",
    names: /pyramid/i, keyPhrase: /\btest(?:ing)?[- ]pyramid\b|\bmostly (?:fast )?unit tests\b/i,
    measure: "Tests written or changed that are unit-level",
  },
  {
    id: "solid", label: "SOLID design", group: "Design", agent: "practice-design", better: "higher",
    perRun: false,
    responsibility: "Single responsibility, open/closed, Liskov, interface segregation, dependency inversion. A blind judge scores a sample of tasks.",
    rule: "SOLID: apply the SOLID principles when writing code. When the work is done, run the practice-design reviewer on the diff.",
    names: /solid/i, keyPhrase: /\bSOLID\b|\bpractice-design\b/,
    measure: "Average SOLID score (0-100) from a blind-judged sample",
  },
  {
    id: "requirements", label: "Requirements fully met", group: "Requirements", agent: "practice-requirements", better: "higher",
    perRun: true,
    responsibility: "Every requirement captured, implemented and tested before a task is called done.",
    rule: "Requirements: before calling work done, confirm every requirement is captured, implemented and tested, and run the practice-requirements reviewer.",
    names: /requirement/i, keyPhrase: /\bevery requirement\b|\brequirements? (?:are |is )?(?:fully )?met\b|\bpractice-requirements\b/i,
    measure: "Code tasks that end with passing tests named for the files they changed",
  },
  {
    id: "research", label: "Research first", group: "Process", agent: null, better: "higher",
    perRun: true,
    responsibility: "Read the code and the subject before planning. Measured by research calls before the first edit.",
    rule: "Research first: study the subject and the overall goal (read the code, search) before you plan or edit.",
    names: /research/i, keyPhrase: /\bresearch first\b|\b(?:read|study) (?:the )?(?:code|subject)\b[^.\n]{0,60}\bbefore\b/i,
    measure: "Research calls before the first edit (up to 10)",
  },
  {
    id: "plan", label: "Plan first, then clarify", group: "Process", agent: null, better: "higher",
    subagentRule: "The main thread has approved the plan; record any decision you make and its reason in your report; do not stop to ask for approval.", perRun: false,
    responsibility: "Plan before editing and clarify the plan before implementing. Measured by a plan and a question before the first edit.",
    rule: "Plan first: write a plan and clarify it with me before implementing; make no edits until I approve it.",
    names: /\bplan/i, keyPhrase: /\bplan first\b|\b(?:write|make) a plan\b[^.\n]{0,60}\b(?:approv|clarif)/i,
    measure: "Tasks planned and clarified before the first edit",
  },
  {
    id: "mockup", label: "Playable mockup before UI work", group: "Process", agent: null, better: "higher",
    subagentRule: null, perRun: false,
    responsibility: "For visual work, a clickable mockup is approved before any implementation.",
    rule: "Mockups: for visual or UI work, build a playable mockup and get my approval before implementing.",
    names: /mockup/i, keyPhrase: /\b(?:playable|clickable) mock-?up\b|\bmock-?up\b[^.\n]{0,60}\bapprov/i,
    measure: "UI tasks with a mockup shown and then approved (a question or plan approval) before the first edit",
  },
  {
    id: "parallel", label: "Parallelise non-conflicting work", group: "Process", agent: null, better: "lower",
    subagentRule: null, perRun: false,
    responsibility: "Run independent tasks side by side when they touch different files. Measured by how much the agents' time overlapped.",
    rule: "Parallel: run independent tasks in parallel (separate subagents) when they touch different files and can't conflict; keep conflicting work sequential.",
    names: /parallel/i, keyPhrase: /\bin parallel\b|\bparallel(?:ise|ize)\b/i,
    measure: "Wall time of a task's agents as a share of their summed time (lower is more parallel)",
  },
];

export const PRACTICES                      = LISTED.map((p) => ({ ...p, subagentRule: p.subagentRule === undefined ? p.rule : p.subagentRule }));

/** The practices a text asks for, in the list's order: it carries the rule, the subagent wording or the key phrase. */
export const askedFor = (text        ) =>
  PRACTICES.filter((p) => p.keyPhrase !== null && (text.includes(p.rule ) || (!!p.subagentRule && text.includes(p.subagentRule)) || p.keyPhrase.test(text))).map((p) => p.id);

export const practiceById = (id        ) => PRACTICES.find((p) => p.id === id);

export const practicesDir = () => join(home(), "practices");

                         
              
                
 
                                                   

/** What is switched on; a missing or broken file means everything is off. */
export function readState()                {
  try {
    const raw = JSON.parse(readFileSync(join(practicesDir(), "state.json"), "utf8"));
    const out                = {};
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
export function armOf(session        , id        )      {
  const n = createHash("sha256").update(`${session}:${id}`).digest().readUInt32BE(0);
  return n % HOLDOUT_EVERY === 0 ? "without" : "with";
}

/**
 * A session's arm for each of `practices`: from its own state, else its record in arms.jsonl, else the
 * hash. The one place the session's arm is decided, for its prompts and its subagents alike. Also
 * which practices its state lacked (`missing`) and which of those had no record either (`fresh`).
 * arms.jsonl is read only when the state lacks one.
 */
function sessionArms(session        , had                     , practices                     ) {
  const missing = practices.filter((p) => !Object.hasOwn(had, p.id));
  const recorded = missing.length ? sessionRecords(session) : new Map             ();
  const arms                      = { ...had };
  for (const p of practices) arms[p.id] ??= recorded.get(p.id) ?? armOf(session, p.id);
  return { arms, missing, fresh: missing.filter((p) => !recorded.has(p.id)) };
}

/**
 * Records arms in arms.jsonl: the one place its line format is written (readArms reads it). One line
 * per practice, `{ts, s, id, arm}` for the session's own arm and `{ts, s, a, id, arm}` for a subagent
 * run's (no prompt text). With metrics off nothing is kept.
 */
function appendArms(session        , practices                     , arms                               , agent         ) {
  if (!practices.length || !recording()) return;
  mkdirSync(practicesDir(), { recursive: true });
  const ts = Math.floor(Date.now() / 1000);
  const line = (p          ) => JSON.stringify(agent === undefined ? { ts, s: session, id: p.id, arm: arms[p.id] } : { ts, s: session, a: agent, id: p.id, arm: arms[p.id] });
  appendFileSync(join(practicesDir(), "arms.jsonl"), practices.map((p) => line(p) + "\n").join(""));
}

/**
 * The rules to add to this session's prompt: those of the practices that are on and whose arm for
 * the session is "with". The first prompt that finds a practice on records its arm (once per
 * session), so Wit can later compare tasks with and without it. Null when nothing applies.
 */
export function practiceRules(session        )                {
  const state = readState();
  const on = PRACTICES.filter((p) => p.rule && state[p.id]?.on === true);
  if (!on.length) return null;
  const sid = h(session);
  const s = loadState(sid);
  // The session's own state may be gone (cleared, or another process): an arm already in arms.jsonl
  // stands, so it is never recorded twice (PRAC-30).
  const { arms, missing, fresh } = sessionArms(session, (s.arms ?? {})                       , on);
  const lines = on.filter((p) => arms[p.id] === "with").map((p) => `- ${p.rule}`);
  // Recording the arms, and that the rules went out, must never cost the prompt its rules.
  try {
    if (missing.length) {
      // With metrics off the arm still decides the rules, but no record of it is kept.
      appendArms(session, fresh, arms);
      s.arms = arms;
      saveState(sid, s);
    }
  } catch {
    /* not recorded: the arm is a hash, so the next prompt records the same one */
  }
  if (lines.length) log({ e: "practices", s: sid, n: lines.length });
  return lines.length ? `Wit practices (switched on):\n${lines.join("\n")}` : null;
}

/** A session's arms as arms.jsonl records them (its subagent runs' records aside). */
const sessionRecords = (session        ) => new Map(readArms().filter((a) => a.s === session && a.a === undefined).map((a) => [a.id, a.arm]));

/**
 * The rules a subagent gets when it starts (PRAC-32): those of the practices that are on, have a
 * wording for subagents, and are "with" for this run. A practice measured on the run's own work
 * (`perRun`) draws the run's own arm from the agent's id and records it, once per run, as
 * `{ts, s, a, id, arm}` (PRAC-33), unless its session is held out of it; the others follow the
 * session's arm (sessionArms), which the prompt hook records. With no agent id every practice
 * follows the session.
 */
export function subagentRules(session        , agent        )                {
  const state = readState();
  const on = PRACTICES.filter((p) => p.subagentRule && state[p.id]?.on === true);
  if (!on.length) return null;
  const sid = h(session);
  const arms = sessionArms(session, (loadState(sid).arms ?? {})                       , on).arms;
  // A session held out of a practice holds out its runs too, with no run arm, so no work in its
  // "without" arm was done with the rule (PRAC-33).
  const own = agent ? on.filter((p) => p.perRun && arms[p.id] === "with") : [];
  for (const p of own) arms[p.id] = armOf(agent, p.id);
  // Recording the run's arms must never cost the subagent its rules. A run started again (resumed)
  // adds only the practices it has no record for yet (PRAC-33).
  try {
    if (own.length && recording()) {
      const had = new Set(readArms().filter((r) => r.s === session && r.a === agent).map((r) => r.id));
      appendArms(session, own.filter((p) => !had.has(p.id)), arms, agent);
    }
  } catch {
    /* not recorded: the arm is a hash, so the analysis can't tell it from a run that never started */
  }
  const lines = on.filter((p) => arms[p.id] === "with").map((p) => `- ${p.subagentRule}`);
  if (lines.length) log({ e: "practices", s: sid, n: lines.length, sub: 1 });
  return lines.length ? `Wit practices (switched on):\n${lines.join("\n")}` : null;
}

                            
             
            
                                                                                   
             
             
           
 

/**
 * Every recorded arm (session, run, practice, arm), once per session or run and practice (the first
 * record); broken lines are skipped.
 */
export function readArms()              {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "arms.jsonl"), "utf8");
  } catch {
    return [];
  }
  const out              = [];
  const seen = new Set        ();
  for (const line of text.split("\n")) {
    try {
      const r = JSON.parse(line);
      const key = `${r.s}|${typeof r.a === "string" ? r.a : ""}|${r.id}`;
      if (typeof r.s === "string" && typeof r.id === "string" && (r.arm === "with" || r.arm === "without") && !seen.has(key)) {
        seen.add(key);
        out.push(r);
      }
    } catch {
      /* a partial or blank line */
    }
  }
  return out;
}

/** Records one switch in history.jsonl: the one place its line format is written (readHistory reads it). */
export function appendHistory(ts        , id        , on         ) {
  mkdirSync(practicesDir(), { recursive: true });
  appendFileSync(join(practicesDir(), "history.jsonl"), JSON.stringify({ ts, id, on }) + "\n");
}

/** The recorded switches, oldest first; broken lines are skipped. */
export function readHistory()                                            {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "history.jsonl"), "utf8");
  } catch {
    return [];
  }
  const out                                            = [];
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
                             
               
                  
           
                  
             
 

/** Every line of the blind judge's file that names a task and an arm; broken lines are skipped. */
export function readJudgedLines()               {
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

/** A project's own instructions: its CLAUDE.md and .claude/CLAUDE.md, whichever exist (PRAC-36). */
export function readInstructions(root        )         {
  return [join(root, "CLAUDE.md"), join(root, ".claude", "CLAUDE.md")]
    .map((f) => {
      try {
        return readFileSync(f, "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");
}

/**
 * Where the Practices analysis reads what the hook and the switches recorded: the switch history,
 * each session's arms, what is switched on and the blind judge's lines, and the project's own
 * instructions. The analysis takes one as an argument, so it reads no file itself and a test can
 * hand it the records directly.
 */
                                 
                                                       
                      
                         
                         
                                     
 

/** The practice files in Wit's data home, and the project's CLAUDE.md files. */
export const fileSource                 = { history: readHistory, arms: readArms, state: readState, judged: readJudgedLines, instructions: readInstructions };
