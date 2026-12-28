/**
 * History's entity graph facts (ARCH-39): what `graph.ts` draws at the playhead C of a range (A, B], over the range so
 * the layout holds every node of A..B. Tables, columns and endpoints from `entity_spans` (each once by its eid, keyed as
 * the Map keys it, with its change in (A, C]: a table's column count where it is (at C, else its last span), its foreign
 * keys over the range each there at C or not; an endpoint's module its owner's file); the import edges from
 * `edge_spans`; and, per blob of each file's spans in the range, the scan pass's `tables` (DATA-16) and its types' roles
 * (roles-read.ts: base types and decorators, conventions, likely, and `wit.json "roles"` over both, worked out per
 * request at each span's path, as Now's), so the tables a file names and its types' roles are read over time. Each file
 * is named by its latest path in the range, so a rename moves nothing. Each file with a change in (A, C] is listed with
 * it, for the api graph's modules.
 * Read only.
 */
import type { DatabaseSync } from "node:sqlite";
import { historyEntity } from "../code/map-entities.ts";
import { DETECTORS, EMPTY_OUT } from "./detectors.ts";
import { identities } from "./fold.ts";
import type { EndpointIn, FileIn, GraphChange, GraphFacts, Link, Named, TableIn } from "./graph.ts";
import { rolesOver } from "./roles-read.ts";
import { changeAt, covers } from "./span-change.ts";

type Range = { from: number; to: number; at: number };
type Span = { f: number; t: number | null; attrs: string };
const versionOf = (id: string) => DETECTORS.find((d) => d.id === id)!.version;
const withChange = <T extends object>(x: T, change: GraphChange | null): T => (change ? { ...x, change } : x);
const order = <T>(key: (x: T) => string) => (a: T, b: T) => (key(a) < key(b) ? -1 : 1);

/** The facts at C of (A, B], with wit.json's `"roles"` (`set`, the current config's). */
export function historyGraphFacts(history: DatabaseSync, r: Range, set: Readonly<Record<string, string>>): GraphFacts {
  const id = identities(history);
  const paths = new Map<number, string>();
  for (const f of history.prepare("select f.lineage, p.path from file_spans f join paths p on p.id = f.path_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by f.from_pos").all(r.to, r.from) as { lineage: number; path: string }[]) paths.set(id(f.lineage), f.path);
  const pathOf = (lineage: number) => paths.get(id(lineage));
  return { ...entitiesOf(history, r, pathOf), imports: importsOf(history, r, pathOf), named: namedOf(history, r, pathOf), types: rolesOver(history, r, pathOf, set), files: filesOf(history, r, id, pathOf) };
}

/** Each file of the range with a change in (A, C], by its latest path: its spans' bytes compared at A and C (a rename with the same bytes is none). */
function filesOf(history: DatabaseSync, { from: A, to: B, at: C }: Range, id: (lineage: number) => number, pathOf: (l: number) => string | undefined): FileIn[] {
  // Each file's spans by its identity (a rename's lineages one), with a lineage of it to name it by.
  const files = new Map<number, { lineage: number; spans: Span[] }>();
  for (const x of history.prepare("select lineage, blob_id as blob, from_pos as f, to_pos as t from file_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by from_pos").all(B, A) as { lineage: number; blob: number; f: number; t: number | null }[]) {
    const file = files.get(id(x.lineage)) ?? files.set(id(x.lineage), { lineage: x.lineage, spans: [] }).get(id(x.lineage))!;
    file.spans.push({ f: x.f, t: x.t, attrs: String(x.blob) });
  }
  return [...files.values()].flatMap((file): FileIn[] => {
    const change = changeAt(file.spans, A, C);
    return change ? [{ path: pathOf(file.lineage)!, change }] : [];
  }).sort(order((x) => x.path));
}

