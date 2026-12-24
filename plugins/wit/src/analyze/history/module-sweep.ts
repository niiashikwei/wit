/**
 * The fold's module sweep (ARCH-26): the module graph the file edges collapse to under the module key
 * (each code file under the source root placed in its module at the key's depth), its cycles kept
 * incrementally (scc.ts) and inheriting fids by Jaccard over their modules' file lineages, and the
 * layering rule breaks of each file edge. Pure: the fold hands it the files' paths and the file graph,
 * and takes back what it puts and drops.
 */
import { moduleOf, under } from "../architecture.ts";
import type { Edge } from "./edges.ts";
import type { ModuleKey } from "./fold-rows.ts";
import { type Finding, type Found, hashFid, isCode, RULES, ruleMatcher } from "./findings.ts";
import { inherit, inOrder, memberKey, sccIndex } from "./scc.ts";
import type { LayerRule } from "../../core/config.ts";

/** The module sweep's state: each file's module, each module's files, the module edges' counts and components, and the rule breaks by edge. */
export type Modules = {
  key: ModuleKey;
  of: Map<number, string>;
  files: Map<string, Set<number>>;
  edges: Map<string, number>;
  graph: ReturnType<typeof sccIndex<string>>;
  cycles: Map<number, string>;
  breaks: Map<string, string[]>;
  open: Map<string, Finding>;
  match: (from: string, to: string) => string[];
};
/** What a sweep reads of the fold: each file's path (undefined: not in the tree), and the file graph. */
export type Tree = { path: (id: number) => string | undefined; graph: { outOf(id: number): ReadonlySet<number>; intoOf(id: number): ReadonlySet<number> } };
/** Findings put and dropped over one commit. */
export type Changes = { drop: (fid: string) => void; put: (f: Found) => void };

const edgeKey = (a: number, b: number) => `${a}>${b}`;

/** A sweep with nothing in it, under `key` and the layering `rules`. */
export function emptyModules(key: ModuleKey, rules: LayerRule[]): Modules {
  return { key, of: new Map(), files: new Map(), edges: new Map(), graph: sccIndex<string>([]), cycles: new Map(), breaks: new Map(), open: new Map(), match: ruleMatcher(rules) };
}

/** A file's module under `m`'s key: code under the source root, else none. */
export const placeOf = (m: Modules, path: string | undefined): string | null => (path !== undefined && isCode(path) && under(path, m.key.root) ? moduleOf(path, m.key.root, m.key.depth) : null);

const addFile = (m: Modules, id: number, mod: string) => {
  m.of.set(id, mod);
  m.files.set(mod, (m.files.get(mod) ?? new Set()).add(id));
};
const removeFile = (m: Modules, id: number, mod: string) => {
  m.files.get(mod)!.delete(id);
  if (!m.files.get(mod)!.size) m.files.delete(mod);
  m.of.delete(id);
};
/** Counts the file edge a → b, `by` (±1), on the module edge its ends' modules make; `counted` keeps each module edge's count before the first. */
const countEdge = (m: Modules, a: number, b: number, by: number, counted?: Map<string, number>) => {
  const ma = m.of.get(a);
  const mb = m.of.get(b);
  if (ma === undefined || mb === undefined || ma === mb) return;
  const k = `${ma}\0${mb}`;
  const was = m.edges.get(k) ?? 0;
  if (counted && !counted.has(k)) counted.set(k, was);
  if (was + by) m.edges.set(k, was + by);
  else m.edges.delete(k);
};

/** The rule breaks of the file edge src → dst now. */
export function breaksOf(m: Modules, t: Tree, src: number, dst: number): Found[] {
  return m.match(t.path(src)!, t.path(dst)!).map((rule) => ({ fid: hashFid(rule, src, dst), ...RULES.layerBreak, severity: 1, attrs: JSON.stringify({ rule, from: src, to: dst }) }));
}
const setBreaks = (m: Modules, k: string, found: Found[]) => {
  if (found.length) m.breaks.set(k, found.map((f) => f.fid));
  else m.breaks.delete(k);
};
const moduleCycle = (fid: string, members: string[]): Found => ({ fid, ...RULES.moduleCycle, severity: 1, attrs: JSON.stringify({ modules: members }) });

/**
 * The sweep as a sweep of every file and edge in `files` and `edges` would leave it, under `key` and
 * `rules`, its cycles' fids and open findings from `rows` (the module findings the fold holds there).
 */
