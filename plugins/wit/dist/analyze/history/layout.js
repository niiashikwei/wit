/**
 * History's layout at a commit, from Tier 0's rows (plan §0, DATA-15): the files whose span is open at `pos`, kept to
 * the one layout universe (analyze/code/universe.ts) that Now's Map keeps HEAD's tree to, each sized by its blob's
 * bytes up to `cap`, in path order, so on a clean HEAD it is Now's Map's file set (collect/headtree.ts) and the two
 * lay out alike. A blob not sized (git doesn't have it) is left out, as Now's `ls-tree -l` leaves it. History doesn't
 * read `.gitattributes`, so a file marked generated only there is Now's difference. Read only.
 */
                                                
import { inUniverse } from "../code/universe.js";
import { fileRowsAt } from "./fold.js";

/** The files History lays out at `pos`: path and bytes (at most `cap`), by path. */
export function layoutFilesAt(db              , pos        , cap        )                                    {
  const size = db.prepare("select size from blobs where id = ?");
  return fileRowsAt(db, pos)
    .filter((f) => inUniverse(f.path))
    .map((f) => ({ path: f.path, bytes: (size.get(f.blob)                           ).size }))
    .filter((f)                                       => f.bytes !== null)
    .map((f) => ({ path: f.path, bytes: Math.min(f.bytes, cap) }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}
