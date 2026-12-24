/**
 * The Quality slice's own seed (req-flow-quality.spec.ts), added to the shared project before its
 * server starts: committed source files (one with a function over the complexity limit, changed twice
 * so it is a hotspot), tests in four languages' worth of conventions across the three layers, two JUnit
 * runs on the same commit (one test passed then failed: flaky; one passed then skipped: not flaky),
 * and coverage: an untagged lcov report and two layer-tagged ones, the later of which lowers overall
 * line coverage (a guardrail that breaks).
 *
 * The fixture stamps every file to one instant after this runs, so `restampReports` puts the reports
 * at the two run times again just before this file's own server reads them.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isolatedGitEnv } from "../../src/core/gitenv.ts";
import { MIN } from "../sim/time.ts";
import { NOW } from "./now.ts";

/** The first test run (and its coverage) three hours before NOW, the second one hour before. */
export const RUN1 = NOW - 180 * MIN;
export const RUN2 = NOW - 60 * MIN;

/** A function with eleven decisions: cyclomatic 12, over the limit of 10. */
const PARSER = `export function parse(s: string): number {
  if (s === "") return 0;
  if (s === "one") return 1;
  if (s === "two") return 2;
  if (s === "three") return 3;
  if (s === "four") return 4;
  if (s === "five") return 5;
  if (s === "six") return 6;
  if (s === "seven") return 7;
  if (s === "eight") return 8;
  if (s === "nine") return 9;
  if (s === "ten") return 10;
  return Number(s);
}

export function trim(s: string): string {
  return s.trim();
}
`;
const PARSER_V2 = `${PARSER}
export function words(s: string): string[] {
  return s.split(" ");
}
`;
const UTIL = `export function add(a: number, b: number): number {
  return a + b;
}
`;

const FILES: Record<string, string> = {
  "tests/unit/parser.test.ts": `import { test, describe } from "node:test";
describe("Parser", () => {
  test("parses numbers", () => {});
  test("rejects junk", () => {});
});
`,
  "tests/integration/api.test.ts": `import request from "supertest";
describe("Api", () => {
  test("serves health", () => {});
});
`,
  "e2e/checkout.spec.ts": `import { test } from "@playwright/test";
// @req SHOP-1
test("buys", async () => {});
test("pays", async () => {});
test("refunds", async () => {});
test("cancels", async () => {});
`,
  "tests/test_calc.py": `def test_adds():
    assert 1 + 1 == 2
`,
};

const junit = (cases: string) => `<?xml version="1.0"?>\n<testsuites>\n${cases}</testsuites>\n`;
const tc = (classname: string, name: string, time: number, body = "") => `  <testcase classname="${classname}" name="${name}" time="${time}">${body}</testcase>\n`;
/** Run 1: every JS/TS test passed (the Python test never ran). */
const RUN1_XML = junit(
  tc("Parser", "parses numbers", 0.02) + tc("Parser", "rejects junk", 0.03) + tc("Api", "serves health", 0.5) +
    tc("checkout", "buys", 2) + tc("checkout", "pays", 1.5) + tc("checkout", "refunds", 1) + tc("checkout", "cancels", 1),
);
/** Run 2, same commit: "rejects junk" failed (so it is flaky), "pays" was skipped (a skip is not an outcome). */
const RUN2_XML = junit(tc("Parser", "rejects junk", 0.03, '<failure message="boom"/>') + tc("checkout", "pays", 0, "<skipped/>"));

const lcov = (files: [string, number, number][]) => files.map(([f, lf, lh]) => `TN:\nSF:${f}\n${Array.from({ length: lf }, (_, i) => `DA:${i + 1},${i < lh ? 1 : 0}`).join("\n")}\nLF:${lf}\nLH:${lh}\nend_of_record\n`).join("");
/** Untagged coverage: 20 of parser.ts's 25 lines, all 3 of util.ts's. */
export const LCOV: [string, number, number][] = [["src/parser.ts", 25, 20], ["src/util.ts", 3, 3]];
const REPORTS: Record<string, [string, number]> = {
  "test-results/run1.xml": [RUN1_XML, RUN1],
  "test-results/run2.xml": [RUN2_XML, RUN2],
  "coverage/lcov.info": [lcov(LCOV), RUN1],
  "coverage/unit.info": [lcov([["src/parser.ts", 25, 15]]), RUN1],
  "coverage/e2e.info": [lcov([["src/parser.ts", 25, 5]]), RUN2],
};

/** The seed: run as uiTest's `extra`, after the fixture's four commits. */
export function seedQuality(root: string, tmp: string) {
  const env = { ...isolatedGitEnv(process.env), HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" };
  const put = (p: string, text: string) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  const commit = (minsAgo: number, msg: string) => {
    const when = new Date(NOW - minsAgo * MIN).toISOString();
    execFileSync("git", ["add", "."], { cwd: root, env });
    execFileSync("git", ["commit", "-q", "-m", msg], { cwd: root, env: { ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  };
  put("src/parser.ts", PARSER);
  put("src/util.ts", UTIL);
  for (const [p, t] of Object.entries(FILES)) put(p, t);
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ coverageReports: [{ path: "coverage/unit.info", layer: "unit" }, { path: "coverage/e2e.info", layer: "e2e" }] }));
  commit(8, "feat: parser and tests");
  put("src/parser.ts", PARSER_V2);
  commit(6, "feat: split words");
  // Reports are written by test runs, never committed.
  for (const [p, [t]] of Object.entries(REPORTS)) put(p, t);
}

/** Puts each report back at its run's time (the fixture stamped them all to one instant). */
export function restampReports(root: string) {
  for (const [p, [, at]] of Object.entries(REPORTS)) utimesSync(join(root, p), new Date(at), new Date(at));
}
