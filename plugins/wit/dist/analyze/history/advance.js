/**
 * One commit's advance of the fold's state in memory (DATA-15, ARCH-26), apart from the folder that
 * reads history.db and schedules steps (fold.ts): the functions of the files the commit changed matched
 * to their identities, the state findings settled against what is open, and the commit's events. It
 * reads blob scans through an injected lookup and the commit's rows as data, so it does no I/O.
 */
                                                      
import { isTestFile } from "../../core/code.js";
                                                
                                                                     
                                               
import {                                                      emptyEntities, entityFolder,               } from "./entity-fold.js";
import { scanKey,                 } from "./scans.js";
import {            edgeIndex } from "./edges.js";
import {             eventsOf,            see,           } from "./events.js";
import { complexityAt,                           hashFid, hubAt, isSource, RULES } from "./findings.js";
import { carryAges, diffLines,              hashesOf,                      symbolChanges } from "./hunks.js";
import { matchSymbols,           symbolsOf } from "./identity.js";
import { emptyModules,               sweep,           } from "./module-sweep.js";
import { inherit, inOrder, sccIndex } from "./scc.js";

/** A file at a commit: its lineage, path and blob. */
                                                                                                    
/** The files a commit changed, by identity: as they were (null: added) and are (null: removed). */
                                                                                   

/** The fold's state at commit `at`. */
                     
             
                                  
                             
                                      
                 
                                                                                   
                             
               
                                                                     
                                             
                              
                                                                                               
                             
                                    
                    
                   
                                           
                    
                                                            
             
                                        
                        
                                                                                             
                           
  

/** A state with nothing folded at `at`: its symbol lineages from `next`, its fresh cycle fids from `cycleNext`. */
export function emptyState(at        , id                             , config                                 , key           , rules             , next        , cycleNext        )        {
  return {
    at, id, files: new Map(), index: edgeIndex([], config), config: JSON.stringify(config), fns: new Map(), next,
    graph: sccIndex        ([]), cycles: new Map(), open: new Map(), complexity: new Map(), hubs: new Set(), modules: emptyModules(key, rules), cycleNext,
    seen: { last: new Map(), noTest: new Map() }, entities: emptyEntities(),
    ages: new Map(),
  };
}

/** Findings put and dropped over one commit, settled against what is open: a fid both dropped and put is put. */
export function changes() {
  const gone = new Set        ();
  const put = new Map                 ();
  return {
    drop: (fid        ) => void gone.add(fid),
    put: ({ fid, ...f }       ) => void put.set(fid, f),
    settle(open                      )          {
      const closes           = [];
      const opens          = [];
      for (const fid of new Set([...gone, ...put.keys()])) {
        const was = open.get(fid);
        const is = put.get(fid);
        if (was && is && was.severity === is.severity && was.attrs === is.attrs) continue;
        if (was) {
          closes.push(fid);
          open.delete(fid);
        }
        if (is) {
          opens.push({ fid, ...is });
          open.set(fid, is);
        }
      }
      return { closes, opens };
    },
  };
}

/** The commit an advance's events are read for: its position, sha and subject, and the side commits it merges (at most two read). */
                                                                                             

/**
 * One commit's advance over a state, reading each file's blob scan through `scanned` (undefined: not
 * scanned) and its entities through `entities` (none by default).
 */
