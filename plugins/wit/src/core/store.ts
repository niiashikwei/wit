/**
 * Wit's store: SQLite through Node's built-in node:sqlite, one file per project outside the
 * project (paths.ts, dbPath; ":memory:" in tests). It can always be rebuilt from the transcripts:
 * delete it and the next read backfills. It keeps what it has read even after Claude Code deletes
 * old transcripts (cleanupPeriodDays), so history outlives them.
 */
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { FILES, setAside, unreadable } from "./damaged.ts";

/**
 * The KEPT days (BUD-15): Wit's reads summed by closed day (UTC), and when the project began, whether
 * that is only its oldest transcript kept and up to which day the days are closed.
 */
export const KEPT_SCHEMA = `
create table if not exists project_days (
  project text not null, day integer not null, part text not null, est integer not null,
  tokens integer not null, usd real, count integer not null, unpriced integer not null,
  primary key (project, day, part, est)
);
create table if not exists project_start (project text primary key, first_seen integer not null, partial integer not null default 0, closed_to integer not null);
`;

export const SCHEMA = `
create table if not exists runs (
  id text primary key, kind text not null, name text not null, detail text,
  session text not null, branch text, cwd text, started_at integer not null,
  duration_ms integer, outcome text not null, tool_use_id text, trigger text, output text,
  agent_id text, rule text, source text not null default 'transcript', chars integer,
  product text not null default 'claude-code', prompted text
);
create index if not exists runs_kind_name on runs (kind, name, started_at);
create index if not exists runs_kind_name_source on runs (kind, name, source, started_at);
create index if not exists runs_started on runs (started_at);
create index if not exists runs_tool_use on runs (tool_use_id);
create index if not exists runs_placeholder on runs (id) where kind = 'hook' and name = detail and trigger like 'command hook %';
create index if not exists runs_session on runs (session, started_at);
create table if not exists agents (
  agent_id text primary key, session text, agent_type text, description text,
  first_at integer, last_at integer, tokens_in integer default 0, tokens_out integer default 0,
  tokens_cached integer default 0, active_ms integer default 0,
  model text, verdict text, finished integer default 0, parent_id text, spawn_depth integer
);
create table if not exists usage (
  session text not null, message_id text not null, agent_id text, file text, branch text,
  at integer not null, model text, tokens_in integer not null default 0,
  tokens_out integer not null default 0, tokens_cached integer not null default 0,
  tokens_write integer not null default 0, tokens_write_1h integer not null default 0, work integer not null default 0, orchestration integer not null default 0,
  text integer not null default 0, speed text, effort text, product text not null default 'claude-code',
  primary key (session, message_id)
);
create index if not exists usage_at on usage (at);
create index if not exists usage_product on usage (product, at);
create index if not exists usage_file on usage (file);
create table if not exists prompts (
  session text not null, at integer not null, text text, product text not null default 'claude-code',
  primary key (session, at)
);
create table if not exists prompt_lines (session text not null, at integer not null, lines integer not null, primary key (session, at));
create table if not exists prompt_scores (
  session text not null, at integer not null, intent text not null, score integer, skills_json text,
  strength text, gap text, rewrite text, dup integer not null default 0, judged text, judged_at integer,
  primary key (session, at)
);
create index if not exists prompt_scores_at on prompt_scores (at);
create table if not exists coach_state (key text primary key, value text);
create table if not exists inventory_snapshots (at integer primary key, items text not null);
create table if not exists mutes (
  rule_id text not null, paths text not null, owner text not null default '', name text not null default '',
  sha text, at integer not null, primary key (rule_id, paths, owner, name)
);
create table if not exists events (
  ts integer not null, hook text not null, type text not null, branch text, detail text not null default '',
  primary key (ts, hook, type, detail)
);
create index if not exists events_ts on events (ts);
create table if not exists files (path text primary key, offset integer not null, size integer, ino integer);
create table if not exists marks (
  session text not null, at integer not null, type text not null, primary key (session, at, type)
);
create table if not exists meta (key text primary key, value text);
create table if not exists session_titles (session text primary key, title text not null);
create table if not exists session_costs (session text primary key, cost real not null);
create table if not exists bg (
  tool_use_id text primary key, session text not null, kind text not null, label text, command text, task_id text,
  started_at integer not null, ended_at integer, status text, summary text
);
create index if not exists bg_task on bg (task_id);
create table if not exists notices (
  session text not null, at integer not null, task_id text, status text, summary text, event text,
  primary key (session, at, task_id)
);
create table if not exists asks (
  tool_use_id text primary key, session text not null, at integer not null, kind text not null,
  text text, blocked integer not null default 1, answered_at integer
);
create index if not exists asks_session on asks (session, at);
create table if not exists prs (
  repo text not null, number integer not null, url text, session text, first_at integer not null,
  last_at integer not null, primary key (repo, number)
);
create table if not exists commits (
  sha text primary key, at integer not null, authored_at integer not null, author text,
  subject text, ai integer not null default 0, is_merge integer not null default 0,
  revert_of text, landed integer not null default 0, lead_from integer,
  added integer not null default 0, deleted integer not null default 0, files integer not null default 0,
  products text not null default '', tests integer not null default 0
);
create index if not exists commits_at on commits (at);
create table if not exists commit_files (
  sha text not null, path text not null, added integer not null default 0,
  deleted integer not null default 0, primary key (sha, path)
);
create index if not exists commit_files_path on commit_files (path);
create table if not exists deploys (
  id text primary key, at integer not null, source text not null, sha text,
  status text not null default 'success', lead_ms integer
);
create index if not exists deploys_at on deploys (at);
-- Each deploy's own commits (FLOW-15): rebuilt with the deploys, never kept.
create table if not exists deploy_commits (deploy_id text not null, sha text not null, primary key (deploy_id, sha));
create table if not exists ci_runs (
  id text primary key, workflow text, at integer not null, duration_ms integer,
  conclusion text, sha text, branch text, event text, attempt integer not null default 1
);
create index if not exists ci_runs_at on ci_runs (at);
create table if not exists ci_jobs (
  run_id text not null, attempt integer not null, job_id text not null, name text not null,
  created_at integer not null, started_at integer not null, completed_at integer not null, conclusion text,
  primary key (run_id, attempt, job_id)
);
create table if not exists ci_jobs_read (run_id text not null, attempt integer not null, primary key (run_id, attempt));
create table if not exists incidents (
  id text primary key, opened_at integer not null, resolved_at integer, source text not null
);
create table if not exists tags (name text primary key, sha text not null, peeled_sha text, at integer not null);
create table if not exists report_commits (report text primary key, sha text, mapped_sha text);
create table if not exists task_commits (task text not null, sha text not null, confidence real not null, rule text not null, primary key (task, sha));
create index if not exists task_commits_sha on task_commits (sha);
create table if not exists merge_files (sha text not null, path text not null, primary key (sha, path));
create index if not exists merge_files_path on merge_files (path);
create table if not exists test_reports (
  path text not null, hash text not null, at integer not null, kind text not null,
  framework text, layer text, primary key (path, hash)
);
create table if not exists test_cases (
  report text not null, id text not null, name text not null, suite text, file text,
  duration_ms real, status text not null, at integer not null, sha text, primary key (report, id)
);
create index if not exists test_cases_id on test_cases (id, at);
create table if not exists coverage_files (
  report text not null, file text not null, lines_total integer not null, lines_hit integer not null,
  branches_total integer not null default 0, branches_hit integer not null default 0,
  at integer not null, layer text, primary key (report, file)
);
create table if not exists resource_samples (
  at integer not null, scope text not null, cpu real not null default 0, rss integer not null default 0,
  procs integer not null default 0, primary key (at, scope)
);
create index if not exists resource_samples_at on resource_samples (at);
create table if not exists disk_samples (
  at integer not null, key text not null, bytes integer not null, primary key (at, key)
);
create table if not exists code_files (
  path text primary key, blob text not null, language text, is_test integer not null default 0,
  nloc integer not null default 0, functions integer not null default 0, max_cyclomatic integer,
  mean_cyclomatic real, max_cognitive integer, max_nesting integer, skipped text, scanned_at integer not null,
  asserts integer not null default 0
);
create table if not exists code_functions (
  path text not null, idx integer not null, name text not null, start_line integer not null,
  end_line integer not null, nloc integer not null, params integer not null, cyclomatic integer not null,
  cognitive integer not null, nesting integer not null, halstead real not null default 0, primary key (path, idx)
);
create table if not exists code_imports (
  path text not null, line integer not null, spec text not null, kind text not null,
  target text, external integer not null default 0, primary key (path, line, spec)
);
create index if not exists code_imports_target on code_imports (target);
create table if not exists code_symbols (
  path text not null, line integer not null, name text not null, kind text not null,
  exported integer not null default 0, primary key (path, line, name)
);
create table if not exists code_fingerprints (
  path text not null, hash integer not null, start_line integer not null, end_line integer not null
);
create index if not exists code_fingerprints_hash on code_fingerprints (hash);
create table if not exists code_classes (
  path text not null, name text not null, line integer not null, methods integer not null,
  pairs integer not null, connected integer not null
);
create index if not exists code_classes_path on code_classes (path);
create table if not exists code_function_owners (path text not null, idx integer not null, owner text not null, primary key (path, idx));
create table if not exists code_entities (kind text not null, eid text not null, path text, attrs_json text not null, primary key (kind, eid));
create index if not exists code_entities_path on code_entities (path);
${KEPT_SCHEMA}`;

