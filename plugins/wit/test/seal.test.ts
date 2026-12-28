// The sealed held-out corpora (DEF-6, §Accuracy): `build/seal.ts`, run by verify, checks that every
// file of a sealed corpus still has the sha-256 its SEAL.json records, and that the seal was committed
// before any commit that touches its family's detector, so a detector is never tuned on its own test.
// Each test builds a small repository with the real layout and asks the check what it finds.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkSeals, CORPUS, DETECTORS, familyOf, main, verifyCorpora, writeSeal } from "../build/seal.ts";

const roots: string[] = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
/** A fresh repository with one commit, and helpers that write files, commit and run git in it. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "wit-seal-"));
  roots.push(root);
  const git = (...args: string[]) => String(execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, env: ENV })).trim();
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const commit = (msg: string) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  put("README.md", "x\n");
  commit("start");
  /** A corpus for `family`: its expect.json and two fixtures. */
  const corpus = (family: string) => {
    put(`${CORPUS}/${family}/expect.json`, JSON.stringify({ family }));
    put(`${CORPUS}/${family}/fixtures/a.txt`, "a\n");
    put(`${CORPUS}/${family}/fixtures/b/c.txt`, "c\n");
  };
  return { root, git, put, commit, corpus };
}

// @req DEF-6
test("an in-order history: the corpus and its SEAL.json are committed before the family's first detector commit, so the seal holds", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  r.commit("the sql corpus, sealed");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  r.commit("the sql detector");
  r.put(`${DETECTORS}/sql-lexer.ts`, "export const b = 1;\n");
  r.commit("the sql lexer");
  assert.deepEqual(checkSeals(r.root), []);
});

// @req DEF-6
test("an out-of-order history: a commit that touches a family's detector before its corpus was sealed fails, naming the commit", () => {
  const r = repo();
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const early = r.commit("the sql detector, first");
  r.corpus("sql");
  writeSeal(r.root, "sql");
  const seal = r.commit("the sql corpus, sealed after");
  assert.deepEqual(checkSeals(r.root), [`sql: commit ${early.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`]);
});

// @req DEF-6
test("a tampered file: a corpus file changed after sealing fails, naming the file, as does a file added or removed", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  r.commit("the sql corpus, sealed");
  assert.deepEqual(checkSeals(r.root), []);
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  assert.deepEqual(checkSeals(r.root), ["sql: fixtures/a.txt changed after it was sealed"]);
  r.commit("tune a fixture");
  assert.deepEqual(checkSeals(r.root), ["sql: fixtures/a.txt changed after it was sealed"], "committing the change doesn't make it sealed");
  rmSync(join(r.root, CORPUS, "sql", "fixtures", "b"), { recursive: true });
  r.put(`${CORPUS}/sql/fixtures/d.txt`, "d\n");
  assert.deepEqual(checkSeals(r.root), ["sql: fixtures/a.txt changed after it was sealed", "sql: fixtures/b/c.txt is sealed but missing", "sql: fixtures/d.txt is not sealed"]);
});

// @req DEF-6
test("the seal and its detector in one commit, or a detector on a side branch that never had the seal, are out of order too", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const both = r.commit("corpus and detector together");
  assert.deepEqual(checkSeals(r.root), [`sql: commit ${both.slice(0, 7)} touches its detector before the corpus was sealed in ${both.slice(0, 7)}`]);

  const s = repo();
  const base = s.git("rev-parse", "HEAD");
  s.corpus("sql");
  writeSeal(s.root, "sql");
  const seal = s.commit("the sql corpus, sealed");
  s.git("checkout", "-q", "-b", "side", base);
  s.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const side = s.commit("a detector cut before the seal");
  s.git("checkout", "-q", "main");
  s.git("merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(checkSeals(s.root), [`sql: commit ${side.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`]);
});

// @req DEF-6
test("a SEAL.json not yet committed, or changed since HEAD, fails while its family has a detector file, and passes while it has none", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  assert.deepEqual(checkSeals(r.root), [], "a corpus sealed before any detector");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  assert.deepEqual(checkSeals(r.root), [`sql: SEAL.json must be committed before its detector (${DETECTORS}/sql.ts)`]);
  rmSync(join(r.root, DETECTORS, "sql.ts"));
  r.commit("the sql corpus, sealed");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  r.commit("the sql detector");
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  writeSeal(r.root, "sql");
  assert.deepEqual(checkSeals(r.root), ["sql: SEAL.json changed after its detector was written"]);
});

