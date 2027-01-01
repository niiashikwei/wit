// The main store's opener refuses a store a newer Wit wrote (DATA-18) and sets a damaged one aside, making it anew (DATA-19).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { ingest } from "../src/collect/ingest.ts";
import type { Product } from "../src/collect/products/port.ts";
import { unread } from "../src/collect/unread.ts";
import { setAside, unreadable } from "../src/core/damaged.ts";
import { slug } from "../src/core/paths.ts";
import { getMeta, KEPT, mendStore, openStore, openStoreReadOnly, SET_ASIDE_KEY, setAsideFiles, VERSION } from "../src/core/store.ts";
import { answer, codeView, project, refresh, refreshSdlc, type Tool, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { spoilPage } from "./helpers/damage.ts";
import { Repo } from "./sdlc-helpers.ts";

const made = realpathSync(mkdtempSync(join(tmpdir(), "wit-damaged-")));
const saved = Object.fromEntries(["WIT_HOME", "CLAUDE_CONFIG_DIR"].map((k) => [k, process.env[k]]));
before(() => {
  process.env.WIT_HOME = join(made, "data");
  process.env.CLAUDE_CONFIG_DIR = join(made, "claude");
});
after(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
  else process.env[k] = v;
  rmSync(made, { recursive: true, force: true });
});
const folder = () => mkdtempSync(join(made, "t-"));
const count = (db: DatabaseSync, t: string) => (db.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n;
const note = (db: DatabaseSync) => JSON.parse(getMeta(db, SET_ASIDE_KEY)!) as { at: number; why: string; file: string; lost: string[] };
const TEXT = "not a database, just some text that is long enough to have a header's worth of bytes in it.";

/** Fills a closed store's table with rows and overwrites its root page: the file opens, and reading that table fails. */
function smash(path: string, table: string, row: string): void {
  const db = new DatabaseSync(path);
  for (let i = 0; i < 40; i++) db.exec(`insert into ${table} values (${row.replaceAll("?", String(i))})`);
  db.close();
  spoilPage(path, table);
}
const TITLES = ["session_titles", "'s?', 't'"] as const;

/** A row in every table a rebuild keeps. */
function keepRows(db: DatabaseSync): void {
  db.exec(`insert into coach_state (key, value) values ('reset', '7');
    insert into inventory_snapshots (at, items) values (5, '[]');
    insert into mutes (rule_id, paths, sha, at) values ('file-cycle', '["a.ts"]', 'c1', 1);
    insert into project_days (project, day, part, est, tokens, usd, count, unpriced) values ('p', 86400000, 'reads', 0, 9, 0.5, 1, 0);
    insert into project_start (project, first_seen, partial, closed_to) values ('p', 86400001, 0, 172800000);`);
}

/** A store a newer Wit wrote: a higher version, a row, and a column this Wit does not know. */
function newerStore(): string {
  const path = join(folder(), "p.db");
  const db = openStore(path);
  db.exec(`insert into meta (key, value) values ('k', 'v'); alter table files add column later text;
    insert into files (path, offset, later) values ('a', 1, 'x'); pragma user_version = ${VERSION + 1}; pragma journal_mode = delete`);
  db.close();
  return path;
}

// ---------------------------------------------------------------- a newer Wit's store

// @req DATA-18 QUAL-10
test("a store a newer Wit wrote is refused, not rebuilt: opening it throws one line naming both versions, and its rows, columns and version are as they were", () => {
  const path = newerStore();
  let kept = 0;
  assert.throws(() => openStore(path, "p", () => void kept++), (e: Error) => {
    assert.match(e.message, /newer Wit/);
    assert.match(e.message, new RegExp(`\\b${VERSION + 1}\\b.*\\b${VERSION}\\b.*update Wit or restart this session`));
    assert.equal(e.message.includes("\n"), false);
    return true;
  });
  assert.equal(kept, 0, "nothing is summed into it either");
  const db = new DatabaseSync(path);
  assert.deepEqual({ ...db.prepare("select * from files").get() }, { path: "a", offset: 1, size: null, ino: null, later: "x" });
  assert.equal(count(db, "meta"), 1);
  assert.equal(db.prepare("pragma user_version").get()!.user_version, VERSION + 1);
  assert.equal(db.prepare("pragma journal_mode").get()!.journal_mode, "delete", "refused before the first pragma that writes");
  db.close();
  assert.equal(existsSync(`${path}.broken`), false);
});

// @req DATA-18 DATA-19
test("a damaged store a newer Wit wrote is never set aside, whether its pages or only its header can still be read", () => {
  const pages = newerStore();
  smash(pages, ...TITLES);
  assert.throws(() => mendStore(pages, "p", undefined, new Error("met a damaged page")), /newer Wit/);
  const cut = newerStore();
  truncateSync(cut, 5000);
  assert.throws(() => openStore(cut), /newer Wit/);
  for (const path of [pages, cut]) assert.deepEqual([existsSync(path), existsSync(`${path}.broken`)], [true, false]);
});

// @req DATA-18
test("asked about a project whose store a newer Wit wrote, MCP answers with the same one line", async () => {
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = newerStore();
  try {
    const root = folder();
    const r = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wit_overview", arguments: {} } }, { call: (name, input) => answer(name, input, { root }) })) as { result: { isError?: boolean; content: { text: string }[] } };
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0]!.text, /newer Wit.*update Wit or restart this session/);
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
});

