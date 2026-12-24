// Symbol identity across a commit (DATA-14 §Identity), matched in two stages over the functions of the
// files the commit touched. Stage 1, within each (file, owner, name) group (anonymous functions by
// file, owner and kind): a minimum-cost assignment on the start-line delta after the commit's shifts
// (read from the functions that match by name alone), nloc, parameter count and body difference, the
// ordinal only breaking ties. Stage 2, across the commit: what is still unmatched is matched by body
// fingerprint Jaccard ≥ 0.6 with the same kind and parameter count, so a method renamed, a function
// moved in a file split and an extracted class keep their identity.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assign, matchSymbols, type Sym, symbolsOf } from "../src/analyze/history/identity.ts";
import { scanBlob } from "../src/analyze/code/scan.ts";
import { random } from "./sim/project.ts";

/** A file's functions as identity sees them, scanned from source. */
const syms = (file: number, path: string, src: string): Sym[] => symbolsOf(file, scanBlob(path, src)!);
/** The match as names: "old → new (stage)", born and died. */
function named(old: Sym[], now: Sym[]) {
  const m = matchSymbols(old, now);
  const label = (s: Sym) => `${s.file}:${s.owner ? `${s.owner}.` : ""}${s.name}@${s.start}`;
  return {
    pairs: m.matched.map((p) => `${label(old[p.old]!)} → ${label(now[p.new]!)} (${p.stage})`).sort(),
    born: m.born.map((i) => label(now[i]!)).sort(),
    died: m.died.map((i) => label(old[i]!)).sort(),
  };
}
/** A three-line body whose shape (its operators, which the fingerprint keeps) differs for each n below 10. */
const OPS = ["+", "-", "*", "/", "%", "&", "|", "^", "<<", "**"];
const body = (n: number) => `  let t = 0;\n  for (const x of xs) { if (x > t) t ${OPS[n % 10]}= x; else t ${OPS[(n + 3) % 10]}= 1; }\n  return t ${OPS[(n + 7) % 10]} xs.length;\n`;

// @req DATA-14
test("a scan's functions become symbols with their file, owner, name, kind, start, nloc, parameters and fingerprint", () => {
  const s = syms(7, "a.ts", `class A {\n  m(a, b) {\n${body(1)}  }\n}\nconst f = () => 1;\n[1].map((x) => x);\n`);
  assert.deepEqual(
    s.map(({ fp, ...rest }) => ({ ...rest, fp: fp.length > 0 })),
    [
      { file: 7, owner: "A", name: "m", kind: "function", start: 2, nloc: 5, params: 2, fp: true },
      // A body under five tokens has no fingerprint.
      { file: 7, owner: null, name: "f", kind: "function", start: 8, nloc: 1, params: 0, fp: false },
      { file: 7, owner: null, name: "(anonymous)", kind: "anonymous", start: 9, nloc: 1, params: 1, fp: true },
    ],
  );
});

// @req DATA-14
test("stage 1: functions keep their identity by name through lines inserted above them; an overload inserted takes no other's identity", () => {
  const before = `function a(xs) {\n${body(1)}}\nfunction f(xs) {\n${body(2)}}\nfunction f(xs, y) {\n${body(3)}}\n`;
  const after = `// one\n// two\nfunction a(xs) {\n${body(1)}}\nfunction f(xs) {\n${body(2)}}\nfunction f(s: string) {\n  return s;\n}\nfunction f(xs, y) {\n${body(3)}}\n`;
  assert.deepEqual(named(syms(1, "a.ts", before), syms(1, "a.ts", after)), {
    pairs: ["1:a@1 → 1:a@3 (1)", "1:f@11 → 1:f@16 (1)", "1:f@6 → 1:f@8 (1)"],
    born: ["1:f@13"],
    died: [],
  });
  // Each line takes the shift of the nearest function matched by name at or above it: a gains 2 lines
  // above it, b 3 more; the overloads between them shift by a's 2, and the one deleted goes.
  const two = `function a(xs) {\n${body(1)}}\nfunction f(xs) {\n${body(2)}}\nfunction f(xs, y) {\n${body(3)}}\nfunction b(xs) {\n${body(4)}}\n`;
  const moved = `// one\n// two\nfunction a(xs) {\n${body(1)}}\nfunction f(xs, y) {\n${body(3)}}\n// three\n// four\n// five\n// six\nfunction b(xs) {\n${body(4)}}\n`;
  assert.deepEqual(named(syms(1, "a.ts", two), syms(1, "a.ts", moved)), {
    pairs: ["1:a@1 → 1:a@3 (1)", "1:b@16 → 1:b@17 (1)", "1:f@11 → 1:f@8 (1)"],
    born: [],
    died: ["1:f@6"],
  });
  // Overloads that swap places are told apart by their parameters and bodies, not their order.
  const swapped = `function f(xs, y) {\n${body(3)}}\nfunction f(xs) {\n${body(2)}}\n`;
  const plain = `function f(xs) {\n${body(2)}}\nfunction f(xs, y) {\n${body(3)}}\n`;
  assert.deepEqual(named(syms(1, "a.ts", plain), syms(1, "a.ts", swapped)).pairs, ["1:f@1 → 1:f@6 (1)", "1:f@6 → 1:f@1 (1)"]);
});

// @req DATA-14
test("stage 1: anonymous callbacks are matched within their file and owner, an inserted one born, the others kept, by line, size and body", () => {
  const cb = (n: number) => `it("case ${n}", () => {\n${body(n)}});\n`;
  const before = [1, 2, 3].map(cb).join("");
  const after = [cb(1), `it("new", () => {\n  return 0;\n});\n`, cb(2), cb(3)].join("");
  const r = named(syms(1, "a.test.ts", before), syms(1, "a.test.ts", after));
  assert.deepEqual(r.pairs, ["1:(anonymous)@1 → 1:(anonymous)@1 (1)", "1:(anonymous)@11 → 1:(anonymous)@14 (1)", "1:(anonymous)@6 → 1:(anonymous)@9 (1)"]);
  assert.deepEqual(r.born, ["1:(anonymous)@6"]);
});