/**
 * Raise when the tables change: an older store is dropped and read again from the transcripts.
 * coach_state is never dropped: it holds the Coach's reset point, so a rebuild can't bring back
 * prompts you deleted. Nor is inventory_snapshots: what was set up when can't be read again. Nor is
 * mutes (2.13, ARCH-31: each flag you muted, by its rule id, subject paths and symbol, with the sha it
 * was muted at; never a lineage id or fid, which a History rebuild mints again): it came in with no raise.
 * A table that is only added needs no raise (`create table if not exists` makes it in an older store),
 * and a raise would drop history Claude Code may since have deleted: code_files and code_functions
 * (the code scan, keyed by path and git blob; figures and names, never source text) came in that way,
 * and so did code_imports and code_symbols (ARCH-4: import specifiers and declared names, never source text).
 * 14 added code_functions.halstead (ARCH-16), a column an older table would not get, with code_fingerprints
 * (ARCH-15: winnowed token hashes and line numbers, never source text).
 * 15 added code_files.asserts (ARCH-19: the file's assertion calls), with code_classes (ARCH-18: each
 * class's name, line, methods and connected method pairs, never source text).
 * tags (FLOW-2: each tag's name, the object and commit it names and its date) and report_commits (QUAL-5:
 * the commit each report version ran on) came in 2.12 with no raise, and so did code_function_owners (ARCH-9: the
 * owner of each method in code_functions, by its index; scan output, filled by codescan's SCAN_VERSION 3).
 * 16 added runs.prompted (PRAC-35: the practices an agent's delegation prompt asked for, as ids; the
 * prompt is only matched at parse time).
 * task_commits (PRAC-7: the landed commits each task's edits went into, collect/tasklink.ts) and merge_files
 * (the files of the side commits each landed merge brought in, its change as the linker reads it) came in 2.13
 * with no raise. code_entities (DATA-16: Now's endpoints, tables, columns and each type's role, bases and
 * members, as names, methods, templates and types, never a value; scan output, filled by codescan's
 * SCAN_VERSION 4) came in 2.14 with no raise. prompt_lines (ROUTE-4: each prompt's count of lines with letters
 * as typed, which its stored text, one line, has lost) came in 2.16.1 with no raise.
 */
