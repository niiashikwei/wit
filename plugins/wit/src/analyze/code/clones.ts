// Duplicated code (ARCH-15), from tokens in the style of winnowing (Schleimer, Wilkerson and Aiken, 2003).
// A file's tokens are normalised (every name one symbol, every number and string another; operators and
// keywords stay as they are, so a copy with its names changed still matches), every run of K tokens is
// hashed with a rolling hash, and each window of W consecutive hashes keeps its minimum (the rightmost on
// ties), so any shared run of K + W - 1 tokens shares a fingerprint. Across files, a hash seen more than
// once marks the lines it covers as duplicated. Pure: no file or store access; never source text.
import { ID, NUM, STR, type Tok, type Work } from "./tokenize.ts";

export const K = 50;
export const W = 8;
/** At most this many groups of copies are listed. */
export const MAX_COPIES = 20;

export type Fingerprint = { hash: number; startLine: number; endLine: number };
export type Place = { path: string; startLine: number; endLine: number };
export type Duplication = {
  /** Duplicated lines over the lines of code; null when there are none. */
  share: number | null;
  /** Duplicated lines: the union per file, summed. */
  lines: number;
  /** Places holding the same code, merged per file, largest group first. */
  copies: Place[][];
};

const NAME = 1;
const LITERAL = 2;
const B1 = 1_000_003;
const B2 = 769;

/** A token's symbol: names and literals collapse, anything else hashes its text. */
function symbol(t: Tok, keywords: Set<string>, cache: Map<string, number>): number {
  if (t.k === ID && !keywords.has(t.t)) return NAME;
  if (t.k === NUM || t.k === STR) return LITERAL;
  let s = cache.get(t.t);
  if (s === undefined) {
    s = 2166136261;
    for (let i = 0; i < t.t.length; i++) s = Math.imul(s ^ t.t.charCodeAt(i), 16777619);
    cache.set(t.t, (s = (s >>> 0) + 3));
  }
  return s;
}

/** b^e in 32-bit arithmetic. */
function power(b: number, e: number): number {
  let p = 1;
  for (let i = 0; i < e; i++) p = Math.imul(p, b);
  return p;
}

/** A file's fingerprints: the winnowed hashes of every K-token window, with the lines of its first and last
 *  token. Fewer than K tokens give none. Linear in the tokens. */
export function fingerprints(toks: Tok[], opts: { keywords?: Set<string>; k?: number; w?: number; work?: Work } = {}): Fingerprint[] {
  const k = opts.k ?? K;
  const w = opts.w ?? W;
  const work = opts.work ?? { n: 0 };
  const keywords = opts.keywords ?? new Set<string>();
  const n = toks.length;
  if (n < k) return [];
  const cache = new Map<string, number>();
  const sym = toks.map((t) => symbol(t, keywords, cache));
  // two 32-bit polynomial hashes rolled together, combined into one safe integer
  const top1 = power(B1, k - 1);
  const top2 = power(B2, k - 1);
  let h1 = 0;
  let h2 = 0;
  const hashes: number[] = [];
  for (let i = 0; i < n; i++) {
    work.n++;
    if (i >= k) {
      h1 = (h1 - Math.imul(sym[i - k]!, top1)) | 0;
      h2 = (h2 - Math.imul(sym[i - k]!, top2)) | 0;
    }
    h1 = (Math.imul(h1, B1) + sym[i]!) | 0;
    h2 = (Math.imul(h2, B2) + sym[i]!) | 0;
    if (i >= k - 1) hashes.push((h1 >>> 0) * 2097152 + (h2 >>> 11));
  }
  const m = hashes.length;
  // a monotonic queue of positions: each window's minimum, the rightmost on ties
  const out: Fingerprint[] = [];
  const q: number[] = [];
  let head = 0;
  let last = -1;
  const span = Math.min(w, m);
  for (let j = 0; j < m; j++) {
    work.n++;
    while (q.length > head && hashes[q[q.length - 1]!]! >= hashes[j]!) q.pop();
    q.push(j);
    if (q[head]! <= j - span) head++;
    if (j < span - 1) continue;
    const at = q[head]!;
    if (at === last) continue;
    last = at;
    out.push({ hash: hashes[at]!, startLine: toks[at]!.line, endLine: toks[at + k - 1]!.end });
  }
  return out;
}

/** Duplicated code from every file's fingerprints: hashes seen more than once (in one file or across files)
 *  mark line ranges; ranges that overlap or touch in a file merge, and places linked by a shared hash form a
 *  group. `nlocByPath`: the lines of code of the files counted (the caller leaves tests out). */
export function duplicated(rows: (Place & { hash: number })[], nlocByPath: Map<string, number>): Duplication {
  const byHash = new Map<number, (Place & { hash: number })[]>();
  for (const r of rows) {
    const g = byHash.get(r.hash);
    if (g) g.push(r);
    else byHash.set(r.hash, [r]);
  }
  const dups = [...byHash.values()].filter((g) => g.length > 1);
  const byPath = new Map<string, Place[]>();
  for (const g of dups)
    for (const r of g) {
      const list = byPath.get(r.path);
      if (list) list.push(r);
      else byPath.set(r.path, [r]);
    }
  // merged regions per file, and which region each duplicated row fell in
  const regions: Place[] = [];
  const regionOf = new Map<Place, number>();
  for (const [path, list] of byPath) {
    list.sort((a, b) => a.startLine - b.startLine);
    let cur: Place | null = null;
    for (const r of list) {
      if (!cur || r.startLine > cur.endLine + 1) regions.push((cur = { path, startLine: r.startLine, endLine: r.endLine }));
      else cur.endLine = Math.max(cur.endLine, r.endLine);
      regionOf.set(r, regions.length - 1);
    }
  }
  const lines = regions.reduce((s, r) => s + r.endLine - r.startLine + 1, 0);
  const total = [...nlocByPath.values()].reduce((s, x) => s + x, 0);
  return { share: total > 0 ? Math.min(1, lines / total) : null, lines, copies: groups(regions, dups.map((g) => g.map((r) => regionOf.get(r)!))) };
}

/** Regions linked by a shared hash, as groups: union-find, then the largest first. */
function groups(regions: Place[], links: number[][]): Place[][] {
  const parent = regions.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!;
    return x;
  };
  for (const l of links) for (const r of l) parent[find(r)] = find(l[0]!);
  const by = new Map<number, Place[]>();
  for (const [i, r] of regions.entries()) {
    const root = find(i);
    const g = by.get(root);
    if (g) g.push(r);
    else by.set(root, [r]);
  }
  const size = (g: Place[]) => g.reduce((s, r) => s + r.endLine - r.startLine + 1, 0);
  const order = (a: Place, b: Place) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.startLine - b.startLine);
  return [...by.values()]
    .map((g) => g.sort(order))
    .sort((a, b) => size(b) - size(a) || order(a[0]!, b[0]!))
    .slice(0, MAX_COPIES);
}