// @req DEF-6
test("every detector file belongs to a sealed family by its name, the longest family winning, but index.ts; a SEAL.json names its own family", () => {
  const r = repo();
  r.corpus("endpoints");
  writeSeal(r.root, "endpoints");
  r.corpus("endpoints-node");
  writeSeal(r.root, "endpoints-node");
  r.commit("two corpora, sealed");
  r.put(`${DETECTORS}/index.ts`, "export {};\n");
  r.put(`${DETECTORS}/endpoints-node.ts`, "export {};\n");
  r.put(`${DETECTORS}/endpoints-node-mounts.ts`, "export {};\n");
  r.put(`${DETECTORS}/endpoints.ts`, "export {};\n");
  r.put(`${DETECTORS}/prisma.ts`, "export {};\n");
  r.put(`${DETECTORS}/notes.md`, "not a detector\n");
  r.put(`${DETECTORS}/endpoints/extra.ts`, "export {};\n");
  r.commit("detectors");
  assert.deepEqual(checkSeals(r.root), [
    `${DETECTORS}/endpoints/extra.ts is not a detector file: only index.ts, <family>.ts and <family>-*.ts sit in ${DETECTORS}, with no folders`,
    `${DETECTORS}/notes.md is not a detector file: only index.ts, <family>.ts and <family>-*.ts sit in ${DETECTORS}, with no folders`,
    `${DETECTORS}/prisma.ts belongs to no sealed corpus (${CORPUS}/<family>/SEAL.json)`,
  ], "every file, in a folder or not, .ts or not");
  const seal = JSON.parse(readFileSync(join(r.root, CORPUS, "endpoints", "SEAL.json"), "utf8"));
  writeFileSync(join(r.root, CORPUS, "endpoints", "SEAL.json"), JSON.stringify({ ...seal, family: "other" }));
  rmSync(join(r.root, DETECTORS, "prisma.ts"));
  rmSync(join(r.root, DETECTORS, "notes.md"));
  rmSync(join(r.root, DETECTORS, "endpoints"), { recursive: true });
  assert.ok(checkSeals(r.root).includes("endpoints: SEAL.json names family other"));
  assert.ok(!checkSeals(r.root).some((p) => p.includes(" is not a detector file")), "the folder and notes.md are gone");
});

// @req DEF-6
test("a detector deleted before its corpus was sealed still counts: HEAD's history is read, not only the files there now", () => {
  const r = repo();
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const early = r.commit("a sql detector, tuned on what became the corpus");
  rmSync(join(r.root, DETECTORS, "sql.ts"));
  const gone = r.commit("the sql detector, deleted");
  r.corpus("sql");
  writeSeal(r.root, "sql");
  const seal = r.commit("the sql corpus, sealed");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 2;\n");
  r.commit("the sql detector, again");
  assert.deepEqual(checkSeals(r.root), [early, gone].map((c) => `sql: commit ${c.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`));
  rmSync(join(r.root, DETECTORS, "sql.ts"));
  r.commit("and deleted again");
  assert.equal(checkSeals(r.root).length, 2, "with no detector file left, its history still fails");
});

// @req DEF-6
test("a sealed corpus whose expect.json is gone or isn't JSON reports it beside the tamper report, never throws", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  r.commit("the sql corpus, sealed");
  rmSync(join(r.root, CORPUS, "sql", "expect.json"));
  assert.deepEqual(verifyCorpora(r.root), ["sql: expect.json is sealed but missing", "sql: expect.json is missing"]);
  r.put(`${CORPUS}/sql/expect.json`, "{ not json");
  assert.deepEqual(verifyCorpora(r.root), ["sql: expect.json changed after it was sealed", "sql: expect.json is not JSON"]);
});

