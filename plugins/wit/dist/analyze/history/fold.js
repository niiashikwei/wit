/**
 * The fold (DATA-15): History's derived rows, commit by commit forward from a base, from the metadata
 * pass's `file_spans` and Tier 2's blob scans.
 *
 * - Files are named by their identity: a lineage's first ancestor through `renames`, so a file keeps its
 *   id across renames and moves.
 * - `edge_spans`: each file's imports (as its scan wrote them) resolved against that commit's file set and
 *   config (the root's tsconfig.json paths, go.mod module, the Python roots) by the edge index, which
 *   re-resolves only what a commit can change.
 * - `symbol_spans` and `symbol_lineages`: each function's identity, matched in two stages (identity.ts)
 *   over the files whose blob (or scan key) the commit changed, the rest carried over. A span is one
 *   function's stay in one blob, under one name and owner, in one file; a lineage is its life, born in
 *   `file_lineage` and moved, renamed or extracted under the same id.
 * - `finding_spans` (findings.ts): complexity over the limit, rechecked for the files the commit
 *   changed; hubs, rechecked for the dirty set and its neighbours; file cycles, from the file graph's
 *   components kept incrementally (scc.ts), a changed one inheriting its predecessor's fid.
 * - `finding_events` (events.ts): git-proxy TDD, guardrails and the design breach, for each commit
 *   past the base, read from what it changed, the files' last changes and the import graph; a merge
 *   that brings in one side commit has that commit's, under its sha, and any other merge none.
 * - `module_finding_spans`, under the module key (the source root and depth pinned from HEAD, and the
 *   config hash): module cycles, the components of the module graph the file edges collapse to, kept the
 *   same way, inheriting by Jaccard over their modules' file lineages; and layering rule breaks,
 *   rechecked for the edges the commit opened or closed and every edge of a file it changed. A new key
 *   (HEAD's depth or the rules changed) folds again from the base.
 *
 * Each commit is one step, and its writes, with meta `folded_pos`, are one transaction: a commit is
 * folded only once every blob it needs is scanned (the step asks for them instead), and its dirty set is
 * exactly the files it touched (added, removed, edited or moved) and both ends of every edge it opened or
 * closed. The folder keeps the state at `folded_pos` in memory and checks it against meta at each step: a
 * write rolled back or never made, a filler started again, or a rewrite that clamped `folded_pos` rebuilds
 * it from the rows at `folded_pos`. A `folded_pos` below the base, or a base earlier than the one folded,
 * folds again from the base.
 */
                                                
                                                      
import { getMeta } from "../../core/store.js";
import { advancer,                              emptyState,                         } from "./advance.js";
import {                  FOLD_BASE, FOLDED, MODULE_KEY,                 SEAM_BASE, SEAM_POS,                startFold, startSegment, writeCommit, writeSeam } from "./fold-rows.js";
import {            scanKey, scanOf, staleOf,                 } from "./scans.js";
import { SCAN_PASS } from "./detectors.js";
import {                           configAt,            edgeIndex, configAfter } from "./edges.js";
                                        
import { complexityAt,             moduleKey, RULES } from "./findings.js";
import { modulesAt } from "./module-sweep.js";
import { memberKey, sccIndex } from "./scc.js";
import { detectorRead, openEntities } from "./entity-read.js";
import { emptyEntities } from "./entity-fold.js";
                                      

export { FOLD_BASE, FOLDED, MODULE_KEY, SEAM_BASE, SEAM_POS };
/** What a fold reads beyond history.db: a file's text, for the schema replay (none read without it). */
                                                               

/** Blobs one scan step asks for, at most, past the next commit's own. */
const AHEAD = 200;
                                                                                                    
                  
                    
                                   
                                                                      