export function advancer(scanned                                       , entities             = { readOf: () => null }) {
  const code = (f        )                  => {
    const s = scanned(f);
    return s && "functions" in s ? s : null;
  };
  /** A code blob's line hashes; null for one that isn't code, or a scan from before they were kept. */
  const hashesAt = (f               ) => {
    const s = f && scanned(f);
    return s && "hashes" in s ? hashesOf(s.hashes) : null;
  };
  const spansOf = (f        , lineages          )           => code(f) .functions.map((fn, i) => ({ lineage: lineages[i] , start: fn.startLine, end: fn.endLine }));
  const symsOf = (id        , f        )        => {
    const s = code(f);
    return s ? symbolsOf(id, s) : [];
  };
  /** Whether file `c` is a hub now, by its source neighbours. */
  const hubOf = (s       , c        ) => {
    const f = s.files.get(c);
    if (!f || !isSource(f.path)) return null;
    const source = (n        ) => isSource(s.files.get(n) .path);
    return hubAt([...s.graph.intoOf(c)].filter(source).length, [...s.graph.outOf(c)].filter(source).length);
  };
  const putHub = (s       , d                            , c        ) => {
    const sev = hubOf(s, c);
    const fid = hashFid(RULES.hub.rule, c);
    if (sev === null) {
      if (s.hubs.delete(c)) d.drop(fid);
      return;
    }
    s.hubs.add(c);
    d.put({ fid, ...RULES.hub, severity: sev, attrs: JSON.stringify({ file: c }) });
  };
  /**
   * The touched files' line hunks at `at`: each code file's ages carried (all the commit's when it is new
   * to the fold or at a base) and, past a base, each function's change from the hunks inside it, with
   * the lineages it had before (`was`) and has now (`s.fns`).
   */
  const lineChanges = (s       , touched                                                             , was                       , at                                ) => {
    const ages                                  = [];
    const files                                                    = [];
    for (const [id, { before, after }] of touched) {
      const a = hashesAt(before);
      const b = hashesAt(after);
      const hunks = a && b ? diffLines(a, b) : [{ a: 0, aLen: a?.length ?? 0, b: 0, bLen: b?.length ?? 0 }];
      if (b) {
        const kept = !at.base && a ? s.ages.get(id) : undefined;
        const runs = carryAges(kept ?? null, hunks, b.length, at.pos);
        s.ages.set(id, runs);
        ages.push({ file: id, runs });
      } else if (s.ages.delete(id)) ages.push({ file: id, runs: [] });
      if (!at.base && (a || b)) files.push({ hunks, old: a ? spansOf(before , was.get(id) ) : [], now: b ? spansOf(after , s.fns.get(id) ?? []) : [] });
    }
    return { changes: symbolChanges(files), ages };
  };
  /** The tree a module sweep reads: each file's path, and the file graph. */
  const treeOf = (files                     , graph               )       => ({ path: (id) => files.get(id)?.path, graph });
  const cycleFinding = (fid        , members          )        => ({ fid, ...RULES.fileCycle, severity: 1, attrs: JSON.stringify({ members }) });
  const ents = entityFolder(entities);
  /**
   * A file's handler lookup at `s`: a function's symbol lineage by its name, or by `Owner.name`, which
   * wins over a bare name; the first of a name wins.
   */
  const handlers = (s       )           => (file) => {
    const fns = code(s.files.get(file) )?.functions ?? [];
    const lineages = s.fns.get(file) ?? [];
    const byName = new Map                ();
    for (let i = fns.length - 1; i >= 0; i--) byName.set(fns[i] .name, lineages[i] );
    for (let i = fns.length - 1; i >= 0; i--) if (fns[i] .owner) byName.set(`${fns[i] .owner}.${fns[i] .name}`, lineages[i] );
    return (name) => byName.get(name) ?? null;
  };

  return {
    code,
    hubOf,
    treeOf,
    /**
     * The functions of the files whose blob or scan key the commit changed, matched to their identities
     * (identity.ts) and `s.fns` advanced: the lineages whose spans end, those that die and are born, and the
     * spans that open; and at `at`, the commit's position, its line hunks (ARCH-45): each function's
     * change (none at a base, where the fold starts) and each changed code file's line ages, `s.ages`
     * advanced; a file that stops being code ends its ages with none.
     */
    matchFunctions(s       , changed         , at                                )                                                                             {
      const touched = [...changed].filter(([, c]) => !c.before || !c.after || c.before.blob !== c.after.blob || scanKey(c.before.path) !== scanKey(c.after.path));
      const old                                = [];
      const now                                          = [];
      for (const [id, { before, after }] of touched) {
        const lineages = s.fns.get(id) ?? [];
        if (before) symsOf(id, before).forEach((sym, i) => old.push({ ...sym, lineage: lineages[i]  }));
        if (after) symsOf(id, after).forEach((sym, i) => now.push({ ...sym, blob: after.blob, idx: i }));
      }
      const m = matchSymbols(old, now);
      const lineageOf = new Array        (now.length);
      for (const p of m.matched) lineageOf[p.new] = old[p.old] .lineage;
      const born = m.born.map((i) => (lineageOf[i] = s.next++));
      const was = new Map(touched.map(([id]) => [id, s.fns.get(id) ?? []]));
      // A file keeps a list only while it has functions, as rebuild reads them (an empty one for each of xl's 100,000 files was 5 MB: PERF-8).
      for (const [id] of touched) s.fns.delete(id);
      now.forEach((n, i) => {
        const list = s.fns.get(n.file) ?? [];
        list[n.idx] = lineageOf[i] ;
        s.fns.set(n.file, list);
      });
      return {
        ...lineChanges(s, touched, was, at),
        ended: old.map((o) => o.lineage),
        died: m.died.map((i) => old[i] .lineage),
        born: m.born.map((i, k) => ({ id: born[k] , file: now[i] .file, kind: now[i] .kind })),
        spans: now.map((n, i) => ({ lineage: lineageOf[i] , file: n.file, owner: n.owner, name: n.name, kind: n.kind, blob: n.blob, idx: n.idx })),
      };
    },

    /** The entities and mounts over one commit (`s.files`, `s.fns` and `s.at` advanced to it). */
    settleEntities: (s       , changed         )              => ents.advance(s.entities, s.at, s.files, changed, handlers(s)),
    /** `s`'s entities rebuilt from its files, with `open` (the rows open at `s.at`) as what is open. */
    rebuildEntities(s       , open             )       {
      s.entities = ents.rebuild(s.at, s.files, handlers(s), open);
    },

    /**
     * The state findings over one commit, settled against what is open: complexity for the files it
     * changed, file cycles from the components, hubs over the `dirty` set and its neighbours, then the
     * module sweep.
     */
    settleFindings(s       , changed         , opened        , closed        , dirty             )                                      {
      const d = changes();
      for (const [id, { after }] of changed) {
        for (const fid of s.complexity.get(id) ?? []) d.drop(fid);
        const found = after ? complexityAt(id, after.path, code(after), s.fns.get(id) ?? []) : [];
        for (const f of found) d.put(f);
        if (found.length) s.complexity.set(id, found.map((f) => f.fid));
        else s.complexity.delete(id);
      }
      const sc = s.graph.update(opened.map((e) => [e.src, e.dst]), closed.map((e) => [e.src, e.dst]));
      const was = sc.died.map((c) => {
        const fid = s.cycles.get(c.id) ;
        s.cycles.delete(c.id);
        d.drop(fid);
        return { fid, members: c.members };
      });
      const order = inOrder(sc.born);
      inherit(was, order.map((c) => c.members)).forEach((fid, i) => {
        const id = fid ?? `s${s.cycleNext++}`;
        s.cycles.set(order[i] .id, id);
        d.put(cycleFinding(id, order[i] .members));
      });
      const near = new Set(dirty);
      for (const c of dirty) for (const n of [...s.graph.outOf(c), ...s.graph.intoOf(c)]) near.add(n);
      for (const c of near) putHub(s, d, c);
      const file = d.settle(s.open);
      const md = changes();
      sweep(s.modules, treeOf(s.files, s.graph), changed.keys(), opened, closed, md, () => `s${s.cycleNext++}`);
      return { file, module: md.settle(s.modules.open) };
    },

    /**
     * The events of commit `c` and the sha they are written under, `s.seen` advanced. None at the base
     * (all its files are new to the fold). A merge's change is its side commits': one that brings in a
     * single side commit has that commit's events (its subject unread), any other none.
     */
    eventsAt(s       , c          , changed         , base         )                                   {
      const commit = c.sides.length === 1 ? { pos: c.pos, sha: c.sides[0] , subject: null, merge: false } : { pos: c.pos, sha: c.sha, subject: c.subject, merge: c.sides.length > 1 };
      // A base has no events: its changes, by blob, are all `see` reads, and no scan is read (xl's base read and held every code file's: PERF-8).
      if (base) {
        see(s.seen, commit, changed, []);
        return { sha: commit.sha, events: [] };
      }
      // Each side keeps only the counts the events read: the scan itself (its line hashes and all) is let go before the next file's is read.
      const side = (f               )              => {
        if (!f) return null;
        const scan = scanned(f);
        return { path: f.path, blob: f.blob, scan: scan && "functions" in scan ? { lines: scan.lines, skips: scan.skips, asserts: scan.asserts, shape: scan.shape } : null };
      };
      const touches = new Map([...changed].map(([id, t]) => [id, { before: side(t.before), after: side(t.after) }]));
      const path = (id        ) => s.files.get(id) .path;
      const events = eventsOf(commit, touches, s.seen, {
        testsOf: (id) => [...s.graph.intoOf(id)].filter((t) => isTestFile(path(t))),
        importsOf: (id) => [...s.graph.outOf(id)].filter((l) => isSource(path(l))),
      });
      see(s.seen, commit, touches, events);
      return { sha: commit.sha, events };
    },
  };
}
