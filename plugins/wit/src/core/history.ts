/**
 * history.db (QUAL-14): History's own SQLite file beside the project's store. It has its own opener,
 * its own version and its own lists of tables, so a main-store version bump never touches it, and a
 * History rebuild never touches the main store.
 */
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { FILES, setAside, UNREADABLE } from "./damaged.ts";
import { dataDir, env, guarded, slug } from "./paths.ts";
import { getMeta, ownFiles, privateFolder, setMeta } from "./store.ts";

/** Raise when a derived table changes: the filler rebuilds them, keeping the blob scans. */
export const HISTORY_VERSION = 4;
/** Raise when history_requests changes: every opener drops and remakes it (it holds only transient rows). */
export const REQUESTS_VERSION = 1;
const REQUESTS_KEY = "requests_version";

/**
 * The tables every opener makes: meta, the requests the server, MCP and ingest write (outside
 * HISTORY_VERSION, ids never reused) and the replay runner's runs (2.14).
 */
const META = "create table if not exists meta (key text primary key, value text);";
const REQUESTS = `create table if not exists history_requests (
  id integer primary key autoincrement, kind text not null check (kind in ('priority', 'head moved', 'intent')),
  payload text, at integer not null
);`;
const REPLAY = `create table if not exists replay_runs (
  sha text not null, command_hash text not null, lockfile_hash text not null, verdict text, red integer,
  green integer, tests integer, started_at integer, ended_at integer, state text, seq integer not null default 0,
  primary key (sha, command_hash, lockfile_hash)
);`;

/**
 * A lease table (DATA-15) for the leases `names`: history.db's (the filler's and the replay runner's)
 * and background.lock's share it, so they share the lease's compare-and-swap code.
 */
export function leaseTable(names: string[]): string {
  return `create table if not exists lease (
  name text primary key check (name in (${names.map((n) => `'${n}'`).join(", ")})), pid integer not null, started integer not null,
  host_id text not null, token text not null, counter integer not null
);`;
}

/**
 * Every table the filler writes (the plan's §3 DDL table). Spans are half-open, [from_pos, to_pos),
 * open while to_pos is null; lineage ids and fids are opaque and never encode a birth pos.
 */
export const HISTORY_SCHEMA = `
create table if not exists commits_pos (
  pos integer primary key, sha text not null unique, at integer not null, parent_sha text,
  products text not null default '', via_merge integer not null default 0, subject text,
  added integer, deleted integer, files integer not null default 0
);
create index if not exists commits_pos_at on commits_pos (at);
create table if not exists lineages (id integer primary key, born_pos integer not null, died_pos integer);
create index if not exists lineages_born on lineages (born_pos);
create table if not exists symbol_lineages (
  id integer primary key, file_lineage integer not null, kind text not null, born_pos integer not null, died_pos integer
);
create index if not exists symbol_lineages_file on symbol_lineages (file_lineage);
create index if not exists symbol_lineages_died on symbol_lineages (died_pos);
create table if not exists symbol_spans (
  symbol_lineage integer not null, file_lineage integer not null, owner text, name text not null, kind text not null,
  blob_id integer not null, fn_idx integer not null, from_pos integer not null, to_pos integer,
  primary key (symbol_lineage, from_pos)
);
create index if not exists symbol_spans_file on symbol_spans (file_lineage, from_pos);
create index if not exists symbol_spans_to on symbol_spans (to_pos);
create table if not exists file_spans (
  lineage integer not null, path_id integer not null, blob_id integer not null, from_pos integer not null, to_pos integer,
  primary key (lineage, from_pos)
);
create index if not exists file_spans_path on file_spans (path_id);
create index if not exists file_spans_to on file_spans (to_pos);
create table if not exists edge_spans (
  src integer not null, dst integer not null, from_pos integer not null, to_pos integer, primary key (src, dst, from_pos)
);
create index if not exists edge_spans_dst on edge_spans (dst, from_pos);
create table if not exists finding_spans (
  fid text not null, family text not null, rule text not null, severity integer not null, attrs_json text,
  from_pos integer not null, to_pos integer, primary key (fid, from_pos)
);
create index if not exists finding_spans_to on finding_spans (to_pos);
create table if not exists module_finding_spans (
  root text not null, depth integer not null, config_hash text not null, fid text not null, family text not null,
  rule text not null, severity integer not null, attrs_json text, from_pos integer not null, to_pos integer,
  primary key (root, depth, config_hash, fid, from_pos)
);
create table if not exists finding_events (
  id text primary key, rule text not null, family text not null, pos integer not null, sha text not null,
  source text not null, confidence text not null
);
create index if not exists finding_events_pos on finding_events (pos);
create table if not exists finding_event_subjects (
  event_id text not null, lineage integer not null, pos integer not null, primary key (event_id, lineage)
);
create index if not exists finding_event_subjects_lineage on finding_event_subjects (lineage, pos);
create table if not exists symbol_changes (
  pos integer not null, symbol_lineage integer not null, added integer not null, deleted integer not null, ranges text,
  primary key (pos, symbol_lineage)
);
create table if not exists renames (
  pos integer not null, from_lineage integer not null, to_lineage integer not null, score integer, primary key (pos, to_lineage)
);
create table if not exists side_commits (sha text primary key, merge_pos integer not null, products text not null default '');
create index if not exists side_commits_merge on side_commits (merge_pos);
create table if not exists blobs (id integer primary key, oid text not null unique, size integer, available text not null);
create table if not exists paths (id integer primary key, path text not null unique);
create table if not exists scans (
  blob_id integer not null, history_scan_version integer not null, payload text not null,
  primary key (blob_id, history_scan_version)
);
create table if not exists detector_out (
  blob_id integer not null, detector_id text not null, detector_version integer not null, path_class text not null,
  payload text not null, primary key (blob_id, detector_id, detector_version, path_class)
);
create table if not exists entity_spans (
  kind text not null, eid text not null, owner_lineage integer, attrs_json text, from_pos integer not null, to_pos integer,
  primary key (eid, from_pos)
);
create index if not exists entity_spans_owner on entity_spans (owner_lineage);
create index if not exists entity_spans_kind on entity_spans (kind, to_pos);
create table if not exists mount_spans (
  src_lineage integer not null, dst_lineage integer not null, prefix text not null, from_pos integer not null, to_pos integer,
  primary key (src_lineage, dst_lineage, prefix, from_pos)
);
create table if not exists line_age (lineage integer not null, pos_b integer not null, runs text not null, primary key (lineage, pos_b));
${leaseTable(["fill", "replay"])}
`;

