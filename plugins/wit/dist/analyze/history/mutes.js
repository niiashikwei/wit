/**
 * Mutes in History (ARCH-31, §4 Mute): a mute, kept in the main store by its key and the sha it was
 * muted at, resolves to a fid through the files at that commit: its paths name file identities there,
 * whose flags the fold keeps under fids that follow renames and moves. So a mute survives a rename and
 * a History rebuild (the fids are minted again, the key is not), and reads "mute target gone" once its
 * commit has left the chain. Reads only.
 */
                                                
import { getMeta } from "../../core/store.js";
import { GONE, keyOf,                                         } from "../mutes.js";
import { keyText } from "../../core/mutes.js";
import { stateAt } from "./facts.js";
import { FOLD_BASE, FOLDED } from "./fold-rows.js";
import { filesAt } from "./fold.js";

/** The commit History holds at a SHA or its prefix (7 to 64 hex characters), or null. */
export function commitAt(history              , hex        )                                      {
  const h = hex.toLowerCase();
  return (history.prepare("select pos, sha from commits_pos where sha >= ? and sha < ? order by sha limit 1").get(h, `${h}g`)                                            ) ?? null;
}

/** Whether the fold holds every flag at `pos`: it started at or below it and has folded past it. */
export function foldedAt(history              , pos        )          {
  const [base, folded] = [getMeta(history, FOLD_BASE), getMeta(history, FOLDED)];
  return base !== null && folded !== null && Number(base) <= pos && pos <= Number(folded);
}

/** The flags held at `pos`, each with its fid and its key read through the files there. */
export function keysAt(history              , pos        )                                  {
  const paths = filesAt(history, pos);
  return stateAt(history, pos).map((f) => ({ fid: f.fid, key: keyOf(f, (k) => paths.get(k) ) }));
}

                                                                       
/** A commit's flags by key text (to their fids), or why it has none to read: not folded yet, or gone. */
                                                      

/**
 * Each mute resolved, given what its commit holds (`flagsAt`, by the mute's sha: null when it was muted
 * before git was read): "muted" with its flag's fid when that flag is there, else that commit's state,
 * or "mute target gone" when its flag isn't there. `fids`: the flags muted. Pure.
 */
export function resolveEach(mutes                 , flagsAt                          )                                           {
  const out = mutes.map((m)           => {
    const flags = m.sha === null ? GONE : flagsAt(m.sha);
    if (typeof flags === "string") return { ...m, state: flags, fid: null };
    const fid = flags.get(keyText(m)) ?? null;
    return { ...m, state: fid ? "muted" : GONE, fid };
  });
  return { fids: new Set(out.flatMap((m) => (m.fid ? [m.fid] : []))), mutes: out };
}

/**
 * Each mute resolved in History (resolveEach): a commit's flags are those held there, read through its
 * files; "pending" while History hasn't folded it (or doesn't hold it yet, while the main store still
 * does); "mute target gone" when neither holds it (amended away).
 */
export function resolveMutes(history              , store              , mutes                 )                                           {
  const known = store.prepare("select 1 from commits where sha = ?");
  const at = new Map                 ();
  return resolveEach(mutes, (sha) => {
    const hit = at.get(sha);
    if (hit) return hit;
    const c = commitAt(history, sha);
    const out = !c ? (known.get(sha) ? "pending" : GONE) : !foldedAt(history, c.pos) ? "pending" : new Map(keysAt(history, c.pos).map((f) => [keyText(f.key), f.fid]));
    at.set(sha, out);
    return out;
  });
}

const short = (sha        ) => sha.slice(0, 7);

/**
 * What muting History's flag `fid` at the commit `at` names keeps: its key read through the files there,
 * and that commit's full sha; or, when a mute already resolves to that fid (made under its paths before a
 * rename), that mute, so muting it again changes nothing. A string says why there is none: History
 * doesn't hold the commit, hasn't folded it, or has no such flag there.
 */
export function muteTarget(history              , store              , mutes                 , fid        , at        )                                                {
  const c = commitAt(history, at);
  if (!c) return `History doesn't hold commit ${at}`;
  if (!foldedAt(history, c.pos)) return `History hasn't read ${short(c.sha)} yet: ask again soon`;
  const f = keysAt(history, c.pos).find((x) => x.fid === fid);
  if (!f) return `no flag ${fid} at ${short(c.sha)}`;
  const kept = resolveMutes(history, store, mutes).mutes.find((m) => m.fid === fid);
  return kept ? { key: kept, sha: kept.sha } : { key: f.key, sha: c.sha };
}

/** The mutes that resolve to History's flag `fid` (every one, so a mute made under a file's old paths goes too). */
export function mutesOfFid(history              , store              , mutes                 , fid        )             {
  return resolveMutes(history, store, mutes).mutes.filter((m) => m.fid === fid);
}