// ---------------------------------------------------------------- a damaged store

// @req DATA-19
test("an error says a database is damaged by SQLite's code for it, an extended one too: never a busy, locked or unopenable one", () => {
  const says = (errcode: number) => unreadable(Object.assign(new Error("x"), { errcode }));
  // 267 and 779 are SQLite's CORRUPT_VTAB and CORRUPT_INDEX: 11 in their low byte; 261 is BUSY_RECOVERY.
  assert.deepEqual([11, 26, 267, 779].map(says), [true, true, true, true]);
  assert.deepEqual([5, 6, 14, 261].map(says), [false, false, false, false]);
  assert.deepEqual([new Error("x"), null, "malformed"].map(unreadable), [false, false, false]);
});

// @req DATA-19
test("an ordinary open runs no whole check: a store whose damaged page nothing has met yet opens as it is", () => {
  const path = join(folder(), "p.db");
  openStore(path).close();
  smash(path, ...TITLES);
  const db = openStore(path);
  assert.throws(() => db.prepare("select * from session_titles").all(), /malformed/);
  db.close();
  assert.equal(existsSync(`${path}.broken`), false);
});

// @req DATA-19
test("a store that is not a database, or is cut short, is set aside as .broken and a new one answers, noting when and why", () => {
  const text = join(folder(), "p.db");
  writeFileSync(text, TEXT);
  const cut = join(folder(), "p.db");
  openStore(cut).close();
  truncateSync(cut, 50);
  for (const [path, why] of [[text, "file is not a database"], [cut, "database disk image is malformed"]] as const) {
    const from = Date.now();
    const db = openStore(path);
    assert.equal(count(db, "runs"), 0);
    assert.equal(db.prepare("pragma user_version").get()!.user_version, VERSION);
    const n = note(db);
    assert.ok(n.at >= from && n.at <= Date.now());
    assert.deepEqual({ ...n, at: 0 }, { at: 0, why, file: `${basename(path)}.broken`, lost: KEPT }, "nothing in it could be read");
    db.close();
    const again = openStore(path);
    assert.equal(note(again).at, n.at, "opened as usual from then on");
    again.close();
    assert.equal(existsSync(`${path}.broken-2`), false);
  }
  assert.equal(readFileSync(`${text}.broken`, "utf8"), TEXT, "the damaged file is kept as it was");
});

// @req DATA-19
test("an earlier .broken file is never replaced: the next damaged store takes the next free name, a left-over -wal's too", () => {
  const path = join(folder(), "p.db");
  writeFileSync(`${path}.broken`, "the first");
  writeFileSync(`${path}.broken-2-wal`, "the second's");
  writeFileSync(path, TEXT);
  const db = openStore(path);
  assert.equal(note(db).file, "p.db.broken-3");
  db.close();
  assert.equal(readFileSync(`${path}.broken`, "utf8"), "the first");
  assert.equal(readFileSync(`${path}.broken-3`, "utf8"), TEXT);
});

