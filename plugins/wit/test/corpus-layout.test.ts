// The corpus layout (DEF-6, plan §Accuracy): a detector family's held-out corpus is
// `test/corpus/<family>/` with `expect.json` (its labels), `SEAL.json` (its seal) and the fixtures it
// labels under `fixtures/`. `corpusProblems` states the conventions once; verify runs it on every
// sealed corpus beside the seal check (`verifyCorpora`).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { CorpusExpect } from "../build/accuracy.ts";
import { corpusProblems, FAMILIES } from "../build/corpus-layout.ts";
import { CORPUS, verifyCorpora, writeSeal } from "../build/seal.ts";

/** A corpus of `n` positives and `m` negatives over each framework, one fixture per label. */
function corpus(family: string, gate: CorpusExpect["gate"], frameworks: string[], n: number, m: number): { expect: CorpusExpect; files: string[] } {
  const expect: CorpusExpect = { family, gate, positives: [], negatives: [] };
  for (const fw of frameworks) {
    for (let i = 0; i < n; i++) expect.positives.push({ fixture: `fixtures/${fw}/p${i}.txt`, framework: fw, key: `entity ${fw} ${i}` });
    for (let i = 0; i < m; i++) expect.negatives.push({ fixture: `fixtures/${fw}/n${i}.txt`, framework: fw, what: "a lookalike" });
  }
  const files = ["expect.json", "SEAL.json", ...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))].sort();
  return { expect, files };
}

// @req DEF-6
test("a detector corpus holds at least 160 positives and 150 negatives, a proxy corpus 40 of each, and every framework at least 10 of each", () => {
  const ok = corpus("sql", "detector", ["postgres", "mysql", "sqlite", "sqlserver"], 40, 38);
  assert.deepEqual(corpusProblems("sql", ok.expect, ok.files), []);
  const short = corpus("sql", "detector", ["postgres", "mysql", "sqlite", "sqlserver"], 39, 37);
  assert.deepEqual(corpusProblems("sql", short.expect, short.files), ["sql: 156 positives, of the 160 a detector corpus needs", "sql: 148 negatives, of the 150 a detector corpus needs"]);
  const thin = corpus("sql", "detector", ["postgres", "mysql"], 80, 75);
  thin.expect.positives.push({ fixture: "fixtures/oracle/p.txt", framework: "oracle", key: "t" });
  thin.expect.negatives.push({ fixture: "fixtures/db2/n.txt", framework: "db2", what: "a lookalike" });
  thin.files.push("fixtures/oracle/p.txt", "fixtures/db2/n.txt");
  assert.deepEqual(corpusProblems("sql", thin.expect, thin.files), [
    "sql: sqlite has 0 positives and 0 negatives, of the 10 each framework needs",
    "sql: sqlserver has 0 positives and 0 negatives, of the 10 each framework needs",
    "sql: oracle has 1 positives and 0 negatives, of the 10 each framework needs",
    "sql: db2 has 0 positives and 1 negatives, of the 10 each framework needs",
  ], "a framework the family lists but the corpus lacks fails, as does one it has too few of");
  const proxy = corpus("solid-l", "proxy", ["node", "python", "jvm", "dotnet"], 10, 10);
  assert.deepEqual(corpusProblems("solid-l", proxy.expect, proxy.files), []);
  const small = corpus("solid-l", "proxy", ["node", "python", "jvm"], 13, 13);
  assert.deepEqual(corpusProblems("solid-l", small.expect, small.files), [
    "solid-l: 39 positives, of the 40 a proxy corpus needs",
    "solid-l: 39 negatives, of the 40 a proxy corpus needs",
    "solid-l: dotnet has 0 positives and 0 negatives, of the 10 each framework needs",
  ]);
});