/** Each lineage's identity: its first ancestor through `renames` (memoized; made again with the state). */
export function identities(db              ) {
  const parent = db.prepare("select from_lineage from renames where to_lineage = ?");
  const memo = new Map                ();
  const of = (lineage        )         => {
    let id = memo.get(lineage);
    if (id === undefined) {
      const r = parent.get(lineage)                                        ;
      id = r ? of(r.from_lineage) : lineage;
      memo.set(lineage, id);
    }
    return id;
  };
  return of;
}

const FILES = "select f.lineage, p.path, f.blob_id as blob, b.oid, b.available = 'missing' as missing from file_spans f join paths p on p.id = f.path_id join blobs b on b.id = f.blob_id";
const asFile = (r                         )         => ({ lineage: r.lineage          , path: r.path          , blob: r.blob          , oid: r.oid          , missing: !!r.missing });
const filesWhere = (db              , where        , ...args          ) => db.prepare(`${FILES} where ${where} order by f.from_pos, f.lineage`).all(...args).map(asFile);
const live = "f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?)";

/** The files at `pos`, each by its identity, with its path and blob. */
export function fileRowsAt(db              , pos        )                              {
  const id = identities(db);
  return filesWhere(db, live, pos, pos).map((f) => ({ ...f, id: id(f.lineage) }));
}

/** The files at `pos`, by identity. */
export function filesAt(db              , pos        )                      {
  const id = identities(db);
  return new Map(filesWhere(db, live, pos, pos).map((f) => [id(f.lineage), f.path]));
}

/**
 * The paths at `pos` of some files, by identity: each read through its own lineages alone (those renames lead
 * to from it, whose first ancestor it is), where `filesAt` reads every file there (100,000 on xl).
 */
export function pathsOf(db              , ids                   , pos        )                      {
  const id = identities(db);
  const rows = db
    .prepare(
      `with recursive line (id, lineage) as (select value, value from json_each(?) union select line.id, r.to_lineage from renames r join line on r.from_lineage = line.lineage)
       select line.id, f.lineage, p.path from line join file_spans f on f.lineage = line.lineage join paths p on p.id = f.path_id
       where ${live} order by f.from_pos, f.lineage`,
    )
    .all(JSON.stringify(ids), pos, pos)                                                   ;
  return new Map(rows.filter((r) => id(r.lineage) === r.id).map((r) => [r.id, r.path]));
}

/** The edges at `pos`, with their ends' paths. */
export function edgesAt(db              , pos        )                                          {
  const paths = filesAt(db, pos);
  return (db.prepare("select src, dst from edge_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by src, dst").all(pos, pos)          ).map((e) => ({
    src: e.src,
    dst: e.dst,
    from: paths.get(e.src) ,
    to: paths.get(e.dst) ,
  }));
}

/** The functions at `pos`: each one's lineage, file and path, owner, name and kind. */
export function symbolsAt(db              , pos        ) {
  const paths = filesAt(db, pos);
  const rows = db
    .prepare("select symbol_lineage as lineage, file_lineage as file, owner, name, kind from symbol_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by symbol_lineage")
    .all(pos, pos)                                                                                         ;
  return rows.map((r) => ({ ...r, path: paths.get(r.file)  }));
}

                                                                                               
/** The state findings open at `pos`, each with its attrs read. */
export function findingsAt(db              , pos        )                                                    {
  const rows = db.prepare("select fid, family, rule, severity, attrs_json from finding_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by fid").all(pos, pos)         ;
  return rows.map((r) => ({ fid: r.fid, family: r.family, rule: r.rule, severity: r.severity, attrs: r.attrs_json, subjects: JSON.parse(r.attrs_json) }));
}
/** The module findings open at `pos` under the module key in meta, each with its attrs read. */
export function moduleFindingsAt(db              , pos        )                                                    {
  const key = getMeta(db, MODULE_KEY);
  if (key === null) return [];
  const [root, depth, hash] = JSON.parse(key)                            ;
  const rows = db
    .prepare("select fid, family, rule, severity, attrs_json from module_finding_spans where root = ? and depth = ? and config_hash = ? and from_pos <= ? and (to_pos is null or to_pos > ?) order by fid")
    .all(root, depth, hash, pos, pos)         ;
  return rows.map((r) => ({ fid: r.fid, family: r.family, rule: r.rule, severity: r.severity, attrs: r.attrs_json, subjects: JSON.parse(r.attrs_json) }));
}

