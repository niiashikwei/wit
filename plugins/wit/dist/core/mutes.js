/**
 * The mutes the user chose (ARCH-31), kept in the main store's `mutes` table (KEPT: a store rebuild
 * keeps them). A mute is a flag's key, its rule id, subject paths and symbol owner/name, with the sha
 * it was muted at: never a lineage id or fid. Each write is one transaction that raises `overlay:seq`
 * (History's inputs_version) only when it changed a row.
 */
                                                
import { raiseOverlay } from "./store.js";

/** What a mute names: the flag's rule id, its subject paths, and its symbol's owner and name (none for a file's flag). */
                                                                                                   
/** A mute as kept: its key, the sha it was muted at (null before git was read) and when. */
                                                                

/** A count with its muted share: "3 (1 muted)", or "3" with none muted (a muted flag still counts). */
export const countLabel = (n        , muted        )         => (muted ? `${n} (${muted} muted)` : String(n));

/** A key as one text, so keys compare by value. */
export const keyText = (k         )         => JSON.stringify([k.rule, k.paths, k.owner ?? "", k.name ?? ""]);

                                                                                                           

/** Every mute, oldest first. */
export function readMutes(db              )         {
  const rows = db.prepare("select rule_id, paths, owner, name, sha, at from mutes order by at, rule_id, paths, owner, name").all()         ;
  return rows.map((r) => ({ rule: r.rule_id, paths: JSON.parse(r.paths)            , owner: r.owner || null, name: r.name || null, sha: r.sha, at: r.at }));
}

/** Runs `write` in one transaction, raising overlay:seq when it changed a row; says whether it did. */
function changing(db              , write              )          {
  db.exec("begin immediate");
  try {
    const changed = write() > 0;
    if (changed) raiseOverlay(db);
    db.exec("commit");
    return changed;
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

/** A key as the table's key columns hold it (rule_id, paths, owner, name): paths as JSON, no symbol as ''. */
const columns = (k         )                                   => [k.rule, JSON.stringify(k.paths), k.owner ?? "", k.name ?? ""];

/** Mutes `key` at `sha`; false when it was muted already (that mute is kept as it was). */
export function addMute(db              , key         , sha               , at        )          {
  const add = db.prepare("insert into mutes (rule_id, paths, owner, name, sha, at) values (?, ?, ?, ?, ?, ?) on conflict do nothing");
  return changing(db, () => Number(add.run(...columns(key), sha, at).changes));
}

/** Unmutes each of `keys`; false when none was muted. */
export function removeMutes(db              , keys                    )          {
  const del = db.prepare("delete from mutes where rule_id = ? and paths = ? and owner = ? and name = ?");
  return changing(db, () => keys.reduce((n, k) => n + Number(del.run(...columns(k)).changes), 0));
}
