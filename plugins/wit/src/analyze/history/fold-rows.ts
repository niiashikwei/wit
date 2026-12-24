/**
 * The fold's writes (DATA-15): one commit's rows, and a seam's, worked out by the fold as plain data and
 * written here, the one writer of the tables a fold derives (`edge_spans`, `symbol_spans`, `symbol_lineages`,
 * `finding_spans`, `module_finding_spans`, `finding_events`, `finding_event_subjects`) and of the meta that
 * says how far it reached. A segment folded onto the fold's base (a seam) writes its rows open while
 * their end is `seam`, so they never touch the fold's own (open while it is null).
 */
import type { DatabaseSync } from "node:sqlite";
import { setMeta } from "../../core/store.ts";
import type { Edge } from "./edges.ts";
import type { Event } from "./events.ts";
import { complexityFid, type Found, resymbol } from "./findings.ts";

/** Meta: the last commit folded. A rewrite clamps it (its key ends `_pos`). */
export const FOLDED = "folded_pos";
/** Meta: the commit the fold started from. */
export const FOLD_BASE = "fold_base";
/** Meta: the base of the earlier segment being folded onto the fold (a seam at the fold's base), and how far it reached. */
export const SEAM_BASE = "seam_base";
export const SEAM_POS = "seam_pos";
/** Meta: the module key the module findings were swept under (JSON: root, depth, config hash). */
export const MODULE_KEY = "module_key";
/**
 * The tables a fold derives, each with the column placing a row at a commit: a fold from its base empties
 * them, and a segment started again drops their rows below the fold's base. A span table also names the
 * columns saying what a span is of (`of`) and what it holds (`holds`), by which a seam joins two spans.
 */
const FOLDED_TABLES: { table: string; at: string; of?: string[]; holds?: string[] }[] = [
  { table: "edge_spans", at: "from_pos", of: ["src", "dst"], holds: [] },
  { table: "symbol_spans", at: "from_pos", of: ["symbol_lineage"], holds: ["file_lineage", "owner", "name", "kind", "blob_id", "fn_idx"] },
  { table: "symbol_lineages", at: "born_pos" },
  { table: "finding_spans", at: "from_pos", of: ["fid"], holds: ["family", "rule", "severity", "attrs_json"] },
  { table: "module_finding_spans", at: "from_pos", of: ["root", "depth", "config_hash", "fid"], holds: ["family", "rule", "severity", "attrs_json"] },
  { table: "finding_events", at: "pos" },
  { table: "finding_event_subjects", at: "pos" },
];

/** The module sweep's key. */
export type ModuleKey = { root: string; depth: number; hash: string };
/** Findings over one commit: the fids whose span closes and the findings whose span opens. */
export type Settled = { closes: string[]; opens: Found[] };
/** One commit's rows. */
export type CommitRows = {
  pos: number;
  /** The commit the events are written under (a merge's single side commit's). */
  sha: string;
  /** The fold's base when folding a segment onto it, else null. */
  seam: number | null;
  key: ModuleKey;
  opened: Edge[];
  closed: Edge[];
  /** The symbol lineages whose spans end here, and those that die. */
  ended: number[];
  died: number[];
  born: { id: number; file: number; kind: string }[];
  spans: { lineage: number; file: number; owner: string | null; name: string; kind: string; blob: number; idx: number }[];
  file: Settled;
  module: Settled;
  events: Event[];
};

/** A fold made again from `pos`: every folded row and the seam dropped, the base and module key set. */
export function startFold(db: DatabaseSync, pos: number, key: string): void {
  for (const { table } of FOLDED_TABLES) db.exec(`delete from ${table}`);
  db.prepare("delete from meta where key in (?, ?)").run(SEAM_BASE, SEAM_POS);
  setMeta(db, FOLD_BASE, String(pos));
  setMeta(db, MODULE_KEY, key);
}

/** A segment started again from `pos`: what an earlier one left below `s`, the fold's base, dropped. */
export function startSegment(db: DatabaseSync, pos: number, s: number): void {
  for (const { table, at } of FOLDED_TABLES) db.prepare(`delete from ${table} where ${at} < ?`).run(s);
  setMeta(db, SEAM_BASE, String(pos));
}

/** One commit's events and their subjects. */
export function writeEvents(db: DatabaseSync, pos: number, sha: string, events: Event[]): void {
  const event = db.prepare("insert into finding_events (id, rule, family, pos, sha, source, confidence) values (?, ?, ?, ?, ?, ?, ?)");
  const subject = db.prepare("insert into finding_event_subjects (event_id, lineage, pos) values (?, ?, ?)");
  for (const e of events) {
    event.run(e.id, e.rule, e.family, pos, sha, e.source, e.confidence);
    for (const l of e.subjects) subject.run(e.id, l, pos);
  }
}

