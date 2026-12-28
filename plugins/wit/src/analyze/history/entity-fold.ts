/**
 * The fold's entities (QUAL-14, plan §3 and §5): one commit's advance of what History knows of entities
 * and mounts, in memory, giving the `entity_spans` and `mount_spans` rows it closes and opens. It reads
 * each file's detector output and, for the schema replay, a file's text through injected lookups, so it
 * does no I/O.
 *
 * - **Mounts** are resolved at fold time: a file's mounts again when it changed, or when a file appears,
 *   goes or changes at a key one of its specifiers names (so a router file arriving later, or one whose
 *   exports change, is mounted then). Mounts resolve against the files after the commit.
 * - **The dirty set** gains every file a changed mount reaches (a commit that edits only the mounting
 *   file dirties the router's file), and the files reached from the ones the commit changed, whose
 *   routers' paths go on down; their entities are worked out again.
 * - **Entities.** Each file's are worked out again from its read when it is dirty; an eid more than one
 *   file holds is the lowest file's. Tables and columns are the schema replay's, fed the commit's changed
 *   files that a schema reader claims (a file moved is gone at its old path and new at its new one), with
 *   no owner; beside them the replay's notes (`partly`, `disagreement`: note-rows.ts), as they stand after the commit. A span closes and opens when an entity's owner or attrs change.
 * - **Rebuilt** from the files at a commit (a filler started again, after a seam or a rewrite): every live
 *   file is read as new, the schema replayed from their texts at once, and the open rows taken as what is
 *   open, so the next commit's rows follow on from them.
 */
import { schemaNoteRows } from "../schema/note-rows.ts";
import { type SchemaReplayer, schemaReplayer } from "../schema/replay.ts";
import { READERS } from "../schema/sources.ts";
import type { Changed, FileAt } from "./advance.ts";
import { type EntityRead, type EntityRow, fileEntities } from "./entities.ts";
import { downstream, moduleKeys, type MountEdge, mountsOf, routerPaths } from "./mounts.ts";

/** Files by id: one, or a set of two or more. */
export type Files = number | Set<number>;

export type EntityState = {
  /** Each file's detector read (only files with one). */
  reads: Map<number, EntityRead>;
  /** The files at each module key: its one file's id, a set only while two or more answer to it (a set for each of xl's 100,000 files was 15 MB: PERF-8). */
  keys: Map<string, Files>;
  /** Each file's mounts, by the mounting file and by the child's. */
  mounts: Map<number, MountEdge[]>;
  into: Map<number, MountEdge[]>;
  /** The files whose specifiers name each key, and the keys each file's name. */
  wants: Map<string, Set<number>>;
  wanted: Map<number, string[]>;
  /** Each eid's holders (file → its row), and the eids each file holds. */
  held: Map<string, Map<number, EntityRow>>;
  owned: Map<number, string[]>;
  /** The schema replay, and the tables and columns it gives now. */
  replayer: SchemaReplayer;
  schema: Map<string, EntityRow>;
  /** The rows open now. */
  open: Map<string, EntityRow>;
};
/** One commit's entity rows: the eids whose span closes, the rows that open, the mounts opened and closed, and the files it dirtied. */
export type EntitySteps = { entities: { closes: string[]; opens: EntityRow[] }; mounts: { opened: MountEdge[]; closed: MountEdge[] }; reached: number[] };
/** What the fold reads entities from: a file's detector read, and (for the schema replay) its text. */
export type EntityDeps = { readOf: (f: FileAt) => EntityRead | null; text?: (f: FileAt) => string | null };
/** A file's handler lookup: the symbol lineage of the function a handler name names in it. */
export type Handlers = (file: number) => (name: string) => number | null;

export const emptyEntities = (): EntityState => ({
  reads: new Map(), keys: new Map(), mounts: new Map(), into: new Map(), wants: new Map(), wanted: new Map(),
  held: new Map(), owned: new Map(), replayer: schemaReplayer(), schema: new Map(), open: new Map(),
});

