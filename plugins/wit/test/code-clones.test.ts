// Duplicated code (ARCH-15): token fingerprints winnowed per file, then hashes seen more than once mark
// duplicated line ranges. Pure; the fixtures are lexed with the TypeScript rules.
import assert from "node:assert/strict";
import { test } from "node:test";
import { duplicated, fingerprints } from "../src/analyze/code/clones.ts";
import { SPECS } from "../src/analyze/code/languages.ts";
import { lex, type Tok } from "../src/analyze/code/tokenize.ts";

const ts = SPECS.typescript!;
const toksOf = (src: string): Tok[] => lex(src, ts.lex, { n: 0 }).toks;
const printsOf = (src: string) => fingerprints(toksOf(src), { keywords: ts.keywords });
const rowsOf = (path: string, src: string) => printsOf(src).map((f) => ({ path, ...f }));

// 13 lines, 77 tokens: well over the 50-token window.
const BLOCK = (fn: string, a: string, b: string, n: number) => `function ${fn}(${a}, ${b}) {
  let total = ${n};
  for (const item of ${a}) {
    if (item.size > ${b}) {
      total += item.size * 2;
    } else {
      total -= 1;
    }
  }
  while (total > 100) total = total / 2;
  const label = "big";
  return [total, label, ${a}.length];
}
`;
const ORIGINAL = BLOCK("sum", "xs", "limit", 0);
const RENAMED = BLOCK("weigh", "parcels", "cap", 7);
const OTHER = "const sep = { a: 1 };\nexport default sep;\n";