/**
 * The backward fold's next segment, folding from `from` onto the fold's base (`to`): the segment under
 * way, else the `span` commits before the base or, once more than that is folded from `A`, as many as are
 * (so each segment doubles what is folded), never below the first commit History holds.
 */
export function nextSegment(db              , A        , span        )                               {
  const s = Number(getMeta(db, FOLD_BASE));
  const seam = getMeta(db, SEAM_BASE);
  const floor = (db.prepare("select min(pos) as n from commits_pos").get()                 ).n;
  return { from: seam !== null ? Number(seam) : Math.max(floor, s - Math.max(span, A - s)), to: s };
}

/** Where the fold and its seam are (meta), or will be once the steps before are written. */
                                                                                                                              
/** Whether the fold starts again from the base: nothing folded, folded below its base, or under another module key. */
const fresh = (c        , now        ) => c.folded === null || c.from === null || c.folded < c.from || c.key !== now;
                                                                             

                     

/**
 * A folder over history.db: `step` works out the next commit's fold (or what to scan first), with the
 * module sweep under `cfg`'s rules and depth, and entities from each blob's detector output (and, with
 * `opts.text`, the schema replay over the files' texts).
 */
export function folder(db              , cfg                                  = { architecture: { depth: null, rules: [] } }, opts           = {}) {
  let state               = null;
  const num = (key        ) => {
    const v = getMeta(db, key);
    return v === null ? null : Number(v);
  };
  const scanned = (f        )                         => {
    const key = scanKey(f.path);
    return key === null || f.missing ? undefined : scanOf(db, f.blob, key);
  };
  const needs = (files          )         =>
    files.filter((f) => scanKey(f.path) !== null && !f.missing && staleOf(db, f.blob, scanKey(f.path) ) !== null).map((f) => ({ blob: f.blob, oid: f.oid, path: f.path }));
  /** A need scanned, or found missing, since it was listed. */
  const gone = db.prepare("select available = 'missing' as gone from blobs where id = ?");
  const settled = (n      ) => staleOf(db, n.blob, scanKey(n.path) ) === null || !!(gone.get(n.blob)                    ).gone;
  /** The file rows and the tip as they are: a list of needs is kept only while they are as they were. */
  const rows = db.prepare("select (select count(*) from file_spans) as n, (select max(rowid) from file_spans) as m, (select sha from commits_pos order by pos desc limit 1) as tip");
  let kept                                       = null;
  /**
   * The needs of the files at a base. Its blobs take many scan pieces, and reading every file there for each
   * (100,000 at xl's base) made Tier 2 quadratic (PERF-8): so the list one read gives is kept, and each later
   * call drops from its front what has been scanned or found missing since. An emptied list is read again in
   * full, so a fold never starts on a kept one; another base, or changed file rows or tip, read it again too.
   */
  const needsAt = (pos        )         => {
    const key = JSON.stringify([pos, rows.get()]);
    if (kept?.key === key) {
      let i = 0;
      while (i < kept.left.length && settled(kept.left[i] )) i++;
      kept.left = kept.left.slice(i);
      if (kept.left.length) return kept.left;
    }
    kept = { key, left: needs(filesWhere(db, live, pos, pos)) };
    return kept.left;
  };
  const { code, hubOf, treeOf, matchFunctions, settleFindings, settleEntities, rebuildEntities, eventsAt: eventsOf } = advancer(scanned, { readOf: (f) => detectorRead(db, f.blob), text: opts.text });
  const imports = (f        ) => code(f)?.imports.map((i) => ({ spec: i.spec, kind: i.kind })) ?? [];
  /** The config file at `path` among `files`, as its scan read it (null: none, or not scanned). */
  const configIn = (files                     ) => (path        ) => {
    let f                    ;
    for (const g of files.values()) {
      if (g.path !== path) continue;
      f = g;
      break;
    }
    const s = f ? scanned(f) : undefined;
    return s && "config" in s ? s.config : null;
  };
  const pathsIn = function* (files                     ) {
    for (const f of files.values()) yield f.path;
  };
  const configOf = (files                     )         => configAt(pathsIn(files), configIn(files));

  /** The module key HEAD gives (the tip History holds), worked out once per tip commit: a rewrite can leave as many commits with another tip. */
  let keyed                                   = null;
  const keyNow = ()      => {
    const tip = db.prepare("select pos, sha from commits_pos order by pos desc limit 1").get()                                ;
    if (keyed?.sha !== tip.sha) keyed = { sha: tip.sha, key: moduleKey([...filesAt(db, tip.pos).values()], cfg) };
    return keyed.key;
  };
  // The scan pass's signature is part of the key: a fold made under another scan pass (an older Wit's) is made again.
  const keyText = (k     ) => JSON.stringify([k.root, k.depth, k.hash, SCAN_PASS]);

  /**
   * What the events up to `at` leave, from the rows: each live file's last blob change (the base at the
   * earliest), and the code whose last change was a no-test event no test-after has answered.
   */
  const seenAt = (at        , base        , id                             , files                     )       => {
    const last = new Map                ();
    const blob = new Map                ();
    for (const r of db.prepare("select lineage, blob_id as blob, from_pos as pos from file_spans where from_pos <= ? order by from_pos").all(at)                                                    ) {
      const i = id(r.lineage);
      if (blob.get(i) !== r.blob) last.set(i, Math.max(base, r.pos));
      blob.set(i, r.blob);
    }
    for (const i of last.keys()) if (!files.has(i)) last.delete(i);
    const noTest = new Map                ();
    const rows = db
      .prepare("select e.rule, e.pos, s.lineage from finding_events e join finding_event_subjects s on s.event_id = e.id where e.rule in ('no-test', 'test-after') and e.pos <= ? order by e.pos")
      .all(at)                                                    ;
    for (const r of rows) {
      if (r.rule === "test-after") noTest.delete(r.lineage);
      else if (last.get(r.lineage) === r.pos) noTest.set(r.lineage, r.pos);
    }
    return { last, noTest };
  };

  /** The state at `at`, from the rows there. */
  const rebuild = (at        , base        )        => {
    const id = identities(db);
    const files = new Map(filesWhere(db, live, at, at).map((f) => [id(f.lineage), f]));
    const config = configOf(files);
    const fns = new Map                  ();
    for (const r of db.prepare("select symbol_lineage as l, file_lineage as f, fn_idx as i from symbol_spans where from_pos <= ? and (to_pos is null or to_pos > ?)").all(at, at)                                         ) {
      const list = fns.get(r.f) ?? [];
      list[r.i] = r.l;
      fns.set(r.f, list);
    }
    const next = ((db.prepare("select max(id) as n from symbol_lineages").get()                        ).n ?? 0) + 1;
    const index = edgeIndex([...files].map(([i, f]) => ({ id: i, state: { path: f.path, imports: imports(f) } })), config);
    const edges = index.edges();
    const graph = sccIndex        (edges.map((e) => [e.src, e.dst]));
    const open = new Map(findingsAt(db, at).map(({ fid, family, rule, severity, attrs }) => [fid, { family, rule, severity, attrs }]));
    const fileCycles = new Map(findingsAt(db, at).filter((r) => r.rule === RULES.fileCycle.rule).map((r) => [memberKey(r.subjects.members            ), r.fid]));
    const cycles = new Map(graph.cyclic().map((c) => [c.id, fileCycles.get(memberKey(c.members)) ]));
    const complexity = new Map([...files].map(([i, f]) => [i, complexityAt(i, f.path, code(f), fns.get(i) ?? []).map((x) => x.fid)]));
    const fids = (db.prepare("select fid from finding_spans where fid like 's%' union select fid from module_finding_spans where fid like 's%'").all()                     ).map((r) => Number(r.fid.slice(1)));
    // The module sweep's state, as a sweep of every file and edge would leave it, its fids from the rows.
    const modules = modulesAt(keyNow(), cfg.architecture.rules, treeOf(files, graph), files.keys(), edges, moduleFindingsAt(db, at));
    const s        = {
      at, id, files, index, config: JSON.stringify(config), fns, next, graph, cycles, open, complexity, hubs: new Set(), modules, cycleNext: Math.max(0, ...fids) + 1,
      seen: seenAt(at, base, id, files), entities: emptyEntities(),
      ages: new Map(),
    };
    for (const c of files.keys()) if (hubOf(s, c) !== null) s.hubs.add(c);
    rebuildEntities(s, openEntities(db, at));
    // Each code file's line ages: its newest row at or before `at`.
    const age = db.prepare("select runs from line_age where lineage = ? and pos_b <= ? order by pos_b desc limit 1");
    for (const [i, f] of files) {
      const row = code(f) && (age.get(i, at)                                );
      if (row) s.ages.set(i, JSON.parse(row.runs)         );
    }
    return s;
  };

  /** The events of commit `pos`, from its rows: its sha and subject, and the side commits it merges. */
  const eventsAt = (s       , pos        , changed         , base         ) => {
    const c = db.prepare("select sha, subject from commits_pos where pos = ?").get(pos)                                           ;
    const at           = { pos, ...c, sides: (db.prepare("select sha from side_commits where merge_pos = ? limit 2").all(pos)                     ).map((r) => r.sha) };
    return eventsOf(s, at, changed, base);
  };

  /**
   * One commit's fold over `state`, advanced to `pos` in memory: `before` the files it changed as they
   * were (null: added), `after` as they are (null: removed). `seam`, when folding an earlier segment up
   * to the fold's base s, is s: the segment's rows are open while their end is s (the fold's own while
   * it is null), so they never touch the fold's.
   */
  const advance = (s       , pos        , changed         , base         , seam               , cur        ) => {
    const changes_           = [];
    for (const [id, { after }] of changed) {
      changes_.push({ id, state: after && { path: after.path, imports: imports(after) } });
      if (after) s.files.set(id, after);
      else s.files.delete(id);
    }
    const moves = [...changed.values()].map(({ before, after })                                 => [before?.path ?? null, after?.path ?? null]);
    const config = configAfter(JSON.parse(s.config)          , moves, () => pathsIn(s.files), configIn(s.files));
    const cfgText = JSON.stringify(config);
    const { opened, closed } = s.index.update(changes_, cfgText !== s.config ? config : null);
    s.config = cfgText;
    const fns = matchFunctions(s, changed, { pos, base });
    s.at = pos;
    const ents = settleEntities(s, changed);
    // The files a changed mount reaches are dirty too (§3): their routers' paths changed.
    const dirty = new Set([...changed.keys(), ...[...opened, ...closed].flatMap((e) => [e.src, e.dst]), ...ents.reached]);
    const findings = settleFindings(s, changed, opened, closed, dirty);
    const key = s.modules.key;
    const { sha, events } = eventsAt(s, pos, changed, base);

    const rows             = { pos, sha, seam, key, opened, closed, ...fns, ...findings, events, entities: ents.entities, mounts: ents.mounts };
    const next         = seam === null
      ? { ...cur, folded: pos, ...(base ? { from: pos, key: keyText(key), seam: null, seamPos: null } : {}) }
      : { ...cur, seam: base ? pos : cur.seam, seamPos: pos };
    const fold       = {
      kind: "fold",
      pos,
      dirty: [...dirty].sort((a, b) => a - b),
      cur: next,
      write: () => {
        if (base && seam === null) startFold(db, pos, keyText(key));
        if (base && seam !== null) startSegment(db, pos, seam);
        writeCommit(db, rows);
      },
    };
    return { fold, rows };
  };

  /**
   * The seam at `s`, the fold's base, once the segment from `seamBase` reaches s − 1: the commit at s
   * folded from the segment in memory, whose symbols and cycles there are matched to the fold's own at s
   * (the same function at the same place, the same members), so the segment's ids that reach s adopt
   * those; fold-rows' `writeSeam` writes it.
   */
  const join = (seg       , s        , seamBase        , changed         , cur        )       => {
    const { fold, rows } = advance(seg, s, changed, false, s, cur);
    const plan = ()           => {
      // Symbols: the segment's lineage at each function's place at s, and the fold's.
      const ours = new Map((db.prepare("select symbol_lineage as l, file_lineage as f, fn_idx as i from symbol_spans where from_pos = ?").all(s)                                         ).map((r) => [`${r.f}:${r.i}`, r.l]));
      const symbols                     = [];
      for (const [file, lineages] of seg.fns) lineages.forEach((x, i) => symbols.push([x, ours.get(`${file}:${i}`) ]));
      // Cycles: the segment's fid of each component at s, and the fold's.
      const cycles                     = [];
      const match = (table                                     , rows                                                      , field        , comps                                                , fids                     ) => {
        const theirs = new Map(rows.filter((r) => field in r.subjects).map((r) => [memberKey(r.subjects[field]                       ), r.fid]));
        for (const c of comps) cycles.push({ table, from: fids.get(c.id) , to: theirs.get(memberKey(c.members))  });
      };
      match("finding_spans", findingsAt(db, s), "members", seg.graph.cyclic(), seg.cycles);
      match("module_finding_spans", moduleFindingsAt(db, s), "modules", seg.modules.graph.cyclic(), seg.modules.cycles);
      return { s, base: seamBase, symbols, cycles, sha: rows.sha, events: rows.events, changes: rows.changes };
    };
    const write = () => {
      writeSeam(db, plan());
      // The fold's state at its folded_pos read what the events at its old base knew: read it again.
      state = null;
    };
    return { ...fold, cur: { ...cur, from: seamBase, seam: null, seamPos: null }, write, joined: true };
  };

  /** The blobs `want` (the next commit's) and, after them, those of the commits up to `to`, at most AHEAD in all. */
  const ahead = (want        , pos        , to        )       => ({
    kind: "scan",
    needs: [...want, ...needs(filesWhere(db, "f.from_pos > ? and f.from_pos <= ?", pos, to))].slice(0, Math.max(want.length, AHEAD)),
  });

  /** The files commit `pos` changed, against `st`'s: as they were (null: added) and are (null: removed). */
  const changesAt = (st       , pos        , started          ) => {
    const changed = new Map                                                         ();
    for (const f of filesWhere(db, "f.to_pos = ?", pos)) changed.set(st.id(f.lineage), { before: st.files.get(st.id(f.lineage)) , after: null });
    for (const f of started) {
      const id = st.id(f.lineage);
      changed.set(id, { before: st.files.get(id) ?? null, after: f });
    }
    return changed;
  };
  /** A state with nothing folded: its ids from 1 for a fold made again (its rows go), above any History holds for a segment. */
  const blank = (pos        , key     , again         )        => {
    const most = (q        ) => (again ? 0 : ((db.prepare(q).get()                        ).n ?? 0));
    return emptyState(
      pos, identities(db), configOf(new Map()), key, cfg.architecture.rules,
      most("select max(id) as n from symbol_lineages") + 1,
      most("select max(cast(substr(fid, 2) as integer)) as n from (select fid from finding_spans union select fid from module_finding_spans) where fid like 's%'") + 1,
    );
  };

  /** The state of the segment being folded onto the fold's base. */
  let segment               = null;

  /**
   * The step after `cur` folding from `base` to `to`: the fold made again from `base` when it must be;
   * a segment from `base` folded onto the fold's base s when `base` is earlier, up to `to` and, once it
   * reaches s − 1, its seam at s; then the fold on from folded_pos to `to`.
   */
  const after = (base        , to        , cur        )              => {
    const last = (db.prepare("select max(pos) as n from commits_pos").get()                        ).n;
    if (last === null) return { kind: "done" };
    const now = keyNow();
    const end = Math.min(to, last);

    if (fresh(cur, keyText(now))) {
      if (base > end) return { kind: "done" };
      const want = needsAt(base);
      if (want.length) return ahead(want, base, to);
      const files = filesWhere(db, live, base, base);
      state = blank(base, now, true);
      segment = null;
      return advance(state, base, new Map(files.map((f) => [state .id(f.lineage), { before: null, after: f }])), true, null, cur).fold;
    }
    const s = cur.from ;
    if (base < s) {
      // A segment under way from at or before `base` goes on; any other starts again from `base`.
      const going = cur.seam !== null && cur.seam <= base && cur.seamPos !== null;
      const pos = going ? cur.seamPos  + 1 : base;
      if (pos <= Math.min(end, s - 1) || pos === s) {
        const started = filesWhere(db, pos === base && !going ? live : "f.from_pos = ?", ...(pos === base && !going ? [pos, pos] : [pos]));
        const stale = going && (!segment || segment.at !== pos - 1);
        const want = needs([...(stale ? filesWhere(db, live, pos - 1, pos - 1) : []), ...started]);
        if (want.length) return ahead(want, pos, Math.max(to, s));
        if (!going) {
          segment = blank(pos, now, false);
          return advance(segment, pos, new Map(started.map((f) => [segment .id(f.lineage), { before: null, after: f }])), true, s, cur).fold;
        }
        if (stale) segment = rebuild(pos - 1, cur.seam );
        const changed = changesAt(segment , pos, started);
        return pos === s ? join(segment , s, cur.seam , changed, cur) : advance(segment , pos, changed, false, s, cur).fold;
      }
    }
    const pos = cur.folded  + 1;
    if (pos > end) return { kind: "done" };
    const stale = !state || state.at !== cur.folded ;
    const started = filesWhere(db, "f.from_pos = ?", pos);
    const want = needs([...(stale ? filesWhere(db, live, cur.folded , cur.folded ) : []), ...started]);
    if (want.length) return ahead(want, pos, to);
    if (stale) state = rebuild(cur.folded , s);
    return advance(state , pos, changesAt(state , pos, started), false, null, cur).fold;
  };

  const meta = ()         => ({ folded: num(FOLDED), from: num(FOLD_BASE), key: getMeta(db, MODULE_KEY), seam: num(SEAM_BASE), seamPos: num(SEAM_POS) });
  return {
    /**
     * The next step folding from `base` to `to` (both commit positions): done, the blobs to scan first
     * (the next commit's, then the following commits'), or the next commit's fold.
     */
    step: (base        , to        )       => after(base, to, meta()),
    /**
     * As many steps as `budgetMs` allows, as one piece: the commits folded in order (each one's dirty set)
     * and their writes, made in one transaction; or, when the first step isn't a fold, that step.
     */
    steps(base        , to        , { budgetMs = 50, now = () => performance.now() }                                            = {})                                          {
      const start = now();
      const first = after(base, to, meta());
      if (first.kind !== "fold") return first;
      const done = [first        ];
      // A seam ends its piece: the fold's state is read again from the rows it leaves.
      for (let last = first        ; !last.joined && now() - start < budgetMs; ) {
        const n = after(base, to, last.cur);
        if (n.kind !== "fold") break;
        done.push((last = n        ));
      }
      return { kind: "folds", folds: done.map((f) => ({ pos: f.pos, dirty: f.dirty })), write: () => done.forEach((f) => f.write()) };
    },
  };
}
