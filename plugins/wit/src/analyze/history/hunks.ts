/**
 * Line hunks (ARCH-45, ARCH-46): what changed between a file's two blobs, line by line, worked out in
 * the filler's process from what its blob scans keep of each blob: one 32-bit hash per line (a figure,
 * as the clone fingerprints are, never the text; CODE-5). The diff is git's histogram diff
 * (xdiff/xhistogram.c) with git's group sliding (xdl_change_compact, without the indent heuristic), so
 * its hunks are `git diff --histogram -U0 --no-indent-heuristic`'s; it is capped (DIFF_CAP: lines and
 * work), past which the changed middle is one hunk, and a region whose common lines all repeat past 64
 * times, where git falls back to its classic diff, is replaced whole. git also takes its classic diff
 * in a few regions of small files (1 in 150 of the seeded random edits the tests check); there this
 * diff keeps the histogram's anchor, a correct diff that can be a line or two longer than git's.
 *
 * From the hunks the fold keeps figures only: each function's lines added and deleted and its changed
 * ranges (`symbolChanges`), and each line's age, the commit it last changed in, as runs (`carryAges`).
 * Pure.
 */

/** A change: `aLen` lines of the old blob from line `a` (0-based) replaced by `bLen` lines of the new from `b`. */
export type Hunk = { a: number; aLen: number; b: number; bLen: number };
/** The most lines (both sides) and steps one diff takes before its changed middle is one hunk. */
export const DIFF_CAP = { lines: 50_000, work: 4_000_000 };
/** git's histogram: a line that repeats more than this often is never an anchor. */
const MAX_CHAIN = 64;

/** FNV-1a over a line's UTF-16 units and, when it has one, its newline (git tells "x" from "x\n"). */
function hash(text: string, from: number, to: number, newline: boolean): number {
  let h = 0x811c9dc5;
  for (let i = from; i < to; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  if (newline) h = Math.imul(h ^ 10, 0x01000193);
  return h >>> 0;
}

/** One hash per line of `text` (LF-ended; a last line without one apart), as base64 of little-endian 32-bit words. */
export function lineHashes(text: string): string {
  const out: number[] = [];
  let start = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", start)) {
    out.push(hash(text, start, i, true));
    start = i + 1;
  }
  if (start < text.length) out.push(hash(text, start, text.length, false));
  return Buffer.from(new Uint32Array(out).buffer).toString("base64");
}