/** The derived tables: a HISTORY_VERSION bump drops them and the filler folds them again. */
export const HISTORY_TABLES = [
  "commits_pos", "lineages", "symbol_lineages", "symbol_spans", "file_spans", "edge_spans", "finding_spans",
  "module_finding_spans", "finding_events", "finding_event_subjects", "symbol_changes", "renames", "side_commits",
  "entity_spans", "mount_spans", "line_age",
];
/**
 * The tables a bump keeps: the content-addressed blob scans (costly to read again), the lease, the
 * replay runs (2.14) and meta, whose keys other than META_KEPT a bump clears. history_requests is in
 * neither list: it sits outside HISTORY_VERSION, under requests_version.
 */
export const HISTORY_KEPT = ["blobs", "paths", "scans", "detector_out", "replay_runs", "lease", "meta"];
const META_KEPT = [REQUESTS_KEY];

/**
 * How a rewrite and horizon GC treat a table (the DDL table's last column), as data that the
 * fork-point procedure (§1) and GC both read, so a table with a pos or sha column can't be missed:
 * - point: a row at a pos; a rewrite whose newest kept commit is at F deletes `col > F`, and GC
 *   (when `gc`) deletes `col < floor`;
 * - interval: a half-open [from, to) life (spans, lineages); a rewrite deletes `from > F` and reopens
 *   `to > F`, and GC deletes those that end at or below the floor;
 * - chain: rows on a commit that left the chain (one the rewrite drops from commits_pos);
 * - content: content-addressed, never forked, kept across bumps; GC deletes `where`;
 * - meta: keys ending in `_pos` hold a pos, clamped to F;
 * - none: no pos and no commit.
 */
export type ForkRule =
  | { kind: "point"; col: string; gc: boolean }
  | { kind: "interval"; from: string; to: string }
  | { kind: "chain"; col: string }
  | { kind: "content"; where: string }
  | { kind: "meta" }
  | { kind: "none" };
const span: ForkRule = { kind: "interval", from: "from_pos", to: "to_pos" };
const life: ForkRule = { kind: "interval", from: "born_pos", to: "died_pos" };
const at = (col: string, gc: boolean): ForkRule => ({ kind: "point", col, gc });
const unread = (where: string): ForkRule => ({ kind: "content", where });

