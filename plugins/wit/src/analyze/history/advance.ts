/**
 * One commit's advance of the fold's state in memory (DATA-15, ARCH-26), apart from the folder that
 * reads history.db and schedules steps (fold.ts): the functions of the files the commit changed matched
 * to their identities, the state findings settled against what is open, and the commit's events. It
 * reads blob scans through an injected lookup and the commit's rows as data, so it does no I/O.
 */
import type { LayerRule } from "../../core/config.ts";
import { isTestFile } from "../../core/code.ts";
import type { BlobScan } from "../code/scan.ts";
import type { CommitRows, ModuleKey, Settled } from "./fold-rows.ts";
import { scanKey, type StoredScan } from "./scans.ts";
import { type Edge, edgeIndex } from "./edges.ts";
import { type Event, eventsOf, type Seen, see, type Side } from "./events.ts";
import { complexityAt, type Finding, type Found, hashFid, hubAt, isSource, RULES } from "./findings.ts";
import { matchSymbols, type Sym, symbolsOf } from "./identity.ts";
import { emptyModules, type Modules, sweep, type Tree } from "./module-sweep.ts";
import { inherit, inOrder, sccIndex } from "./scc.ts";

/** A file at a commit: its lineage, path and blob. */
export type FileAt = { lineage: number; path: string; blob: number; oid: string; missing: boolean };
/** The files a commit changed, by identity: as they were (null: added) and are (null: removed). */
export type Changed = Map<number, { before: FileAt | null; after: FileAt | null }>;

/** The fold's state at commit `at`. */
export type State = {
  at: number;
  id: (lineage: number) => number;
  files: Map<number, FileAt>;
  index: ReturnType<typeof edgeIndex>;
  config: string;
  /** Each file's function lineages, by the function's index in its blob's scan. */
  fns: Map<number, number[]>;
  next: number;
  /** The file graph's components, and the fid of each cyclic one. */
  graph: ReturnType<typeof sccIndex<number>>;
  cycles: Map<number, string>;
  /** The state findings open now, each file's complexity fids, and the files that are hubs. */
  open: Map<string, Finding>;
  complexity: Map<number, string[]>;
  hubs: Set<number>;
  modules: Modules;
  /** The next fresh cycle fid's number. */
  cycleNext: number;
  /** What the events so far leave for the next commit's. */
  seen: Seen;
};

/** A state with nothing folded at `at`: its symbol lineages from `next`, its fresh cycle fids from `cycleNext`. */
export function emptyState(at: number, id: (lineage: number) => number, config: Parameters<typeof edgeIndex>[1], key: ModuleKey, rules: LayerRule[], next: number, cycleNext: number): State {
  return {
    at, id, files: new Map(), index: edgeIndex([], config), config: JSON.stringify(config), fns: new Map(), next,
    graph: sccIndex<number>([]), cycles: new Map(), open: new Map(), complexity: new Map(), hubs: new Set(), modules: emptyModules(key, rules), cycleNext,
    seen: { last: new Map(), noTest: new Map() },
  };
}