export function modulesAt(key: ModuleKey, rules: LayerRule[], t: Tree, files: Iterable<number>, edges: Edge[], rows: (Found & { subjects: Record<string, unknown> })[]): Modules {
  const m = emptyModules(key, rules);
  for (const i of files) {
    const mod = placeOf(m, t.path(i));
    if (mod !== null) addFile(m, i, mod);
  }
  for (const e of edges) {
    countEdge(m, e.src, e.dst, 1);
    setBreaks(m, edgeKey(e.src, e.dst), breaksOf(m, t, e.src, e.dst));
  }
  m.graph = sccIndex<string>([...m.edges.keys()].map((k) => k.split("\0") as [string, string]));
  const fids = new Map(rows.filter((r) => r.rule === RULES.moduleCycle.rule).map((r) => [memberKey(r.subjects.modules as string[]), r.fid]));
  for (const c of m.graph.cyclic()) m.cycles.set(c.id, fids.get(memberKey(c.members))!);
  m.open = new Map(rows.map(({ fid, family, rule, severity, attrs }) => [fid, { family, rule, severity, attrs }]));
  return m;
}

/**
 * The module sweep over one commit, `t` the tree after it: the files it `changed` (their modules moved
 * with them, carrying their other edges), the file edges it opened and closed, the module cycles that
 * died and were born (a fresh fid from `fresh` when none is inherited), and the rule breaks of the edges
 * opened and of every edge of a file it changed, put and dropped on `d`.
 */
export function sweep(m: Modules, t: Tree, changed: Iterable<number>, opened: Edge[], closed: Edge[], d: Changes, fresh: () => string): void {
  const ids = [...changed];
  const counted = new Map<string, number>();
  for (const e of closed) countEdge(m, e.src, e.dst, -1, counted);
  // Files that change module carry their other edges with them.
  const moved = ids.filter((id) => (m.of.get(id) ?? null) !== placeOf(m, t.path(id)));
  const isNew = new Set(opened.map((e) => edgeKey(e.src, e.dst)));
  const carried = new Map<string, [number, number]>();
  for (const id of moved) {
    for (const b of t.graph.outOf(id)) if (!isNew.has(edgeKey(id, b))) carried.set(edgeKey(id, b), [id, b]);
    for (const a of t.graph.intoOf(id)) if (!isNew.has(edgeKey(a, id))) carried.set(edgeKey(a, id), [a, id]);
  }
  for (const [a, b] of carried.values()) countEdge(m, a, b, -1, counted);
  const before = new Map<string, Set<number>>();
  for (const id of moved) {
    const was = m.of.get(id);
    const now = placeOf(m, t.path(id));
    for (const mod of [was, now]) if (mod !== undefined && mod !== null && !before.has(mod)) before.set(mod, new Set(m.files.get(mod) ?? []));
    if (was !== undefined) removeFile(m, id, was);
    if (now !== null) addFile(m, id, now);
  }
  for (const [a, b] of carried.values()) countEdge(m, a, b, 1, counted);
  for (const e of opened) countEdge(m, e.src, e.dst, 1, counted);
  const up: [string, string][] = [];
  const down: [string, string][] = [];
  for (const [k, was] of counted) {
    const now = m.edges.get(k) ?? 0;
    const pair = k.split("\0") as [string, string];
    if (!was && now) up.push(pair);
    if (was && !now) down.push(pair);
  }
  const { died, born } = m.graph.update(up, down);
  // A module in a component has files, or had them before this commit (`before` holds those it lost).
  const lineagesOf = (mods: string[], at: (mod: string) => Set<number> | undefined) => mods.flatMap((mod) => [...at(mod)!]);
  const was = died.map((c) => {
    const fid = m.cycles.get(c.id)!;
    m.cycles.delete(c.id);
    d.drop(fid);
    return { fid, members: lineagesOf(c.members, (mod) => before.get(mod) ?? m.files.get(mod)) };
  });
  const order = inOrder(born);
  inherit(was, order.map((c) => lineagesOf(c.members, (mod) => m.files.get(mod)))).forEach((fid, i) => {
    const c = order[i]!;
    const id = fid ?? fresh();
    m.cycles.set(c.id, id);
    d.put(moduleCycle(id, c.members));
  });
  // Rule breaks: the edges closed go; those opened, and every edge of a file the commit changed, are checked again.
  for (const e of closed) {
    for (const fid of m.breaks.get(edgeKey(e.src, e.dst)) ?? []) d.drop(fid);
    m.breaks.delete(edgeKey(e.src, e.dst));
  }
  const again = new Map(opened.map((e) => [edgeKey(e.src, e.dst), [e.src, e.dst] as [number, number]]));
  for (const id of ids) {
    for (const b of t.graph.outOf(id)) again.set(edgeKey(id, b), [id, b]);
    for (const a of t.graph.intoOf(id)) again.set(edgeKey(a, id), [a, id]);
  }
  for (const [k, [a, b]] of again) {
    for (const fid of m.breaks.get(k) ?? []) d.drop(fid);
    const now = breaksOf(m, t, a, b);
    for (const f of now) d.put(f);
    setBreaks(m, k, now);
  }
}