// @req DATA-19 COACH-7
test("the files set aside for a store are listed by path, a -wal with rows of its own too, and no other file", () => {
  const path = join(folder(), "p.db");
  assert.deepEqual(setAsideFiles(path), []);
  for (const end of ["", "-wal", ".broken", ".broken-wal", ".broken-shm", ".broken-2", ".broken-note", ".brokenly"]) writeFileSync(path + end, "x");
  writeFileSync(join(path, "..", "q.db.broken"), "x");
  assert.deepEqual(setAsideFiles(path), [".broken", ".broken-2", ".broken-wal"].map((end) => path + end));
});

// @req DATA-19 QUAL-10
test("what cannot be read again is carried over from a damaged store, each kept table that can still be read", () => {
  const whole = join(folder(), "p.db");
  const a = openStore(whole);
  keepRows(a);
  a.close();
  smash(whole, ...TITLES);
  const db = mendStore(whole, "p", undefined, new Error("met a damaged page"));
  for (const t of KEPT) assert.equal(count(db, t), 1, t);
  assert.equal(count(db, "session_titles"), 0, "the rest is read again");
  assert.deepEqual({ ...db.prepare("select * from project_start").get() }, { project: "p", first_seen: 86400001, partial: 0, closed_to: 172800000 });
  assert.deepEqual([note(db).why, note(db).lost], ["met a damaged page", []]);
  db.close();
  // The kept days themselves unreadable: the rest is kept, and the days are summed again from when the project began.
  const days = join(folder(), "p.db");
  const b = openStore(days);
  keepRows(b);
  b.close();
  smash(days, "project_days", "'q', ?, 'reads', 0, 1, null, 1, 0");
  const c = mendStore(days, "p", undefined, new Error("met a damaged page"));
  assert.deepEqual(note(c).lost, ["project_days"]);
  assert.equal(count(c, "mutes"), 1);
  assert.deepEqual({ ...c.prepare("select first_seen, closed_to from project_start").get() }, { first_seen: 86400001, closed_to: 86400001 });
  c.close();
});

// @req DATA-19
test("a kept table that cannot be carried over whole leaves none of it half-copied", () => {
  const path = join(folder(), "p.db");
  const old = openStore(path);
  keepRows(old);
  old.exec("drop table mutes; create table mutes (rule_id, paths, owner, name, sha, at); insert into mutes values ('a', 'p', '', '', 'c', 1), ('b', 'p', '', '', 'c', null)");
  old.close();
  smash(path, ...TITLES);
  const db = mendStore(path, "p", undefined, new Error("met a damaged page"));
  assert.deepEqual([note(db).lost, count(db, "mutes"), count(db, "coach_state"), db.isTransaction], [["mutes"], 0, 1, false]);
  db.close();
});

// @req DATA-19
test("a sound store is never set aside: not one another connection is writing, not one that can't be opened, not one another process has mended", () => {
  const path = join(folder(), "p.db");
  const holder = openStore(path);
  holder.exec("insert into meta (key, value) values ('k', 'v')");
  const mended = mendStore(path, "p", undefined, new Error("met a damaged page"));
  assert.equal(count(mended, "meta"), 1, "opened as it is");
  mended.close();
  holder.exec("begin immediate");
  assert.throws(() => mendStore(path, "p", undefined, new Error("met a damaged page")), /locked/);
  holder.exec("rollback");
  holder.close();
  const dir = join(folder(), "p.db");
  mkdirSync(dir);
  assert.throws(() => openStore(dir), /unable to open/);
  for (const p of [path, dir]) assert.deepEqual([existsSync(p), existsSync(`${p}.broken`)], [true, false]);
});

