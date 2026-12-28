/**
 * The Code view's analysis (ARCH-5..ARCH-9). Pure functions over plain rows: the module tree and its
 * depth (ARCH-5); the dependency graph at that depth, with edges weighted by import statements, cycles
 * as strongly connected components (Tarjan), fan-in, fan-out, instability, hubs, orphans and external
 * packages (ARCH-6); layering rules (ARCH-7); and the ranked insights (ARCH-8). Then `codebase`, a thin
 * reader of the store's code tables that calls them and answers `wit_codebase` (ARCH-9).
 *
 * Imports come from a token-based scan, so everything here is approximate: dynamic loading,
 * reflection and dependency injection aren't seen.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
                                                
import { globRe,                } from "../core/config.js";
                                                                                                                                                                                                   
import { COMPLEX, codeMetrics, flaggedFn } from "./codeMetrics.js";
import { LARGE_FILE } from "./design.js";
import { changesIn, fileCounts, hotspotsOf, scanMeta, scanNotes, scannedFunctions, scannedSources } from "./codeAnalysis.js";
import { parseFocus, symbolName } from "./focus.js";
import { entityLevel, nowMapEntities, typeRoles } from "./code/map-entities.js";
import { nowDesignFlags } from "./code/now-design.js";
import { nowSchemaNotes } from "./code/now-schema-notes.js";
import { nowGraphFacts } from "./code/now-graph.js";
                                                      
import { entityGraphs } from "./history/graph.js";
import { latestCoverage } from "./pyramid.js";

/** A scanned file (code_files, skipped files left out). */
                                                                                                                                                
/** An import as stored (code_imports): target is a repo file, a package name when external, or null when unresolved. */
                                                                                                                             
/** Per-file figures from outside the scan: churn in the range, line coverage, hotspots and symbol counts. */
                        
                             
                                                    
                        
                               
 
/** from → to → import statements. */
                                                     

const MIN_MODULES = 4;
const MAX_MODULES = 15;
/** Fan-in and fan-out from which a file is a hub (Now's hubsOf and History's findings alike). */
export const HUB_FAN = 5;
const UNTESTED = 0.5;
const TOP_EXTERNALS = 5;
const MAX_INSIGHTS = 50;
const MAX_CYCLES = 3;
const ENTRY_NAMES = new Set(["main", "index", "cli", "server", "app", "mod"]);

const folderOf = (path        ) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const baseOf = (path        ) => path.slice(path.lastIndexOf("/") + 1);
/** A path below `root`, without it. */
const below = (path        , root        ) => (root ? path.slice(root.length + 1) : path);
/** Whether `path` is `folder` or inside it ("" holds everything). */
export const under = (path        , folder        ) => !folder || path === folder || path.startsWith(`${folder}/`);

// ---------------------------------------------------------------- ARCH-5: modules

/** The deepest folder every path sits under ("" when they share none). */
export function sourceRoot(paths          )         {
  if (!paths.length) return "";
  let parts = folderOf(paths[0] ).split("/");
  for (const p of paths) {
    const segs = folderOf(p).split("/");
    let i = 0;
    while (i < parts.length && parts[i] === segs[i]) i++;
    parts = parts.slice(0, i);
  }
  return parts.join("/");
}

/** A file's module: its folder, cut to `depth` folders below `root`. */
export function moduleOf(path        , root        , depth        )         {
  const folders = below(path, root).split("/").slice(0, -1).slice(0, depth);
  return [...(root ? [root] : []), ...folders].join("/");
}

/**
 * The module depth: `configured` when set, else the shallowest giving 4 to 15 modules; when none
 * does, the one closest to that range, the shallower on a tie.
 */
export function chooseDepth(paths          , root        , configured               )         {
  if (configured) return configured;
  const deepest = Math.max(1, ...paths.map((p) => below(p, root).split("/").length - 1));
  let best = { depth: 1, off: Infinity };
  for (let d = 1; d <= deepest; d++) {
    const n = new Set(paths.map((p) => moduleOf(p, root, d))).size;
    const off = n < MIN_MODULES ? MIN_MODULES - n : n > MAX_MODULES ? n - MAX_MODULES : 0;
    if (off < best.off) best = { depth: d, off };
    if (!off) break;
  }
  return best.depth;
}

/** The files' figures summed per node (`keyOf` null: outside the view), in path order; fan-in and fan-out still 0. */
export function aggregate(files           , keyOf                                 , facts       )                          {
  const nodes = new Map                                                 ();
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const key = keyOf(f.path);
    if (key === null) continue;
    const n = nodes.get(key) ?? nodes.set(key, { path: key, name: baseOf(key) || ".", files: 0, nloc: 0, functions: 0, symbols: 0, maxCyclomatic: null, churn: 0, coverage: null, hotspots: 0, fanIn: 0, fanOut: 0, instability: null, children: [], lt: 0, lh: 0 }).get(key) ;
    n.files++;
    n.nloc += f.nloc;
    n.functions += f.functions;
    n.symbols += facts.symbols.get(f.path) ?? 0;
    if (f.maxCyclomatic !== null) n.maxCyclomatic = Math.max(n.maxCyclomatic ?? 0, f.maxCyclomatic);
    n.churn += facts.churn.get(f.path) ?? 0;
    const c = facts.coverage.get(f.path);
    if (c) [n.lt, n.lh] = [n.lt + c.lt, n.lh + c.lh];
    if (facts.hotspots.has(f.path)) n.hotspots++;
  }
  return new Map([...nodes].map(([k, { lt, lh, ...n }]) => [k, { ...n, coverage: lt ? lh / lt : null }]));
}