export const VERSION = 16;
export const TABLES = [
  "runs", "agents", "usage", "prompts", "prompt_lines", "prompt_scores", "events", "files", "marks", "meta", "prs", "session_titles", "session_costs", "bg", "notices", "asks", "commits",
  "commit_files", "tags", "deploys", "deploy_commits", "ci_runs", "ci_jobs", "ci_jobs_read", "incidents", "test_reports", "test_cases", "report_commits", "task_commits", "merge_files",
  "coverage_files", "resource_samples", "disk_samples", "code_files", "code_functions", "code_imports", "code_symbols",
  "code_fingerprints", "code_classes", "code_function_owners", "code_entities",
];

/**
 * The tables a rebuild leaves alone, because what they hold cannot be read again (see above).
 * project_days and project_start (BUD-15, 2.16) hold Wit's reads by closed day and when the project
 * began, so since start outlives the transcripts Claude Code deletes.
 */
export const KEPT = ["coach_state", "inventory_snapshots", "mutes", "project_days", "project_start"];

/** A prompt as the short excerpt other views show (the Coach alone reads the whole text). */
export const PROMPT_EXCERPT = "case when length(text) > 160 then substr(text, 1, 159) || '…' else text end";

/** A small key-value note in the store: where a collector got to, when it last ran. */
/** The meta key the git collector records the main branch it read under (a bare name), for analysis that may not run git. */
export const MAIN_BRANCH_KEY = "git:main";
/** Set while stored line counts are zeros read from a partial clone, not counts. */
export const LINES_KEY = "git:lines";

