// The sealed held-out corpora (DEF-6, §Accuracy): `build/seal.ts`, run by verify, checks that every
// file of a sealed corpus still has the sha-256 its SEAL.json records, and that the seal was committed
// before any commit that touches its family's detector, so a detector is never tuned on its own test.
// A release squashed into one commit holds its seals and detectors together, so the order is proved from
// the unsquashed branch before it goes and recorded in `build/seal-attested.json` (QUAL-15, `--attest`).
// Each test builds a small repository with the real layout and asks the check what it finds.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { ATTESTED, checkSeals, CORPUS, DETECTORS, familyOf, main, verifyCorpora, writeSeal } from "../build/seal.ts";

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
  /** Commit everything; `date` sets the commit's dates, where a test needs a child older than its parent. */
  const commit = (msg: string, date?: string) => {
    git("add", "-A");
    execFileSync("git", ["-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", msg], { cwd: root, env: date ? { ...ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : ENV });
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  put("README.md", "x\n");
  put("plugins/wit/build/seal.ts", "// the build folder, where the gate and its attestations live\n");
  commit("start");
  /** A corpus for `family`: its expect.json and two fixtures. */
  const corpus = (family: string) => {
    put(`${CORPUS}/${family}/expect.json`, JSON.stringify({ family }));
    put(`${CORPUS}/${family}/fixtures/a.txt`, "a\n");
    put(`${CORPUS}/${family}/fixtures/b/c.txt`, "c\n");
  };
  return { root, git, put, commit, corpus };
}

const USAGE = "Usage: node plugins/wit/build/seal.ts [--write <family> | --attest <ref>]";
const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const early = (c: string, seal: string) => `sql: commit ${c.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`;

/** A release squashed into one commit: the branch `full` seals sql and then adds its detector, and `main` holds both in one commit. */
function squashed() {
  const r = repo();
  const start = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "full");
  r.corpus("sql");
  writeSeal(r.root, "sql");
  const sealedIn = r.commit("the sql corpus, sealed");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const provedAt = r.commit("the sql detector");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "full");
  const squash = r.commit("the release, squashed");
  const said: string[] = [];
  const attested = () => (existsSync(join(r.root, ATTESTED)) ? readFileSync(join(r.root, ATTESTED), "utf8") : null);
  return { ...r, start, sealedIn, provedAt, squash, said, log: (line: string) => void said.push(line), attested, sealHash: () => sha256(join(r.root, CORPUS, "sql", "SEAL.json")) };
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
  assert.deepEqual(said.splice(0), [`Every sealed corpus holds, and was sealed before its detector (0 proved by this history, 0 by ${ATTESTED}).`]);
  assert.equal(main(r.root, ["--write", "sql"], log), 0);
  assert.deepEqual(said.splice(0), [`Sealed ${CORPUS}/sql: 3 files.`]);
  r.commit("the sql corpus, sealed");
  assert.deepEqual(checkSeals(r.root), [], "the seal holds");
  assert.equal(main(r.root, [], log), 1, "the layout fails (its expect.json has no gate or labels), so verify fails");
  assert.match(said.splice(0).join("\n"), /^Sealed corpora that don't hold \(\d+\):\n {2}sql: expect\.json's gate is undefined/);
  for (const argv of [["--write"], ["--write", "nosuch"], ["--write", "../sql"], ["--write", "sql", "more"], ["--check"], ["--check", "sql"]]) {
    assert.equal(main(r.root, argv, log), 2, argv.join(" "));
    assert.deepEqual(said.splice(0), argv[1] === "nosuch" ? [`No corpus folder ${CORPUS}/nosuch to seal.`] : [USAGE], argv.join(" "));
  }
  const run = spawnSync(process.execPath, [join(import.meta.dirname, "..", "build", "seal.ts"), "--write"], { encoding: "utf8" });
  assert.deepEqual([run.status, run.stdout], [2, `${USAGE}\n`], "run as a script, it exits with main's code");
});

