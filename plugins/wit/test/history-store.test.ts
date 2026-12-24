// history.db (QUAL-14): History's own database beside the store, with its own opener, version and lists,
// so a main-store version bump never touches it and a History rebuild never touches the main store.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { dataDir, dbPath, slug } from "../src/core/paths.ts";
import { collectBelow, FORK, type ForkRule, forkTo, HISTORY_KEPT, HISTORY_TABLES, HISTORY_VERSION, historyPath, openHistory, REQUESTS_VERSION } from "../src/core/history.ts";
import { openStore, VERSION } from "../src/core/store.ts";

const made: string[] = [];
process.on("exit", () => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
/** A fresh folder for this test's files, removed when the run ends. */
function folder(): string {
  const d = mkdtempSync(join(tmpdir(), "wit-history-"));
  made.push(d);
  return d;
}
const one = <T>(db: DatabaseSync, sql: string, ...args: (string | number)[]) => db.prepare(sql).get(...args) as T;
const tables = (db: DatabaseSync) =>
  (db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all() as { name: string }[]).map((r) => r.name);
const count = (db: DatabaseSync, t: string) => one<{ n: number }>(db, `select count(*) as n from ${t}`).n;

// @req QUAL-14
test("history.db sits beside the store: in Wit's data folder by default, beside a file WIT_DB per root, and nowhere under :memory:", () => {
  const root = "/work/my project";
  assert.equal(historyPath(root, undefined), join(dataDir(), `${slug(root)}.history.db`));
  assert.equal(join(dataDir(), `${slug(root)}.db`), dbPath(root), "the same folder and name as the main store's");
  assert.equal(historyPath(root, "/tmp/t/wit.db"), `/tmp/t/wit.db.${slug(root)}.history.db`);
  assert.notEqual(historyPath("/work/other", "/tmp/t/wit.db"), historyPath(root, "/tmp/t/wit.db"), "two roots under one file WIT_DB get two files");
  assert.equal(historyPath(root, ":memory:"), null);
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = "/tmp/t/env.db";
  try {
    assert.equal(historyPath(root), `/tmp/t/env.db.${slug(root)}.history.db`, "WIT_DB is read when no store is named");
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
});

// @req QUAL-14
test("a history.db first made by a server, MCP or ingest open is incremental auto-vacuum, in WAL, with a busy timeout, holding only the request tables, and reads as being rebuilt", () => {
  const dir = join(folder(), "db");
  const path = join(dir, "h.history.db");
  const h = openHistory("/work/p", { path })!;
  assert.equal(h.state, "rebuilding", "no filler has built it yet");
  assert.equal(one<{ auto_vacuum: number }>(h.db, "pragma auto_vacuum").auto_vacuum, 2, "set before any table was made");
  assert.equal(one<{ journal_mode: string }>(h.db, "pragma journal_mode").journal_mode, "wal");
  assert.equal(one<{ timeout: number }>(h.db, "pragma busy_timeout").timeout, 5000);
  assert.equal(one<{ user_version: number }>(h.db, "pragma user_version").user_version, 0, "it never sets the version");
  assert.deepEqual(tables(h.db), ["history_requests", "meta", "replay_runs"]);
  assert.equal(one<{ value: string }>(h.db, "select value from meta where key = 'requests_version'").value, String(REQUESTS_VERSION));
  assert.equal(statSync(dir).mode & 0o777, 0o700, "only you can list the folder");
  for (const f of [path, `${path}-wal`, `${path}-shm`]) assert.equal(statSync(f).mode & 0o777, 0o600, `only you can read ${f}`);
  // A request's id is never reused, and garbage collection gives the space back.
  const add = h.db.prepare("insert into history_requests (kind, payload, at) values (?, ?, ?)");
  const first = Number(add.run("head moved", "x".repeat(2000), 1).lastInsertRowid);
  for (let i = 0; i < 200; i++) add.run("priority", "x".repeat(2000), 2);
  h.db.exec("delete from history_requests");
  assert.ok(Number(add.run("intent", null, 3).lastInsertRowid) > first + 200, "ids are never reused");
  assert.throws(() => add.run("someday", null, 4), /CHECK/, "only the three kinds");
  h.db.exec("delete from history_requests; pragma wal_checkpoint(truncate); pragma incremental_vacuum;");
  assert.equal(one<{ freelist_count: number }>(h.db, "pragma freelist_count").freelist_count, 0);
  h.db.close();
  // The filler's open makes a file of its own private too.
  const own = join(folder(), "filler", "h.history.db");
  const f = openHistory("/work/p", { path: own, filler: true });
  assert.equal(statSync(join(own, "..")).mode & 0o777, 0o700);
  for (const p of [own, `${own}-wal`, `${own}-shm`]) assert.equal(statSync(p).mode & 0o777, 0o600, `only you can read ${p}`);
  f.db.close();
});

// @req QUAL-14
test("history_requests sits outside HISTORY_VERSION: a requests_version below this Wit's drops and remakes it, and an equal one keeps its rows", () => {
  const path = join(folder(), "h.history.db");
  const h = openHistory("/work/p", { path })!;
  h.db.prepare("insert into history_requests (kind, payload, at) values ('priority', '{}', 1)").run();
  h.db.exec(`pragma user_version = ${HISTORY_VERSION}`);
  h.db.close();
  const again = openHistory("/work/p", { path })!;
  assert.equal(again.state, "ready");
  assert.equal(count(again.db, "history_requests"), 1, "kept while requests_version is this Wit's");
  again.db.prepare("update meta set value = ? where key = 'requests_version'").run(String(REQUESTS_VERSION - 1));
  again.db.close();
  const older = openHistory("/work/p", { path })!;
  assert.equal(count(older.db, "history_requests"), 0, "an older requests table holds only transient rows: dropped and made again");
  assert.equal(one<{ value: string }>(older.db, "select value from meta where key = 'requests_version'").value, String(REQUESTS_VERSION));
  assert.equal(one<{ user_version: number }>(older.db, "pragma user_version").user_version, HISTORY_VERSION, "the History version is not touched");
  older.db.close();
});

// @req QUAL-14 ARCH-32
test("a server, MCP or ingest open of a history.db that needs nothing made writes nothing: a connection kept open sees no change (its data_version stands), so what it keeps stays valid", () => {
  const path = join(folder(), "h.history.db");
  openHistory("/work/quiet", { path, filler: true }).db.close();
  const kept = openHistory("/work/quiet", { path })!.db;
  const version = () => one<{ data_version: number }>(kept, "pragma data_version").data_version;
  const v = version();
  for (let i = 0; i < 3; i++) openHistory("/work/quiet", { path })!.db.close();
  assert.equal(version(), v, "three opens, nothing written");
  // One that has something to make still makes it, in its transaction: the requests table of an older version.
  kept.prepare("update meta set value = ? where key = 'requests_version'").run(String(REQUESTS_VERSION - 1));
  const older = openHistory("/work/quiet", { path })!;
  assert.equal(one<{ value: string }>(older.db, "select value from meta where key = 'requests_version'").value, String(REQUESTS_VERSION));
  older.db.close();
  kept.close();
});

// @req QUAL-14
test("under :memory: each root keeps one in-memory history connection for the process, and no file is made", () => {
  const a = openHistory("/work/mem-a", { path: null })!;
  const b = openHistory("/work/mem-b", { path: null })!;
  assert.equal(openHistory("/work/mem-a", { path: null })!.db, a.db, "the same connection for the same root");
  assert.notEqual(a.db, b.db);
  a.db.prepare("insert into history_requests (kind, payload, at) values ('intent', null, 1)").run();
  assert.equal(count(a.db, "history_requests"), 1);
  assert.equal(count(b.db, "history_requests"), 0, "two roots never share rows");
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = ":memory:";
  try {
    assert.equal(openHistory("/work/mem-a")!.db, a.db, "WIT_DB=:memory: is the in-memory connection");
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
  const pkg = join(import.meta.dirname, "..");
  for (const d of [process.cwd(), pkg, join(pkg, "..", "..")]) assert.deepEqual(readdirSync(d).filter((f) => f.includes(":memory:")), [], `no :memory: file in ${d}`);
  assert.equal(existsSync(":memory:"), false);
});

/**
 * The plan's §3 DDL table, restated: each table's columns in order, its primary key, its unique
 * columns and its other indexes (each a comma-joined column list), and the columns that may be null.
 */
const DDL: Record<string, { cols: string; pk: string; unique?: string[]; idx?: string[]; nullable?: string }> = {
  commits_pos: { cols: "pos sha at parent_sha products via_merge subject added deleted files", pk: "pos", unique: ["sha"], idx: ["at"], nullable: "parent_sha subject added deleted" },
  lineages: { cols: "id born_pos died_pos", pk: "id", idx: ["born_pos"], nullable: "died_pos" },
  symbol_lineages: { cols: "id file_lineage kind born_pos died_pos", pk: "id", idx: ["file_lineage", "died_pos"], nullable: "died_pos" },
  symbol_spans: { cols: "symbol_lineage file_lineage owner name kind blob_id fn_idx from_pos to_pos", pk: "symbol_lineage,from_pos", idx: ["file_lineage,from_pos", "to_pos"], nullable: "owner to_pos" },
  file_spans: { cols: "lineage path_id blob_id from_pos to_pos", pk: "lineage,from_pos", idx: ["path_id", "to_pos"], nullable: "to_pos" },
  edge_spans: { cols: "src dst from_pos to_pos", pk: "src,dst,from_pos", idx: ["dst,from_pos"], nullable: "to_pos" },
  finding_spans: { cols: "fid family rule severity attrs_json from_pos to_pos", pk: "fid,from_pos", idx: ["to_pos"], nullable: "attrs_json to_pos" },
  module_finding_spans: { cols: "root depth config_hash fid family rule severity attrs_json from_pos to_pos", pk: "root,depth,config_hash,fid,from_pos", nullable: "attrs_json to_pos" },
  finding_events: { cols: "id rule family pos sha source confidence", pk: "id", idx: ["pos"] },
  finding_event_subjects: { cols: "event_id lineage pos", pk: "event_id,lineage", idx: ["lineage,pos"] },
  symbol_changes: { cols: "pos symbol_lineage added deleted ranges", pk: "pos,symbol_lineage", nullable: "ranges" },
  renames: { cols: "pos from_lineage to_lineage score", pk: "pos,to_lineage", nullable: "score" },
  side_commits: { cols: "sha merge_pos products", pk: "sha", idx: ["merge_pos"] },
  blobs: { cols: "id oid size available", pk: "id", unique: ["oid"], nullable: "size" },
  paths: { cols: "id path", pk: "id", unique: ["path"] },
  scans: { cols: "blob_id history_scan_version payload", pk: "blob_id,history_scan_version" },
  detector_out: { cols: "blob_id detector_id detector_version path_class payload", pk: "blob_id,detector_id,detector_version,path_class" },
  entity_spans: { cols: "kind eid owner_lineage attrs_json from_pos to_pos", pk: "eid,from_pos", idx: ["owner_lineage", "kind,to_pos"], nullable: "owner_lineage attrs_json to_pos" },
  mount_spans: { cols: "src_lineage dst_lineage prefix from_pos to_pos", pk: "src_lineage,dst_lineage,prefix,from_pos", nullable: "to_pos" },
  line_age: { cols: "lineage pos_b runs", pk: "lineage,pos_b" },
  lease: { cols: "name pid started host_id token counter", pk: "name" },
  meta: { cols: "key value", pk: "key", nullable: "value" },
  history_requests: { cols: "id kind payload at", pk: "id", nullable: "payload" },
  replay_runs: { cols: "sha command_hash lockfile_hash verdict red green tests started_at ended_at state seq", pk: "sha,command_hash,lockfile_hash", nullable: "verdict red green tests started_at ended_at state" },
};

/** A table as the database has it, in DDL's terms. */
function shape(db: DatabaseSync, t: string) {
  const info = db.prepare(`pragma table_info(${t})`).all() as { name: string; pk: number; notnull: number }[];
  const indexes = db.prepare(`pragma index_list(${t})`).all() as { name: string; origin: string }[];
  const colsOf = (name: string) => (db.prepare(`pragma index_info(${name})`).all() as { name: string }[]).map((c) => c.name).join(",");
  const of = (origin: string) => indexes.filter((i) => i.origin === origin).map((i) => colsOf(i.name)).sort();
  return {
    cols: info.map((c) => c.name).join(" "),
    pk: info.filter((c) => c.pk).sort((a, b) => a.pk - b.pk).map((c) => c.name).join(","),
    unique: of("u"),
    idx: of("c"),
    nullable: info.filter((c) => !c.notnull && !c.pk).map((c) => c.name).join(" "),
  };
}

// @req QUAL-14
test("the filler's open builds every §3 table with its columns, keys and indexes, and every table is listed once: rebuilt by a HISTORY_VERSION bump, kept, or outside the version", () => {
  const h = openHistory("/work/ddl", { path: join(folder(), "h.history.db"), filler: true });
  assert.equal(h.state, "ready");
  assert.equal(one<{ user_version: number }>(h.db, "pragma user_version").user_version, HISTORY_VERSION);
  assert.deepEqual(tables(h.db), Object.keys(DDL).sort(), "every table in the DDL table, and no other");
  for (const [t, want] of Object.entries(DDL))
    assert.deepEqual(shape(h.db, t), { unique: [], idx: [], nullable: "", ...want, ...(want.idx ? { idx: [...want.idx].sort() } : {}) }, t);
  assert.match(one<{ sql: string }>(h.db, "select sql from sqlite_master where name = 'history_requests'").sql, /autoincrement/);
  assert.deepEqual([...HISTORY_KEPT].sort(), ["blobs", "detector_out", "lease", "meta", "paths", "replay_runs", "scans"], "the blob scans, the lease, replay runs and meta survive a bump");
  for (const t of Object.keys(DDL)) {
    const where = Number(HISTORY_TABLES.includes(t)) + Number(HISTORY_KEPT.includes(t)) + Number(t === "history_requests");
    assert.equal(where, 1, `${t} is in no list or in more than one`);
  }
  h.db.close();
});

// @req QUAL-14
test("a HISTORY_VERSION bump is applied by the filler alone: derived tables are dropped, the blob scans, replay runs and pending requests are kept, and meta keeps only requests_version", () => {
  const path = join(folder(), "h.history.db");
  const reader = openHistory("/work/p", { path })!;
  reader.db.prepare("insert into history_requests (kind, payload, at) values ('head moved', null, 1)").run();
  reader.db.close();
  const built = openHistory("/work/p", { path, filler: true });
  assert.equal(count(built.db, "history_requests"), 1, "a first build never drops a pending request");
  built.db.prepare("insert into commits_pos (pos, sha, at, files) values (1, 'a', 1, 0)").run();
  built.db.prepare("insert into blobs (id, oid, size, available) values (1, 'b1', 10, 'yes')").run();
  built.db.prepare("insert into scans (blob_id, history_scan_version, payload) values (1, 1, '{}')").run();
  built.db.prepare("insert into replay_runs (sha, command_hash, lockfile_hash) values ('a', 'c', 'l')").run();
  built.db.prepare("insert into meta (key, value) values ('folded_pos', '1')").run();
  built.db.exec(`pragma user_version = ${HISTORY_VERSION - 1}`);
  built.db.close();
  const server = openHistory("/work/p", { path })!;
  assert.equal(server.state, "rebuilding");
  assert.equal(count(server.db, "commits_pos"), 1, "a server, MCP or ingest open never rebuilds");
  server.db.close();
  const filler = openHistory("/work/p", { path, filler: true });
  assert.equal(filler.state, "ready");
  assert.equal(one<{ user_version: number }>(filler.db, "pragma user_version").user_version, HISTORY_VERSION);
  assert.equal(count(filler.db, "commits_pos"), 0, "derived rows are gone");
  for (const t of ["blobs", "scans", "replay_runs", "history_requests"]) assert.equal(count(filler.db, t), 1, `${t} is kept`);
  assert.deepEqual(filler.db.prepare("select key from meta").all().map((r) => (r as { key: string }).key), ["requests_version"]);
  filler.db.close();
});

// @req QUAL-14
test("a history.db written by a newer Wit is never rebuilt and never deleted from, by the filler or anyone else: it reads as newer", () => {
  for (const newer of ["history", "requests"] as const) {
    const path = join(folder(), "h.history.db");
    const h = openHistory("/work/p", { path, filler: true });
    h.db.prepare("insert into commits_pos (pos, sha, at, files) values (1, 'a', 1, 0)").run();
    h.db.prepare("insert into history_requests (kind, payload, at) values ('priority', null, 1)").run();
    if (newer === "history") h.db.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
    else h.db.prepare("update meta set value = ? where key = 'requests_version'").run(String(REQUESTS_VERSION + 1));
    h.db.exec("drop table lineages");
    h.db.close();
    for (const filler of [false, true]) {
      const again = openHistory("/work/p", { path, filler })!;
      assert.equal(again.state, "newer", `${newer} newer, filler ${filler}`);
      assert.equal(count(again.db, "commits_pos"), 1);
      assert.equal(count(again.db, "history_requests"), 1);
      assert.equal(tables(again.db).includes("lineages"), false, "no table is made in a newer file");
      again.db.close();
    }
  }
});

// @req QUAL-14
test("a main-store version bump never touches history.db, and a History rebuild never touches the main store", () => {
  const main = join(folder(), "wit.db");
  const path = historyPath("/work/p", main)!;
  const h = openHistory("/work/p", { path, filler: true });
  h.db.prepare("insert into commits_pos (pos, sha, at, files) values (1, 'a', 1, 0)").run();
  h.db.close();
  const store = openStore(main);
  store.prepare("insert into meta (key, value) values ('k', 'v')").run();
  store.exec(`pragma user_version = ${VERSION - 1}`);
  store.close();
  const bumped = openStore(main);
  assert.equal(count(bumped, "meta"), 0, "the main store's bump dropped its own rows");
  const kept = openHistory("/work/p", { path, filler: true });
  assert.equal(count(kept.db, "commits_pos"), 1, "and left history.db alone");
  bumped.prepare("insert into meta (key, value) values ('k', 'v')").run();
  kept.db.exec(`pragma user_version = ${HISTORY_VERSION - 1}`);
  kept.db.close();
  const rebuilt = openHistory("/work/p", { path, filler: true });
  assert.equal(count(rebuilt.db, "commits_pos"), 0, "History's bump dropped its derived rows");
  assert.equal(count(bumped, "meta"), 1, "and left the main store alone");
  rebuilt.db.close();
  bumped.close();
});

/** A rule in the DDL table's words. */
function said(r: ForkRule): string {
  if (r.kind === "point") return `delete ${r.col} > F${r.gc ? "; GC below the floor" : ""}`;
  if (r.kind === "interval") return `span ${r.from}..${r.to}`;
  if (r.kind === "chain") return `delete rows whose ${r.col} left the chain`;
  if (r.kind === "content") return "never forked; GC drops unreferenced";
  return r.kind === "meta" ? "pos keys clamped to F" : "none";
}
/** A column that holds a position or a commit. */
const POS_OR_SHA = /(^|_)pos(_|$)|(^|_)sha$/;

// @req QUAL-14
test("every history.db table has a fork-point and GC rule, and every table with a pos or sha column has one that names them", () => {
  const h = openHistory("/work/fork", { path: join(folder(), "h.history.db"), filler: true });
  const want: Record<string, string> = {
    commits_pos: "delete pos > F; GC below the floor",
    lineages: "span born_pos..died_pos",
    symbol_lineages: "span born_pos..died_pos",
    symbol_spans: "span from_pos..to_pos",
    file_spans: "span from_pos..to_pos",
    edge_spans: "span from_pos..to_pos",
    finding_spans: "span from_pos..to_pos",
    module_finding_spans: "span from_pos..to_pos",
    finding_events: "delete pos > F; GC below the floor",
    finding_event_subjects: "delete pos > F; GC below the floor",
    symbol_changes: "delete pos > F; GC below the floor",
    renames: "delete pos > F",
    side_commits: "delete merge_pos > F",
    blobs: "never forked; GC drops unreferenced",
    paths: "none",
    scans: "never forked; GC drops unreferenced",
    detector_out: "never forked; GC drops unreferenced",
    entity_spans: "span from_pos..to_pos",
    mount_spans: "span from_pos..to_pos",
    line_age: "delete pos_b > F",
    lease: "none",
    meta: "pos keys clamped to F",
    history_requests: "none",
    replay_runs: "delete rows whose sha left the chain",
  };
  assert.deepEqual(Object.fromEntries(Object.entries(FORK).map(([t, r]) => [t, said(r)])), want, "the DDL table's fork-point / GC column");
  assert.deepEqual(Object.keys(FORK).sort(), tables(h.db), "a rule for every table, and none for a table that isn't there");
  for (const t of tables(h.db)) {
    const cols = (h.db.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name).filter((c) => POS_OR_SHA.test(c));
    const r = FORK[t]!;
    const named = r.kind === "point" || r.kind === "chain" ? [r.col] : r.kind === "interval" ? [r.from, r.to] : [];
    if (cols.length) assert.ok(named.length, `${t} has ${cols.join(", ")} and no fork-point rule`);
    for (const c of named) assert.ok(cols.includes(c), `${t}'s rule names ${c}, not one of its pos or sha columns`);
  }
  h.db.close();
});

/** Inserts a row into `t` with every column filled (`n` keeps keys apart) and `set` on top. */
function put(db: DatabaseSync, t: string, n: number, set: Record<string, string | number | null> = {}) {
  const info = db.prepare(`pragma table_info(${t})`).all() as { name: string; type: string }[];
  const vals = info.map((c) => (c.name in set ? set[c.name]! : c.type === "INTEGER" ? n : `${c.name}-${n}`));
  db.prepare(`insert into ${t} (${info.map((c) => c.name).join(", ")}) values (${info.map(() => "?").join(", ")})`).run(...vals);
}
const column = (db: DatabaseSync, t: string, c: string) => (db.prepare(`select ${c} as v from ${t} order by rowid`).all() as { v: unknown }[]).map((r) => r.v);

// @req QUAL-14
test("a rewrite at F and GC below a floor do what each table's rule says", () => {
  const F = 10;
  const floor = 10;
  const fork = openHistory("/work/fork", { path: join(folder(), "h.history.db"), filler: true }).db;
  const gc = openHistory("/work/gc", { path: join(folder(), "h.history.db"), filler: true }).db;
  const spans: [number, number | null][] = [[1, 9], [1, 10], [1, 12], [1, null], [11, null]];
  for (const [t, r] of Object.entries(FORK)) {
    if (r.kind === "point") for (const [i, at] of [9, 10, 11].entries()) for (const db of [fork, gc]) put(db, t, i, { [r.col]: at });
    if (r.kind === "interval") for (const [i, [from, to]] of spans.entries()) for (const db of [fork, gc]) put(db, t, i, { [r.from]: from, [r.to]: to });
  }
  for (const db of [fork, gc]) {
    for (const [i, sha] of ["c9", "c10", "c11", "older"].entries()) put(db, "replay_runs", i, { sha });
    db.exec("update commits_pos set sha = 'c' || pos");
    for (const id of [1, 2, 3]) put(db, "blobs", id);
    for (const id of [1, 2, 3]) put(db, "scans", id, { blob_id: id });
    for (const id of [1, 2, 3]) put(db, "detector_out", id, { blob_id: id });
    db.exec("update file_spans set blob_id = 1; update symbol_spans set blob_id = 2");
    put(db, "paths", 1);
    db.prepare("insert into meta (key, value) values ('folded_pos', '12'), ('floor_pos', '4'), ('horizon_effective', '20000')").run();
  }
  forkTo(fork, F);
  collectBelow(gc, floor);
  for (const [t, r] of Object.entries(FORK)) {
    if (r.kind === "point") {
      assert.deepEqual(column(fork, t, r.col), [9, 10], `${t}: a rewrite at ${F} deletes rows after it`);
      assert.deepEqual(column(gc, t, r.col), r.gc ? [10, 11] : [9, 10, 11], `${t}: GC ${r.gc ? "deletes rows below the floor" : "keeps every row"}`);
    }
    if (r.kind === "interval") {
      assert.deepEqual(column(fork, t, `${r.from} || '-' || coalesce(${r.to}, 'open')`), ["1-9", "1-10", "1-open", "1-open"], `${t}: later spans deleted, spans across F reopened`);
      assert.deepEqual(column(gc, t, `${r.from} || '-' || coalesce(${r.to}, 'open')`), ["1-12", "1-open", "11-open"], `${t}: GC deletes spans that end at or below the floor`);
    }
  }
  assert.deepEqual(column(fork, "replay_runs", "sha"), ["c9", "c10", "older"], "a run on a commit that left the chain goes; one older than the stored commits stays");
  assert.deepEqual(column(gc, "replay_runs", "sha"), ["c9", "c10", "c11", "older"], "GC keeps replay runs");
  for (const t of ["blobs", "scans", "detector_out"]) {
    assert.equal(count(fork, t), 3, `${t} is never forked`);
    assert.deepEqual(column(gc, t, t === "blobs" ? "id" : "blob_id"), [1, 2], `${t}: GC drops what no span reads`);
  }
  assert.equal(count(gc, "paths"), 1);
  const meta = (db: DatabaseSync) => Object.fromEntries((db.prepare("select key, value from meta where key <> 'requests_version' order by key").all() as { key: string; value: string }[]).map((m) => [m.key, m.value]));
  assert.deepEqual(meta(fork), { floor_pos: "4", folded_pos: "10", horizon_effective: "20000" }, "a key holding a pos past F is clamped to F");
  assert.deepEqual(meta(gc), { floor_pos: "4", folded_pos: "12", horizon_effective: "20000" });
  fork.close();
  gc.close();
});

/** Makes the database at `path` fail quick_check: a table `junk` whose root page is overwritten, the rest left readable. */
function smash(path: string): void {
  const db = new DatabaseSync(path);
  db.exec("create table junk (x text)");
  const add = db.prepare("insert into junk values (?)");
  for (let i = 0; i < 200; i++) add.run("x".repeat(500));
  const { rootpage } = one<{ rootpage: number }>(db, "select rootpage from sqlite_master where name = 'junk'");
  const { page_size } = one<{ page_size: number }>(db, "pragma page_size");
  db.close();
  const bytes = readFileSync(path);
  bytes.fill(0xff, (rootpage - 1) * page_size, rootpage * page_size);
  writeFileSync(path, bytes);
}

// @req QUAL-14
test("the filler's open sets a broken history.db aside as *.broken with its -wal and -shm, keeps its replay runs when they can be read, and starts again", () => {
  const dir = folder();
  const path = join(dir, "h.history.db");
  const reopen = () => {
    const h = openHistory("/work/broken", { path, filler: true });
    assert.equal(h.state, "ready");
    assert.equal(one<{ quick_check: string }>(h.db, "pragma quick_check(1)").quick_check, "ok");
    return h.db;
  };
  // An empty file.
  writeFileSync(path, "");
  let db = reopen();
  assert.equal(statSync(`${path}.broken`).size, 0, "kept as *.broken");
  db.close();
  // A text file with a -wal and -shm beside it, and an older *.broken-wal that must not pair with it.
  writeFileSync(path, "not a database, just some text that is long enough to have a header's worth of bytes in it.");
  writeFileSync(`${path}-wal`, "wal");
  writeFileSync(`${path}-shm`, "shm");
  writeFileSync(`${path}.broken-wal`, "an older broken wal");
  db = reopen();
  assert.match(readFileSync(`${path}.broken`, "utf8"), /^not a database/);
  assert.equal(readFileSync(`${path}.broken-wal`, "utf8"), "wal");
  assert.ok(existsSync(`${path}.broken-shm`), "the -shm too (SQLite may rewrite it: it is only an index of the -wal)");
  assert.equal(count(db, "replay_runs"), 0);
  db.close();
  // A database that fails quick_check, whose replay runs can still be read.
  rmSync(path);
  for (const s of ["-wal", "-shm"]) rmSync(path + s, { force: true });
  const old = openHistory("/work/broken", { path, filler: true }).db;
  for (const sha of ["a", "b", "c"]) old.prepare("insert into replay_runs (sha, command_hash, lockfile_hash, verdict, seq) values (?, 'c', 'l', 'red-green', 2)").run(sha);
  old.close();
  smash(path);
  db = reopen();
  assert.deepEqual(column(db, "replay_runs", "sha || ':' || verdict || ':' || seq"), ["a:red-green:2", "b:red-green:2", "c:red-green:2"], "replay runs carried over");
  assert.equal(tables(db).includes("junk"), false);
  db.close();
  // A file SQLite can't open.
  rmSync(path);
  for (const s of ["-wal", "-shm"]) rmSync(path + s, { force: true });
  openHistory("/work/broken", { path, filler: true }).db.close();
  chmodSync(path, 0o000);
  reopen().close();
  assert.equal(statSync(`${path}.broken`).mode & 0o777, 0, "the unreadable file, set aside");
  // A folder where the file should be.
  rmSync(path);
  for (const s of ["-wal", "-shm"]) rmSync(path + s, { force: true });
  mkdirSync(path);
  reopen().close();
  assert.ok(statSync(`${path}.broken`).isDirectory(), "replacing the older *.broken");
});

// @req QUAL-14
test("the server, MCP and ingest skip a broken history.db, leaving it for the filler; the filler fails loudly on any other error", () => {
  const dir = folder();
  const path = join(dir, "h.history.db");
  writeFileSync(path, "");
  assert.equal(openHistory("/work/skip", { path }), null, "an empty file");
  writeFileSync(path, "not a database, just some text that is long enough to have a header's worth of bytes in it.");
  assert.equal(openHistory("/work/skip", { path }), null, "a text file");
  assert.match(readFileSync(path, "utf8"), /^not a database/, "left where it is");
  assert.equal(existsSync(`${path}.broken`), false);
  rmSync(path);
  mkdirSync(path);
  assert.equal(openHistory("/work/skip", { path }), null, "a folder");
  const under = join(dir, "a-file", "h.history.db");
  writeFileSync(join(dir, "a-file"), "");
  assert.equal(openHistory("/work/skip", { path: under }), null, "a folder that can't be made");
  assert.throws(() => openHistory("/work/skip", { path: under, filler: true }), /ENOTDIR|EEXIST/);
  // A sound file another connection holds exclusively is not broken: the filler's open throws and keeps it,
  // and the server's gets null (after its busy timeout) and leaves it too.
  const sound = join(dir, "sound.history.db");
  openHistory("/work/skip", { path: sound, filler: true }).db.close();
  const holder = new DatabaseSync(sound);
  holder.exec("pragma locking_mode = exclusive; begin exclusive;");
  assert.throws(() => openHistory("/work/skip", { path: sound, filler: true }), /locked/);
  assert.equal(openHistory("/work/skip", { path: sound }), null, "locked: skipped");
  assert.equal(existsSync(`${sound}.broken`), false);
  holder.exec("commit");
  holder.close();
  const after = openHistory("/work/skip", { path: sound })!;
  assert.equal(after.state, "ready", "still sound once the holder lets go");
  after.db.close();
  // Anything else is a bug, not a file to skip.
  assert.throws(() => openHistory("/work/skip", { path: 42 as unknown as string }), { code: "ERR_INVALID_ARG_TYPE" });
});

// @req QUAL-14
test("replay runs a broken file holds that can't all be carried over leave none half-copied and no transaction open", () => {
  const path = join(folder(), "h.history.db");
  // An older shape with no key, holding the same run twice: the second insert fails.
  const old = new DatabaseSync(path);
  old.exec("create table replay_runs (sha, command_hash, lockfile_hash, verdict, red, green, tests, started_at, ended_at, state, seq)");
  for (let i = 0; i < 2; i++) old.exec("insert into replay_runs (sha, command_hash, lockfile_hash, seq) values ('a', 'c', 'l', 1)");
  old.close();
  smash(path);
  const h = openHistory("/work/adopt-fails", { path, filler: true });
  assert.equal(existsSync(`${path}.broken`), true);
  assert.equal(h.db.isTransaction, false, "the copy rolled back");
  assert.equal(count(h.db, "replay_runs"), 0, "none half-copied: a run is replayed again when asked for");
  h.db.close();
});

// @req QUAL-14
test("an open that fails part-way rolls back: the root's in-memory connection opens again, and the filler's file connection is closed", () => {
  const mem = openHistory("/work/settle-fails", { path: null })!.db;
  mem.exec("drop table meta; create table meta (k text)");
  assert.throws(() => openHistory("/work/settle-fails", { path: null }), /no such column/);
  assert.equal(mem.isTransaction, false);
  mem.exec("drop table meta");
  assert.equal(openHistory("/work/settle-fails", { path: null })!.state, "rebuilding", "opens again");
  const path = join(folder(), "h.history.db");
  openHistory("/work/settle-fails", { path, filler: true }).db.close();
  const raw = new DatabaseSync(path);
  raw.exec("drop table meta; create table meta (k text)");
  raw.close();
  assert.throws(() => openHistory("/work/settle-fails", { path, filler: true }), /no such column/);
  assert.equal(existsSync(`${path}-wal`), false, "no connection left open: the last one to close removes the -wal");
});

// @req QUAL-14
test("a rewrite or GC that fails part-way undoes what it had deleted and leaves its savepoint closed, inside a transaction or not", () => {
  for (const [name, run] of [["fork", (db: DatabaseSync) => forkTo(db, 0)], ["gc", (db: DatabaseSync) => collectBelow(db, 100)]] as const) {
    const db = openHistory(`/work/${name}-fails`, { path: join(folder(), "h.history.db"), filler: true }).db;
    put(db, "commits_pos", 1, { pos: 5 });
    // finding_spans comes after commits_pos in FORK, so its delete fails once commits_pos's has run.
    db.exec("drop table finding_spans");
    assert.throws(() => run(db), /no such table: finding_spans/);
    assert.equal(db.isTransaction, false, `${name}: no savepoint left open`);
    assert.equal(count(db, "commits_pos"), 1, `${name}: the earlier delete undone`);
    db.exec("begin");
    put(db, "paths", 1);
    assert.throws(() => run(db), /no such table: finding_spans/);
    assert.equal(db.isTransaction, true, `${name}: the caller's transaction goes on`);
    db.exec("commit");
    assert.equal(count(db, "commits_pos"), 1);
    assert.equal(count(db, "paths"), 1, `${name}: the caller's own write kept`);
    db.close();
  }
});

// @req QUAL-14
test("a damaged history.db a newer Wit wrote is never set aside: the filler's open reads it as newer and leaves it in place", () => {
  for (const newer of ["history", "requests"] as const) {
    const path = join(folder(), "h.history.db");
    const h = openHistory("/work/damaged-newer", { path, filler: true });
    put(h.db, "commits_pos", 1);
    if (newer === "history") h.db.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
    else h.db.prepare("update meta set value = ? where key = 'requests_version'").run(String(REQUESTS_VERSION + 1));
    h.db.close();
    smash(path);
    const again = openHistory("/work/damaged-newer", { path, filler: true });
    assert.equal(again.state, "newer", `${newer} newer`);
    assert.equal(existsSync(`${path}.broken`), false, `${newer} newer: recovery is the newer Wit's`);
    assert.equal(count(again.db, "commits_pos"), 1, `${newer} newer: nothing deleted`);
    again.db.close();
  }
});

// @req QUAL-14
test("the filler's open under :memory: is ready, with every derived table, on the root's one connection", () => {
  const h = openHistory("/work/memory-filler", { path: null, filler: true });
  assert.equal(h.state, "ready");
  for (const t of HISTORY_TABLES) assert.ok(tables(h.db).includes(t), t);
  assert.equal(openHistory("/work/memory-filler", { path: null })!.db, h.db, "the server's open shares it");
});