// @req DEF-6
test("a negative listed twice in one fixture with the same what counts once toward the minimums, so one repeated lookalike can't fill a corpus", () => {
  const { expect, files } = corpus("sql", "detector", ["postgres", "mysql", "sqlite", "sqlserver"], 40, 38);
  assert.deepEqual(corpusProblems("sql", expect, files), [], "152 distinct negatives");
  for (const i of [1, 2, 3]) expect.negatives[i] = { ...expect.negatives[0]! };
  const left = files.filter((f) => !["fixtures/postgres/n1.txt", "fixtures/postgres/n2.txt", "fixtures/postgres/n3.txt"].includes(f));
  assert.deepEqual(corpusProblems("sql", expect, left), ["sql: 149 distinct negatives (152 listed), of the 150 a detector corpus needs"]);
  const thin = corpus("solid-l", "proxy", ["node", "python", "jvm", "dotnet"], 10, 10);
  thin.expect.negatives[1] = { ...thin.expect.negatives[0]!, framework: "node" };
  thin.files.splice(thin.files.indexOf("fixtures/node/n1.txt"), 1);
  assert.deepEqual(corpusProblems("solid-l", thin.expect, thin.files), [
    "solid-l: 39 distinct negatives (40 listed), of the 40 a proxy corpus needs",
    "solid-l: node has 10 positives and 9 negatives, of the 10 each framework needs",
  ]);
});

// @req DEF-6
test("each family's gate and frameworks come from its row in the family table, which holds every row of 2.14's leaf table: a corpus can't pick an easier gate or leave a framework out", () => {
  const sql = corpus("sql", "proxy", ["postgres", "mysql", "sqlite", "sqlserver"], 10, 10);
  assert.deepEqual(corpusProblems("sql", sql.expect, sql.files), [
    'sql: expect.json\'s gate is "proxy", not the "detector" a sql corpus takes',
    "sql: 40 positives, of the 160 a detector corpus needs",
    "sql: 40 negatives, of the 150 a detector corpus needs",
  ]);
  const other = corpus("nosuch", "detector", ["x"], 160, 150);
  assert.deepEqual(corpusProblems("nosuch", other.expect, other.files), ["nosuch: no row of the family table (FAMILIES in build/corpus-layout.ts) names it"]);
  assert.deepEqual(corpusProblems("nosuch", { ...other.expect, gate: "exact" as never }, other.files), [
    "nosuch: no row of the family table (FAMILIES in build/corpus-layout.ts) names it",
    'nosuch: expect.json\'s gate is "detector" or "proxy", not "exact"',
  ]);
  const doc = readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "releases", "2.14.md"), "utf8");
  const rows = [...doc.matchAll(/^\| [^|]+ \| `([a-z-]+)` \| (detector|proxy)[^|]* \| [A-Z]+-\d+ \| ([^|]+) \|$/gm)];
  assert.equal(rows.length, 19, "the leaf table's corpus rows");
  for (const [, family, gate, frameworks] of rows) assert.deepEqual(FAMILIES[family!], { gate, frameworks: frameworks!.trim().split(", ") }, family);
});

// @req DEF-6
test("expect.json names its own family and a gate, and has positives and negatives lists", () => {
  const { expect, files } = corpus("sql", "detector", ["prisma"], 160, 150);
  assert.deepEqual(corpusProblems("prisma", expect, files), ["prisma: expect.json names family sql"]);
  assert.deepEqual(corpusProblems("prisma", { ...expect, family: "prisma", gate: "exact" as never }, files), ['prisma: expect.json\'s gate is "exact", not the "detector" a prisma corpus takes']);
  assert.deepEqual(corpusProblems("sql", { family: "sql" }, ["expect.json"]), ['sql: expect.json\'s gate is undefined, not the "detector" a sql corpus takes', "sql: expect.json needs positives and negatives lists"]);
  assert.deepEqual(corpusProblems("sql", null, []), ["sql: expect.json is not an object"]);
});