// @req DATA-19
test("of two processes that meet the same damage, the one that comes second opens the first's new store and sets nothing aside", async () => {
  const path = join(folder(), "p.db");
  openStore(path).close();
  smash(path, ...TITLES);
  // Holding the damaged file's write lock keeps the other process inside its check.
  const holder = new DatabaseSync(path);
  holder.exec("begin immediate");
  const store = fileURLToPath(new URL("../src/core/store.ts", import.meta.url));
  const code = `const { mendStore } = await import(${JSON.stringify(store)}); console.log("checking"); mendStore(${JSON.stringify(path)}, "p", undefined, new Error("x")).close(); console.log("done");`;
  const child = spawn(process.execPath, ["--no-warnings", "--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise((done) => child.on("close", done));
  await new Promise((said) => child.stdout.once("data", said));
  await new Promise((r) => setTimeout(r, 300));
  setAside(path, `${path}.broken`);
  const first = openStore(path);
  first.exec("insert into meta (key, value) values ('first', 'v')");
  first.close();
  holder.exec("rollback");
  holder.close();
  assert.equal(await ended, 0);
  assert.equal(existsSync(`${path}.broken-2`), false);
  const db = openStore(path);
  assert.equal(getMeta(db, "first"), "v");
  db.close();
});

// @req DATA-19 DATA-14
test("History's filler reads a damaged main store as none, and any other failure to read one is thrown", () => {
  const path = join(folder(), "p.db");
  writeFileSync(path, TEXT);
  assert.equal(openStoreReadOnly(path), null);
  assert.equal(readFileSync(path, "utf8"), TEXT, "left for the store's own opener");
  rmSync(path);
  openStore(path).close();
  const holder = new DatabaseSync(path);
  holder.exec("pragma locking_mode = exclusive; begin exclusive");
  assert.throws(() => openStoreReadOnly(path), /locked/);
  holder.close();
});

// ---------------------------------------------------------------- answers

/** A project (at `root`) with one transcript line, all it reads read, and its store in a file, which `damage` then spoils under the open connection. */
function spoiled(damage: (path: string) => void, root = folder()) {
  const projectsDir = join(root, "transcripts");
  mkdirSync(join(projectsDir, slug(root)), { recursive: true });
  writeFileSync(join(projectsDir, slug(root), "s.jsonl"), `${JSON.stringify({ sessionId: "s", timestamp: new Date().toISOString(), cwd: root, type: "user", message: { content: "please fix the parser" } })}\n`);
  const db = join(folder(), "p.db");
  const p = project(root, { db, projectsDir });
  refresh(p, 0);
  refreshSdlc(p);
  codeView(p, "all", Date.now());
  p.db.exec("insert into coach_state (key, value) values ('mine', '1')");
  p.db.close();
  damage(db);
  p.db = openStore(db);
  return { root, db, p };
}
/** A repository with one commit of one source file. */
function repo(): Repo {
  const r = new Repo();
  r.commit("Add a", { "src/a.ts": "export function a(n: number) {\n  return n > 1 ? n : 1;\n}\n" }, Date.now() - 60_000);
  return r;
}
const RUN = "'r?', 'hook', 'x', null, 's', null, null, ?, null, 'ok', null, null, null, null, null, 'transcript', null, 'claude-code', null";

// @req DATA-19
test("an answer that meets a corrupt page sets the store aside and answers from a new one, read again from the transcripts", () => {
  const { root, db, p } = spoiled((path) => smash(path, "runs", RUN));
  const o = answer("wit_overview", { range: "all" }, { root });
  assert.ok(o);
  assert.equal(existsSync(`${db}.broken`), true);
  assert.equal(project(root), p, "the same project goes on, on its new store");
  assert.equal(count(p.db, "prompts"), 1);
  assert.equal(getMeta(p.db, SET_ASIDE_KEY) !== null, true);
  assert.equal(p.db.prepare("select value from coach_state where key = 'mine'").get()!.value, "1");
});

// @req DATA-19 DATA-17
test("a refresh that meets a corrupt page mends the store and reads everything again: it is no product's failure", () => {
  const { db, p } = spoiled((path) => smash(path, "files", "'f?', 0, 0, 0"));
  assert.throws(() => ingest(p.db, { root: p.root, projectsDir: p.projectsDir }), /malformed/);
  assert.equal(refresh(p, 0), 1);
  assert.equal(existsSync(`${db}.broken`), true);
  assert.equal(count(p.db, "prompts"), 1);
});

// @req DATA-19
test("a project whose store's kept toolset can't be read still opens, on a new store", () => {
  const db = join(folder(), "p.db");
  openStore(db).close();
  smash(db, "inventory_snapshots", "?, '[]'");
  const p = project(folder(), { db });
  assert.deepEqual([existsSync(`${db}.broken`), note(p.db).lost, count(p.db, "inventory_snapshots")], [true, ["inventory_snapshots"], 1]);
});

// @req DATA-19
test("after a mend everything is read again at once, however lately it was read: the transcripts, git and the code", async () => {
  const { root, db, p } = spoiled((path) => smash(path, ...TITLES), realpathSync(repo().root));
  const rows = () => ["prompts", "commits", "code_functions"].map((t) => count(p.db, t));
  assert.deepEqual(rows(), [1, 1, 1]);
  await withTool({ run: (q) => (titles(q.db), codeView(q, "all", Date.now()), null) }, () => answer("wit_test_damage", {}, { root }));
  assert.equal(existsSync(`${db}.broken`), true);
  assert.deepEqual(rows(), [1, 1, 1]);
});

// @req DATA-19
test("a read of git that meets a corrupt page mends the store by itself, with the transcripts read again too", () => {
  const r = repo();
  const { db, p } = spoiled((path) => spoilPage(path, "commits"), realpathSync(r.root));
  r.commit("Add b", { "src/b.ts": "export const b = 1;\n" }, Date.now());
  assert.ok(refreshSdlc(p, Date.now(), 0) > 0);
  assert.equal(existsSync(`${db}.broken`), true);
  assert.deepEqual([count(p.db, "commits"), count(p.db, "prompts")], [2, 1], "what follows it in a command answers from a whole store");
});

// @req DATA-17 DATA-19
test("a damaged store met inside one product's read fails the whole ingest: it is not noted as that product's failure", () => {
  const db = openStore(":memory:");
  const product: Product = {
    family: "codex",
    needsHome: false,
    ingest: () => {
      throw Object.assign(new Error("database disk image is malformed"), { errcode: 11 });
    },
  };
  assert.throws(() => ingest(db, { root: folder(), projectsDir: folder(), logDirs: [], products: [product] }), /malformed/);
  assert.deepEqual([unread(db), db.isTransaction], [[], false]);
});

/** Runs `check` with a tool of the test's own on the list. */
async function withTool(tool: Pick<Tool, "run"> & Partial<Tool>, check: () => unknown): Promise<void> {
  TOOLS.push({ name: "wit_test_damage", description: "", inputSchema: {}, ...tool });
  try {
    await check();
  } finally {
    TOOLS.pop();
  }
}
const titles = (db: DatabaseSync) => db.prepare("select title from session_titles").all().length;

// @req DATA-19
test("an answer that comes later is mended too; a change is never run twice", async () => {
  const later = spoiled((path) => smash(path, ...TITLES));
  await withTool({ run: async (p) => titles(p.db) }, async () => {
    assert.equal(await answer("wit_test_damage", {}, { root: later.root }), 0);
    assert.equal(existsSync(`${later.db}.broken`), true);
  });
  const change = spoiled((path) => smash(path, ...TITLES));
  let ran = 0;
  await withTool({ write: true, run: (p) => (ran++, titles(p.db)) }, () => {
    assert.throws(() => answer("wit_test_damage", {}, { root: change.root }), /malformed/);
    assert.equal(ran, 1);
    assert.equal(existsSync(`${change.db}.broken`), false, "the next read that meets it mends it");
  });
});

// @req DATA-19
test("damage that is not the store's is answered as the error it is, after one more try, with the store left where it is", async () => {
  const { root, db, p } = spoiled(() => {});
  let ran = 0;
  const other = () => {
    ran++;
    throw Object.assign(new Error("another file is malformed"), { errcode: 11 });
  };
  await withTool({ run: other }, () => assert.throws(() => answer("wit_test_damage", {}, { root }), /another file is malformed/));
  assert.equal(ran, 2);
  assert.equal(existsSync(`${db}.broken`), false);
  assert.equal(count(p.db, "prompts"), 1);
  // A store in memory has no file to set aside.
  const mem = folder();
  project(mem, { db: ":memory:", projectsDir: join(mem, "none") });
  ran = 0;
  await withTool({ run: other }, () => assert.throws(() => answer("wit_test_damage", {}, { root: mem }), /another file is malformed/));
  assert.equal(ran, 1);
});

// @req DATA-19
test("a store that is busy when an answer meets its damage is left alone, and the next answer opens the project again", () => {
  const { root, db, p } = spoiled((path) => smash(path, "runs", RUN));
  refresh(p);
  const holder = new DatabaseSync(db);
  holder.exec("begin immediate");
  assert.throws(() => answer("wit_overview", { range: "all" }, { root }), /locked/);
  assert.equal(existsSync(`${db}.broken`), false);
  holder.exec("rollback");
  holder.close();
  assert.notEqual(project(root, { db, projectsDir: p.projectsDir }), p);
  assert.ok(answer("wit_overview", { range: "all" }, { root }));
  assert.equal(existsSync(`${db}.broken`), true);
});