/**
 * Main-store meta counter History's overlay is keyed by (its `inputs_version`): every writer of what the
 * overlay reads (test_reports, ci_runs, deploys, tags and, from 2.13, task_commits and mutes) raises it in the
 * same transaction, and only when it changed something.
 */
export const OVERLAY_SEQ = "overlay:seq";
export function raiseOverlay(db: DatabaseSync): void {
  db.prepare("insert into meta (key, value) values (?, '1') on conflict (key) do update set value = cast(value as integer) + 1").run(OVERLAY_SEQ);
}

/**
 * The overlay's tables a writer may rewrite wholesale: each one's rows as one text (char(31) between
 * columns, char(30) between rows), in rowid order, a plain scan. Every writer here writes the same rows
 * in the same order when nothing changed (a delete and the same list again, or `insert or replace` of
 * the same list), so the same rows read the same; rows reordered with no change would only raise once.
 */
type OverlayTable = "tags" | "deploys" | "ci_runs";

/** A table's rows as one text, every column the schema has (a column a migration adds included). */
function rowsText(db: DatabaseSync, table: OverlayTable): string {
  const cols = (db.prepare(`select name from pragma_table_info('${table}') order by cid`).all() as { name: string }[]).map((c) => `coalesce("${c.name}", '')`);
  return (db.prepare(`select group_concat(${cols.join(" || char(31) || ")}, char(30)) as t from ${table}`).get() as { t: string | null }).t ?? "";
}

/**
 * Runs `write` (inside the caller's transaction) and raises overlay:seq when the rows of `tables` are
 * not what they were: a delete and the same rows written again is no change.
 */
export function overlaid<T>(db: DatabaseSync, tables: readonly OverlayTable[], write: () => T): T {
  const print = () => {
    const h = createHash("sha1");
    for (const t of tables) h.update(`${t}\0${rowsText(db, t)}\0`);
    return h.digest("hex");
  };
  const before = print();
  const out = write();
  if (print() !== before) raiseOverlay(db);
  return out;
}

export function getMeta(db: DatabaseSync, key: string): string | null {
  const r = db.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
  return r ? r.value : null;
}
export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare("insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(key, value);
}

/** A commit's lines added and deleted as ingest counted them; undefined when the store hasn't read that SHA. */
export function commitLines(db: DatabaseSync, sha: string): { added: number; deleted: number } | undefined {
  return stmt(db, "select added, deleted from commits where sha = ?").get(sha) as { added: number; deleted: number } | undefined;
}

/** Makes the folder a database at `path` lives in, only you can list it (mkdir's mode only applies to a new folder). */
export function privateFolder(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
}

/** Only you read the database at `path`, with its -wal and -shm. */
export function ownFiles(path: string): void {
  for (const f of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(f)) chmodSync(f, 0o600);
}

/** What to keep from a store before its tables are dropped: given the store and its project's slug. */
export type BeforeDrop = (db: DatabaseSync, project: string) => void;

/**
 * Opens (or makes) a store. `project` is its project's slug, by default the file's name (paths.ts
 * dbPath). Before an older store's tables are dropped, and the first time a store without the KEPT
 * days is opened (a pre-2.16 store), `beforeDrop` runs on it (the shell passes the step that sums its
 * reads into project_days by closed day, BUD-15), so nothing it counted is lost with the transcripts
 * Claude Code has since deleted. The store depends on no analysis: the step is its caller's.
 * A store a newer Wit wrote is refused, left as it is (DATA-18); one SQLite can't read is mended
 * (DATA-19). Any other error (busy, locked, a file that can't be opened) is thrown.
 */
