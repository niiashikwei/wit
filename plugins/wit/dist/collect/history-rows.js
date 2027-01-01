/**
 * The metadata pass's rows in history.db (DATA-14): the stored positions it reads, paths and blobs
 * interned, the lives' ops written, one commit's row (its lines from the main store), each merge's side
 * commits, and the collection below the floor.
 */
                                                               
import { unreadable } from "../core/damaged.js";
import { collectBelow } from "../core/history.js";
import { commitLines, getMeta, LINES_KEY } from "../core/store.js";
import { aiProducts } from "./git.js";
import { BEFORE,                    } from "./history-lives.js";
import {                 owned, RS, US } from "./history-log.js";
import { redact } from "./parse.js";

const SIDE_FORMAT = `--format=${RS}%H${US}%P${US}%an${US}%b${US}`;

                                                                             

/** Marks blobs, by id, read (Tier 2 scanned them) or missing (git doesn't have them): with Tier 0's sizes and marks below, the one writer of `blobs`. */
export function markBlobs(db              , ids          , available                    )       {
  const mark = db.prepare("update blobs set available = ? where id = ?");
  for (const id of ids) mark.run(available, id);
}

/** Meta key: the trees Tier 0 last listed (A, B and HEAD); a GC and a read from the start clear it, so they are listed again. */
export const TREES = "meta_tier0_trees";

/** What a read of the main store gives, nothing when it meets a damaged page: that is the store's damage, not history.db's. */
function fromStore   (read         )                {
  try {
    return read();
  } catch (e) {
    if (!unreadable(e)) throw e;
    return undefined;
  }
}

/**
 * The rows of one pass over `db`. `store` is the main store, read-only, for line counts (none when
 * there is none, or a page of it is damaged: its own opener mends it, DATA-19); `git` reads git and throws when it fails.
 */