/** One commit's spans, lineages and findings (not its events), opened and closed at its pos. */
export function writeSpans(db: DatabaseSync, r: CommitRows): void {
  const { pos, seam } = r;
  const open = db.prepare("insert into edge_spans (src, dst, from_pos, to_pos) values (?, ?, ?, ?)");
  const shut = db.prepare("update edge_spans set to_pos = ? where src = ? and dst = ? and to_pos is ?");
  for (const e of r.opened) open.run(e.src, e.dst, pos, seam);
  for (const e of r.closed) shut.run(pos, e.src, e.dst, seam);
  const end = db.prepare("update symbol_spans set to_pos = ? where symbol_lineage = ? and to_pos is ?");
  for (const l of r.ended) end.run(pos, l, seam);
  const die = db.prepare("update symbol_lineages set died_pos = ? where id = ?");
  for (const l of r.died) die.run(pos, l);
  const life = db.prepare("insert into symbol_lineages (id, file_lineage, kind, born_pos, died_pos) values (?, ?, ?, ?, ?)");
  for (const b of r.born) life.run(b.id, b.file, b.kind, pos, seam);
  const span = db.prepare("insert into symbol_spans (symbol_lineage, file_lineage, owner, name, kind, blob_id, fn_idx, from_pos, to_pos) values (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const s of r.spans) span.run(s.lineage, s.file, s.owner, s.name, s.kind, s.blob, s.idx, pos, seam);
  const close = db.prepare("update finding_spans set to_pos = ? where fid = ? and to_pos is ?");
  for (const fid of r.file.closes) close.run(pos, fid, seam);
  const put = db.prepare("insert into finding_spans (fid, family, rule, severity, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?, ?)");
  for (const f of r.file.opens) put.run(f.fid, f.family, f.rule, f.severity, f.attrs, pos, seam);
  const k = [r.key.root, r.key.depth, r.key.hash] as const;
  const mclose = db.prepare("update module_finding_spans set to_pos = ? where root = ? and depth = ? and config_hash = ? and fid = ? and to_pos is ?");
  for (const fid of r.module.closes) mclose.run(pos, ...k, fid, seam);
  const mput = db.prepare("insert into module_finding_spans (root, depth, config_hash, fid, family, rule, severity, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const f of r.module.opens) mput.run(...k, f.fid, f.family, f.rule, f.severity, f.attrs, pos, seam);
}

/** One commit's rows in full, and how far the fold (or its segment) reached. */
export function writeCommit(db: DatabaseSync, r: CommitRows): void {
  writeSpans(db, r);
  writeEvents(db, r.pos, r.sha, r.events);
  setMeta(db, r.seam === null ? FOLDED : SEAM_POS, String(r.pos));
}

/** A seam at `s`, the fold's base, worked out by the fold: the segment's ids that reach s and the fold's they take, and s's events. */
export type SeamPlan = {
  s: number;
  /** The segment's base, the fold's from now on. */
  base: number;
  /** Each segment symbol lineage at s, and the fold's lineage of the same function there. */
  symbols: [number, number][];
  /** Each segment cycle fid at s, and the fold's fid of the same members there. */
  cycles: { table: "finding_spans" | "module_finding_spans"; from: string; to: string }[];
  sha: string;
  events: Event[];
};

/**
 * The seam's writes: the segment's symbol lineages take the fold's (their spans and birth; a complexity
 * fid is re-hashed with its symbol) and its cycle fids the fold's; a segment span still open at s and the
 * fold's span from s of the same thing holding the same become one span; s's events are written, the
 * fold's base is the segment's, and the seam's meta goes.
 */
export function writeSeam(db: DatabaseSync, p: SeamPlan): void {
  const { s } = p;
  const adopt = db.prepare("update symbol_spans set symbol_lineage = ? where symbol_lineage = ?");
  const born = db.prepare("update symbol_lineages set born_pos = coalesce((select born_pos from symbol_lineages where id = ?), born_pos) where id = ?");
  const drop = db.prepare("delete from symbol_lineages where id = ?");
  const complex = db.prepare("select from_pos, attrs_json from finding_spans where fid = ?");
  const refid = db.prepare("update finding_spans set fid = ?, attrs_json = ? where fid = ? and from_pos = ?");
  for (const [x, e] of p.symbols) {
    adopt.run(e, x);
    born.run(x, e);
    drop.run(x);
    for (const r of complex.all(complexityFid(x)) as { from_pos: number; attrs_json: string }[]) refid.run(complexityFid(e), resymbol(r.attrs_json, e), complexityFid(x), r.from_pos);
  }
  for (const c of p.cycles) db.prepare(`update ${c.table} set fid = ? where fid = ? and from_pos < ?`).run(c.to, c.from, s);
  for (const { table, of, holds } of FOLDED_TABLES) {
    if (!of) continue;
    const same = [...of, ...holds!].map((col) => `a.${col} is b.${col}`).join(" and ");
    const pairs = db.prepare(`select a.rowid as a, b.rowid as b, b.to_pos as t from ${table} a join ${table} b on ${same} where a.to_pos = ? and a.from_pos < ? and b.from_pos = ?`).all(s, s, s) as { a: number; b: number; t: number | null }[];
    const gone = db.prepare(`delete from ${table} where rowid = ?`);
    const ends = db.prepare(`update ${table} set to_pos = ? where rowid = ?`);
    for (const q of pairs) {
      gone.run(q.b);
      ends.run(q.t, q.a);
    }
  }
  writeEvents(db, s, p.sha, p.events);
  setMeta(db, FOLD_BASE, String(p.base));
  db.prepare("delete from meta where key in (?, ?)").run(SEAM_BASE, SEAM_POS);
}
