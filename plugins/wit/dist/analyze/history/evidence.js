/**
 * History's TDD and design evidence as one request resolves it (ARCH-30, §4): the events the fold
 * stored (guardrails and proxies), the sessions observed making each commit (observed TDD, from
 * PRAC-7's episodes through task_commits), and the report-based refactor exclusion, none of the last
 * two ever stored. Each flag carries its source and confidence, and where sources speak to the same
 * change the strongest wins: observed > replayed > guardrail > proxy, Replay TDD's verdicts (PRAC-31)
 * being the second. Pure: the reads are overlay.ts's.
 */
import {               fullyCovered } from "../../core/code.js";
import { taskOf, workStart } from "../tasks.js";
import { episodesOf,           } from "../tdd.js";
import { REFACTOR } from "./events.js";
import { hashFid } from "./findings.js";

/** Where a flag's evidence comes from. */
                                                                     
/** The sources, strongest first. */
export const PRECEDENCE                    = ["observed", "replayed", "guardrail", "proxy"];
                                                       

/** One flag at a commit (its first-parent position), naming its files by identity. */
                    
             
               
                 
              
              
                 
                         
                     
                                                                                                              
                 
  
/**
 * A flag before it is resolved: a test-after names code whose change was made at an earlier commit
 * (its origin, by subject), and that commit's evidence is what speaks to it.
 */
                                                                         
/** What a source said about one file's change at a commit, flagged or not. */
                                                                                       

/** The observed TDD flag's rule: an episode that changed the code with no failing test first. */
export const NO_RED = "no-red";

/** A coverage report's version mapped to a commit on History's line (its position), and when it was written. */
                                                                                      

/** Report versions newest first: by the commit they ran on, then by when they were written. */
export const newestFirst = (a               , b               ) => b.pos - a.pos || b.at - a.at;

/**
 * A file's as-of coverage at `pos` (QUAL-5): of each report, its newest version at or before `pos`
 * (`versions` sorted by newestFirst); of those that list the file (`rowOf`), the first that covers it
 * fully, else the newest; null when none lists it.
 */
