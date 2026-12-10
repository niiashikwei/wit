/**
 * How closely a session's work followed test-driven development, from the order of its test edits,
 * test runs and code edits (PRAC-7, TARGET-2).
 *
 * The code edits are split into episodes: a run of code edits with no test edit or test run between
 * them. For each episode:
 *   test-first: was a test written (since the previous episode) before the code changed?
 *   red-first:  did a test run fail after that test was written, before the code changed?
 *   verified:   did a passing test run follow, before the next episode began?
 *   refactor:   did it start under a passing run with no new test, and end with a passing run?
 *               Changing code under green tests is TDD's third step, not a skipped test.
 * A failing run before any new test (an already broken suite) is not red.
 */
import { editKind,               } from "../core/code.js";

                           
                   
                    
                   
                   
                    
 

                             
                   
                               
                              
                              
 

/** One thing a session did: an edit of a kind, or a test run that passed or failed. */
                                                                                 

export const editStep = (at        , path        )       => ({ at, edit: editKind(path), passed: null });
export const runStep = (at        , passed         )       => ({ at, edit: null, passed });

/** The episodes in steps already in time order. */
export function tddOf(steps                 )           {
  const s           = { episodes: 0, testFirst: 0, redFirst: 0, verified: 0, refactors: 0 };
  let testEdited = false, red = false, inEpisode = false, awaitingGreen = false, green = false, refactoring = false;
  for (const step of steps) {
    if (step.edit === "test") {
      testEdited = true;
      inEpisode = false;
    } else if (step.passed !== null) {
      if (!step.passed && testEdited) red = true;
      if (step.passed && awaitingGreen) {
        s.verified++;
        if (refactoring) s.refactors++;
        awaitingGreen = false;
      }
      green = step.passed;
      inEpisode = false;
    } else if (step.edit === "code" && !inEpisode) {
      s.episodes++;
      if (testEdited) s.testFirst++;
      if (testEdited && red) s.redFirst++;
      refactoring = green && !testEdited;
      testEdited = red = green = false;
      inEpisode = awaitingGreen = true;
    }
  }
  return s;
}

/** The rates over many sessions' or tasks' stats; null where there were no episodes. */
export function tddSummary(stats                    )             {
  const t           = { episodes: 0, testFirst: 0, redFirst: 0, verified: 0, refactors: 0 };
  for (const s of stats) {
    t.episodes += s.episodes;
    t.testFirst += s.testFirst;
    t.redFirst += s.redFirst;
    t.verified += s.verified;
  }
  const rate = (n        ) => (t.episodes ? n / t.episodes : null);
  return { episodes: t.episodes, testFirstRate: rate(t.testFirst), redGreenRate: rate(t.redFirst), verifiedRate: rate(t.verified) };
}
