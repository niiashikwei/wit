/**
 * File lineages for the metadata pass (DATA-14), worked out newest first from `--raw` entries: what
 * to write, as ops, without touching the database.
 */
import type { RawEntry } from "./history-log.ts";

/** A life or span that began at or before the oldest commit read: History can't say when. */
export const BEFORE = -1;

/** A regular file (100644, 100755): the only entries that are lineages; symlinks and submodules never are. */
const regular = (mode: string) => mode.startsWith("100");

/** A path's life as the pass walks down: its lineage, blob, where its span ends, and whether that span is written. */
type Pending = { lineage: number; oid: string; to: number | null; written: boolean };
export type Life = { born: number; died: number | null; written: boolean };
export type Op =
  | { op: "span"; lineage: number; path: string; oid: string; from: number; to: number | null }
  | { op: "from"; lineage: number; from: number }
  | { op: "to"; lineage: number; from: number; to: number | null }
  | { op: "life"; id: number; born: number; died: number | null }
  | { op: "born"; id: number; pos: number }
  | { op: "died"; id: number; pos: number }
  | { op: "rename"; pos: number; from: number; to: number; score: number | null };
/** How a commit already written is read again, when a pass resumes on it. */
export type Replay = { lineageAt: (path: string) => number; renamedFrom: (to: number) => number | undefined };

/**
 * File lineages, worked out newest first. A lineage is a file's life at one path: a rename ends one
 * and starts the next (joined by a renames row), and a span is one blob's stay in it. `pending` holds
 * each path's life below the commit just read, whose start is still to come.
 */
export class Lives {
  pending = new Map<string, Pending>();
  ops: Op[] = [];
  private lives = new Map<number, Life>();
  private next: number;
  private load: (id: number) => Life;
  constructor(next: number, load: (id: number) => Life) {
    this.next = next;
    this.load = load;
  }

  private life(id: number): Life {
    let l = this.lives.get(id);
    if (!l) this.lives.set(id, (l = this.load(id)));
    return l;
  }
  private fresh(died: number | null): number {
    const id = this.next++;
    this.lives.set(id, { born: BEFORE, died, written: false });
    return id;
  }
  private ensure(id: number): void {
    const l = this.life(id);
    if (l.written) return;
    l.written = true;
    this.ops.push({ op: "life", id, born: l.born, died: l.died });
  }
  private span(lineage: number, path: string, oid: string, from: number, to: number | null): void {
    this.ensure(lineage);
    this.ops.push({ op: "span", lineage, path, oid, from, to });
  }

  /** One commit at `p`, after every commit above it: its new sides first (they end pending lives), then its old sides. */
  apply(p: number, entries: RawEntry[], replay?: Replay): void {
    // A mode change alone (chmod) keeps the blob: nothing to record.
    const changed = entries.filter((e) => !(e.oldOid === e.newOid && e.oldPath === e.newPath));
    const after = new Map<string, number>();
    for (const e of changed) {
      if (!regular(e.newMode)) continue;
      const kept = e.status === "M" && regular(e.oldMode);
      let lineage: number;
      if (replay) lineage = replay.lineageAt(e.newPath);
      else {
        const s = this.pending.get(e.newPath) ?? { lineage: this.fresh(null), oid: e.newOid, to: null, written: false };
        this.pending.delete(e.newPath);
        lineage = s.lineage;
        if (!kept) {
          const l = this.life(lineage);
          l.born = p;
          if (l.written) this.ops.push({ op: "born", id: lineage, pos: p });
        }
        if (s.written) this.ops.push({ op: "from", lineage, from: p });
        else this.span(lineage, e.newPath, e.newOid, p, s.to);
      }
      after.set(e.newPath, lineage);
    }
    for (const e of changed) {
      // A copy's source lives on; an added file had nothing before.
      if (!regular(e.oldMode) || e.status === "C") continue;
      const kept = e.status === "M" && regular(e.newMode);
      const to = after.get(e.newPath);
      const lineage = kept ? to! : ((e.status === "R" && to !== undefined && replay?.renamedFrom(to)) || this.fresh(p));
      this.pending.set(e.oldPath, { lineage, oid: e.oldOid, to: p, written: false });
      if (e.status === "R" && to !== undefined) {
        this.ensure(lineage);
        this.ensure(to);
        this.ops.push({ op: "rename", pos: p, from: lineage, to, score: e.score });
      }
    }
  }

  /** Writes each pending life that reaches into what was read (above `low`) as one that began at or before it. */
  flush(low: number): void {
    for (const [path, s] of this.pending) {
      if (s.written || (s.to !== null && s.to <= low)) continue;
      this.span(s.lineage, path, s.oid, BEFORE, s.to);
      s.written = true;
    }
  }

  /**
   * Joins the lives pending below newly read commits to those stored open at F (the spans the fork
   * point left open): each takes the stored lineage's id, and a path stored nowhere began at or before
   * the horizon. Says which new ids became stored ones.
   */
  join(openAt: (path: string) => { lineage: number; from: number } | undefined): Map<number, number> {
    const alias = new Map<number, number>();
    for (const [path, s] of this.pending) {
      const o = openAt(path);
      if (!o) {
        this.span(s.lineage, path, s.oid, BEFORE, s.to);
        continue;
      }
      alias.set(s.lineage, o.lineage);
      this.ops.push({ op: "to", lineage: o.lineage, from: o.from, to: s.to });
      const died = this.life(s.lineage).died;
      if (died !== null) this.ops.push({ op: "died", id: o.lineage, pos: died });
    }
    return alias;
  }
}