/** Every table's rule, in an order GC can follow: spans go before the blobs they read, blobs before their scans. */
export const FORK: Record<string, ForkRule> = {
  commits_pos: at("pos", true),
  lineages: life,
  symbol_lineages: life,
  symbol_spans: span,
  file_spans: span,
  edge_spans: span,
  finding_spans: span,
  module_finding_spans: span,
  finding_events: at("pos", true),
  finding_event_subjects: at("pos", true),
  symbol_changes: at("pos", true),
  renames: at("pos", false),
  side_commits: at("merge_pos", false),
  entity_spans: span,
  mount_spans: span,
  line_age: at("pos_b", false),
  blobs: unread("id not in (select blob_id from file_spans union select blob_id from symbol_spans)"),
  scans: unread("blob_id not in (select id from blobs)"),
  detector_out: unread("blob_id not in (select id from blobs)"),
  paths: { kind: "none" },
  lease: { kind: "none" },
  meta: { kind: "meta" },
  history_requests: { kind: "none" },
  replay_runs: { kind: "chain", col: "sha" },
};

/** One step per rule kind: a Record, so a new kind doesn't compile until every procedure says what it does with it. */
type Steps = { [K in ForkRule["kind"]]: (t: string, r: Extract<ForkRule, { kind: K }>) => void };
const skip = () => {};

/** Runs each table's step for its rule, in FORK's order. */
function follow(steps: Steps): void {
  for (const [t, r] of Object.entries(FORK)) (steps[r.kind] as (t: string, r: ForkRule) => void)(t, r);
}

/**
 * Fork-point steps 1 and 2 (§1) for a rewrite whose newest stored commit still on the chain is at F:
 * every table's rows after F are deleted and its spans across F reopened, by its rule, in one savepoint.
 */
export function forkTo(db: DatabaseSync, F: number): void {
  savepoint(db, "fork", () => {
    // First, while commits_pos still names the commits that leave the chain.
    follow({
      chain: (t, r) => db.prepare(`delete from ${t} where ${r.col} in (select sha from commits_pos where pos > ?)`).run(F),
      point: skip, interval: skip, content: skip, meta: skip, none: skip,
    });
    follow({
      chain: skip,
      point: (t, r) => db.prepare(`delete from ${t} where ${r.col} > ?`).run(F),
      interval: (t, r) => {
        db.prepare(`delete from ${t} where ${r.from} > ?`).run(F);
        db.prepare(`update ${t} set ${r.to} = null where ${r.to} > ?`).run(F);
      },
      // Content is never forked.
      content: skip,
      meta: (t) => db.prepare(`update ${t} set value = ? where key like '%!_pos' escape '!' and cast(value as integer) > ?`).run(String(F), F),
      none: skip,
    });
  });
}

/** Horizon GC below `floor`, by each table's rule, in one savepoint; the caller runs incremental_vacuum after. */
export function collectBelow(db: DatabaseSync, floor: number): void {
  savepoint(db, "gc", () =>
    follow({
      point: (t, r) => {
        if (r.gc) db.prepare(`delete from ${t} where ${r.col} < ?`).run(floor);
      },
      interval: (t, r) => db.prepare(`delete from ${t} where ${r.to} <= ?`).run(floor),
      content: (t, r) => db.exec(`delete from ${t} where ${r.where}`),
      // A run stays until a rewrite drops its commit; meta's pos keys say where the window is.
      chain: skip, meta: skip, none: skip,
    }),
  );
}

/** Runs `work` in a savepoint: kept when it returns, undone and closed when it throws (a caller's transaction goes on). */
function savepoint(db: DatabaseSync, name: string, work: () => void): void {
  db.exec(`savepoint ${name}`);
  try {
    work();
  } catch (e) {
    db.exec(`rollback to ${name}; release ${name}`);
    throw e;
  }
  db.exec(`release ${name}`);
}

/**
 * "ready" when a filler has built this HISTORY_VERSION; "rebuilding" until one has; "newer" when a
 * newer Wit wrote it (its version or requests_version is above this one's): then nothing is
 * rebuilt, made or deleted, and History needs a newer Wit.
 */
export type HistoryState = "ready" | "rebuilding" | "newer";
export interface History {
  db: DatabaseSync;
  state: HistoryState;
}

/** Under ":memory:", one connection per process and root, as project() keeps one store. */
const memory = new Map<string, DatabaseSync>();

/** SQLite's result codes for a history.db that is damaged: one it can't open (CANTOPEN), corrupt (CORRUPT) or not a database (NOTADB). */
export const DAMAGED: readonly number[] = [14, ...UNREADABLE];

