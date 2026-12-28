/**
 * Tier 2 in the filler's work (DATA-15): once Tier 0 holds the default range, the fold runs from its A,
 * a piece at a time: the blobs the next commits need scanned (at most 200 a piece, read with
 * `cat-file --batch`), then as many commits folded as the piece's 50 ms allow. The background step folds to the tip, a request to the
 * range's B; the job's last piece drops the scans an older HISTORY_SCAN_VERSION left. A flag request
 * (payload `{flag: fid}`) then folds backward from A, a segment at a time onto the fold's base (a seam),
 * each `blameSpan` commits or as many as are folded already (so the segments double), until the flag's
 * blame is exact or the horizon is reached. Before each piece
 * the free space beside history.db is checked (`statfsSync`): under MIN_FREE_BYTES the fill stops as
 * `disk_full` rather than fail half-written.
 */
import { statfsSync } from "node:fs";
import { dirname } from "node:path";
                                                
import { blameOf } from "../analyze/history/blame.js";
import { folder, nextSegment } from "../analyze/history/fold.js";
import { FOLD_BASE } from "../analyze/history/fold-rows.js";
import { getMeta } from "../core/store.js";
                                                
                                            
import { FillBlocked } from "./fillBlocked.js";
import { catBlobs } from "./gitrun.js";
import { dropOldScans, scanPiece, schemaText } from "./history-scan.js";
                                                                  

/** Commits a flag request's first segment folds backward from A; later ones fold as many as are folded already. */
export const BLAME_SPAN = 32;

/** The free space Tier 2 needs beside history.db: PERF-8's WAL ceiling. */
export const MIN_FREE_BYTES = 64 * 1024 * 1024;

/** The bytes free to this process on the file system holding `db`'s file; null for a database in memory. */
export function freeBytesBeside(db              )                {
  const file = db.location();
  if (file === null) return null;
  const s = statfsSync(dirname(file));
  return s.bavail * s.bsize;
}

/** Tier 2's pieces over `d`, with the default range as `rangeOf` gives it (Tier 0's `currentRange`). */
export function tier2(d           , rangeOf                                         ) {
  const { db, root } = d;
  const read = d.readBlobs ?? ((oids) => catBlobs(root, oids));
  // The schema replay reads the texts a schema reader keeps (ARCH-35), through the same reader.
  const fold = folder(db, d.cfg, { text: schemaText(db, read) });
  const free = d.freeBytes ?? (() => freeBytesBeside(db));
  const need = d.minFreeBytes ?? MIN_FREE_BYTES;
  return {
    next(job     , limits        )        {
      const left = free();
      if (left !== null && left < need) throw new FillBlocked("disk_full", `only ${left} bytes of disk free beside history.db; History's fold needs ${need}`);
      const range = rangeOf(limits);
      if (!range) return { done: true };
      const tip = (db.prepare("select max(pos) as n from commits_pos").get()                 ).n;
      const piece = (s                               )               =>
        s.kind === "scan" ? { done: false, write: scanPiece(db, s.needs, read).write } : s.kind === "folds" ? { done: false, write: s.write } : null;
      const forward = piece(fold.steps(range.from.pos, job.kind === "background" ? tip : range.to.pos));
      if (forward) return forward;
      // A range asked for that starts below the fold's base: fold backward, a segment at a time, until the base reaches its start.
      const asked = askedFrom(db, job);
      if (asked !== null && asked < Number(getMeta(db, FOLD_BASE))) {
        const seg = nextSegment(db, range.from.pos, d.blameSpan ?? BLAME_SPAN);
        return piece(fold.steps(seg.from, seg.to)) ;
      }
      const flag = typeof job.payload.flag === "string" ? job.payload.flag : null;
      const blame = flag === null ? null : blameOf(db, flag, range.to.pos, { A: range.from.pos, reading: true });
      if (blame?.blame === "bounded" && !blame.horizon) {
        const seg = nextSegment(db, range.from.pos, d.blameSpan ?? BLAME_SPAN);
        return piece(fold.steps(seg.from, seg.to)) ;
      }
      return { done: true, write: () => dropOldScans(db) };
    },
  };
}

/** The start of the range a range intent asks for, by position; null for any other job, or a start History doesn't hold. */
function askedFrom(db              , job     )                {
  const range = job.kind === "intent" ? (job.payload.range                                  ) : undefined;
  if (typeof range?.from !== "string") return null;
  return (db.prepare("select pos from commits_pos where sha = ?").get(range.from)                               )?.pos ?? null;
}
