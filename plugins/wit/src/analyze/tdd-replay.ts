/**
 * Replay TDD's verdicts and its node:test core (PRAC-22, PRAC-31, §7), shared by Wit's Replay runner
 * and the dev script `npm run tdd:evidence`: a commit's tests run against its parent's code (the
 * commit's test files laid over it), then at the commit. A test is red when it did not pass against
 * the parent, green when it passed at the commit. Pure.
 */
import { relative } from "node:path";

/** "not runnable: <why>": the run couldn't be made to mean anything (dependencies differ, no command), so it is never red. */
export type NotRunnable = `not runnable: ${string}`;
export type Verdict =
  | "red-then-green"
  | "tests already passed without the change"
  | "tests did not pass at the commit"
  | "inconclusive: a test run hung"
  | "no tests"
  | NotRunnable;

/** The not-runnable verdict for a reason. */
export const NOT_RUNNABLE = (why: string): NotRunnable => `not runnable: ${why}`;

/** One event of node:test's stream (`--test-reporter` emitting each event as a JSON line). */
export type TestEvent = { type: string; name: string; nesting: number; file: string; kind?: string; skip?: boolean; todo?: boolean };

/** Leaf tests from reporter events, keyed "file > parent > test" relative to root; skipped tests, suites and parents drop out. */
export const leafResults = (events: TestEvent[], root: string): { tests: Map<string, boolean>; unloaded: Set<string> } => {
  const tests = new Map<string, boolean>();
  const unloaded = new Set<string>();
  const pending = new Map<string, { path: string[]; pass: boolean }[]>();
  for (const e of events) {
    const file = relative(root, e.file).split("\\").join("/");
    const children = pending.get(`${file}\t${e.nesting + 1}`) ?? [];
    pending.delete(`${file}\t${e.nesting + 1}`);
    const here = pending.get(`${file}\t${e.nesting}`) ?? [];
    pending.set(`${file}\t${e.nesting}`, here);
    if (children.length) here.push(...children.map((c) => ({ path: [e.name, ...c.path], pass: c.pass })));
    else if (e.nesting === 0 && e.type === "test:fail" && (e.name === e.file || e.file.endsWith(`/${e.name}`))) unloaded.add(file);
    else if (e.kind !== "suite" && !e.skip && !e.todo) here.push({ path: [e.name], pass: e.type === "test:pass" });
    if (e.nesting === 0) {
      for (const t of here) {
        const key = [file, ...t.path].join(" > ");
        tests.set(key, (tests.get(key) ?? true) && t.pass);
      }
      pending.delete(`${file}\t0`);
    }
  }
  return { tests, unloaded };
};

/** The tests that did not pass against the parent: failed there, or never reported by a file that ended (a file stopped at the limit proves nothing). */
export const redTests = (tests: string[], parent: { tests: Map<string, boolean>; hung: Set<string> }): string[] =>
  tests.filter((t) => {
    const v = parent.tests.get(t);
    return v === undefined ? !parent.hung.has(t.slice(0, t.indexOf(" > "))) : !v;
  });

/**
 * A commit's verdict from its tests (every test at the commit), the red ones (against the parent) and
 * the green ones (at the commit). A reason it couldn't run comes first: such a run is never red.
 */
export const verdictOf = (c: { tests: string[]; red: string[]; green: string[]; files?: string[]; hung?: string[]; notRunnable?: string }): Verdict => {
  if (c.notRunnable !== undefined) return NOT_RUNNABLE(c.notRunnable);
  const green = new Set(c.green);
  if (c.red.some((t) => green.has(t))) return "red-then-green";
  if (c.hung?.length) return "inconclusive: a test run hung";
  if (!c.tests.length) return c.files?.length ? "tests did not pass at the commit" : "no tests";
  return c.green.length ? "tests already passed without the change" : "tests did not pass at the commit";
};