type EntitySpan = Span & { kind: string; eid: string; owner: number | null };
/** The range's tables (with their columns counted) and endpoints. */
function entitiesOf(history: DatabaseSync, { from: A, to: B, at: C }: Range, pathOf: (l: number) => string | undefined) {
  const spans = history.prepare("select kind, eid, owner_lineage as owner, attrs_json as attrs, from_pos as f, to_pos as t from entity_spans where kind in ('table', 'column', 'endpoint') and from_pos <= ? and (to_pos is null or to_pos > ?) order by rowid").all(B, A) as EntitySpan[];
  const byEid = new Map<string, EntitySpan[]>();
  for (const x of spans) byEid.set(x.eid, [...(byEid.get(x.eid) ?? []), x]);
  const last = (list: EntitySpan[]) => list.reduce((a, b) => (b.f > a.f ? b : a));
  const columns: { parent: string; list: EntitySpan[] }[] = [];
  const tables: (TableIn & { list: EntitySpan[] })[] = [];
  const endpoints = new Map<string, { label: string; list: EntitySpan[] }>();
  for (const [eid, list] of byEid) {
    const end = last(list);
    const attrs = JSON.parse(end.attrs) as Record<string, unknown>;
    const e = historyEntity(end.kind, attrs);
    if (!e) continue;
    const change = changeAt(list, A, C);
    if (e.kind === "column") columns.push({ parent: e.parent, list });
    else if (e.kind === "table") {
      const fksOf = (x: EntitySpan) => (JSON.parse(x.attrs) as { fks: string[] }).fks;
      const at = list.find((x) => covers(x, C));
      const live = new Set(at ? fksOf(at) : []);
      const fks = [...new Set(list.flatMap(fksOf))].sort();
      tables.push(withChange({ key: e.key, name: e.label, eid, columns: 0, fks: fks.map((k) => ({ eid: k, there: live.has(k) })), list }, change));
    } else {
      // One key, several eids (a handler moved out of its route's file): one endpoint, over all their spans.
      const was = endpoints.get(e.key);
      endpoints.set(e.key, { label: e.label, list: [...(was?.list ?? []), ...list] });
    }
  }
  for (const t of tables) {
    // Where the table is: at C, else its last span's start.
    const p = t.list.some((x) => covers(x, C)) ? C : last(t.list).f;
    t.columns = columns.filter((c) => c.parent === t.key && c.list.some((x) => covers(x, p))).length;
  }
  return {
    tables: tables.map(({ list: _, ...t }) => t).sort(order((t) => t.key)),
    // An endpoint's module: its last span's owner, the file declaring its route (a file of the range).
    endpoints: [...endpoints].map(([key, e]): EndpointIn => withChange({ key, label: e.label, file: pathOf(last(e.list).owner!)! }, changeAt(e.list, A, C))).sort(order((e) => e.key)),
  };
}

/** The range's import edges by path, each there at C or not. */
function importsOf(history: DatabaseSync, { from: A, to: B, at: C }: Range, pathOf: (l: number) => string | undefined): Link[] {
  // Both ends of an edge of the range are files of the range.
  const pairs = new Map<string, [string, string]>();
  const live = new Set<string>();
  for (const e of history.prepare("select src, dst, from_pos as f, to_pos as t from edge_spans where from_pos <= ? and (to_pos is null or to_pos > ?)").all(B, A) as { src: number; dst: number; f: number; t: number | null }[]) {
    const pair: [string, string] = [pathOf(e.src)!, pathOf(e.dst)!];
    const k = pair.join("\0");
    pairs.set(k, pair);
    if (covers(e, C)) live.add(k);
  }
  return [...pairs].sort(order(([k]) => k)).map(([k, [from, to]]) => ({ from, to, there: live.has(k) }));
}

/** Per blob of the range's file spans: the tables each file names, each there at C or not. */
function namedOf(history: DatabaseSync, { from: A, to: B, at: C }: Range, pathOf: (l: number) => string | undefined): Named[] {
  const rows = (history.prepare(`select f.lineage, f.from_pos as f, f.to_pos as t, d.payload from file_spans f join detector_out d on d.blob_id = f.blob_id and d.detector_id = 'tables' and d.detector_version = ?
       where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) and d.payload != ? order by f.from_pos`).all(versionOf("tables"), B, A, EMPTY_OUT.tables!) as { lineage: number; f: number; t: number | null; payload: string }[]);
  const named = new Map<string, Named>();
  const live = new Set<string>();
  for (const x of rows) {
    const path = pathOf(x.lineage)!;
    for (const table of (JSON.parse(x.payload) as { tables: string[] }).tables) {
      const k = `${path}\0${table}`;
      named.set(k, { file: path, table, there: false });
      if (covers(x, C)) live.add(k);
    }
  }
  return [...named].sort(order(([k]) => k)).map(([k, n]) => ({ ...n, there: live.has(k) }));
}