/** Findings put and dropped over one commit, settled against what is open: a fid both dropped and put is put. */
export function changes() {
  const gone = new Set<string>();
  const put = new Map<string, Finding>();
  return {
    drop: (fid: string) => void gone.add(fid),
    put: ({ fid, ...f }: Found) => void put.set(fid, f),
    settle(open: Map<string, Finding>): Settled {
      const closes: string[] = [];
      const opens: Found[] = [];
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
export type CommitAt = { pos: number; sha: string; subject: string | null; sides: string[] };

/** One commit's advance over a state, reading each file's blob scan through `scanned` (undefined: not scanned). */
export function advancer(scanned: (f: FileAt) => StoredScan | undefined) {
  const code = (f: FileAt): BlobScan | null => {
    const s = scanned(f);
    return s && "functions" in s ? s : null;
  };
  const symsOf = (id: number, f: FileAt): Sym[] => {
    const s = code(f);
    return s ? symbolsOf(id, s) : [];
  };
  /** Whether file `c` is a hub now, by its source neighbours. */
  const hubOf = (s: State, c: number) => {
    const f = s.files.get(c);
    if (!f || !isSource(f.path)) return null;
    const source = (n: number) => isSource(s.files.get(n)!.path);
    return hubAt([...s.graph.intoOf(c)].filter(source).length, [...s.graph.outOf(c)].filter(source).length);
  };
  const putHub = (s: State, d: ReturnType<typeof changes>, c: number) => {
    const sev = hubOf(s, c);
    const fid = hashFid(RULES.hub.rule, c);
    if (sev === null) {
      if (s.hubs.delete(c)) d.drop(fid);
      return;
    }
    s.hubs.add(c);
    d.put({ fid, ...RULES.hub, severity: sev, attrs: JSON.stringify({ file: c }) });
  };
  /** The tree a module sweep reads: each file's path, and the file graph. */
  const treeOf = (files: Map<number, FileAt>, graph: Tree["graph"]): Tree => ({ path: (id) => files.get(id)?.path, graph });
  const cycleFinding = (fid: string, members: number[]): Found => ({ fid, ...RULES.fileCycle, severity: 1, attrs: JSON.stringify({ members }) });

  return {
    code,
    hubOf,
    treeOf,
    /**
     * The functions of the files whose blob or scan key the commit changed, matched to their identities
     * (identity.ts) and `s.fns` advanced: the lineages whose spans end, those that die and are born, and the
     * spans that open.
     */
    matchFunctions(s: State, changed: Changed): Pick<CommitRows, "ended" | "died" | "born" | "spans"> {
      const touched = [...changed].filter(([, c]) => !c.before || !c.after || c.before.blob !== c.after.blob || scanKey(c.before.path) !== scanKey(c.after.path));
      const old: (Sym & { lineage: number })[] = [];
      const now: (Sym & { blob: number; idx: number })[] = [];
      for (const [id, { before, after }] of touched) {
        const lineages = s.fns.get(id) ?? [];
        if (before) symsOf(id, before).forEach((sym, i) => old.push({ ...sym, lineage: lineages[i]! }));
        if (after) symsOf(id, after).forEach((sym, i) => now.push({ ...sym, blob: after.blob, idx: i }));
      }
      const m = matchSymbols(old, now);
      const lineageOf = new Array<number>(now.length);
      for (const p of m.matched) lineageOf[p.new] = old[p.old]!.lineage;
      const born = m.born.map((i) => (lineageOf[i] = s.next++));
      for (const [id, { after }] of touched) {
        if (after) s.fns.set(id, []);
        else s.fns.delete(id);
      }
      now.forEach((n, i) => (s.fns.get(n.file)![n.idx] = lineageOf[i]!));
      return {
        ended: old.map((o) => o.lineage),
        died: m.died.map((i) => old[i]!.lineage),
        born: m.born.map((i, k) => ({ id: born[k]!, file: now[i]!.file, kind: now[i]!.kind })),
        spans: now.map((n, i) => ({ lineage: lineageOf[i]!, file: n.file, owner: n.owner, name: n.name, kind: n.kind, blob: n.blob, idx: n.idx })),
      };
    },

    /**
     * The state findings over one commit, settled against what is open: complexity for the files it
     * changed, file cycles from the components, hubs over the `dirty` set and its neighbours, then the
     * module sweep.
     */
    settleFindings(s: State, changed: Changed, opened: Edge[], closed: Edge[], dirty: Set<number>): Pick<CommitRows, "file" | "module"> {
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
        const fid = s.cycles.get(c.id)!;
        s.cycles.delete(c.id);
        d.drop(fid);
        return { fid, members: c.members };
      });
      const order = inOrder(sc.born);
      inherit(was, order.map((c) => c.members)).forEach((fid, i) => {
        const id = fid ?? `s${s.cycleNext++}`;
        s.cycles.set(order[i]!.id, id);
        d.put(cycleFinding(id, order[i]!.members));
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
    eventsAt(s: State, c: CommitAt, changed: Changed, base: boolean): { sha: string; events: Event[] } {
      const commit = c.sides.length === 1 ? { pos: c.pos, sha: c.sides[0]!, subject: null, merge: false } : { pos: c.pos, sha: c.sha, subject: c.subject, merge: c.sides.length > 1 };
      const side = (f: FileAt | null): Side | null => {
        if (!f) return null;
        const scan = scanned(f);
        return { path: f.path, blob: f.blob, scan: scan && "functions" in scan ? scan : null };
      };
      const touches = new Map([...changed].map(([id, t]) => [id, { before: side(t.before), after: side(t.after) }]));
      const path = (id: number) => s.files.get(id)!.path;
      const events: Event[] = base
        ? []
        : eventsOf(commit, touches, s.seen, {
            testsOf: (id) => [...s.graph.intoOf(id)].filter((t) => isTestFile(path(t))),
            importsOf: (id) => [...s.graph.outOf(id)].filter((l) => isSource(path(l))),
          });
      see(s.seen, commit, touches, events);
      return { sha: commit.sha, events };
    },
  };
}