// @req DEF-6
test("every label names a fixture that exists under fixtures/, every fixture file is labelled, a positive's key is unique in its fixture and never names the file, and a negative says what it imitates", () => {
  const { expect, files } = corpus("prisma", "detector", ["prisma"], 160, 150);
  expect.positives[0] = { ...expect.positives[0]!, fixture: "fixtures/gone.txt" };
  expect.positives[1] = { ...expect.positives[1]!, fixture: "elsewhere/x.txt" };
  expect.positives[3] = { ...expect.positives[3]!, key: expect.positives[2]!.key, fixture: expect.positives[2]!.fixture };
  expect.positives[4] = { ...expect.positives[4]!, key: "GET /p4.txt" };
  expect.negatives[0] = { ...expect.negatives[0]!, what: "" };
  files.push("fixtures/stray.txt", "fixtures/dir/a.txt", "fixtures/dir/b.txt", "notes.md");
  expect.negatives.push({ fixture: "fixtures/dir", framework: "prisma", what: "a folder fixture" });
  assert.deepEqual(corpusProblems("prisma", expect, files), [
    "prisma: negative 0 has no what",
    "prisma: fixtures/gone.txt is labelled but missing",
    "prisma: elsewhere/x.txt is not under fixtures/",
    `prisma: ${expect.positives[2]!.fixture} labels ${expect.positives[2]!.key} twice`,
    "prisma: the key GET /p4.txt names its fixture's file",
    "prisma: fixtures/prisma/p0.txt is labelled by nothing",
    "prisma: fixtures/prisma/p1.txt is labelled by nothing",
    "prisma: fixtures/prisma/p3.txt is labelled by nothing",
    "prisma: fixtures/stray.txt is labelled by nothing",
    "prisma: notes.md is neither expect.json, SEAL.json nor a fixture",
  ]);
});

// @req DEF-6
test("a label that isn't an object, or lacks a fixture, framework, key or what (or has an empty one), is named by its place in its list and left out of the counts, never thrown on", () => {
  const { expect, files } = corpus("prisma", "detector", ["prisma"], 161, 151);
  const { key: _, ...keyless } = expect.positives[0]!;
  expect.positives[0] = keyless as never;
  expect.positives[1] = { ...expect.positives[1]!, framework: 7 as never };
  expect.positives[2] = null as never;
  expect.negatives[0] = { ...expect.negatives[0]!, fixture: "" };
  assert.deepEqual(corpusProblems("prisma", expect, files), [
    "prisma: positive 0 has no key",
    "prisma: positive 1 has no framework",
    "prisma: positive 2 is not an object",
    "prisma: negative 0 has no fixture",
    "prisma: 158 positives, of the 160 a detector corpus needs",
    "prisma: fixtures/prisma/n0.txt is labelled by nothing",
    "prisma: fixtures/prisma/p2.txt is labelled by nothing",
  ], "a label with a fixture still covers it; one without covers nothing");
});

// @req DEF-6
test("the test script holds build/corpus-layout.ts to the line, branch and function gates", () => {
  const script = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8")).scripts.test as string;
  assert.ok(script.includes("--test-coverage-include='plugins/wit/build/corpus-layout.ts'"));
  assert.match(script, /branch-gate\.ts coverage\/v8 [^&]* plugins\/wit\/build\/corpus-layout\.ts/);
});

const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const roots: string[] = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true, maxRetries: 5 })));

// @req DEF-6
test("verifyCorpora runs the seal check and the layout check on every sealed corpus, and leaves unsealed ones (the 2.13 scenario corpora) alone", () => {
  const root = mkdtempSync(join(tmpdir(), "wit-corpus-"));
  roots.push(root);
  const git = (...args: string[]) => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, env: ENV });
  const put = (path: string, text: string) => (mkdirSync(dirname(join(root, path)), { recursive: true }), writeFileSync(join(root, path), text));
  git("init", "-q", "-b", "main");
  const { expect, files } = corpus("sql", "detector", ["postgres", "mysql", "sqlite", "sqlserver"], 41, 38);
  for (const f of files) if (f.startsWith("fixtures/")) put(`${CORPUS}/sql/${f}`, `${f}\n`);
  put(`${CORPUS}/sql/expect.json`, JSON.stringify(expect));
  writeSeal(root, "sql");
  put(`${CORPUS}/tdd-git/expect.json`, JSON.stringify({ family: "tdd", labels: {} }));
  git("add", "-A");
  git("commit", "-q", "-m", "a sealed corpus and an unsealed one");
  assert.deepEqual(verifyCorpora(root), []);
  put(`${CORPUS}/sql/expect.json`, JSON.stringify({ ...expect, positives: expect.positives.slice(1) }));
  writeSeal(root, "sql");
  assert.deepEqual(verifyCorpora(root), ["sql: fixtures/postgres/p0.txt is labelled by nothing"]);
  put(`${CORPUS}/sql/fixtures/postgres/p1.txt`, "tuned\n");
  assert.deepEqual(verifyCorpora(root), ["sql: fixtures/postgres/p1.txt changed after it was sealed", "sql: fixtures/postgres/p0.txt is labelled by nothing"]);
});