/**
 * Where a project's history.db lives: `<dataDir>/<slug>.history.db` beside its store, or
 * `<WIT_DB>.<slug>.history.db` under a file WIT_DB (one file per root), or nowhere (null) under
 * ":memory:", where one in-memory connection per process and root is kept instead. In a test, never a
 * file inside the account's real ~/.claude (PRIV-7).
 */
export function historyPath(root: string, db = env("DB")): string | null {
  if (db === ":memory:") return null;
  return db ? guarded(`${db}.${slug(root)}.history.db`) : join(dataDir(), `${slug(root)}.history.db`);
}

/**
 * The one opener of history.db, for every process that opens it. Before any table is made it sets
 * incremental auto-vacuum, then WAL and a busy timeout; it alone makes history_requests (dropped and
 * made again when its requests_version is older) and replay_runs. The server, MCP and ingest stop
 * there and never migrate; the filler (`filler`) alone applies a HISTORY_VERSION rebuild and makes
 * the derived tables.
 *
 * A broken file (empty, not a database, corrupt, or one SQLite can't open) is the filler's to mend,
 * unless a newer Wit wrote it: its open sets the file aside as `*.broken`, with its -wal and -shm,
 * carries over the replay runs it can still read, and starts again. The server, MCP and ingest get
 * null and skip their write, as they do when another connection holds the file or the file system
 * refuses it; the filler's open throws on any error but a broken file, and theirs on any other error
 * (a bug).
 */
export function openHistory(root: string, opts: { path?: string | null; filler: true }): History;
export function openHistory(root: string, opts?: { path?: string | null; filler?: boolean }): History | null;
export function openHistory(root: string, { path = historyPath(root), filler = false }: { path?: string | null; filler?: boolean } = {}): History | null {
  if (path === null) {
    let db = memory.get(root);
    if (!db) memory.set(root, (db = new DatabaseSync(":memory:")));
    return { db, state: prepare(db, filler) };
  }
  if (filler) {
    const aside = broken(path) ? replaceAside(path) : null;
    const db = create(path);
    let state: HistoryState;
    try {
      state = prepare(db, true);
    } catch (e) {
      db.close();
      throw e;
    }
    ownFiles(path);
    if (aside) adopt(db, aside);
    return { db, state };
  }
  if (existsSync(path) && statSync(path).size === 0) return null;
  let db: DatabaseSync | undefined;
  try {
    db = create(path);
    const state = prepare(db, false);
    ownFiles(path);
    return { db, state };
  } catch (e) {
    db?.close();
    if (skippable(e)) return null;
    throw e;
  }
}

/** SQLite's result codes for a database another connection holds: BUSY and LOCKED. */
const HELD = [5, 6];

/** Whether a client's open failed on the file rather than on a bug: damaged, held by another connection, or a file-system error (ENOTDIR, EACCES). */
function skippable(e: unknown): boolean {
  const { errcode, syscall } = e as { errcode?: number; syscall?: string };
  return [...DAMAGED, ...HELD].includes(Number(errcode) & 0xff) || syscall !== undefined;
}

/**
 * A connection to a history.db file, its folder made only you can list. Once it is prepared, ownFiles
 * makes the file only yours to read: it holds paths and commit subjects.
 */
function create(path: string): DatabaseSync {
  privateFolder(path);
  return new DatabaseSync(path);
}