// @req DATA-14
test("stage 2: a method renamed, a function moved to a new file in a split and an extracted class keep their identity across the commit", () => {
  const before = `class Cart {\n  total(xs) {\n${body(1)}  }\n  tax(xs) {\n${body(2)}  }\n}\nfunction ship(xs) {\n${body(3)}}\n`;
  // total renamed to sum; tax extracted into class Tax; ship moved to file 2.
  const after1 = `class Cart {\n  sum(xs) {\n${body(1)}  }\n}\nclass Tax {\n  tax(xs) {\n${body(2)}  }\n}\n`;
  const after2 = `export function ship(xs) {\n${body(3)}}\n`;
  const r = named(syms(1, "cart.ts", before), [...syms(1, "cart.ts", after1), ...syms(2, "ship.ts", after2)]);
  assert.deepEqual(r.pairs, ["1:Cart.tax@7 → 1:Tax.tax@9 (2)", "1:Cart.total@2 → 1:Cart.sum@2 (2)", "1:ship@13 → 2:ship@1 (2)"]);
  assert.deepEqual([r.born, r.died], [[], []]);
});

// @req DATA-14
test("stage 2 needs the same kind, the same parameter count and a Jaccard of at least 0.6", () => {
  const old = syms(1, "a.ts", `function total(xs) {\n${body(1)}}\n`);
  // Another parameter: not the same function.
  assert.deepEqual(named(old, syms(1, "a.ts", `function sum(xs, ys) {\n${body(1)}}\n`)).pairs, []);
  // An arrow with the same body is another kind.
  assert.deepEqual(named(old, syms(1, "a.ts", `[1].map((xs) => {\n${body(1)}});\n`)).pairs, []);
  // A different body: born and died.
  const r = named(old, syms(1, "a.ts", "function sum(xs) {\n  return xs.length > 2 ? xs.pop() : undefined;\n}\n"));
  assert.deepEqual([r.pairs, r.born, r.died], [[], ["1:sum@1"], ["1:total@1"]]);
  // At the threshold: shared 6 of 10 hashes matches, 5 of 10 doesn't.
  const s = (fp: number[], name: string): Sym => ({ file: 1, owner: null, name, kind: "function", start: 1, nloc: 1, params: 0, fp });
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.equal(matchSymbols([s(eight, "a")], [s([1, 2, 3, 4, 5, 6, 9, 10], "b")]).matched.length, 1, "6 / 10 = 0.6");
  assert.equal(matchSymbols([s(eight, "a")], [s([1, 2, 3, 4, 5, 9, 10, 11], "b")]).matched.length, 0, "5 / 11 < 0.6");
  // Two empty fingerprints are nothing to compare.
  assert.equal(matchSymbols([s([], "a")], [s([], "b")]).matched.length, 0);
  // Between equals, the first.
  assert.deepEqual(matchSymbols([s([1, 2], "a")], [s([1, 2], "b"), s([1, 2], "c")]).matched, [{ old: 0, new: 0, stage: 2 }]);
  // The best Jaccard wins when two could.
  const m = matchSymbols([s([1, 2, 3, 4, 5], "a")], [s([1, 2, 3, 4, 9], "b"), s([1, 2, 3, 4, 5], "c")]);
  assert.deepEqual(m.matched, [{ old: 0, new: 1, stage: 2 }]);
});

// @req DATA-14
test("the assignment is a minimum-cost one: it equals the best over every permutation of random matrices, either way round", () => {
  const rnd = random(13);
  const permutations = (k: number, of: number[]): number[][] =>
    k === 0 ? [[]] : of.flatMap((x, i) => permutations(k - 1, [...of.slice(0, i), ...of.slice(i + 1)]).map((p) => [x, ...p]));
  for (let t = 0; t < 200; t++) {
    const n = 1 + rnd.int(4);
    const m = 1 + rnd.int(5);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => rnd.int(10)));
    const got = assign(cost);
    assert.equal(got.filter((c) => c >= 0).length, Math.min(n, m));
    assert.equal(new Set(got.filter((c) => c >= 0)).size, Math.min(n, m), "one-to-one");
    const total = got.reduce((sum, c, r) => sum + (c >= 0 ? cost[r]![c]! : 0), 0);
    let best = Infinity;
    if (n <= m) for (const p of permutations(n, [...Array(m).keys()])) best = Math.min(best, p.reduce((s, c, r) => s + cost[r]![c]!, 0));
    else for (const p of permutations(m, [...Array(n).keys()])) best = Math.min(best, p.reduce((s, r, c) => s + cost[r]![c]!, 0));
    assert.equal(total, best, JSON.stringify(cost));
  }
  assert.deepEqual(assign([]), []);
});

// @req DATA-14
test("a group too large for the exact assignment is matched greedily by cost, still one-to-one", () => {
  const cb = (n: number) => `it("c${n}", () => {\n${body(n)}});\n`;
  const many = Array.from({ length: 40 }, (_, i) => cb(i)).join("");
  const r = named(syms(1, "a.test.ts", many), syms(1, "a.test.ts", `// moved down\n${many}`));
  assert.equal(r.pairs.length, 40);
  assert.ok(r.pairs.every((p) => /@(\d+) → 1:\(anonymous\)@(\d+)/.exec(p)!.slice(1).map(Number).reduce((a, b) => b - a) === 1), "each to the one a line below");
});