/** How each lens ranks a node: higher first. Coverage puts the least covered first, unmeasured last. */
const LENS                                             = {
  size: (n) => n.nloc,
  complexity: (n) => n.maxCyclomatic ?? -1,
  churn: (n) => n.churn,
  coverage: (n) => (n.coverage === null ? -2 : -n.coverage),
};

/** The nodes in the lens's order (size by default), ties by path; the input is left as it was. */
export function orderNodes(nodes              , lens          = "size")               {
  const v = LENS[lens];
  return [...nodes].sort((a, b) => v(b) - v(a) || a.path.localeCompare(b.path));
}

// ---------------------------------------------------------------- ARCH-6: the graph

/** Import statements per pair of files: resolved, not external, and (given `known`) only files the scan knows. */
export function fileGraph(imports             , known              )        {
  const g        = new Map();
  for (const r of imports) {
    if (r.external || r.target === null || (known && !known.has(r.target))) continue;
    const out = g.get(r.path) ?? g.set(r.path, new Map()).get(r.path) ;
    out.set(r.target, (out.get(r.target) ?? 0) + 1);
  }
  return g;
}

/** The graph between nodes: weights summed, imports inside a node or outside the view dropped; a file's self-import kept. */
export function collapse(g       , keyOf                                 )        {
  const out        = new Map();
  for (const [from, tos] of g) {
    const kf = keyOf(from);
    for (const [to, w] of tos) {
      const kt = keyOf(to);
      if (kf === null || kt === null || (kf === kt && from !== to)) continue;
      const m = out.get(kf) ?? out.set(kf, new Map()).get(kf) ;
      m.set(kt, (m.get(kt) ?? 0) + w);
    }
  }
  return out;
}

/** Every node of the graph, sources and targets, in first-seen order. */
const nodesOf = (g       ) => [...new Set([...g.keys(), ...[...g.values()].flatMap((m) => [...m.keys()])])];

/** Strongly connected components (Tarjan's algorithm, iterative): every node in exactly one. */
export function sccs(g       )             {
  const index = new Map                ();
  const low = new Map                ();
  const onStack = new Set        ();
  const stack           = [];
  const out             = [];
  let next = 0;
  for (const start of nodesOf(g)) {
    if (index.has(start)) continue;
    const work                                             = [];
    const visit = (node        ) => {
      index.set(node, next);
      low.set(node, next++);
      stack.push(node);
      onStack.add(node);
      work.push({ node, succ: (g.get(node)?.keys() ?? [].values())                     });
    };
    visit(start);
    while (work.length) {
      const top = work[work.length - 1] ;
      const step = top.succ.next();
      if (!step.done) {
        const w = step.value;
        if (!index.has(w)) visit(w);
        else if (onStack.has(w)) low.set(top.node, Math.min(low.get(top.node) , index.get(w) ));
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1] .node;
        low.set(parent, Math.min(low.get(parent) , low.get(top.node) ));
      }
      if (low.get(top.node) === index.get(top.node)) {
        const comp           = [];
        let w        ;
        do {
          w = stack.pop() ;
          onStack.delete(w);
          comp.push(w);
        } while (w !== top.node);
        out.push(comp);
      }
    }
  }
  return out;
}

/** Import cycles: components of more than one node, or a node importing itself; biggest first, then by name. */
export function cyclesOf(g       )          {
  return sccs(g)
    .filter((c) => c.length > 1 || g.get(c[0] )?.has(c[0] ))
    .map((c) => {
      const members = [...c].sort();
      const inside = new Set(members);
      const edges = members.reduce((s, m) => s + [...g.get(m) .keys()].filter((t) => inside.has(t)).length, 0);
      return { members, edges };
    })
    .sort((a, b) => b.members.length - a.members.length || b.edges - a.edges || a.members[0] .localeCompare(b.members[0] ));
}

/** Where to break a cycle: its lightest edge (fewest import statements, ties by from then to), with the first line `from` imports `to` on (null between folders). */
export function cutOf(c       , g       , imports             )      {
  const inside = new Set(c.members);
  const edges = c.members.flatMap((from) => [...g.get(from) ].filter(([to]) => inside.has(to)).map(([to, weight]) => ({ from, to, weight })));
  const e = edges.sort((a, b) => a.weight - b.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))[0] ;
  const lines = imports.filter((r) => !r.external && r.path === e.from && r.target === e.to).map((r) => r.line);
  return { from: e.from, to: e.to, imports: e.weight, line: lines.length ? Math.min(...lines) : null };
}