export function openStore(path: string, project = basename(path).replace(/\.db$/, ""), beforeDrop?: BeforeDrop): DatabaseSync {
  if (path !== ":memory:") privateFolder(path);
  try {
    return openFile(path, project, beforeDrop);
  } catch (e) {
    if (!unreadable(e)) throw e;
    return mendStore(path, project, beforeDrop, e);
  }
}

/** Opens the file as it is, its connection closed again when that fails. */
function openFile(path: string, project: string, beforeDrop?: BeforeDrop): DatabaseSync {
  const db = new DatabaseSync(path);
  try {
    prepareStore(db, project, beforeDrop);
  } catch (e) {
    db.close();
    throw e;
  }
  // Only you read it: it holds excerpts of commands and hook output.
  if (path !== ":memory:") ownFiles(path);
  return db;
}

// The server and a manual ingest may write at once: wait for the other rather than fail.
const WAIT = "pragma busy_timeout = 5000";
const versionOf = (db: DatabaseSync) => (db.prepare("pragma user_version").get() as { user_version: number }).user_version;

/** Throws when a newer Wit wrote the store: version changes only go up, so this one must not touch it (DATA-18). */
function refuseNewer(version: number): void {
  if (version > VERSION) throw new Error(`This project's store was written by a newer Wit (store version ${version}; this Wit reads up to ${VERSION}): update Wit or restart this session.`);
}

/** The same for a store already open, which a newer Wit may have upgraded since. */
export const refuseUpgraded = (db: DatabaseSync): void => refuseNewer(versionOf(db));

/** Brings an open store to this Wit's tables. */
function prepareStore(db: DatabaseSync, project: string, beforeDrop?: BeforeDrop): void {
  db.exec(WAIT);
  const version = versionOf(db);
  // Before the first pragma that writes.
  refuseNewer(version);
  db.exec("pragma journal_mode = wal; pragma synchronous = normal;");
  const has = (t: string) => db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(t) !== undefined;
  if (beforeDrop && has("runs") && (version !== VERSION || !has("project_days"))) keepBeforeDrop(db, project, beforeDrop);
  if (version !== VERSION) {
    for (const t of TABLES) db.exec(`drop table if exists ${t}`);
    db.exec(`pragma user_version = ${VERSION}`);
  }
  db.exec(SCHEMA);
}

/** The meta key of a mended store's note, as JSON: when and why the damaged file was set aside, its name now, and the KEPT tables it had lost. */
export const SET_ASIDE_KEY = "store:aside";

/**
 * Opens the store at `path` after an error (`why`) said it is damaged (DATA-19): on opening it, or on
 * meeting a damaged page later (the caller closes its own connection first). When the file there is
 * damaged it is set aside as `*.broken`, never deleted and never over an earlier one, and a new store
 * is made with the KEPT tables that can still be read. When it is sound (another process has mended
 * it, or the damage was another file's) it is opened as it is. A busy store, or one a newer Wit
 * wrote, is left where it is: that error is thrown.
 */
export function mendStore(path: string, project: string, beforeDrop: BeforeDrop | undefined, why: unknown): DatabaseSync {
  const file = () => statSync(path, { throwIfNoEntry: false })?.ino;
  const met = file();
  // The check can take seconds: the file is moved only if it is still the one checked, not another process's new store.
  const aside = damaged(path) && file() === met ? setAside(path, freeAside(path)) : null;
  const db = openFile(path, project, beforeDrop);
  if (aside) carryOver(db, aside, (why as Error).message);
  return db;
}

/** Whether SQLite can't read the store at `path` whole. Throws when another connection is writing it or a newer Wit wrote it. */
function damaged(path: string): boolean {
  const db = new DatabaseSync(path);
  let check = "";
  try {
    db.exec(WAIT);
    refuseNewer(versionOf(db));
    db.exec("begin immediate");
    check = (db.prepare("pragma integrity_check(1)").get() as { integrity_check: string }).integrity_check;
  } catch (e) {
    if (!unreadable(e)) throw e;
    refuseNewer(headerVersion(path));
  } finally {
    db.close();
  }
  return check !== "ok";
}

