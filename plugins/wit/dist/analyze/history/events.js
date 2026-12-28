/**
 * History's event findings (ARCH-30, §3): what one commit did, as `finding_events` with their subjects
 * (file lineages), git- and blob-derived only, one event per commit and rule:
 *
 * - git-proxy TDD ("tdd", proxy, likely), before any report-based exclusion (that is overlay):
 *   - `no-test`: a commit that changes code (a source file added, or its blob changed other than in its
 *     import paths) and no test, under no refactor prefix, naming the code that isn't test-first: code
 *     is test-first when a test importing it changed after the code's own last change;
 *   - `test-after`: the commit that changes a test importing code whose last change was a no-test
 *     event after the test's own last change, naming that code;
 * - guardrails ("tests", guardrail, certain), as guardrails.ts reads a diff but by count from the blobs:
 *   `tests.assertions-kept` when a test file's assertions drop (a deleted one has none), and
 *   `tests.not-skipped` when its skipped tests grow, never for a test whose blob on either side isn't
 *   scanned (missing from git, or not read);
 * - the S design breach ("solid", proxy, likely; design.ts's `large`): `large-file`, a source file of
 *   LARGE_FILE physical lines or more before the commit that it grows.
 *
 * A merge has none (its side commits are its changes). Pure.
 */
import { isTestFile } from "../../core/code.js";
import { LARGE_FILE } from "../design.js";
import { hashFid, isSource } from "./findings.js";

/** What events read from a code blob's scan. */
                                                                                         
/** A file as one side of a commit holds it: its scan null when it isn't code. */
                                                                          
/** One file's change in a commit: null before when added, null after when deleted. */
                                                                
                                                                                          
/** What the events before a commit leave: each file's last change (pos), and the code whose last change was a no-test event. */
                                                                              
                                                                                                                                                      
/** The import graph now: the tests importing a file, and the files a test imports. */
                                                                                               

export const REFACTOR = /^refactor(\(.+\))?!?:/i;
const isTest = (s             ) => s !== null && s.scan !== null && isTestFile(s.path);
const isCode = (s             ) => s !== null && s.scan !== null && isSource(s.path);
/** A file's change as `see` reads it: its blob on each side (null: added, or deleted). */
                                                                                             
/** Whether the commit changed the file's blob (added counts). */
const changed = (t            ) => t.after !== null && (t.before === null || t.before.blob !== t.after.blob);

/** The events of commit `c`, whose changes are `touches`, after `seen`, over the import graph as it now is. */
export function eventsOf(c        , touches                    , seen      , g       )          {
  if (c.merge) return [];
  const out          = [];
  const put = (rule        , family        , source                 , confidence                     , subjects          ) => {
    if (subjects.length) out.push({ id: hashFid(rule, c.sha), rule, family, source, confidence, subjects: subjects.sort((a, b) => a - b) });
  };
  const tests = [...touches].filter(([, t]) => isTest(t.before) || isTest(t.after));
  const before = (id        ) => seen.last.get(id) ?? -1;
  if (!tests.length && !REFACTOR.test(c.subject ?? "")) {
    const code = [...touches].filter(([, t]) => isCode(t.after) && changed(t) && t.before?.scan?.shape !== t.after .scan .shape).map(([id]) => id);
    put("no-test", "tdd", "proxy", "likely", code.filter((id) => !g.testsOf(id).some((t) => before(t) > before(id))));
  }
  const after = new Set        ();
  for (const [id, t] of tests) if (changed(t)) for (const l of g.importsOf(id)) if ((seen.noTest.get(l) ?? -1) > before(id)) after.add(l);
  put("test-after", "tdd", "proxy", "likely", [...after]);
  // A side that holds the file but no scan (its blob missing or not read) has counts no one knows.
  const known = tests.filter(([, t]) => [t.before, t.after].every((s) => s === null || s.scan !== null));
  const count = (s             , k                     ) => s?.scan?.[k] ?? 0;
  put("tests.assertions-kept", "tests", "guardrail", "certain", known.filter(([, t]) => count(t.after, "asserts") < count(t.before, "asserts")).map(([id]) => id));
  put("tests.not-skipped", "tests", "guardrail", "certain", known.filter(([, t]) => count(t.after, "skips") > count(t.before, "skips")).map(([id]) => id));
  const large = [...touches].filter(([, t]) => isCode(t.before) && isCode(t.after) && t.before .scan .lines >= LARGE_FILE && t.after .scan .lines > t.before .scan .lines);
  put("large-file", "solid", "proxy", "likely", large.map(([id]) => id));
  return out;
}

/** `seen` after commit `c`: each changed file's last change is `c`, and its no-test state is this commit's. */
export function see(seen      , c        , touches                         , events         )       {
  for (const [id, t] of touches) {
    if (t.after === null) seen.last.delete(id);
    else if (changed(t)) seen.last.set(id, c.pos);
    if (changed(t) || t.after === null) seen.noTest.delete(id);
  }
  for (const e of events) {
    if (e.rule === "no-test") for (const id of e.subjects) seen.noTest.set(id, c.pos);
    if (e.rule === "test-after") for (const id of e.subjects) seen.noTest.delete(id);
  }
}