// @req QUAL-15
test("a squashed release holds once its seals are attested from the full history; with no attestation the same commit still fails", () => {
  const r = squashed();
  assert.deepEqual(checkSeals(r.root), [early(r.squash, r.squash)], "the squash holds the seal and its detector together");
  assert.equal(main(r.root, ["--attest", "full"], r.log), 0);
  assert.deepEqual(r.said.splice(0), [`Attested from full (${r.provedAt.slice(0, 7)}): sql. Commit ${ATTESTED}.`]);
  assert.deepEqual(JSON.parse(r.attested()!), { sql: { seal: r.sealHash(), sealedIn: r.sealedIn, provedAt: r.provedAt } }, "the SEAL.json's sha-256, the commit that sealed it and the commit the order was proved at");
  assert.ok(r.attested()!.endsWith("}\n"));
  assert.deepEqual(checkSeals(r.root), [], "it holds before the attestation is committed");
  r.commit("the attestation");
  assert.deepEqual(checkSeals(r.root), [], "and after");
  assert.equal(main(r.root, ["--attest", "full"], r.log), 0, "attesting again adds nothing");
  assert.deepEqual(r.said.splice(0), ["Nothing new to attest from full: every sealed family with a detector already has its attestation."]);
  assert.equal(r.git("status", "--porcelain"), "", "and leaves the file as it was");
});

// @req QUAL-15
test("--attest proves the order at the ref or writes nothing: the squashed commit itself, a ref with another SEAL.json or none, and a family already attested with another seal are refused", () => {
  const r = squashed();
  assert.equal(main(r.root, ["--attest", "HEAD"], r.log), 1, "the squash can't prove itself");
  assert.deepEqual(r.said.splice(0), [`Nothing attested, HEAD doesn't prove every seal (1):\n  ${early(r.squash, r.squash)}`]);
  assert.equal(main(r.root, ["--attest", r.start], r.log), 1, "a commit with no SEAL.json");
  assert.deepEqual(r.said.splice(0), [`Nothing attested, ${r.start} doesn't prove every seal (1):\n  sql: the SEAL.json in ${r.start.slice(0, 7)} is not the one in the folder`]);
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  writeSeal(r.root, "sql");
  assert.equal(main(r.root, ["--attest", "full"], r.log), 1, "a corpus resealed since the ref");
  assert.deepEqual(r.said.splice(0), [`Nothing attested, full doesn't prove every seal (1):\n  sql: the SEAL.json in ${r.provedAt.slice(0, 7)} is not the one in the folder`]);
  assert.equal(r.attested(), null, "nothing was written");
  r.git("checkout", "-q", "--", CORPUS);

  for (const argv of [["--attest"], ["--attest", "full", "more"]]) {
    assert.equal(main(r.root, argv, r.log), 2, argv.join(" "));
    assert.deepEqual(r.said.splice(0), [USAGE]);
  }
  for (const ref of ["nosuch", "--all", `${r.squash}^{tree}`]) {
    assert.equal(main(r.root, ["--attest", ref], r.log), 2, ref);
    assert.deepEqual(r.said.splice(0), [`No commit ${ref} here to attest from.`]);
  }
  assert.equal(r.attested(), null);

  assert.equal(main(r.root, ["--attest", "full"], r.log), 0);
  r.commit("the attestation");
  const before = r.attested();
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  writeSeal(r.root, "sql");
  r.commit("the sql corpus, resealed");
  r.said.splice(0);
  assert.equal(main(r.root, ["--attest", "HEAD"], r.log), 1);
  assert.deepEqual(r.said.splice(0), [`Nothing attested, HEAD doesn't prove every seal (1):\n  sql: already attested with another seal, and an attestation is never rewritten`]);
  assert.equal(r.attested(), before, "the entry is never rewritten");
  writeFileSync(join(r.root, ATTESTED), "{ not json");
  assert.equal(main(r.root, ["--attest", "HEAD"], r.log), 1);
  assert.deepEqual(r.said.splice(0), [`Nothing attested, HEAD doesn't prove every seal (1):\n  ${ATTESTED} is not a JSON object of attestations`]);
  assert.equal(r.attested(), "{ not json", "a file it can't read is left alone");
  writeFileSync(join(r.root, ATTESTED), '{"sql":null}');
  assert.equal(main(r.root, ["--attest", "HEAD"], r.log), 1, "an entry that holds nothing is still an entry");
  assert.deepEqual(r.said.splice(0), [`Nothing attested, HEAD doesn't prove every seal (1):\n  sql: already attested with another seal, and an attestation is never rewritten`]);
  assert.equal(r.attested(), '{"sql":null}');
});

