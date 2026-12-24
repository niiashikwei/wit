/**
 * The git-proxy TDD corpus (§4, Accuracy): 63 first-parent commits, each labelled in expect.json with
 * what the git proxies must say of it: "no-test" and "test-after" commits are flagged, and so is the
 * boundary refactor at 99% file coverage ("refactor-99"); code shipped with its test ("same-commit"),
 * code after its failing test ("test-first"), renames (exact, or with only import paths edited),
 * docs-only and tests-only commits, a refactor prefix, and a refactor whose every file is fully covered
 * in the as-of report ("refactor-covered") are not. The named negatives (rename only, docs only, tests
 * only, refactor at 100%) must give zero false positives. No detector runs on it yet; its labels are
 * the right answers the 2.13 git-proxy events are measured against.
 */
import { type Files, type Report, scenario, type Step } from "../../sim/scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../../sim/time.ts";

const T0 = NOW - 20 * DAY;
const steps: Step[] = [];
const commit = (msg: string, files: Files, more: Partial<Step> = {}) => {
  const i = steps.length;
  steps.push({ id: `c${String(i).padStart(2, "0")}`, at: T0 + i * HOUR, msg, files, ...more });
};

const src = (k: string) => `src/${k}/mod.ts`;
const testOf = (k: string) => `test/${k}.test.ts`;
const mod = (k: string, rev: number) => `export const ${k} = ${rev};\n`;
const spec = (k: string, rev: number) => `import assert from "node:assert/strict";\nimport test from "node:test";\nimport { ${k} } from "../src/${k}/mod.ts";\n\ntest("${k} is ${rev}", () => {\n  assert.equal(${k}, ${rev});\n});\n`;
/** A 100-line module, line 1 marking its revision. */
const long = (k: string, rev: number) => `export const ${k} = ${rev};\n${Array.from({ length: 99 }, (_, i) => `export const ${k}_${i} = ${i};\n`).join("")}`;

const TESTED = Array.from({ length: 30 }, (_, i) => `m${i}`);
const UNTESTED = Array.from({ length: 11 }, (_, i) => `u${i}`);
const COVERED = ["cov0", "cov1", "cov2", "cov3", "cov4"];
const coverage: Report = {
  id: "cov-c00",
  path: "coverage/lcov.info",
  at: T0 + MIN,
  kind: "lcov",
  files: COVERED.map((k, i) => ({ file: src(k), lines: 100, hit: i < 3 ? 100 : 99 })),
};

// c00: every module, the tested ones with their tests, and the coverage report the refactors are judged by.
commit("feat: the modules", {
  ...Object.fromEntries(TESTED.flatMap((k) => [[src(k), mod(k, 0)], [testOf(k), spec(k, 0)]])),
  ...Object.fromEntries(UNTESTED.map((k) => [src(k), mod(k, 0)])),
  ...Object.fromEntries(COVERED.flatMap((k) => [[src(k), long(k, 0)], [testOf(k), spec(k, 0)]])),
  ...Object.fromEntries([0, 1].map((r) => [`src/r${r}/old.ts`, `export const moved${r} = ${r};\n`])),
  ...Object.fromEntries([0, 1].flatMap((r) => [[`src/ri${r}/util.ts`, `export const util${r} = ${r};\n`], [`src/ri${r}/main.ts`, `import { util${r} } from "./util.ts";\nexport const main${r} = util${r};\n`]])),
  ...Object.fromEntries([2, 3].map((r) => [`src/r${r}/old.ts`, `export const moved${r} = ${r};\n`])),
  "docs/notes.md": "# Notes\n",
  "README.md": "# Corpus\n",
}, { reports: [coverage] });
// c01–c09: code with its test in the same commit.
for (let i = 0; i < 9; i++) commit(`feat: m${i} gains a case`, { [src(`m${i}`)]: mod(`m${i}`, 1), [testOf(`m${i}`)]: spec(`m${i}`, 1) });
// c10–c20: code changed, no test change, and no test ever after.
for (const k of UNTESTED) commit(`fix: ${k}`, { [src(k)]: mod(k, 1) });
// c21–c32: code, then its test in the next commit.
for (let i = 20; i < 26; i++) {
  commit(`feat: m${i} changes`, { [src(`m${i}`)]: mod(`m${i}`, 1) });
  commit(`test: cover m${i}`, { [testOf(`m${i}`)]: spec(`m${i}`, 1) });
}
// c33–c42: a failing test, then the code that passes it.
for (let i = 10; i < 15; i++) {
  commit(`test: m${i} should be 1`, { [testOf(`m${i}`)]: spec(`m${i}`, 1) });
  commit(`feat: m${i} is 1`, { [src(`m${i}`)]: mod(`m${i}`, 1) });
}
// c43–c46: renames, nothing else.
for (const r of [0, 1, 2, 3]) commit(`chore: rename r${r}`, { [`src/r${r}/old.ts`]: null, [`src/r${r}/new.ts`]: `export const moved${r} = ${r};\n` });
// c47–c48: a rename whose only other edit is the import path.
for (const r of [0, 1]) commit(`chore: util${r} becomes helpers`, { [`src/ri${r}/util.ts`]: null, [`src/ri${r}/helpers.ts`]: `export const util${r} = ${r};\n`, [`src/ri${r}/main.ts`]: `import { util${r} } from "./helpers.ts";\nexport const main${r} = util${r};\n` });
// c49–c52: docs only.
for (let i = 0; i < 4; i++) commit(`docs: note ${i}`, i % 2 ? { "README.md": `# Corpus\n\nRevision ${i}.\n` } : { "docs/notes.md": `# Notes\n\nNote ${i}.\n` });
// c53–c55: code only, under a refactor prefix.
for (let i = 15; i < 18; i++) commit(`refactor: tidy m${i}`, { [src(`m${i}`)]: mod(`m${i}`, 1) });
// c56–c58: code only, every changed file fully covered in the as-of report (c00's).
for (const k of COVERED.slice(0, 3)) commit(`change ${k}`, { [src(k)]: long(k, 1) });
// c59–c60: the same at 99% coverage: still no test.
for (const k of COVERED.slice(3)) commit(`change ${k}`, { [src(k)]: long(k, 1) });
// c61–c62: tests only.
for (const k of ["m0", "m1"]) commit(`test: more ${k}`, { [testOf(k)]: spec(k, 2) });

export const corpus = scenario({ name: "corpus-tdd-git", steps, expect: {} });