// @req DEF-6
test("the CLI verifies with the layout check too, exiting 1 on any problem and 0 on none; --write <family> seals an existing corpus folder; anything else prints its usage and exits 2", () => {
  const r = repo();
  r.corpus("sql");
  const said: string[] = [];
  const log = (line: string) => said.push(line);
  assert.equal(main(r.root, [], log), 0, "nothing sealed: nothing to fail");
  assert.deepEqual(said.splice(0), ["Every sealed corpus holds, and was sealed before its detector."]);
  assert.equal(main(r.root, ["--write", "sql"], log), 0);
  assert.deepEqual(said.splice(0), [`Sealed ${CORPUS}/sql: 3 files.`]);
  r.commit("the sql corpus, sealed");
  assert.deepEqual(checkSeals(r.root), [], "the seal holds");
  assert.equal(main(r.root, [], log), 1, "the layout fails (its expect.json has no gate or labels), so verify fails");
  assert.match(said.splice(0).join("\n"), /^Sealed corpora that don't hold \(\d+\):\n {2}sql: expect\.json's gate is undefined/);
  for (const argv of [["--write"], ["--write", "nosuch"], ["--write", "../sql"], ["--write", "sql", "more"], ["--check"]]) {
    assert.equal(main(r.root, argv, log), 2, argv.join(" "));
    assert.deepEqual(said.splice(0), argv[1] === "nosuch" ? [`No corpus folder ${CORPUS}/nosuch to seal.`] : ["Usage: node plugins/wit/build/seal.ts [--write <family>]"], argv.join(" "));
  }
  const run = spawnSync(process.execPath, [join(import.meta.dirname, "..", "build", "seal.ts"), "--write"], { encoding: "utf8" });
  assert.deepEqual([run.status, run.stdout], [2, "Usage: node plugins/wit/build/seal.ts [--write <family>]\n"], "run as a script, it exits with main's code");
});

// @req DEF-6
test("familyOf: a family owns `<family>.ts` and `<family>-*.ts`, the longest name first; a repository with no corpora, or a corpus with no SEAL.json, has nothing sealed", () => {
  const fams = ["sql", "endpoints", "endpoints-node"];
  assert.equal(familyOf("sql.ts", fams), "sql");
  assert.equal(familyOf("sql-lexer.ts", fams), "sql");
  assert.equal(familyOf("sqlalchemy.ts", fams), null);
  assert.equal(familyOf("endpoints-node.ts", fams), "endpoints-node");
  assert.equal(familyOf("endpoints-node-mounts.ts", fams), "endpoints-node");
  assert.equal(familyOf("endpoints-go.ts", fams), "endpoints");
  assert.equal(familyOf("sql.js", fams), null);
  const r = repo();
  assert.deepEqual(checkSeals(r.root), [], "no corpora and no detectors");
  r.corpus("solid-s");
  r.commit("an unsealed corpus");
  assert.deepEqual(checkSeals(r.root), []);
});

// @req DEF-6
test("writeSeal records every file of the corpus by its path under the family's folder, sorted, with its sha-256, and leaves SEAL.json itself out", () => {
  const r = repo();
  r.corpus("sql");
  writeSeal(r.root, "sql");
  const again = writeSeal(r.root, "sql");
  const text = readFileSync(join(r.root, CORPUS, "sql", "SEAL.json"), "utf8");
  assert.deepEqual(JSON.parse(text), again);
  assert.deepEqual(Object.keys(again.files), ["expect.json", "fixtures/a.txt", "fixtures/b/c.txt"]);
  assert.equal(again.family, "sql");
  assert.equal(again.files["fixtures/a.txt"], "87428fc522803d31065e7bce3cf03fe475096631e5e07bbd7a0fde60c4cf25c7");
  assert.ok(text.endsWith("}\n"));
});

// @req DEF-6
test("verify runs the seal check, and the test script holds build/seal.ts to the line, branch and function gates", () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"));
  assert.equal(pkg.scripts.seal, "node plugins/wit/build/seal.ts");
  assert.match(pkg.scripts.check, /^npm run typecheck && npm run seal && /);
  assert.ok(pkg.scripts.test.includes("--test-coverage-include='plugins/wit/build/seal.ts'"));
  assert.match(pkg.scripts.test, /branch-gate\.ts coverage\/v8 [^&]* plugins\/wit\/build\/seal\.ts/);
});