// @req QUAL-15
test("--attest is all or nothing: one family out of order at the ref leaves the families that are in order unattested too, and a family with no detector is not attested", () => {
  const r = repo();
  const said: string[] = [];
  r.git("checkout", "-q", "-b", "full");
  for (const f of ["sql", "prisma", "openapi"]) (r.corpus(f), writeSeal(r.root, f));
  const sealed = r.commit("three corpora, sealed");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 1;\n");
  const inOrder = r.commit("the sql detector");
  r.put(`${DETECTORS}/terraform.ts`, "export const a = 1;\n");
  const tooSoon = r.commit("the terraform detector, before its corpus");
  r.corpus("terraform");
  writeSeal(r.root, "terraform");
  const late = r.commit("the terraform corpus, sealed after");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "full");
  r.commit("the release, squashed");
  assert.equal(main(r.root, ["--attest", "full"], (line) => void said.push(line)), 1);
  assert.deepEqual(said.splice(0), [`Nothing attested, full doesn't prove every seal (1):\n  terraform: commit ${tooSoon.slice(0, 7)} touches its detector before the corpus was sealed in ${late.slice(0, 7)}`]);
  assert.ok(!existsSync(join(r.root, ATTESTED)), "sql is in order there, and is not attested either");
  assert.equal(main(r.root, ["--attest", inOrder], (line) => void said.push(line)), 1, "terraform has no SEAL.json there");
  rmSync(join(r.root, DETECTORS, "terraform.ts"));
  rmSync(join(r.root, CORPUS, "terraform"), { recursive: true });
  said.splice(0);
  assert.equal(main(r.root, ["--attest", inOrder], (line) => void said.push(line)), 0);
  assert.deepEqual(said.splice(0), [`Attested from ${inOrder} (${inOrder.slice(0, 7)}): sql. Commit ${ATTESTED}.`]);
  assert.deepEqual(JSON.parse(readFileSync(join(r.root, ATTESTED), "utf8")), { sql: { seal: sha256(join(r.root, CORPUS, "sql", "SEAL.json")), sealedIn: sealed, provedAt: inOrder } }, "prisma and openapi have no detector, so nothing is said of them");
});

// @req QUAL-15
test("an attestation is only added to: a resealed corpus loses it, and an entry changed to the new seal, removed, or lost with its file fails, naming the commit that held it, committed or not", () => {
  const r = squashed();
  main(r.root, ["--attest", "full"], r.log);
  const held = r.commit("the attestation");
  const original = r.attested()!;
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  writeSeal(r.root, "sql");
  const resealed = r.commit("the sql corpus, tuned and resealed");
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed)], "the attested seal is not this one, so the order is read from history again");

  const changed = `sql: its attestation in ${held.slice(0, 7)} was changed or removed`;
  r.put(ATTESTED, JSON.stringify({ sql: { ...JSON.parse(original).sql, seal: r.sealHash() } }));
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], "an entry edited to the new seal, not yet committed");
  r.commit("the attestation, edited");
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], "and committed: the first commit that held it is still named");
  for (const part of ["sealedIn", "provedAt"]) {
    r.put(ATTESTED, JSON.stringify({ sql: { ...JSON.parse(original).sql, [part]: resealed } }));
    assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], `${part} changed`);
  }
  r.put(ATTESTED, JSON.stringify({ prisma: JSON.parse(original).sql }));
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], "the entry removed");
  for (const text of ["{ not json", "[]", "null", "3"]) {
    r.put(ATTESTED, text);
    assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), `${ATTESTED} is not a JSON object of attestations`, changed], text);
  }
  r.commit("the attestation, not JSON");
  rmSync(join(r.root, ATTESTED));
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], "the file removed");
  r.commit("the attestation, deleted");
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed), changed], "a commit that deletes the file, and one where it isn't JSON, hold no entries and hide none");
  r.put(ATTESTED, original);
  assert.deepEqual(checkSeals(r.root), [early(r.squash, resealed)], "put back as it was, only the reseal is wrong");
  r.git("checkout", "-q", resealed + "~1", "--", CORPUS);
  r.commit("the sql corpus, as it was sealed");
  assert.equal(checkSeals(r.root).length, 1, "and a seal written again, even with the attested content, is a new seal commit that the squash doesn't follow");
});