/** The version in the header of a database file too damaged for SQLite to give it (its user_version, at byte 60); 0 for any other file. */
function headerVersion(path: string): number {
  const head = Buffer.alloc(64);
  const fd = openSync(path, "r");
  readSync(fd, head, 0, 64, 0);
  closeSync(fd);
  return head.toString("latin1", 0, 16) === "SQLite format 3\0" ? head.readInt32BE(60) : 0;
}

/** The first of `<store>.broken`, `<store>.broken-2`, … that no earlier damaged store has, nor a -wal or -shm of one. */
function freeAside(path: string): string {
  for (let n = 1; ; n++) {
    const aside = `${path}.broken${n === 1 ? "" : `-${n}`}`;
    if (!FILES.some((end) => existsSync(aside + end))) return aside;
  }
}

/** The files set aside for the store at `path` that can hold its rows: each `*.broken`, `*.broken-2`… and its -wal (a -shm holds none). */
export function setAsideFiles(path: string): string[] {
  const aside = `${basename(path)}.broken`;
  return readdirSync(dirname(path)).filter((f) => f.startsWith(aside) && /^(-\d+)?(-wal)?$/.test(f.slice(aside.length))).sort().map((f) => join(dirname(path), f));
}

/** Copies the KEPT tables that can still be read from the store set aside into the new one, and notes when and why. */
function carryOver(db: DatabaseSync, aside: string, why: string): void {
  const old = new DatabaseSync(aside, { readOnly: true });
  db.exec("begin immediate");
  const lost = KEPT.filter((t) => !carried(db, old, t));
  old.close();
  // Without its days, a project's start must not say they are summed: they are again, from what the transcripts still hold.
  db.exec("update project_start set closed_to = first_seen where not exists (select 1 from project_days)");
  setMeta(db, SET_ASIDE_KEY, JSON.stringify({ at: Date.now(), why, file: basename(aside), lost }));
  db.exec("commit");
}

/** Copies one table whole, or none of it when it can't all be read or stored. */
function carried(db: DatabaseSync, old: DatabaseSync, table: string): boolean {
  db.exec("savepoint carry");
  let whole = true;
  try {
    for (const row of old.prepare(`select * from ${table}`).all()) {
      const cols = Object.keys(row);
      db.prepare(`insert or replace into ${table} (${cols.join(", ")}) values (${cols.map(() => "?").join(", ")})`).run(...(Object.values(row) as SQLInputValue[]));
    }
  } catch {
    db.exec("rollback to carry");
    whole = false;
  }
  db.exec("release carry");
  return whole;
}

/**
 * The store as History's filler reads it (DATA-14): read-only, never made, migrated or written. Null
 * when there is none (or it lives in another process's memory); "mismatch" when it was written at
 * another version, which the filler takes as its cue to stop cleanly. A damaged one is none too: the
 * next open for an answer mends it (DATA-19).
 */
export function openStoreReadOnly(path: string): DatabaseSync | null | "mismatch" {
  if (path === ":memory:" || !existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (versionOf(db) === VERSION) return db;
  } catch (e) {
    db.close();
    if (unreadable(e)) return null;
    throw e;
  }
  db.close();
  return "mismatch";
}

/** Runs the caller's keep step with the KEPT tables in place; a store too old for it keeps what it had (the rebuild goes on). */
function keepBeforeDrop(db: DatabaseSync, project: string, step: BeforeDrop): void {
  db.exec(KEPT_SCHEMA);
  try {
    step(db, project);
  } catch {
    /* a store too old to read: nothing to keep */
  }
}

const prepared = new WeakMap<DatabaseSync, Map<string, StatementSync>>();
/** A prepared statement, made once per database: a backfill runs them hundreds of thousands of times. */
export function stmt(db: DatabaseSync, sql: string): StatementSync {
  let m = prepared.get(db);
  if (!m) prepared.set(db, (m = new Map()));
  let s = m.get(sql);
  if (!s) m.set(sql, (s = db.prepare(sql)));
  return s;
}