/** The edges, heaviest first, each marked when it lies inside a cycle. */
export function edgesOf(g       , cycles         )         {
  const comp = new Map                ();
  cycles.forEach((c, i) => c.members.forEach((m) => comp.set(m, i)));
  const out         = [];
  for (const [from, tos] of g) for (const [to, weight] of tos) out.push({ from, to, weight, cyclic: comp.has(from) && comp.get(from) === comp.get(to) });
  return out.sort((a, b) => b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** Per node: distinct nodes importing it and distinct nodes it imports, never counting itself. */
export function fanOf(g       )                                                 {
  const out = new Map(nodesOf(g).map((n) => [n, { fanIn: 0, fanOut: 0 }]));
  for (const [from, tos] of g)
    for (const to of tos.keys())
      if (from !== to) {
        out.get(from) .fanOut++;
        out.get(to) .fanIn++;
      }
  return out;
}

/** Each source file's dependents plus dependencies among the source files (0 for a file with neither). */
function couplingOf(s                                           )           {
  const fan = fanOf(s.sourceGraph);
  return s.sources.map((p) => {
    const f = fan.get(p);
    return f ? f.fanIn + f.fanOut : 0;
  });
}

/** fan-out ÷ (fan-in + fan-out): 0 when only imported (stable), 1 when only importing; null when neither. */
export const instability = (fanIn        , fanOut        )                => (fanIn + fanOut ? fanOut / (fanIn + fanOut) : null);

/** Whether a file with these fans is a hub: fan-in and fan-out both at least HUB_FAN. */
export const isHub = (fanIn        , fanOut        )          => fanIn >= HUB_FAN && fanOut >= HUB_FAN;

/** Files with fan-in and fan-out both at least 5, busiest first. */
export function hubsOf(g       )                                                    {
  return [...fanOf(g)]
    .filter(([, f]) => isHub(f.fanIn, f.fanOut))
    .map(([path, f]) => ({ path, ...f }))
    .sort((a, b) => b.fanIn + b.fanOut - (a.fanIn + a.fanOut) || a.path.localeCompare(b.path));
}

/** Whether a file is an entry point: a main/index/cli/server/app/mod file, a package entry or a file that runs itself, in a Go main package, or under bin/ or scripts/. */
export function isEntry(path        , entries             , goMains             )          {
  const name = baseOf(path).replace(/\.[^.]*$/, "");
  return ENTRY_NAMES.has(name) || entries.has(path) || /(^|\/)(bin|scripts)\//.test(path) || (path.endsWith(".go") && goMains.has(folderOf(path)));
}

/** package.json's main, bin and exports (at any depth), as repo paths. */
export function packageEntries(pkg         )           {
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) return [];
  const out           = [];
  const walk = (v         ) => {
    if (typeof v === "string") out.push(v.replace(/^\.\//, ""));
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  const p = pkg                           ;
  for (const k of ["main", "bin", "exports"]) walk(p[k]);
  return out;
}

/** Source files nothing imports (a self-import doesn't count) that are not entry points, by path. */
export function orphansOf(sources          , g       , entries          )           {
  const used = new Set        ();
  for (const [from, tos] of g) for (const to of tos.keys()) if (to !== from) used.add(to);
  const goMains = new Set(sources.filter((p) => baseOf(p) === "main.go").map(folderOf));
  const entrySet = new Set(entries);
  return sources.filter((p) => !used.has(p) && !isEntry(p, entrySet, goMains)).sort();
}

/** External packages with how many distinct files import each, most used first. */
export function externalsOf(imports             )                                    {
  const by = new Map                     ();
  for (const r of imports) if (r.external && r.target) (by.get(r.target) ?? by.set(r.target, new Set()).get(r.target) ).add(r.path);
  return [...by].map(([name, s]) => ({ name, files: s.size })).sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- ARCH-7: layering rules

/**
 * Each rule's id (ARCH-7): its own when set, else the first 16 hex digits of a SHA-256 of its trimmed
 * from and mustNot text, so it depends on the text alone; rules with the same text are told apart by an
 * ordinal (`#1`, `#2`, …), the first keeping the bare hash.
 */
export function ruleIds(rules             )           {
  const seen = new Map                ();
  return rules.map((r) => {
    if (r.id) return r.id;
    const hash = createHash("sha256").update(`${r.from.trim()}\n${r.mustNot.trim()}`).digest("hex").slice(0, 16);
    const n = seen.get(hash) ?? 0;
    seen.set(hash, n + 1);
    return n ? `${hash}#${n}` : hash;
  });
}

/** A layering rule as a break names it. */
export const ruleText = (r           ) => `${r.from} must not import ${r.mustNot}`;

/** Every resolved import from a file matching a rule's `from` into a file matching its `mustNot`, by file and line. */
export function ruleBreaks(imports             , rules             )              {
  const compiled = rules.map((r) => ({ rule: ruleText(r), from: globRe(r.from), to: globRe(r.mustNot) }));
  const out              = [];
  for (const r of imports) {
    if (r.external || r.target === null) continue;
    for (const c of compiled) if (c.from.test(r.path) && c.to.test(r.target)) out.push({ rule: c.rule, from: r.path, to: r.target, line: r.line, spec: r.spec });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line || a.rule.localeCompare(b.rule));
}

// ---------------------------------------------------------------- ARCH-8: insights

export const plural = (n        , word        ) => `${n} ${word}${n === 1 ? "" : "s"}`;
const SEVERITY = { bad: 0, warn: 1, info: 2 };
                                                

/** Bad first, then needs-a-look, then information; within each by size, then by path; at most `cap`. */
export function rankInsights(list         , cap = MAX_INSIGHTS)            {
  return [...list]
    .sort((a, b) => SEVERITY[a.insight.severity] - SEVERITY[b.insight.severity] || b.size - a.size || a.insight.focus.localeCompare(b.insight.focus) || a.insight.title.localeCompare(b.insight.title))
    .slice(0, cap)
    .map((x) => x.insight);
}

/** "a, b and c" when there are at most `max`; else the first `keep` and "and N more". Two or more names. */
function names(xs          , max        , keep = max)         {
  return xs.length > max ? `${xs.slice(0, keep).join(", ")} and ${xs.length - keep} more` : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
}
const times = (n        ) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Why each kind of insight matters: one row per kind. */
                                                   
const WHY                          = {
  cycle: "A change to any of them can break the others, and none can be tested or reused alone.",
  rule: "It crosses a boundary you set, so the layers stop being independent.",
  "untested-hub": "Many files depend on it, so an untested change here spreads.",
  "hotspot-in-hub": "It changes often, is complex and many files depend on it: the likeliest place for bugs.",
  hub: "Many files depend on it; changes here reach far.",
  orphan: "Unused code costs reading time; delete it if nothing loads it.",
  external: "The outside package most woven into the code; swapping it would touch these files.",
  liskov: "Code written for the base can't trust this subtype: a call that works on the base fails or does nothing here.",
  interface: "The interface asks for more than this class does, so its callers can't tell which members really work.",
};
/** Each design proxy's insight kind and title words (ARCH-30). */
const DESIGN                                                                                = {
  "solid-l": { kind: "liskov", title: "Likely Liskov break" },
  "solid-i": { kind: "interface", title: "Likely interface too wide" },
};

/** A cycle in short names: each member below the folder they share, named once, and where to break it. */
function cycleInsight(c       , cut                 )                              {
  const first = c.members[0] ;
  const at = cut?.line != null ? ` (line ${cut.line})` : "";
  const base = { kind: "cycle"         , severity: "bad"         , focus: first, metric: "arch.cycles", ...(cut ? { cut } : {}) };
  if (c.members.length === 1) return { ...base, title: `${first} imports itself`, evidence: `${first} imports itself${at}.`, members: [{ path: first, label: first }] };
  const root = sourceRoot(c.members);
  const label = (p        ) => below(p, root);
  const labels = c.members.map(label);
  const breakAt = cut ? ` Break it at its lightest link: ${label(cut.from)} imports ${label(cut.to)} ${times(cut.imports)}${at}.` : "";
  return {
    ...base,
    title: `${names(labels, 3, 2)} import one another`,
    evidence: `${names(labels, 5)}${root ? ` in ${root}` : ""} import one another (${plural(c.edges, "link")} between them).${breakAt}`,
    members: c.members.map((path, i) => ({ path, label: labels[i]  })),
  };
}

/** The first three cycles as ranked; any more become one "and N more" right after them, pointing at the Import cycles section. */
function fewerCycles(ranked           )            {
  const cycles = ranked.filter((i) => i.kind === "cycle");
  if (cycles.length <= MAX_CYCLES) return ranked;
  const hidden = new Set(cycles.slice(MAX_CYCLES));
  const out = ranked.filter((i) => !hidden.has(i));
  const more          = { kind: "more-cycles", severity: "info", title: `and ${plural(hidden.size, "more import cycle")}`, evidence: "Every cycle is listed under Import cycles.", focus: cycles[0] .focus, metric: "arch.cycles", anchor: "cv-cyc-h" };
  out.splice(out.indexOf(cycles[MAX_CYCLES - 1] ) + 1, 0, more);
  return out;
}

                               
                                                   
                                        
                      
                                                                                                           
                                            
                                               
                                                                              
                        
 

/** The insights, ranked, each with why it matters: see ARCH-8. */
export function insightsOf(x              )            {
  const out          = [];
  const add = (size        , i                             ) => out.push({ insight: { ...i, why: WHY[i.kind] }, size });
  for (const { cycle, cut } of x.cycles) add(cycle.edges, cycleInsight(cycle, cut));
  const byRule = new Map                     ();
  for (const b of x.breaks) (byRule.get(b.rule) ?? byRule.set(b.rule, []).get(b.rule) ).push(b);
  for (const [rule, bs] of byRule) {
    const b = bs[0] ;
    const more = bs.length > 1 ? `; and ${bs.length - 1} more` : "";
    add(bs.length, { kind: "rule", severity: "bad", title: `Rule broken ${plural(bs.length, "time")}: ${rule}`, evidence: `${b.from} imports ${b.spec} (line ${b.line}), reaching ${b.to}${more}.`, focus: b.from, metric: "arch.ruleBreaks" });
  }
  for (const h of x.hubs) {
    const fan = h.fanIn + h.fanOut;
    const untested = h.coverage !== null && h.coverage < UNTESTED;
    if (untested) add(fan, { kind: "untested-hub", severity: "warn", title: `Hub with little test coverage: ${h.path}`, evidence: `${plural(h.fanIn, "file")} import it and it imports ${h.fanOut}; ${Math.round(h.coverage  * 100)}% of its lines are covered.`, focus: h.path, metric: "arch.hubs" });
    if (h.hotspot !== null) add(h.hotspot, { kind: "hotspot-in-hub", severity: "warn", title: `Hotspot inside a hub: ${h.path}`, evidence: `It changes often and has complex code (hotspot score ${h.hotspot.toFixed(1)}), and ${plural(h.fanIn, "file")} import it.`, focus: h.path, metric: "code.hotspots" });
    if (!untested && h.hotspot === null) add(fan, { kind: "hub", severity: "info", title: `Hub: ${h.path}`, evidence: `${plural(h.fanIn, "file")} import it and it imports ${h.fanOut}.`, focus: h.path, metric: "arch.hubs" });
  }
  for (const o of x.orphans) add(o.nloc, { kind: "orphan", severity: "info", title: `Nothing imports ${o.path}`, evidence: `${plural(o.nloc, "line")}, not an entry point: unused, or loaded in a way the scan can't see.`, focus: o.path, metric: "arch.orphans" });
  for (const e of x.externals.slice(0, TOP_EXTERNALS)) add(e.files, { kind: "external", severity: "info", title: `Most used package: ${e.name}`, evidence: `${plural(e.files, "file")} import it.`, focus: e.name, metric: "arch.externals" });
  for (const d of x.design ?? []) add(1, { kind: DESIGN[d.family].kind, severity: "warn", title: `${DESIGN[d.family].title}: ${d.key}`, evidence: `${d.evidence}.`, focus: d.path, metric: "code.designBreaks" });
  return fewerCycles(rankInsights(out, Infinity)).slice(0, MAX_INSIGHTS);
}

// ---------------------------------------------------------------- ARCH-9: the wit_codebase answer

/** What to answer for: a level (inferred from the focus when not given), a focus path, the lens and a depth. */
                                
                
                                                                                                                 
                 
                 
                        
 
                                  
                                                          
               
              
                                                    
                                                              
                                        
                                                                                                                   
                              
                                                                                                     
                        
 
/** Whether Now's mutes mute `family` on the file at `path`. */
                                                                   

export const APPROXIMATE = "Approximate: imports are read from tokens; dynamic loading, reflection and dependency injection aren't seen.";
const EDITS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/** Everything the levels share, read once. */
function readStore(db              , root        , opts                 ) {
  const files = (db.prepare("select path, language, is_test as isTest, nloc, functions, max_cyclomatic as maxCyclomatic from code_files where skipped is null").all()                        ).map((f) => ({ ...f, isTest: !!f.isTest }));
  const imports = (db.prepare("select path, line, spec, kind, target, external from code_imports").all()                          ).map((r) => ({ ...r, external: !!r.external }));
  const symbols = new Map((db.prepare("select path, count(*) as n from code_symbols where kind != 'main' group by path").all()                                 ).map((r) => [r.path, r.n]));
  // A file that runs itself (import.meta.main, __name__ == "__main__") is started directly: an entry point.
  const mains = (db.prepare("select distinct path from code_symbols where kind = 'main'").all()                      ).map((r) => r.path);
  const changes = changesIn(db, opts.from, opts.now, opts.generated ?? (() => false));
  const churn = new Map                ();
  const grew = new Set        ();
  for (const c of changes) {
    churn.set(c.path, (churn.get(c.path) ?? 0) + c.added + c.deleted);
    if (c.added > 0) grew.add(c.path);
  }
  const cov = latestCoverage(db);
  const hot = new Map(hotspotsOf(scannedSources(db), scannedFunctions(db), changes, cov, []).map((h) => [h.path, h.score]));
  const facts        = { churn, coverage: cov.files, hotspots: new Set(hot.keys()), symbols };
  const known = new Set(files.map((f) => f.path));
  const graph = fileGraph(imports, known);
  const sources = files.filter((f) => !f.isTest).map((f) => f.path);
  const sourceSet = new Set(sources);
  const sourceGraph = collapse(graph, (p) => (sourceSet.has(p) ? p : null));
  return { files, imports, facts, hot, grew, cov, known, graph, sources, sourceGraph, entries: [...packageEntries(readJson(join(root, "package.json"))), ...mains], design: nowDesignFlags(db) };
}
                                          

// ---------------------------------------------------------------- ARCH-11, ARCH-22: the Map's files and their flags

/** The Map's families in Now, in the legend's order. */
export const MAP_FAMILIES                       = ["solid", "solid-l", "solid-i", "coupling", "cycles", "complexity", "hotspot"];

/** What the Map reads beyond the levels' store, only when it is drawn: the scanned functions, and the AI product of the newest commit (not a merge) that changed each path (the first a commit names; none when it had no AI mark). */
function readMapInputs(db              ) {
  const fns = db.prepare("select path, name, start_line as line, cyclomatic from code_functions").all()                                                                      ;
  const rows = db.prepare("select f.path, c.products from commit_files f join commits c using (sha) where c.is_merge = 0 order by c.at, c.sha").all()                                        ;
  return { fns, who: new Map(rows.map((r) => [r.path, r.products.split(",")[0] || null])) };
}
                                                  

/**
 * The Map's files at a level: HEAD's tree kept to `inScope`, each in the group `groupOf` gives, with the scan's
 * figures and its flags: single responsibility (a source file of LARGE_FILE lines or more that grew in the range:
 * likely), Liskov substitution and interface segregation (the design proxies' L and I, ARCH-30: likely), coupling and layering (it breaks a rule), cycles (it is in a file cycle), complexity and change risk (a
 * function `flaggedFn` flags) and hotspot, the last four observed. A flag `mutedOn` says is muted carries `muted`
 * (ARCH-31), unless it is complexity on a file with a function flagged by change risk alone, which no mute names.
 */
function mapOf(s       , { fns, who }           , tree         , inScope                        , groupOf                       , rules             , mutedOn          )          {
  const scanned = new Map(s.files.map((f) => [f.path, f]));
  const cyclic = new Set(cyclesOf(s.graph).flatMap((c) => c.members));
  const breaking = new Set(ruleBreaks(s.imports, rules).map((b) => b.from));
  const flagged = fns.filter((f) => flaggedFn(f.cyclomatic, s.facts.coverage.get(f.path)));
  const complex = new Set(flagged.map((f) => f.path));
  const riskOnly = new Set(flagged.filter((f) => f.cyclomatic <= COMPLEX).map((f) => f.path));
  const muted = (path        , family           ) => !!mutedOn?.(path, family) && !(family === "complexity" && riskOnly.has(path));
  const designed = (family                      ) => new Set(s.design.filter((d) => d.family === family).map((d) => d.path));
  const [liskov, segregation] = [designed("solid-l"), designed("solid-i")];
  const files = tree.files.filter((f) => inScope(f.path)).map((f) => {
    const sc = scanned.get(f.path);
    const has                                    = {
      solid: sc && !sc.isTest && sc.nloc >= LARGE_FILE && s.grew.has(f.path) ? false : null,
      "solid-l": liskov.has(f.path) ? false : null,
      "solid-i": segregation.has(f.path) ? false : null,
      coupling: breaking.has(f.path) || null,
      cycles: cyclic.has(f.path) || null,
      complexity: complex.has(f.path) || null,
      hotspot: s.hot.has(f.path) || null,
    };
    const flags            = MAP_FAMILIES.filter((k) => has[k] !== null).map((family) => ({ family, observed: has[family] , ...(muted(f.path, family) ? { muted: true          } : {}) }));
    return {
      path: f.path, group: groupOf(f.path), bytes: f.bytes, scanned: !!sc,
      nloc: sc?.nloc ?? null, complexity: sc?.maxCyclomatic ?? null, churn: s.facts.churn.get(f.path) ?? 0, coverage: rateOf(s, f.path), who: who.get(f.path) ?? null,
      flags,
    };
  });
  return { files, other: tree.other, capped: tree.capped };
}

/** How many of the Map's files over MCP: those with the most observed flags. */
const MCP_WORST = 50;

/**
 * The Map as MCP gives it (PERF-8: the page's every file is too much for an agent's answer): how many files, how many
 * flagged, each family's count, the files left out, and the MCP_WORST files with the most observed flags (then the
 * most flags, then by path). null or no Map stays as it is.
 */
export function mapSummary(map                            ) {
  if (!map) return map;
  const flagged = map.files.filter((f) => f.flags.length);
  const observed = (f         ) => f.flags.filter((x) => x.observed).length;
  const families = Object.fromEntries(MAP_FAMILIES.map((fam) => [fam, map.files.filter((f) => f.flags.some((x) => x.family === fam)).length]));
  const worst = [...flagged].sort((a, b) => observed(b) - observed(a) || b.flags.length - a.flags.length || (a.path < b.path ? -1 : 1)).slice(0, MCP_WORST);
  return { files: map.files.length, flagged: flagged.length, families, other: map.other, capped: map.capped, worst };
}

/** The entities' count per kind, as MCP's answer gives them (ARCH-36): the page draws them, a model needs the counts. */
const entityCounts = (list                                         ) => list.reduce                        ((o, e) => ({ ...o, [e.kind]: (o[e.kind] ?? 0) + 1 }), {});

/**
 * wit_codebase's answer over MCP: the same, with the Map as mapSummary gives it and the entities counted, and
 * without Now's mute keys (the page's, for its write).
 */
export function codebaseForMcp({ now: _keys, ...a }                ) {
  // The entity graphs are the page's to draw (ARCH-39): a model reads the entities' counts.
  const { map, entities, graphs: _, ...rest } = a;
  return { ...rest, ...(map === undefined ? {} : { map: mapSummary(map) }), ...(entities ? { entities: entityCounts(entities) } : {}) };
}

function readJson(file        )          {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** A focus's level when none is asked for: the system, a scanned file, a folder holding scanned files, a function
 *  (path#name, path#Owner.name), else a folder. The scanned files decide, not the name's look: a folder may be named
 *  C# or a.b, a file Makefile. */
function levelOf(focus        , known             )        {
  if (!focus) return "system";
  if (known.has(focus)) return "file";
  if ([...known].some((p) => under(p, focus))) return "module";
  return parseFocus(focus)?.fn ? "function" : "module";
}

/** The part of `folder` a file belongs to: the child folder it is in, or the file itself; null outside. */
const partOf = (folder        ) => (path        ) => {
  if (!under(path, folder) || path === folder) return null;
  const rest = below(path, folder);
  const slash = rest.indexOf("/");
  return slash < 0 ? path : [...(folder ? [folder] : []), rest.slice(0, slash)].join("/");
};

/** Line coverage of a file from the newest report; null when none measures it. */
const rateOf = (s       , path        ) => {
  const c = s.facts.coverage.get(path);
  return c?.lt ? c.lh / c.lt : null;
};

/** The ranked insights, rule breaks, external packages and hotspot count for the files `inScope` keeps. */
function findings(s       , inScope                           , shown                                   , rules             ) {
  const seen = new Set(shown.cycles.map((c) => c.members.join("\n")));
  const fileCycles = cyclesOf(s.graph).filter((c) => c.members.some(inScope) && !seen.has(c.members.join("\n")));
  const breaks = ruleBreaks(s.imports, rules).filter((b) => inScope(b.from) || inScope(b.to));
  const external = externalsOf(s.imports.filter((r) => inScope(r.path)));
  const nloc = new Map(s.files.map((f) => [f.path, f.nloc]));
  const hubs = hubsOf(s.sourceGraph).filter((h) => inScope(h.path)).map((h) => ({ ...h, coverage: rateOf(s, h.path), hotspot: s.hot.get(h.path) ?? null }));
  const orphans = orphansOf(s.sources, s.sourceGraph, s.entries).filter(inScope).map((path) => ({ path, nloc: nloc.get(path)  }));
  const design = s.design.filter((d) => inScope(d.path));
  const insights = insightsOf({
    cycles: [...shown.cycles.map((cycle) => ({ cycle, cut: cutOf(cycle, shown.graph, s.imports) })), ...fileCycles.map((cycle) => ({ cycle, cut: cutOf(cycle, s.graph, s.imports) }))],
    breaks,
    hubs,
    orphans,
    externals: external,
    design,
  });
  return { breaks, external, insights, hotspots: [...s.hot.keys()].filter(inScope).length, hubs: hubs.length, orphans: orphans.length, designBreaks: design.length };
}

/** Nodes and the graph between them for a view (`keyOf`), with fan-in, fan-out and instability. */
function view(s       , keyOf                                 , lens                     ) {
  const nodes = aggregate(s.files, keyOf, s.facts);
  const g = collapse(s.graph, keyOf);
  const cycles = cyclesOf(g);
  const fan = fanOf(g);
  for (const n of nodes.values()) {
    const f = fan.get(n.path) ?? { fanIn: 0, fanOut: 0 };
    Object.assign(n, f, { instability: instability(f.fanIn, f.fanOut) });
  }
  return { modules: orderNodes([...nodes.values()], lens), edges: edgesOf(g, cycles), cycles, graph: g };
}

/** How often Claude read and edited a file in the range: its path in this checkout or any other (a worktree). */
function claudeTouches(db              , path        , from        , now        ) {
  const r = db
    .prepare(
      `select total(name = 'Read') as reads, total(name in (${EDITS.map(() => "?").join(", ")})) as edits from runs
        where kind = 'tool' and started_at >= ? and started_at <= ? and (trigger = ? or substr(trigger, -?) = ?)`,
    )
    .get(...EDITS, from, now, path, path.length + 1, `/${path}`)                                    ;
  return { reads: r.reads, edits: r.edits };
}

/** A method's DDD role (ARCH-37): its owner's, by its full name, else by its innermost (Outer.Inner's Inner); a free function none. */
const roleOf = (roles                                                   , owner               ) => (owner === null ? null : roles.get(owner) ?? roles.get(owner.slice(owner.lastIndexOf(".") + 1)) ?? null);

/** A file in full: see CodebaseAnswer.file. */
function fileDetail(db              , s       , path        , opts                 )                                      {
  const f = s.files.find((x) => x.path === path) ;
  const roles = typeRoles(db, path);
  return {
    path,
    language: f.language,
    nloc: f.nloc,
    imports: s.imports.filter((r) => r.path === path && r.target !== null).sort((a, b) => a.line - b.line).map((r) => ({ target: r.target , spec: r.spec, line: r.line, external: r.external })),
    importers: s.imports.filter((r) => !r.external && r.target === path).map((r) => ({ path: r.path, line: r.line })).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    symbols: (db.prepare("select name, kind, line, exported from code_symbols where path = ? order by line, name").all(path)                           ).map((x) => ({ ...x, exported: !!x.exported })),
    // a method as Owner.name, so the entry's path#name opens it (focus.ts's symbolName)
    functions: (
      db
        .prepare(
          `select f.name, o.owner, f.start_line as startLine, f.cyclomatic, f.cognitive, f.nloc
             from code_functions f left join code_function_owners o on o.path = f.path and o.idx = f.idx where f.path = ? order by f.start_line, f.idx`,
        )
        .all(path)                                                                             
    ).map(({ name, ...x }) => ({ name: symbolName(x.owner, name), ...x, flags: flaggedFn(x.cyclomatic, s.facts.coverage.get(path)) ? [{ family: "complexity"         , observed: true }] : [], role: roleOf(roles, x.owner) })),
    churn: s.facts.churn.get(path) ?? 0,
    coverage: rateOf(s, path),
    hotspot: s.hot.has(path),
    claude: claudeTouches(db, path, opts.from, opts.now),
  };
}

/** The wit_codebase answer (ARCH-9): see CodebaseAnswer. An unknown focus gives an empty level and a note. */
export function codebase(db              , root        , scope               , opts                 )                 {
  const notes = [APPROXIMATE];
  const scan = scanMeta(db);
  const counts = fileCounts(db);
  scanNotes(scan, notes);
  const s = readStore(db, root, opts);
  const rules = opts.architecture?.rules ?? [];
  const srcRoot = sourceRoot([...s.known]);
  const depth = chooseDepth([...s.known], srcRoot, scope.depth ?? opts.architecture?.depth ?? null);
  // An entity focus (ARCH-36): its level from Now's entities, which its answer carries.
  const entity = parseFocus(scope.focus)?.entity;
  const entities = entity || !scope.focus || scope.level === "system" ? nowMapEntities(db) : [];
  const level = scope.level ?? (entity ? entityLevel(entity, entities) : levelOf(scope.focus ?? "", s.known));
  const focus = level === "system" ? "" : (scope.focus ?? "");
  const empty                 = {
    level, focus, depth, scanned: { files: counts.scanned, skipped: counts.skipped, at: scan?.at ?? null, pending: scan?.pending ?? 0 }, approximate: true, notes,
    key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [],
  };
  const missing = () => (notes.push(`Nothing called ${focus} in the scan: no such file, folder or function.`), empty);
  const answer = ({ graph, ...v }                                                                         , inScope                        )                 => {
    const f = findings(s, inScope, { cycles: v.cycles, graph }, rules);
    return { ...empty, ...v, ruleBreaks: f.breaks, insights: f.insights, external: f.external, key: { modules: v.modules.length, cycles: v.cycles.length, ruleBreaks: f.breaks.length, hotspots: f.hotspots, hubs: f.hubs, orphans: f.orphans, designBreaks: f.designBreaks } };
  };
  // The Map's files, when HEAD's tree is asked for: null when it can't be read.
  const withMap = (inScope                        , groupOf                       ) => {
    if (!opts.tree) return {};
    const t = opts.tree();
    return { map: t && mapOf(s, readMapInputs(db), t, inScope, groupOf, rules, opts.mutes?.()) };
  };
  if (entity && level !== "system") {
    const known = !entity.key || entities.some((e) => e.key === focus);
    // The entity's root's graph (ARCH-39): the ER graph under db:, endpoint → module → table under api:; none under ci: (the pipeline DAG is 2.17's).
    const graphs = entity.root === "ci" ? {} : { graphs: { [entity.root]: entityGraphs(nowGraphFacts(db))[entity.root] } };
    // db:'s levels say what the schema replay couldn't read and where models and migrations disagree (ARCH-35).
    const notes = entity.root === "db" ? { schemaNotes: nowSchemaNotes(db) } : {};
    return known ? { ...empty, entities, ...graphs, ...notes } : { ...missing(), entities, ...graphs, ...notes };
  }
  if (level === "system") {
    const a = answer(view(s, (p) => moduleOf(p, srcRoot, depth), scope.lens), () => true);
    const metrics = codeMetrics(db, { sources: s.sources, churn: s.facts.churn, coverage: s.facts.coverage, hotspots: a.key.hotspots, cycles: a.key.cycles, instability: a.modules.map((m) => m.instability), coupling: couplingOf(s), from: opts.from, now: opts.now });
    // A file outside the source root is in its top folder ("" for one at the top).
    const groupOf = (p        ) => (under(p, srcRoot) ? moduleOf(p, srcRoot, depth) : p.slice(0, Math.max(0, p.indexOf("/"))));
    return { ...a, metrics, ...withMap(() => true, groupOf), entities, graphs: { roles: entityGraphs(nowGraphFacts(db)).roles } };
  }
  if (level === "module") {
    const keyOf = partOf(focus);
    if (![...s.known].some((p) => keyOf(p) !== null)) return missing();
    // A file right in the folder is in the folder's own group; the rest in their child folder's.
    const groupOf = (p        ) => (keyOf(p) === p ? focus : keyOf(p) );
    return { ...answer(view(s, keyOf, scope.lens), (p) => under(p, focus)), ...withMap((p) => keyOf(p) !== null, groupOf) };
  }
  if (level === "file") {
    if (!s.known.has(focus)) return missing();
    const cycles = cyclesOf(s.graph).filter((c) => c.members.includes(focus));
    return { ...answer({ modules: [], edges: [], cycles, graph: s.graph }, (p) => p === focus), file: fileDetail(db, s, focus, opts) };
  }
  // path#name: the first function of that name; path#Owner.name: the one that owner has
  const at = parseFocus(focus);
  const f = at?.fn;
  if (!f) return missing();
  const fn = db
    .prepare(
      `select f.path, f.name, o.owner, f.start_line as startLine, f.end_line as endLine, f.nloc, f.params, f.cyclomatic, f.cognitive, f.nesting from code_functions f
        left join code_function_owners o on o.path = f.path and o.idx = f.idx where f.path = ? and f.name = ? and (? is null or o.owner = ?) order by f.start_line limit 1`,
    )
    .get(at .path, f.name, f.owner, f.owner)                                    ;
  // The symbol level draws the function's file (ARCH-23), so the answer carries it.
  return fn ? { ...empty, fn: { ...fn }, file: fileDetail(db, s, fn.path, opts) } : missing();
}
