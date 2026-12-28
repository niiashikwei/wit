/**
 * Reading History's entities (QUAL-14): a blob's detector output as the fold takes it, and the
 * `entity_spans` and `mount_spans` rows at a commit and over a range, and the schema replay's notes at a commit.
 *
 * - **Detector output.** A blob's `detector_out` rows, each detector's newest version per path class,
 *   read into one `EntityRead` (`entities.ts`); none when no row holds a well-formed item.
 * - **A range's changes** (§5): an entity is added, changed (its attrs differ: a span closed and opened
 *   for its owner alone is no change) or removed by its state at A against B, with the commit that made it
 *   so: where its current life began, its latest change, or where it ended. One added and removed inside
 *   the range, or changed and changed back, is left out.
 */
import type { DatabaseSync } from "node:sqlite";
import { schemaNotesOf, schemaNoteWords } from "../schema/notes.ts";
import { type EntityRead, type EntityRow, readOf } from "./entities.ts";
import type { MountEdge } from "./mounts.ts";

/** A blob's detector output: each detector's newest version per path class, merged. */
export function detectorRead(db: DatabaseSync, blob: number): EntityRead | null {
  const rows = db
    .prepare(
      `select payload from detector_out d where blob_id = ? and detector_version = (select max(detector_version) from detector_out
        where blob_id = d.blob_id and detector_id = d.detector_id and path_class = d.path_class) order by detector_id, path_class`,
    )
    .all(blob) as { payload: string }[];
  return readOf(rows.map((r) => r.payload));
}

const LIVE = "from_pos <= ? and (to_pos is null or to_pos > ?)";

/** The entity rows open at `pos`, by eid. */
export function openEntities(db: DatabaseSync, pos: number): EntityRow[] {
  return db.prepare(`select kind, eid, owner_lineage as owner, attrs_json as attrs from entity_spans where ${LIVE} order by eid`).all(pos, pos) as EntityRow[];
}

/** An entity at a commit, its attrs read. */
export type EntityAt = { kind: string; eid: string; owner: number | null; attrs: Record<string, unknown> };
/** The entities at `pos`, by eid. */
export function entitiesAt(db: DatabaseSync, pos: number): EntityAt[] {
  return openEntities(db, pos).map((r) => ({ kind: r.kind, eid: r.eid, owner: r.owner, attrs: JSON.parse(r.attrs) }));
}

/** The schema replay's notes at `pos` (ARCH-35), worded: what it couldn't read, then where models and migrations disagree. */
export function schemaNotesAt(db: DatabaseSync, pos: number): string[] {
  const rows = db.prepare(`select kind, attrs_json as attrs from entity_spans where kind in ('partly', 'disagreement') and ${LIVE}`).all(pos, pos) as { kind: string; attrs: string }[];
  return schemaNoteWords(schemaNotesOf(rows.map((r) => ({ kind: r.kind, attrs: JSON.parse(r.attrs) }))));
}

/** The mounts at `pos`, each with its prefix column read. */
export function mountsAt(db: DatabaseSync, pos: number): MountEdge[] {
  const rows = db.prepare(`select src_lineage as src, dst_lineage as dst, prefix from mount_spans where ${LIVE} order by src, dst, prefix`).all(pos, pos) as { src: number; dst: number; prefix: string }[];
  return rows.map(({ src, dst, prefix }) => {
    const [at, parent, child] = JSON.parse(prefix) as [string, string, string];
    return { src, dst, prefix, at, parent, child };
  });
}

export type EntityChange = { eid: string; kind: string; class: "added" | "changed" | "removed"; pos: number; attrs: Record<string, unknown> };

type Span = { kind: string; eid: string; attrs: string; from: number; to: number | null };

/** Each entity whose state at B differs from its state at A, by eid, with the commit that made it so. */
export function entityChangesIn(db: DatabaseSync, A: number, B: number): EntityChange[] {
  if (A > B) throw new Error(`${A} is after ${B}`);
  const spans = db
    .prepare("select kind, eid, attrs_json as attrs, from_pos as \"from\", to_pos as \"to\" from entity_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by eid, from_pos")
    .all(B, A) as Span[];
  const out: EntityChange[] = [];
  for (let i = 0; i < spans.length; ) {
    let j = i;
    while (j < spans.length && spans[j]!.eid === spans[i]!.eid) j++;
    const change = classify(spans.slice(i, j), A, B);
    if (change) out.push(change);
    i = j;
  }
  return out;
}

/** One entity's spans that meet [A, B], in order, classed by its state at A against B. */
function classify(spans: Span[], A: number, B: number): EntityChange | null {
  const live = (at: number) => spans.find((s) => s.from <= at && (s.to === null || s.to > at));
  const [a, b] = [live(A), live(B)];
  if (a?.attrs === b?.attrs) return null;
  // Walk its state's changes up to B: each span's start, and its end when no span takes over there.
  let state: string | undefined;
  const last = { born: 0, ended: 0, changed: 0 };
  const move = (pos: number, next: string | undefined) => {
    if (next === state || pos > B) return;
    if (state === undefined) last.born = pos;
    if (next === undefined) last.ended = pos;
    last.changed = pos;
    state = next;
  };
  spans.forEach((s, k) => {
    move(s.from, s.attrs);
    if (s.to !== null && spans[k + 1]?.from !== s.to) move(s.to, undefined);
  });
  const cls = !a ? "added" : !b ? "removed" : "changed";
  const x = (b ?? a)!;
  return { eid: x.eid, kind: x.kind, class: cls, pos: cls === "added" ? last.born : cls === "removed" ? last.ended : last.changed, attrs: JSON.parse(x.attrs) };
}