// @req QUAL-15
test("an attested seal excuses only the commit that holds the seal: a detector commit after it holds, and one on a side branch that never had the seal still fails", () => {
  const r = squashed();
  main(r.root, ["--attest", "full"], r.log);
  r.commit("the attestation");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 2;\n");
  r.put(`${DETECTORS}/sql-lexer.ts`, "export const b = 1;\n");
  r.commit("the sql detector, changed after the release");
  assert.deepEqual(checkSeals(r.root), []);
  r.git("checkout", "-q", "-b", "side", r.start);
  r.put(`${DETECTORS}/sql-early.ts`, "export const c = 1;\n");
  const side = r.commit("a detector cut before the seal");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(checkSeals(r.root), [early(side, r.squash)]);
});

// @req QUAL-15
test("an attested seal is the SEAL.json with the attested sha-256: one commit that reseals the corpus and changes its detector is out of order, as it is with no attestation", () => {
  const r = squashed();
  main(r.root, ["--attest", "full"], r.log);
  r.commit("the attestation");
  r.put(`${CORPUS}/sql/fixtures/a.txt`, "a, tuned\n");
  writeSeal(r.root, "sql");
  r.put(`${DETECTORS}/sql.ts`, "export const a = 2;\n");
  const both = r.commit("the sql corpus resealed and its detector tuned, together");
  assert.deepEqual(checkSeals(r.root), [early(r.squash, both), early(both, both)], "the attestation is of another SEAL.json, so it excuses neither commit");
});

// @req QUAL-15
test("--attest reads the detector files of the ref's own history: a detector written there before the seal, and gone before the squash, refuses the attestation", () => {
  const r = repo();
  const said: string[] = [];
  r.git("checkout", "-q", "-b", "full");
  r.put(`${DETECTORS}/sql-old.ts`, "export const a = 1;\n");
  const tooSoon = r.commit("a sql detector, tuned on what became the corpus");
  r.corpus("sql");
  writeSeal(r.root, "sql");
  const sealedIn = r.commit("the sql corpus, sealed");
  rmSync(join(r.root, DETECTORS, "sql-old.ts"));
  r.put(`${DETECTORS}/sql.ts`, "export const a = 2;\n");
  r.commit("the sql detector, under its new name");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "full");
  r.commit("the release, squashed: sql-old.ts was never in this history");
  assert.equal(main(r.root, ["--attest", "full"], (line) => void said.push(line)), 1);
  assert.deepEqual(said, [`Nothing attested, full doesn't prove every seal (1):\n  ${early(tooSoon, sealedIn)}`]);
  assert.ok(!existsSync(join(r.root, ATTESTED)), "nothing was written");
});

// @req QUAL-15
test("the first attestation HEAD's history recorded is found on every line of that history: one recorded on a side branch and dropped by its merge, and one changed by a commit dated before the commit it follows", () => {
  const r = squashed();
  r.git("checkout", "-q", "-b", "side");
  main(r.root, ["--attest", "full"], r.log);
  const dropped = r.commit("the attestation, on a side branch");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--no-ff", "-s", "ours", "-m", "merge side, without its attestation", "side");
  assert.ok(!existsSync(join(r.root, ATTESTED)), "the merge kept main's tree");
  assert.deepEqual(checkSeals(r.root), [early(r.squash, r.squash), `sql: its attestation in ${dropped.slice(0, 7)} was changed or removed`]);

  const s = squashed();
  main(s.root, ["--attest", "full"], s.log);
  const held = s.commit("the attestation", "2020-01-02T00:00:00Z");
  s.git("checkout", "-q", "-b", "edit");
  s.put(ATTESTED, JSON.stringify({ sql: { ...JSON.parse(s.attested()!).sql, sealedIn: s.provedAt } }));
  s.commit("the attestation, edited, dated before the commit it follows", "2020-01-01T00:00:00Z");
  s.git("checkout", "-q", "main");
  s.put("README.md", "y\n");
  s.commit("other work", "2020-01-03T00:00:00Z");
  s.git("merge", "-q", "--no-ff", "-m", "merge the edit", "edit");
  assert.equal(JSON.parse(s.attested()!).sql.sealedIn, s.provedAt, "the merge took the edited entry");
  assert.deepEqual(checkSeals(s.root), [`sql: its attestation in ${held.slice(0, 7)} was changed or removed`], "the entry of the commit that came first is the one held to, whatever the dates say");
});