/** The hashes `lineHashes` encoded. */
export function hashesOf(encoded: string): Uint32Array {
  const b = Buffer.from(encoded, "base64");
  return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

type Lcs = { begin1: number; end1: number; begin2: number; end2: number };

/**
 * The lines of `A` and `B` the diff changes (1-based flags, a 0 sentinel each side), by git's histogram
 * diff over regions kept on a stack, within `budget` steps; a region met past the budget is changed whole.
 */
function histogram(A: ArrayLike<number>, B: ArrayLike<number>, r1: Uint8Array, r2: Uint8Array, budget: { work: number }): void {
  const stack: [number, number, number, number][] = [[1, A.length, 1, B.length]];
  const whole = (line1: number, count1: number, line2: number, count2: number) => {
    r1.fill(1, line1, line1 + count1);
    r2.fill(1, line2, line2 + count2);
  };
  while (stack.length) {
    const [line1, count1, line2, count2] = stack.pop()!;
    if (count1 <= 0 || count2 <= 0 || budget.work <= 0) {
      whole(line1, Math.max(count1, 0), line2, Math.max(count2, 0));
      continue;
    }
    const end1 = line1 + count1 - 1;
    const end2 = line2 + count2 - 1;
    // scanA: each content's record (its first line in the region and its count), and each line's next of the same content.
    const recs = new Map<number, { ptr: number; cnt: number }>();
    const next = new Int32Array(count1 + 1);
    for (let ptr = end1; ptr >= line1; ptr--) {
      const rec = recs.get(A[ptr - 1]!);
      if (rec) {
        next[ptr - line1] = rec.ptr;
        rec.ptr = ptr;
        rec.cnt++;
      } else recs.set(A[ptr - 1]!, { ptr, cnt: 1 });
    }
    budget.work -= count1 + count2;
    const cnt = (ptr: number) => recs.get(A[ptr - 1]!)!.cnt;
    const lcs: Lcs = { begin1: 0, end1: 0, begin2: 0, end2: 0 };
    let best = MAX_CHAIN + 1;
    let common = false;
    for (let bPtr = line2; bPtr <= end2; ) {
      let bNext = bPtr + 1;
      const rec = recs.get(B[bPtr - 1]!);
      if (rec && rec.cnt <= best) {
        common = true;
        for (let as = rec.ptr; ; ) {
          let np = next[as - line1]!;
          let bs = bPtr;
          let ae = as;
          let be = bs;
          let rc = rec.cnt;
          while (line1 < as && line2 < bs && A[as - 2] === B[bs - 2]) {
            as--;
            bs--;
            if (rc > 1) rc = Math.min(rc, cnt(as));
          }
          while (ae < end1 && be < end2 && A[ae] === B[be]) {
            ae++;
            be++;
            if (rc > 1) rc = Math.min(rc, cnt(ae));
          }
          budget.work -= ae - as + 1;
          if (bNext <= be) bNext = be + 1;
          if (lcs.end1 - lcs.begin1 < ae - as || rc < best) {
            Object.assign(lcs, { begin1: as, begin2: bs, end1: ae, end2: be });
            best = rc;
          }
          while (np !== 0 && np <= ae) np = next[np - line1]!;
          if (np === 0) break;
          as = np;
        }
      }
      bPtr = bNext;
    }
    // git falls back to its classic diff where every common line repeats too often; here the region is changed whole.
    if ((common && best > MAX_CHAIN) || (lcs.begin1 === 0 && lcs.begin2 === 0)) {
      whole(line1, count1, line2, count2);
      continue;
    }
    stack.push([lcs.end1 + 1, end1 - lcs.end1, lcs.end2 + 1, end2 - lcs.end2], [line1, lcs.begin1 - line1, line2, lcs.begin2 - line2]);
  }
}

/**
 * git's xdl_change_compact without the indent heuristic, over one side's flags `r` (with `ro` the
 * other's): each group of changed lines slid up, then down as far as it goes (merging groups it meets),
 * then back up to line up with a group of the other side's when one can.
 */
function compact(h: ArrayLike<number>, r: Uint8Array, ho: ArrayLike<number>, ro: Uint8Array): void {
  const n = h.length;
  const no = ho.length;
  // A group's [start, end), 0-based; flag i of line i (0-based) is r[i + 1].
  const ch = (f: Uint8Array, i: number) => f[i + 1] === 1;
  const g = { start: 0, end: 0 };
  const go = { start: 0, end: 0 };
  const init = (f: Uint8Array, x: typeof g) => {
    x.start = x.end = 0;
    while (ch(f, x.end)) x.end++;
  };
  const nextGroup = (f: Uint8Array, x: typeof g, len: number) => {
    if (x.end === len) return false;
    x.start = x.end + 1;
    for (x.end = x.start; ch(f, x.end); x.end++);
    return true;
  };
  // The other side's groups move in step with this side's, so there is always one before (git BUGs otherwise).
  const prevGroup = (f: Uint8Array, x: typeof g) => {
    x.end = x.start - 1;
    for (x.start = x.end; ch(f, x.start - 1); x.start--);
  };
  const slideDown = () => {
    if (g.end < n && h[g.start] === h[g.end]) {
      r[g.start++ + 1] = 0;
      r[g.end++ + 1] = 1;
      while (ch(r, g.end)) g.end++;
      return true;
    }
    return false;
  };
  const slideUp = () => {
    if (g.start > 0 && h[g.start - 1] === h[g.end - 1]) {
      r[--g.start + 1] = 1;
      r[--g.end + 1] = 0;
      while (ch(r, g.start - 1)) g.start--;
      return true;
    }
    return false;
  };
  init(r, g);
  init(ro, go);
  for (;;) {
    if (g.end !== g.start) {
      let size: number;
      let earliest: number;
      let matching = -1;
      do {
        size = g.end - g.start;
        matching = -1;
        while (slideUp()) prevGroup(ro, go);
        earliest = g.end;
        if (go.end > go.start) matching = g.end;
        while (slideDown()) {
          nextGroup(ro, go, no);
          if (go.end > go.start) matching = g.end;
        }
      } while (size !== g.end - g.start);
      if (g.end !== earliest && matching !== -1) {
        while (go.end === go.start) {
          slideUp();
          prevGroup(ro, go);
        }
      }
    }
    if (!nextGroup(r, g, n)) break;
    nextGroup(ro, go, no);
  }
}

/** git's hunks of `a` → `b` (line hashes), capped by `cap`. */
export function diffLines(a: ArrayLike<number>, b: ArrayLike<number>, cap: { lines: number; work: number } = DIFF_CAP): Hunk[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let post = 0;
  while (post < a.length - pre && post < b.length - pre && a[a.length - 1 - post] === b[b.length - 1 - post]) post++;
  if (pre === a.length && pre === b.length) return [];
  const middle: Hunk = { a: pre, aLen: a.length - pre - post, b: pre, bLen: b.length - pre - post };
  if (a.length + b.length > cap.lines) return [middle];
  const r1 = new Uint8Array(a.length + 2);
  const r2 = new Uint8Array(b.length + 2);
  const budget = { work: cap.work };
  histogram(a, b, r1, r2, budget);
  if (budget.work < 0) return [middle];
  compact(a, r1, b, r2);
  compact(b, r2, a, r1);
  // xdl_build_script: the runs where either side changes, read back to front.
  const out: Hunk[] = [];
  for (let i1 = a.length, i2 = b.length; i1 > 0 || i2 > 0; ) {
    if (r1[i1] || r2[i2]) {
      const l1 = i1;
      const l2 = i2;
      while (r1[i1]) i1--;
      while (r2[i2]) i2--;
      out.push({ a: i1, aLen: l1 - i1, b: i2, bLen: l2 - i2 });
    } else {
      i1--;
      i2--;
    }
  }
  return out.reverse();
}

/** A line's age as runs: `len` lines in a row last changed in the commit at `pos`. */
export type Run = [len: number, pos: number];

/** Adds `len` lines of age `pos` to `runs`, joining the last run when it is the same age. */
function push(runs: Run[], len: number, pos: number): void {
  if (len <= 0) return;
  const last = runs.at(-1);
  if (last && last[1] === pos) last[0] += len;
  else runs.push([len, pos]);
}

/**
 * Each line's age after a commit at `pos`, from its ages before (null: the file is new to the fold, so
 * every line is this commit's) and the commit's hunks: a line kept keeps its age, a line added takes `pos`.
 */
export function carryAges(before: Run[] | null, hunks: Hunk[], n: number, pos: number): Run[] {
  const out: Run[] = [];
  if (!before) {
    push(out, n, pos);
    return out;
  }
  // The old lines' ages one by one, as a cursor over the runs.
  let run = 0;
  let left = before[0]?.[0] ?? 0;
  const keep = (count: number) => {
    while (count > 0) {
      const take = Math.min(count, left);
      push(out, take, before[run]![1]);
      count -= take;
      left -= take;
      if (left === 0) left = before[++run]?.[0] ?? 0;
    }
  };
  const skip = (count: number) => {
    while (count > 0) {
      const take = Math.min(count, left);
      count -= take;
      left -= take;
      if (left === 0) left = before[++run]?.[0] ?? 0;
    }
  };
  let a = 0;
  for (const h of hunks) {
    keep(h.a - a);
    skip(h.aLen);
    push(out, h.bLen, pos);
    a = h.a + h.aLen;
  }
  keep(before.reduce((s, r) => s + r[0], 0) - a);
  return out;
}

/** A function's span in a blob (1-based, inclusive) and its symbol lineage. */
export type FnSpan = { lineage: number; start: number; end: number };
/** A range of a function's changed lines after the commit: from `line`, `added` lines added, and `deleted` lines deleted there. */
export type Range = [line: number, added: number, deleted: number];
/** One function's change in a commit: its lines added and deleted, and its changed ranges (null when it is gone). */
export type SymbolChange = { lineage: number; added: number; deleted: number; ranges: Range[] | null };
/** The most ranges kept per function; past them, the rest are one range to the last one's end. */
export const MAX_RANGES = 32;

const overlap = (s: number, len: number, start: number, end: number) => Math.max(0, Math.min(s + len, end) - Math.max(s, start - 1));

/**
 * Each function's change over a commit, from each touched file's hunks and its functions before (`old`)
 * and after (`now`): lines deleted inside its old span, lines added inside its new one, and a range for
 * each hunk that touches it after (a deletion inside it is a range of none added, at the line after
 * it). A function moved between files is one row; one with no change has none.
 */
export function symbolChanges(files: { hunks: Hunk[]; old: FnSpan[]; now: FnSpan[] }[]): SymbolChange[] {
  const by = new Map<number, { added: number; deleted: number; ranges: Range[]; lives: boolean }>();
  const row = (lineage: number) => by.get(lineage) ?? by.set(lineage, { added: 0, deleted: 0, ranges: [], lives: false }).get(lineage)!;
  for (const f of files) {
    const olds = new Map(f.old.map((s) => [s.lineage, s]));
    for (const n of f.now) row(n.lineage).lives = true;
    for (const h of f.hunks) {
      for (const o of f.old) {
        if (f.now.some((n) => n.lineage === o.lineage)) continue;
        const del = overlap(h.a, h.aLen, o.start, o.end);
        if (del) row(o.lineage).deleted += del;
      }
      for (const n of f.now) {
        const o = olds.get(n.lineage);
        const add = overlap(h.b, h.bLen, n.start, n.end);
        const del = o ? overlap(h.a, h.aLen, o.start, o.end) : 0;
        if (!add && !del) continue;
        const r = row(n.lineage);
        r.added += add;
        r.deleted += del;
        r.ranges.push([add ? Math.max(h.b, n.start - 1) + 1 : Math.min(Math.max(h.b + 1, n.start), n.end), add, del]);
      }
    }
  }
  const out: SymbolChange[] = [];
  for (const [lineage, r] of [...by].sort((x, y) => x[0] - y[0])) {
    if (!r.added && !r.deleted) continue;
    out.push({ lineage, added: r.added, deleted: r.deleted, ranges: r.lives && r.ranges.length ? capped(r.ranges) : null });
  }
  return out;
}

/** A function's ranges kept to MAX_RANGES: the rest one range from the first of them to the last one's end. */
function capped(ranges: Range[]): Range[] {
  if (ranges.length <= MAX_RANGES) return ranges;
  const rest = ranges.slice(MAX_RANGES - 1);
  const line = rest[0]![0];
  const end = Math.max(...rest.map(([l, add]) => l + add - 1));
  return [...ranges.slice(0, MAX_RANGES - 1), [line, Math.max(end - line + 1, 0), rest.reduce((s, r) => s + r[2], 0)]];
}
