/**
 * Strongly connected components kept incrementally over a fold's edges (ARCH-26): the file graph's,
 * and the module graph's. An added edge between two components merges every component on the cycles
 * it closes (the nodes it reaches that reach back); a removed edge inside a component re-runs Tarjan on
 * that component alone; a large batch of added edges is cheaper as one Tarjan over the whole graph.
 * Each update says which cyclic components (two or more members; the fold's graphs have no
 * self-edges) died and which were born, a component removed and made again in one update being
 * neither (it keeps its id). Pure: no fids here; `inherit` says which fid a born component takes.
 */
import { sccs } from "../architecture.ts";

export type Component<K> = { id: number; members: K[] };

/** Added edges past which one Tarjan over the whole graph replaces the searches. */
const BULK = 256;

/** An index of the cyclic components over `initial` edges (never an edge from a node to itself). */
export function sccIndex<K extends string | number>(initial: [K, K][]) {
  const out = new Map<K, Set<K>>();
  const into = new Map<K, Set<K>>();
  /** The cyclic component each node is in; a node in none is its own. */
  const comp = new Map<K, number>();
  const members = new Map<number, K[]>();
  let next = 1;
  const order = (xs: K[]) => [...xs].sort((a, b) => (a < b ? -1 : 1));
  const link = (m: Map<K, Set<K>>, a: K, b: K) => (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b);
  const unlink = (m: Map<K, Set<K>>, a: K, b: K) => {
    const s = m.get(a)!;
    s.delete(b);
    if (!s.size) m.delete(a);
  };
  let died: Component<K>[] = [];
  let born: Component<K>[] = [];
  const end = (id: number) => {
    died.push({ id, members: members.get(id)! });
    for (const n of members.get(id)!) comp.delete(n);
    members.delete(id);
  };
  const make = (nodes: K[]) => {
    const id = next++;
    members.set(id, order(nodes));
    for (const n of nodes) comp.set(n, id);
    born.push({ id, members: members.get(id)! });
  };
  /** Nodes reachable from `from` through `m`. */
  const reach = (m: Map<K, Set<K>>, from: K, within?: Set<K>) => {
    const seen = new Set<K>([from]);
    for (const stack = [from]; stack.length; )
      for (const n of m.get(stack.pop()!) ?? [])
        if (!seen.has(n) && (!within || within.has(n))) {
          seen.add(n);
          stack.push(n);
        }
    return seen;
  };
  /** Tarjan over `nodes` (all of them when none), each cyclic component made anew. */
  const rerun = (nodes?: K[]) => {
    const inside = nodes && new Set(nodes);
    const g = new Map<string, Map<string, number>>();
    const name = new Map<string, K>();
    for (const [a, bs] of out) {
      if (inside && !inside.has(a)) continue;
      name.set(String(a), a);
      for (const b of bs) if (!inside || inside.has(b)) (g.get(String(a)) ?? g.set(String(a), new Map()).get(String(a))!).set(String(b), 1);
    }
    for (const c of sccs(g)) if (c.length > 1) make(c.map((n) => name.get(n)!));
  };
  const add = (a: K, b: K) => {
    link(out, a, b);
    link(into, b, a);
    const ca = comp.get(a);
    if (ca !== undefined && ca === comp.get(b)) return;
    const ahead = reach(out, b);
    if (!ahead.has(a)) return;
    const cycle = reach(into, a, ahead);
    for (const id of new Set([...cycle].map((n) => comp.get(n)).filter((id) => id !== undefined))) end(id);
    make([...cycle]);
  };
  const remove = (a: K, b: K) => {
    unlink(out, a, b);
    unlink(into, b, a);
    const ca = comp.get(a);
    if (ca === undefined || ca !== comp.get(b)) return;
    const nodes = members.get(ca)!;
    end(ca);
    rerun(nodes);
  };

  for (const [a, b] of initial) {
    link(out, a, b);
    link(into, b, a);
  }
  rerun();
  born = [];

  return {
    /** One commit's edges opened and closed: the cyclic components that died and were born. */
    update(opened: [K, K][], closed: [K, K][]): { died: Component<K>[]; born: Component<K>[] } {
      died = [];
      born = [];
      for (const [a, b] of closed) remove(a, b);
      if (opened.length > BULK) {
        for (const [a, b] of opened) {
          link(out, a, b);
          link(into, b, a);
        }
        for (const id of [...members.keys()]) end(id);
        rerun();
      } else for (const [a, b] of opened) add(a, b);
      // Only what lived before the update can have died, and only what lives after it was born; one
      // made again with the same members did neither.
      const key = (c: Component<K>) => c.members.join("\0");
      const short = new Set(born.map((c) => c.id));
      const gone = died.filter((c) => !short.has(c.id));
      const made = born.filter((c) => members.has(c.id));
      const before = new Map(gone.map((c) => [key(c), c.id]));
      const after = new Set(made.map(key));
      // One made again with the same members is the same component: it takes back its id, so what is
      // kept by that id (a fid) is found when it later changes or ends.
      for (const c of made) {
        const was = before.get(key(c));
        if (was === undefined) continue;
        members.set(was, members.get(c.id)!);
        members.delete(c.id);
        for (const n of c.members) comp.set(n, was);
      }
      return { died: gone.filter((c) => !after.has(key(c))), born: made.filter((c) => !before.has(key(c))) };
    },
    /** Every cyclic component now, by its first member. */
    cyclic(): Component<K>[] {
      return [...members].map(([id, m]) => ({ id, members: m })).sort((a, b) => (a.members[0]! < b.members[0]! ? -1 : 1));
    },
    /** The edges out of `node`, and into it. */
    outOf: (node: K): ReadonlySet<K> => out.get(node) ?? new Set(),
    intoOf: (node: K): ReadonlySet<K> => into.get(node) ?? new Set(),
  };
}

/** A component's members as one key. */
export const memberKey = (members: (string | number)[]) => members.join("\0");
/** Components born in one update, in member order, so fresh fids are given the same way however the components were found. */
export const inOrder = <K extends string | number>(cs: { id: number; members: K[] }[]) => [...cs].sort((a, b) => memberKey(a.members).localeCompare(memberKey(b.members)));

/** Jaccard of two sets. */
export function jaccard<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** The least Jaccard a born component needs to inherit a fid. */
export const INHERIT = 0.5;

/**
 * Which fid each born component takes: one-to-one, the highest Jaccard of member lineages first (at
 * least INHERIT), a tie going to the fid that sorts first, then to the born component listed first;
 * null for a component that takes none (it is new).
 */
export function inherit<T>(died: { fid: string; members: T[] }[], born: T[][]): (string | null)[] {
  const d = died.map((x) => ({ fid: x.fid, set: new Set(x.members) }));
  const b = born.map((m) => new Set(m));
  const pairs: { i: number; j: number; score: number }[] = [];
  d.forEach((x, i) => b.forEach((y, j) => {
    const score = jaccard(x.set, y);
    if (score >= INHERIT) pairs.push({ i, j, score });
  }));
  pairs.sort((p, q) => q.score - p.score || d[p.i]!.fid.localeCompare(d[q.i]!.fid) || p.j - q.j);
  const out: (string | null)[] = born.map(() => null);
  const used = new Set<number>();
  for (const p of pairs) {
    if (used.has(p.i) || out[p.j] !== null) continue;
    used.add(p.i);
    out[p.j] = d[p.i]!.fid;
  }
  return out;
}