// @req QUAL-15
test("the next release adds its families beside the first: attested on its unsquashed branch before the squash, the file goes with the squash, its families in order by name and the first entry as it was", () => {
  const r = squashed();
  main(r.root, ["--attest", "full"], r.log);
  r.commit("the attestation");
  const first = JSON.parse(r.attested()!).sql;
  r.git("checkout", "-q", "-b", "next");
  r.corpus("prisma");
  writeSeal(r.root, "prisma");
  const sealedIn = r.commit("the prisma corpus, sealed");
  r.put(`${DETECTORS}/prisma.ts`, "export const a = 1;\n");
  const provedAt = r.commit("the prisma detector");
  r.said.splice(0);
  assert.equal(main(r.root, ["--attest", "HEAD"], r.log), 0);
  assert.deepEqual(r.said.splice(0), [`Attested from HEAD (${provedAt.slice(0, 7)}): prisma. Commit ${ATTESTED}.`]);
  const prisma = { seal: sha256(join(r.root, CORPUS, "prisma", "SEAL.json")), sealedIn, provedAt };
  assert.equal(r.attested(), `${JSON.stringify({ prisma, sql: first }, null, 2)}\n`);
  r.commit("the attestation, with prisma");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "next");
  r.commit("the next release, squashed");
  assert.deepEqual(checkSeals(r.root), [], "both squashes hold their seal and detector together, and both are attested");
});

/** Write a corpus for `family` that passes the layout check: a detector's 160 positives and 150 negatives of one framework. */
function fullCorpus(r: ReturnType<typeof repo>, family: string, framework: string) {
  const label = (kind: string, i: number) => ({ fixture: `fixtures/${framework}/${kind}${i}.txt`, framework });
  const expect = { family, gate: "detector", positives: Array.from({ length: 160 }, (_, i) => ({ ...label("p", i), key: `entity ${i}` })), negatives: Array.from({ length: 150 }, (_, i) => ({ ...label("n", i), what: "a lookalike" })) };
  for (const l of [...expect.positives, ...expect.negatives]) r.put(`${CORPUS}/${family}/${l.fixture}`, `${l.fixture}\n`);
  r.put(`${CORPUS}/${family}/expect.json`, JSON.stringify(expect));
  writeSeal(r.root, family);
}

// @req QUAL-15
test("the CLI says how many families' order is proved by this history and how many by the attestation", () => {
  const r = repo();
  const said: string[] = [];
  const log = (line: string) => void said.push(line);
  r.git("checkout", "-q", "-b", "full");
  fullCorpus(r, "prisma", "prisma");
  r.commit("the prisma corpus, sealed");
  r.put(`${DETECTORS}/prisma.ts`, "export const a = 1;\n");
  r.commit("the prisma detector");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "full");
  r.commit("the release, squashed");
  assert.equal(main(r.root, [], log), 1);
  assert.match(said.splice(0)[0]!, /^Sealed corpora that don't hold \(1\):\n {2}prisma: commit /);
  assert.equal(main(r.root, ["--attest", "full"], log), 0);
  assert.match(said.splice(0)[0]!, /^Attested from full \([0-9a-f]{7}\): prisma\. /);
  r.commit("the attestation");
  fullCorpus(r, "models-node", "typeorm");
  fullCorpus(r, "models-jvm", "jpa");
  r.commit("two more corpora, sealed");
  r.put(`${DETECTORS}/models-node.ts`, "export const a = 1;\n");
  r.commit("the models-node detector");
  assert.equal(main(r.root, [], log), 0);
  assert.deepEqual(said.splice(0), [`Every sealed corpus holds, and was sealed before its detector (1 proved by this history, 1 by ${ATTESTED}).`], "models-jvm has no detector, so no order to prove");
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