export function asOfCoverage(versions                          , pos        , rowOf                                         )                 {
  const seen = new Set        ();
  let newest                 = null;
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
export function noRed(c                              , task        , flagged                   , from        )              {
  if (!flagged.length || c.pos <= from) return [];
  return [{ id: hashFid(NO_RED, c.sha, task), rule: NO_RED, family: "tdd", pos: c.pos, sha: c.sha, source: "observed", confidence: "high", subjects: [...flagged].sort((a, b) => a - b), basis: `observed in session ${taskOf(task).session}` }];
}

/**
 * Whether a commit is a refactor, not "no test" (§4): its subject has a refactor prefix, or every
 * source file it changed is fully covered in the as-of report. A commit with no source file isn't.
 */
export function refactorOf(subject               , files                   , covered                           )          {
  return REFACTOR.test(subject ?? "") || (files.length > 0 && files.every(covered));
}

/** The git-proxy TDD rules the refactor exclusion and a replay's flag read. */
const NO_TEST = "no-test";
const TEST_AFTER = "test-after";

/** The replayed TDD flag's rule: a replay whose tests already passed without the change, or did not pass at it. */
export const REPLAYED = "replayed";
/** A finished replay of a commit (its position), with its verdict and the identities of the code it changed. */
                                                                                                
/** The verdicts that speak to a commit's TDD: red-then-green clears its proxies, the other two are a flag. */
const CLEARS = "red-then-green";
const FLAGS = ["tests already passed without the change", "tests did not pass at the commit"];

/**
 * Replay TDD's verdicts as evidence (§7): at a commit whose replay is red-then-green, already passed
 * or did not pass, the git-proxy TDD flags go (replayed outranks proxy); the last two add a filled
 * replayed flag (high) on the code the commit changed and the files of its test-after (which keep their
 * origins), so a test-only commit stays flagged. Each such replay also says something of each file
 * the commit changed (`verdicts`, source replayed), so `resolve` lets observed evidence outrank it.
 * Inconclusive, not runnable and no tests are no evidence.
 */
export function replayed(flags                      , runs                   )                                              {
  const decided = runs.filter((r) => r.verdict === CLEARS || FLAGS.includes(r.verdict));
  const at = new Set(decided.map((r) => r.pos));
  const proxy = (f           ) => f.family === "tdd" && f.source === "proxy" && at.has(f.pos);
  const kept = flags.filter((f) => !proxy(f));
  const added              = decided.flatMap((r) => {
    if (r.verdict === CLEARS) return [];
    // A test-after's files stay flagged, now as replayed, each still speaking to its origin's change.
    const subjects = new Set(r.subjects);
    const origins = new Map                ();
    for (const f of flags.filter((x) => x.rule === TEST_AFTER && x.pos === r.pos && proxy(x)))
      for (const s of f.subjects) {
        if (subjects.has(s)) continue;
        subjects.add(s);
        const o = f.origins?.get(s);
        if (o !== undefined) origins.set(s, o);
      }
    if (!subjects.size) return [];
    const flag            = { id: hashFid(REPLAYED, r.sha), rule: REPLAYED, family: "tdd", pos: r.pos, sha: r.sha, source: "replayed", confidence: "high", subjects: [...subjects].sort((a, b) => a - b), basis: `replayed: ${r.verdict}` };
    return [origins.size ? { ...flag, origins } : flag];
  });
  const verdicts = decided.flatMap((r) => [...r.subjects].sort((a, b) => a - b).map((subject)          => ({ pos: r.pos, family: "tdd", subject, source: "replayed" })));
  return { flags: [...kept, ...added], verdicts };
}

/**
 * The flags less what the refactor exclusion takes: a no-test at a refactor, and a test-after's files
 * whose no-test was made at one (one whose no-test isn't known, below the horizon, stays). A flag left
 * with no file goes.
 */
export function withoutRefactors(flags                      , refactor                          )              {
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

const rank = (s        ) => PRECEDENCE.indexOf(s);
const key = (pos        , family        , subject        ) => `${pos}\0${family}\0${subject}`;

/**
 * The flags as one answer shows them: each file's change keeps only the flags of the strongest source
 * that said anything of it (flagged or not) in the flag's family, and a flag left with no file goes.
 * By commit, strongest source first, then by rule.
 */
export function resolve(flags                      , verdicts                    )         {
  const strongest = new Map                ();
  for (const v of verdicts) {
    const k = key(v.pos, v.family, v.subject);
    strongest.set(k, Math.min(strongest.get(k) ?? Infinity, rank(v.source)));
  }
  const out         = [];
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
export function workItem(steps                 , prompts                   , task        )         {
  const end = prompts.find((p) => p > task) ?? Infinity;
  const from = workStart(prompts, steps.findLast((s) => s.edit === "code" && s.at < task)?.at);
  return steps.filter((s) => s.at >= from && s.at < end);
}

/** A time at git's resolution: its whole second. */
const sec = (t        ) => Math.floor(t / 1000) * 1000;

/**
 * What a session's steps (one work item, in time order) show of commit `c`: each of its files an
 * episode changed in the file's window (after `prev(path)`, its previous landed commit, up to `c`, at
 * git's one-second resolution, as the task linker counts), flagged when any such episode had no
 * failing test before the code change (a refactor under green tests aside). By path.
 */
export function observedAt(steps                 , c                                          , prev                          )                                       {
  const episodes = episodesOf(steps);
  const files = new Set(c.files);
  const out = new Map                 ();
  for (const s of steps) {
    if (s.edit !== "code" || !files.has(s.path) || sec(s.at) <= prev(s.path) || sec(s.at) > c.at) continue;
    const e = episodes.findLast((x) => x.start <= s.at) ;
    out.set(s.path, (out.get(s.path) ?? false) || (!e.redFirst && !e.refactor));
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([path, flagged]) => ({ path, flagged }));
}