/** The pragmas (incremental auto-vacuum first, before any table), then what this opener makes, in one transaction, rolled back if it throws. */
function prepare(db: DatabaseSync, filler: boolean): HistoryState {
  db.exec("pragma busy_timeout = 5000");
  // Set again on a file that has it, the pragma rewrites the header: a write every other connection sees.
  if ((db.prepare("pragma auto_vacuum").get() as { auto_vacuum: number }).auto_vacuum !== 2) db.exec("pragma auto_vacuum = incremental");
  db.exec("pragma journal_mode = wal; pragma synchronous = normal;");
  // A client's open of a file with nothing to make reads and writes nothing (a write would move every other connection's data_version, and with it what they keep).
  const ready = filler ? null : settledState(db);
  if (ready) return ready;
  db.exec("begin immediate");
  try {
    const state = settle(db, filler);
    db.exec("commit");
    return state;
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

/**
 * Whether what is at `path` is broken: not a file, empty, one SQLite can't open, or one that fails
 * quick_check. A file a newer Wit wrote (a higher user_version or requests_version) is never broken
 * here: version changes only go up, so mending it is that Wit's. Other errors are thrown.
 */
function broken(path: string): boolean {
  if (!existsSync(path)) return false;
  const at = statSync(path);
  if (!at.isFile() || at.size === 0) return true;
  let check = "";
  try {
    // Read-only, so closing it never deletes the -wal the file may be kept with.
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const { user_version } = db.prepare("pragma user_version").get() as { user_version: number };
      if (user_version > HISTORY_VERSION || requestsIn(db) > REQUESTS_VERSION) return false;
      check = (db.prepare("pragma quick_check(1)").get() as { quick_check: string }).quick_check;
    } finally {
      db.close();
    }
  } catch (e) {
    if (!DAMAGED.includes(Number((e as { errcode?: number }).errcode) & 0xff)) throw e;
  }
  return check !== "ok";
}

/**
 * The requests_version a file's meta holds, 0 when it holds none. It is read without assuming meta's
 * shape, so a misshapen meta fails in the opener's own transaction, not here.
 */
function requestsIn(db: DatabaseSync): number {
  const made = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'meta'").get();
  const rows = made ? (db.prepare("select * from meta").all() as { key?: unknown; value?: unknown }[]) : [];
  return Number(rows.find((r) => r.key === REQUESTS_KEY)?.value ?? 0);
}

/** Moves a broken file and its -wal and -shm to `*.broken` (replacing an older set) and says where. */
function replaceAside(path: string): string {
  const aside = `${path}.broken`;
  for (const end of FILES) rmSync(aside + end, { recursive: true, force: true });
  return setAside(path, aside);
}

const REPLAY_COLS = "sha, command_hash, lockfile_hash, verdict, red, green, tests, started_at, ended_at, state, seq";

/** Carries the replay runs a broken file still holds into the new one, when they can be read. */
function adopt(db: DatabaseSync, aside: string): void {
  let old: DatabaseSync | undefined;
  try {
    old = new DatabaseSync(aside, { readOnly: true });
    const rows = old.prepare(`select ${REPLAY_COLS} from replay_runs`).all();
    const put = db.prepare(`insert into replay_runs (${REPLAY_COLS}) values (${REPLAY_COLS.replace(/\w+/g, "?")})`);
    db.exec("begin");
    for (const r of rows) put.run(...(Object.values(r) as SQLInputValue[]));
    db.exec("commit");
  } catch {
    // Unreadable, or not all of it fits: none is kept, and a run is replayed again when asked for.
    if (db.isTransaction) db.exec("rollback");
  } finally {
    old?.close();
  }
}

/** Makes what this opener may make, inside its transaction, and says what state the file is in. */
/** A client's state of a file whose meta, request and replay tables are this Wit's already, read without a transaction that writes; null when something is to be made. */
function settledState(db: DatabaseSync): HistoryState | null {
  const { user_version } = db.prepare("pragma user_version").get() as { user_version: number };
  if (user_version > HISTORY_VERSION) return "newer";
  const made = (db.prepare("select count(*) as n from sqlite_master where type = 'table' and name in ('meta', 'history_requests', 'replay_runs')").get() as { n: number }).n === 3;
  if (!made || getMeta(db, REQUESTS_KEY) !== String(REQUESTS_VERSION)) return null;
  return user_version < HISTORY_VERSION ? "rebuilding" : "ready";
}

function settle(db: DatabaseSync, filler: boolean): HistoryState {
  const { user_version } = db.prepare("pragma user_version").get() as { user_version: number };
  // Version changes only go up: an older Wit never rebuilds, makes or deletes anything in a newer file.
  if (user_version > HISTORY_VERSION) return "newer";
  db.exec(META);
  const requests = Number(getMeta(db, REQUESTS_KEY) ?? 0);
  if (requests > REQUESTS_VERSION) return "newer";
  if (requests < REQUESTS_VERSION) {
    db.exec("drop table if exists history_requests");
    setMeta(db, REQUESTS_KEY, String(REQUESTS_VERSION));
  }
  db.exec(REQUESTS + REPLAY);
  if (!filler) return user_version < HISTORY_VERSION ? "rebuilding" : "ready";
  if (user_version < HISTORY_VERSION) {
    for (const t of HISTORY_TABLES) db.exec(`drop table if exists ${t}`);
    db.prepare(`delete from meta where key not in (${META_KEPT.map(() => "?").join(", ")})`).run(...META_KEPT);
    db.exec(`pragma user_version = ${HISTORY_VERSION}`);
  }
  db.exec(HISTORY_SCHEMA);
  return "ready";
}