// @req ARCH-15
test("fingerprints: under 50 tokens gives nothing; 50 tokens gives one window; the hashes are deterministic", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`).join(" ");
  assert.equal(toksOf(ids(49)).length, 49);
  assert.deepEqual(fingerprints(toksOf(ids(49))), []);
  assert.deepEqual(fingerprints([]), []);
  const one = fingerprints(toksOf(ids(50)));
  assert.equal(one.length, 1);
  assert.deepEqual({ startLine: one[0]!.startLine, endLine: one[0]!.endLine }, { startLine: 1, endLine: 1 });
  assert.ok(Number.isSafeInteger(one[0]!.hash) && one[0]!.hash >= 0);
  // all names, so every window hash is equal and each winnowing window keeps its rightmost:
  // 57 tokens give 8 hashes, one window of 8: one fingerprint; 58 give 9 hashes, two windows: two
  assert.equal(fingerprints(toksOf(ids(57))).length, 1);
  assert.equal(fingerprints(toksOf(ids(58))).length, 2);
  assert.deepEqual(printsOf(ORIGINAL), printsOf(ORIGINAL));
});

// @req ARCH-15
test("fingerprints: names become one symbol, numbers and strings another; operators and keywords stay as they are", () => {
  const h = (src: string) => fingerprints(toksOf(src), { keywords: ts.keywords, k: 3, w: 1 }).map((f) => f.hash);
  assert.deepEqual(h("a + b"), h("x + y"), "renamed names match");
  assert.deepEqual(h("1 + 'q'"), h("2 + \"r\""), "numbers and strings are one symbol");
  assert.notDeepEqual(h("a + b"), h("1 + b"), "a name is not a number");
  assert.notDeepEqual(h("a + b"), h("a - b"), "operators stay");
  assert.notDeepEqual(h("return a b"), h("c a b"), "keywords stay");
  assert.deepEqual(fingerprints(toksOf("return a b"), { k: 3, w: 1 }).map((f) => f.hash), h("c a b"), "with no keyword set every word is a name");
});

// @req ARCH-15
test("the hash is stable: a cached file's stored fingerprints must still match a rescanned copy's", () => {
  // a + 1 === return: name, operator, literal, a three-character operator and a keyword
  const got = fingerprints(toksOf("a + 1 === return"), { keywords: ts.keywords, k: 3, w: 1 }).map((f) => f.hash);
  assert.deepEqual(got, [3380927292669397, 4153104568486256, 5445102627593567]);
});

/** Winnowing by brute force: every window of w hashes, its minimum (rightmost on ties), each position once. */
function reference(all: { hash: number; startLine: number; endLine: number }[], w: number) {
  const out: typeof all = [];
  let last = -1;
  for (let j = 0; j + Math.min(w, all.length) <= all.length; j++) {
    let at = j;
    for (let x = j; x < j + Math.min(w, all.length); x++) if (all[x]!.hash <= all[at]!.hash) at = x;
    if (at !== last) out.push(all[at]!);
    last = at;
  }
  return out;
}

// @req ARCH-15
test("winnowing matches a brute-force reference on real code, for several windows", () => {
  const toks = toksOf(ORIGINAL + OTHER + RENAMED);
  for (const [k, w] of [[5, 4], [10, 8], [50, 8], [3, 30]] as const) {
    const all = fingerprints(toks, { keywords: ts.keywords, k, w: 1 });
    assert.equal(all.length, toks.length - k + 1, "a window of 1 keeps every hash");
    assert.deepEqual(fingerprints(toks, { keywords: ts.keywords, k, w }), reference(all, w), `k ${k} w ${w}`);
  }
});

// @req ARCH-15
test("winnowing keeps each window's minimum, the rightmost on ties, once per position, with its lines", () => {
  // all names: every 1-token hash is equal, so each 2-hash window keeps its right one: positions 1..5
  const toks = toksOf("a\nb\nc\nd\ne\nf");
  assert.deepEqual(fingerprints(toks, { k: 1, w: 2 }).map((f) => f.startLine), [2, 3, 4, 5, 6]);
  // a window of 2 tokens spans the lines of its first and last token
  assert.deepEqual(fingerprints(toks, { k: 2, w: 9 }).map((f) => [f.startLine, f.endLine]), [[5, 6]]);
});

// @req ARCH-15
test("identical copies across two files are one group, every line of both duplicated", () => {
  const rows = [...rowsOf("a.ts", ORIGINAL), ...rowsOf("b.ts", ORIGINAL)];
  const d = duplicated(rows, new Map([["a.ts", 13], ["b.ts", 13]]));
  assert.deepEqual(d.copies, [[{ path: "a.ts", startLine: 1, endLine: 13 }, { path: "b.ts", startLine: 1, endLine: 13 }]]);
  assert.equal(d.lines, 26);
  assert.equal(d.share, 1);
});

// @req ARCH-15
test("a copy with its names and literals renamed still matches", () => {
  const rows = [...rowsOf("a.ts", ORIGINAL), ...rowsOf("b.ts", OTHER + RENAMED)];
  const d = duplicated(rows, new Map([["a.ts", 13], ["b.ts", 15], ["c.ts", 22]]));
  assert.deepEqual(d.copies, [[{ path: "a.ts", startLine: 1, endLine: 13 }, { path: "b.ts", startLine: 3, endLine: 15 }]]);
  assert.equal(d.lines, 26);
  assert.equal(d.share, 26 / 50);
});

// @req ARCH-15
test("a copy within one file: two places in one group", () => {
  const src = ORIGINAL + OTHER + RENAMED;
  const d = duplicated(rowsOf("a.ts", src), new Map([["a.ts", 28]]));
  assert.deepEqual(d.copies, [[{ path: "a.ts", startLine: 1, endLine: 13 }, { path: "a.ts", startLine: 16, endLine: 28 }]]);
  assert.equal(d.lines, 26);
});

// @req ARCH-15
test("overlapping and adjacent ranges in a file merge, and the copies they link become one group", () => {
  const rows = [
    { path: "a.ts", hash: 1, startLine: 1, endLine: 10 }, { path: "b.ts", hash: 1, startLine: 1, endLine: 10 },
    { path: "a.ts", hash: 2, startLine: 5, endLine: 15 }, { path: "b.ts", hash: 2, startLine: 5, endLine: 15 },
    { path: "a.ts", hash: 3, startLine: 16, endLine: 20 }, { path: "c.ts", hash: 3, startLine: 1, endLine: 5 },
    { path: "a.ts", hash: 4, startLine: 40, endLine: 44 }, // seen once: not duplicated
    { path: "d.ts", hash: 5, startLine: 1, endLine: 2 }, { path: "e.ts", hash: 5, startLine: 3, endLine: 4 },
    { path: "d.ts", hash: 6, startLine: 4, endLine: 4 }, { path: "e.ts", hash: 6, startLine: 9, endLine: 9 }, // a line apart: not merged
  ];
  const d = duplicated(rows, new Map([["a.ts", 100], ["b.ts", 100]]));
  assert.deepEqual(d.copies, [
    [{ path: "a.ts", startLine: 1, endLine: 20 }, { path: "b.ts", startLine: 1, endLine: 15 }, { path: "c.ts", startLine: 1, endLine: 5 }],
    [{ path: "d.ts", startLine: 1, endLine: 2 }, { path: "e.ts", startLine: 3, endLine: 4 }],
    [{ path: "d.ts", startLine: 4, endLine: 4 }, { path: "e.ts", startLine: 9, endLine: 9 }],
  ]);
  assert.equal(d.lines, 20 + 15 + 5 + 2 + 2 + 1 + 1);
  assert.equal(d.share, 46 / 200);
});

// @req ARCH-15
test("empty input: nothing duplicated; share is null when there are no lines of code, never over 1", () => {
  assert.deepEqual(duplicated([], new Map()), { share: null, lines: 0, copies: [] });
  assert.deepEqual(duplicated([], new Map([["a.ts", 10]])), { share: 0, lines: 0, copies: [] });
  const rows = [{ path: "a.ts", hash: 9, startLine: 1, endLine: 30 }, { path: "b.ts", hash: 9, startLine: 1, endLine: 30 }];
  assert.equal(duplicated(rows, new Map()).share, null);
  assert.equal(duplicated(rows, new Map([["a.ts", 0], ["b.ts", 0]])).share, null);
  assert.equal(duplicated(rows, new Map([["a.ts", 1]])).share, 1, "one line of code is some");
  assert.equal(duplicated(rows, new Map([["a.ts", 20], ["b.ts", 20]])).share, 1, "blank lines inside a copy never push the share over 1");
});

// @req ARCH-15
test("copies: largest first, capped at 20", () => {
  const rows = Array.from({ length: 25 }, (_, i) => [
    { path: `f${String(i).padStart(2, "0")}.ts`, hash: i, startLine: 1, endLine: 1 + i },
    { path: `g${String(i).padStart(2, "0")}.ts`, hash: i, startLine: 1, endLine: 1 + i },
  ]).flat();
  const d = duplicated(rows, new Map([["x", 1000]]));
  assert.equal(d.copies.length, 20);
  assert.deepEqual(d.copies[0], [{ path: "f24.ts", startLine: 1, endLine: 25 }, { path: "g24.ts", startLine: 1, endLine: 25 }]);
  assert.deepEqual(d.copies[19]![0], { path: "f05.ts", startLine: 1, endLine: 6 });
  // equal sizes: by the first place's path, whichever comes first in the input
  const az = [{ path: "a.ts", hash: 99, startLine: 1, endLine: 1 }, { path: "z.ts", hash: 99, startLine: 1, endLine: 1 }];
  for (const tie of [[...rows.slice(0, 2), ...az], [...az, ...rows.slice(0, 2)]])
    assert.deepEqual(duplicated(tie, new Map()).copies.map((g) => g.map((p) => p.path)), [["a.ts", "z.ts"], ["f00.ts", "g00.ts"]]);
  // equal sizes and the same first file: by the first place's line
  const lines = [
    { path: "b.ts", hash: 1, startLine: 20, endLine: 21 }, { path: "a.ts", hash: 1, startLine: 20, endLine: 21 },
    { path: "a.ts", hash: 2, startLine: 1, endLine: 2 }, { path: "c.ts", hash: 2, startLine: 1, endLine: 2 },
  ];
  assert.deepEqual(duplicated(lines, new Map()).copies.map((g) => g.map((p) => `${p.path}:${p.startLine}`)), [["a.ts:1", "c.ts:1"], ["a.ts:20", "b.ts:20"]]);
});

// @req ARCH-15
test("copies: a group's size is its lines, however many places hold them", () => {
  // one place of 10 lines (a hash repeated in touching ranges) against three places of 3 lines: 10 > 9
  const one = [{ path: "b.ts", hash: 7, startLine: 1, endLine: 4 }, { path: "b.ts", hash: 7, startLine: 5, endLine: 10 }];
  const three = ["c.ts", "d.ts", "e.ts"].map((path) => ({ path, hash: 8, startLine: 1, endLine: 3 }));
  assert.deepEqual(duplicated([...three, ...one], new Map()).copies.map((g) => g.length), [1, 3]);
  // three places of 3 lines against one of 8: 9 > 8
  const eight = [{ path: "b.ts", hash: 7, startLine: 1, endLine: 4 }, { path: "b.ts", hash: 7, startLine: 5, endLine: 8 }];
  assert.deepEqual(duplicated([...eight, ...three], new Map()).copies.map((g) => g.length), [3, 1]);
});