const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => m.set(k, (m.get(k) ?? new Set()).add(v));
const drop = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => {
  const s = m.get(k);
  s?.delete(v);
  if (s?.size === 0) m.delete(k);
};
/** File `id` among the files at `k`: a lone file's id, a set once a second comes. */
const enter = (m: Map<string, Files>, k: string, id: number) => {
  const at = m.get(k);
  if (at === undefined) m.set(k, id);
  else if (typeof at === "number") m.set(k, new Set([at, id]));
  else at.add(id);
};
/** File `id` gone from the files at `k`: the one left back to its id, no entry once none is. */
const leave = (m: Map<string, Files>, k: string, id: number) => {
  const at = m.get(k);
  if (at === id) m.delete(k);
  else if (typeof at === "object" && at.delete(id) && at.size === 1) m.set(k, [...at][0]!);
};
/** A list kept under `k`, or no entry once it is empty, so what has gone leaves nothing behind. */
const keep = <K, V>(m: Map<K, V[]>, k: K, list: V[]) => (list.length ? m.set(k, list) : m.delete(k));
const sameRow = (a: EntityRow | undefined, b: EntityRow | undefined) => a?.kind === b?.kind && a?.owner === b?.owner && a?.attrs === b?.attrs;
const lowest = (m: Map<number, EntityRow> | undefined) => (m?.size ? m.get(Math.min(...m.keys())) : undefined);