export function historyRows(db              , store                                 , git                            ) {
  // Each statement prepared once for these rows' life (a write): Tier 0 sizes 300,000 entries at xl.
  const prepared = new Map                                             ();
  const q = (sql        ) => prepared.get(sql) ?? prepared.set(sql, db.prepare(sql)).get(sql) ;
  // Line counts from ingest's read of the same commit; zeros from a partial clone are not counts.
  const counted = store ? fromStore(() => getMeta(store, LINES_KEY) === null) : false;
  const lines = (sha        ) => (counted ? fromStore(() => commitLines(store , sha)) : undefined) ?? { added: null, deleted: null };
  let ids = new Map                ();
  let blobIds = new Map                ();

  const intern = (table                   , value        , cache                     )         => {
    let id = cache.get(value);
    if (id === undefined) {
      const col = table === "paths" ? "path" : "oid";
      q(`insert into ${table} (${col}${table === "blobs" ? ", available" : ""}) values (?${table === "blobs" ? ", 'unread'" : ""}) on conflict (${col}) do nothing`).run(value);
      id = (q(`select id from ${table} where ${col} = ?`).get(value)                  ).id;
      // Kept for the pass: its own copy, never the log's chunk it was sliced from.
      cache.set(owned(value), id);
    }
    return id;
  };

  const posOf = (sha        ) => (q("select pos from commits_pos where sha = ?").get(sha)                               )?.pos;

  return {
    posOf,
    /** The newest ("max") or oldest ("min") commit stored. */
    edge: (dir               ) => (q(`select pos, sha, parent_sha from commits_pos order by pos ${dir === "max" ? "desc" : "asc"} limit 1`).get()                      ) ?? null,
    /** Ids no row uses yet: lineages and both ends of renames. */
    nextId: () =>
      ((q("select max(n) as n from (select max(id) as n from lineages union all select max(from_lineage) from renames union all select max(to_lineage) from renames)").get()                        ).n ?? 0) + 1,
    /** A stored lineage the pass goes on with (one pending below what was read, or one a resumed commit names). */
    loadLife: (id        )       => {
      const r = q("select born_pos, died_pos from lineages where id = ?").get(id)                                                 ;
      return { born: r.born_pos, died: r.died_pos, written: true };
    },
    /** The lives stored as begun at or before the oldest commit read, by path: a pass down goes on with them. */
    pendingBelow: () =>
      q(`select f.lineage, p.path, b.oid, f.to_pos from file_spans f join paths p on p.id = f.path_id join blobs b on b.id = f.blob_id where f.from_pos = ${BEFORE}`).all()                                                                           ,
    /** How a commit written at `at` is read again: the lineage at each path it wrote, and the one each rename came from. */
    replayAt: (at        ) => ({
      lineageAt: (path        ) => (q("select f.lineage from file_spans f join paths p on p.id = f.path_id where p.path = ? and f.from_pos = ?").get(path, at)                       ).lineage,
      renamedFrom: (to        ) => (q("select from_lineage from renames where pos = ? and to_lineage = ?").get(at, to)                                        )?.from_lineage,
    }),
    /** The lineage stored open at `path`, and where its span began. */
    openAt: (path        ) => {
      const o = q("select f.lineage, f.from_pos from file_spans f join paths p on p.id = f.path_id where p.path = ? and f.to_pos is null").get(path)                                                     ;
      return o && { lineage: o.lineage, from: o.from_pos };
    },

    putCommit: (c           , pos        ) => {
      const { added, deleted } = lines(c.sha);
      q(`insert or ignore into commits_pos (pos, sha, at, parent_sha, products, via_merge, subject, added, deleted, files) values (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`)
        .run(pos, c.sha, c.at, c.parents[0] ?? null, aiProducts(c.body, c.author).join(","), redact(c.subject, 72), added, deleted, c.entries.length);
    },

    /** Writes what the lives worked out, with each new id that joined a stored lineage written as that one. */
    writeOps: (ops      , alias = new Map                ()) => {
      const a = (id        ) => alias.get(id) ?? id;
      const s                                  = {
        span: q("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (?, ?, ?, ?, ?)"),
        from: q(`update file_spans set from_pos = ? where lineage = ? and from_pos = ${BEFORE}`),
        to: q("update file_spans set to_pos = ? where lineage = ? and from_pos = ?"),
        life: q("insert into lineages (id, born_pos, died_pos) values (?, ?, ?)"),
        born: q("update lineages set born_pos = ? where id = ?"),
        died: q("update lineages set died_pos = ? where id = ?"),
        rename: q("insert or replace into renames (pos, from_lineage, to_lineage, score) values (?, ?, ?, ?)"),
      };
      for (const o of ops) {
        if (o.op === "span") s.span.run(a(o.lineage), intern("paths", o.path, ids), intern("blobs", o.oid, blobIds), o.from, o.to);
        else if (o.op === "from") s.from.run(o.from, a(o.lineage));
        else if (o.op === "to") s.to.run(o.to, o.lineage, o.from);
        else if (o.op === "life") {
          if (!alias.has(o.id)) s.life.run(o.id, o.born, o.died);
        } else if (o.op === "born" || o.op === "died") s[o.op].run(o.pos, a(o.id));
        else s.rename.run(o.pos, a(o.from), a(o.to), o.score);
      }
    },

    /**
     * Each merge's side commits, from one `rev-list --parents` over `tip` down to (not into) `stop`:
     * walked from its other parents until the first-parent line (as leadFrom walks), each attributed to
     * the oldest merge that brings it in, with its products; a merge whose side commits carry some is
     * "via merge". Read now; written by the function returned, once the merges have their positions.
     */
    sides: (tip        , stop               ) => {
      const text = git(["rev-list", "--parents", "--no-color", SIDE_FORMAT, tip, ...(stop ? [`^${stop}`] : [])]);
      const by = new Map                                                 ();
      for (const rec of text.split(RS)) {
        const f = rec.split(US);
        if (f.length < 5 || !/^[0-9a-f]{40,64}$/.test(f[0] )) continue;
        by.set(f[0] , { parents: f[1] .split(" ").filter(Boolean), products: aiProducts(f.slice(3, -1).join(US), f[2]).join(",") });
      }
      const line = new Set        ();
      for (let s                     = tip; s && by.has(s); s = by.get(s) .parents[0]) line.add(s);
      return () => {
        const seen = new Set        ();
        const put = q("insert or replace into side_commits (sha, merge_pos, products) values (?, ?, ?)");
        const via = q("update commits_pos set via_merge = 1 where pos = ?");
        const merges = [...line].filter((s) => by.get(s) .parents.length > 1).map((s) => ({ sha: s, pos: posOf(s)  })).sort((x, y) => x.pos - y.pos);
        for (const m of merges) {
          const stack = by.get(m.sha) .parents.slice(1);
          while (stack.length) {
            const s = stack.pop() ;
            const c = by.get(s);
            if (!c || seen.has(s) || line.has(s)) continue;
            seen.add(s);
            put.run(s, m.pos, c.products);
            if (c.products) via.run(m.pos);
            stack.push(...c.parents);
          }
        }
      };
    },

    /** A blob's size from its object header, once: interned if it is new, kept if it was sized before. */
    sizeBlob: (oid        , size        ) => {
      q("insert into blobs (oid, size, available) values (?, ?, 'unread') on conflict (oid) do update set size = excluded.size where blobs.size is null").run(oid, size);
    },
    /** A blob git doesn't have (a partial clone's): known missing, never fetched. */
    markMissing: (oid        ) => {
      q("update blobs set available = 'missing' where oid = ?").run(oid);
    },

    /** A read done: the ids interned for it are let go (at xl, 100,000 paths and 120,000 blobs, 18 MB the job held), asked of history.db again by the next. */
    release: () => {
      ids = new Map();
      blobIds = new Map();
    },

    /**
     * Collects every row below `floor` (positions never change). Paths are never collected; blobs are, so
     * their ids are read again, and Tier 0's trees are listed again for the blobs only a tree held.
     */
    collect: (floor        ) => {
      collectBelow(db, floor);
      q("delete from meta where key = ?").run(TREES);
      db.exec("pragma incremental_vacuum");
      blobIds = new Map();
    },
  };
}
