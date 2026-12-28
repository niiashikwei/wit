/**
 * The reports a Replay TDD run reads (PRAC-31, §7), each as the tests it ran keyed "where > name"
 * (a test's file or class first, then its suites, then its name) with whether it passed, and the
 * files or packages that failed to load. A skipped test drops out; a name repeated in one report
 * passes only if every copy does. Text that isn't a report reads as no tests. Pure.
 *
 * - `junit`: JUnit XML from pytest, Surefire and Gradle, read by testreports.ts, keyed by class;
 * - `node`: node:test's JUnit reporter, whose cases all carry the class "test", so it is read by its
 *   nested suites instead, keyed by file (relative to the run's folder) and suites;
 * - `go`: `go test -json`, keyed by package and subtest path;
 * - `trx`: Visual Studio's TRX from `dotnet test`, keyed by class and test name.
 */
import { relative } from "node:path";
import { attrs, parseJUnit } from "./testreports.ts";

export type ReportFormat = "junit" | "node" | "go" | "trx";
/** What one run reported: each test's key and whether it passed, and what failed to load. */
export type RunResults = { tests: Map<string, boolean>; unloaded: Set<string> };

const results = (): RunResults => ({ tests: new Map(), unloaded: new Set() });
/** Records one result: a key seen again passes only if every copy passed. */
const put = (r: RunResults, key: string, pass: boolean) => r.tests.set(key, (r.tests.get(key) ?? true) && pass);
const key = (...parts: (string | null | undefined)[]) => parts.filter((p) => p).join(" > ");

/** JUnit XML through testreports.ts's reader. */
function junit(xml: string): RunResults {
  const r = results();
  for (const c of parseJUnit(xml)) if (c.status !== "skipped") put(r, key(c.suite, c.name), c.status === "passed");
  return r;
}

/** node:test's JUnit report, by its nesting of suites; a top-level case named for its file (as given, or relative to the run's folder) that failed is that file not loading. */
function node(xml: string, root: string): RunResults {
  const r = results();
  const suites: string[] = [];
  for (const m of xml.matchAll(/<testsuite\b([^>]*?)(\/?)>|<\/testsuite>|<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    if (m[0].startsWith("</")) suites.pop();
    else if (m[0].startsWith("<testsuite")) {
      if (!m[2]) suites.push(attrs(m[1]!).name ?? "");
    } else {
      const a = attrs(m[3]!), body = m[4] ?? "";
      if (/<skipped\b/.test(body)) continue;
      const pass = !/<(failure|error)\b/.test(body);
      const file = a.file ? relative(root, a.file).split("\\").join("/") : null;
      if (!suites.length && !pass && file !== null && (a.name === a.file || a.name === file)) r.unloaded.add(file);
      else put(r, key(file, ...suites, a.name), pass);
    }
  }
  return r;
}

/** `go test -json`'s events: a test's last pass or fail, subtests under their parent (which then drops out), a package that failed with no test its load failure. */
function go(text: string): RunResults {
  const r = results();
  const last = new Map<string, boolean>();
  const failed = new Set<string>(), ran = new Set<string>();
  for (const line of text.split("\n")) {
    let e: { Action?: string; Package?: string; Test?: string };
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e.Package || (e.Action !== "pass" && e.Action !== "fail" && e.Action !== "skip")) continue;
    if (e.Test === undefined) {
      if (e.Action === "fail") failed.add(e.Package);
      continue;
    }
    ran.add(e.Package);
    const k = key(e.Package, ...e.Test.split("/"));
    if (e.Action === "skip") last.delete(k);
    else last.set(k, e.Action === "pass");
  }
  const keys = [...last.keys()];
  for (const [k, pass] of last) if (!keys.some((o) => o.startsWith(`${k} > `))) put(r, k, pass);
  for (const p of failed) if (!ran.has(p)) r.unloaded.add(p);
  return r;
}

/** TRX: each result's class from its test definition (by testId), else its name alone; NotExecuted and Inconclusive drop out, as does a result with no name. */
function trx(xml: string): RunResults {
  const r = results();
  const classOf = new Map<string, string>();
  for (const m of xml.matchAll(/<UnitTest\b([^>]*)>[\s\S]*?<TestMethod\b([^>]*?)\/?>/g)) {
    const [d, t] = [attrs(m[1]!), attrs(m[2]!)];
    if (d.id && t.className) classOf.set(d.id, t.className);
  }
  for (const m of xml.matchAll(/<UnitTestResult\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]!);
    const name = a.testName;
    if (!name || a.outcome === "NotExecuted" || a.outcome === "Inconclusive") continue;
    const cls = a.testId === undefined ? undefined : classOf.get(a.testId);
    put(r, cls && name.startsWith(`${cls}.`) ? key(cls, name.slice(cls.length + 1)) : name, a.outcome === "Passed");
  }
  return r;
}

/** Each format's reader: a format without one fails the typecheck. */
const PARSERS: Record<ReportFormat, (text: string, root: string) => RunResults> = { junit, node, go, trx };

/** One report's results in its format; `root` is the folder the run ran in (node:test names files absolutely). */
export function parseReport(format: ReportFormat, text: string, root: string): RunResults {
  return PARSERS[format](text, root);
}

/** A report's format from its text: TRX, go test -json (JSON lines), node:test's JUnit (its cases are of class "test" and name their file), else JUnit. */
export function sniffFormat(text: string): ReportFormat {
  if (/<TestRun\b/.test(text)) return "trx";
  if (/^\s*\{/.test(text)) return "go";
  return /<testcase\b[^>]*\bclassname="test"[^>]*\bfile="/.test(text) ? "node" : "junit";
}