/** The fold's entity advance over `deps`. */
export function entityFolder(deps: EntityDeps) {
  /** A file's mounts resolved again (none once it is gone or reads none), the edges it opens and closes, and the dirty files they reach. */
  const remount = (es: EntityState, files: Map<number, FileAt>, src: number, opened: MountEdge[], closed: MountEdge[], seeds: Set<number>) => {
    const read = es.reads.get(src);
    // A file with a read is live: a read goes with its file.
    const now = read ? mountsOf(src, files.get(src)!.path, read, (k) => min(es.keys.get(k)), (id) => es.reads.get(id)?.exports) : { edges: [], wants: [] };
    for (const k of es.wanted.get(src) ?? []) drop(es.wants, k, src);
    for (const k of now.wants) add(es.wants, k, src);
    keep(es.wanted, src, now.wants);
    const key = (e: MountEdge) => `${e.dst}\0${e.prefix}`;
    const was = es.mounts.get(src) ?? [];
    const [had, has] = [new Set(was.map(key)), new Set(now.edges.map(key))];
    for (const e of was.filter((e) => !has.has(key(e)))) {
      closed.push(e);
      keep(es.into, e.dst, es.into.get(e.dst)!.filter((x) => x !== e));
      seeds.add(e.dst);
    }
    for (const e of now.edges.filter((e) => !had.has(key(e)))) {
      opened.push(e);
      es.into.set(e.dst, [...(es.into.get(e.dst) ?? []), e]);
      seeds.add(e.dst);
    }
    keep(es.mounts, src, [...was.filter((e) => has.has(key(e))), ...now.edges.filter((e) => !had.has(key(e)))]);
  };

  /** File `id`'s entities worked out again, its holdings moved to them; the eids touched go to `touched`. */
  const rehold = (es: EntityState, id: number, handlers: Handlers, touched: Set<string>) => {
    const read = es.reads.get(id);
    const baseOf = (file: number, router: string) => es.reads.get(file)?.bases.find((b) => b.router === router)?.prefix ?? "";
    const rows = read ? fileEntities(id, read, handlers(id), (r) => routerPaths(id, r, (d) => es.into.get(d) ?? [], baseOf)) : [];
    for (const eid of es.owned.get(id) ?? []) {
      es.held.get(eid)!.delete(id);
      touched.add(eid);
    }
    for (const r of rows) {
      es.held.set(r.eid, (es.held.get(r.eid) ?? new Map()).set(id, r));
      touched.add(r.eid);
    }
    keep(es.owned, id, rows.map((r) => r.eid));
  };

  /** The schema replay fed the commit's changed files it claims; the eids of the tables, columns and notes it changed go to `touched`. */
  const replay = (es: EntityState, text: (f: FileAt) => string | null, pos: number, changed: Changed, touched: Set<string>) => {
    const changes: { path: string; text: string | null }[] = [];
    const claims = (path: string) => READERS.some((r) => r.claims(path));
    for (const { before, after } of changed.values()) {
      if (before && before.path !== after?.path && claims(before.path)) changes.push({ path: before.path, text: null });
      if (after && claims(after.path)) changes.push({ path: after.path, text: text(after) });
    }
    const step = es.replayer.step({ pos, changes });
    if (!step) return;
    const now = new Map(es.replayer.entities().map((e): [string, EntityRow] => [e.eid, { kind: e.kind, eid: e.eid, owner: null, attrs: JSON.stringify({ key: e.key, ...e.attrs }) }]));
    // The replay's notes as they stand (what it couldn't read, where models and migrations disagree): rows beside the tables.
    for (const n of schemaNoteRows(step)) now.set(n.eid, { kind: n.kind, eid: n.eid, owner: null, attrs: JSON.stringify(n.attrs) });
    for (const eid of new Set([...es.schema.keys(), ...now.keys()])) touched.add(eid);
    es.schema = now;
  };

  /**
   * One commit's advance (`files` as they are after it, `changed` what it changed): reads, mounts and
   * entities worked out again where they can have changed, and the rows that close and open.
   */
  const advance = (es: EntityState, pos: number, files: Map<number, FileAt>, changed: Changed, handlers: Handlers): EntitySteps => {
    const again = new Set<number>();
    for (const [id, { before, after }] of changed) {
      for (const k of before ? moduleKeys(before.path) : []) leave(es.keys, k, id);
      for (const k of after ? moduleKeys(after.path) : []) enter(es.keys, k, id);
      // A file that names a key this one had or has resolves its mounts again: the file there, or its exports, may differ.
      for (const k of [...(before ? moduleKeys(before.path) : []), ...(after ? moduleKeys(after.path) : [])]) for (const s of es.wants.get(k) ?? []) again.add(s);
      const read = after && deps.readOf(after);
      if (read) es.reads.set(id, read);
      else es.reads.delete(id);
      again.add(id);
    }
    const opened: MountEdge[] = [];
    const closed: MountEdge[] = [];
    const seeds = new Set(changed.keys());
    for (const src of again) remount(es, files, src, opened, closed, seeds);
    const reached = downstream(seeds, (f) => es.mounts.get(f) ?? []);
    const touched = new Set<string>();
    for (const id of reached) rehold(es, id, handlers, touched);
    if (deps.text) replay(es, deps.text, pos, changed, touched);
    const closes: string[] = [];
    const opens: EntityRow[] = [];
    for (const eid of touched) {
      const now = es.schema.get(eid) ?? lowest(es.held.get(eid));
      const was = es.open.get(eid);
      if (sameRow(was, now)) continue;
      if (was) closes.push(eid);
      if (now) {
        opens.push(now);
        es.open.set(eid, now);
      } else {
        es.open.delete(eid);
        es.held.delete(eid);
      }
    }
    return { entities: { closes, opens }, mounts: { opened, closed }, reached: [...reached] };
  };

  return {
    advance,
    /** The state at commit `pos` with `files` live: each read as new, the schema replayed from their texts at once, `open` (the rows open there) taken as open. */
    rebuild(pos: number, files: Map<number, FileAt>, handlers: Handlers, open: EntityRow[]): EntityState {
      const es = emptyEntities();
      advance(es, pos, files, new Map([...files].map(([id, f]) => [id, { before: null, after: f }])), handlers);
      es.open = new Map(open.map((r) => [r.eid, r]));
      return es;
    },
  };
}

/** The lowest of the files at a key, so the file a key names doesn't depend on the order they came in. */
const min = (f: Files | undefined) => (typeof f === "object" ? Math.min(...f) : f);
