// Line hunks (ARCH-45, 2.15): the filler's in-process histogram diff of a file's two blobs, checked
// against git's own (`git diff --no-index --histogram -U0 --no-indent-heuristic`), and what the fold
// keeps of it: figures only (each function's lines added and deleted and its changed ranges; each
// line's age), never source text.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { carryAges, DIFF_CAP, diffLines, type Hunk, hashesOf, lineHashes, MAX_RANGES, type Run, symbolChanges } from "../src/analyze/history/hunks.ts";
import { filesAt, symbolsAt } from "../src/analyze/history/fold.ts";
import { scanBlob } from "../src/analyze/code/scan.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const dir = tmp("wit-hunks-");
let files = 0;

/** git's hunks for `a` → `b`, as `@@ -s,c +s,c @@` headers. */
function gitHunks(a: string, b: string): string[] {
  const pa = join(dir, `a${files}`);
  const pb = join(dir, `b${files++}`);
  writeFileSync(pa, a);
  writeFileSync(pb, b);
  let out = "";
  try {
    out = execFileSync("git", ["diff", "--no-index", "--no-color", "--histogram", "-U0", "--no-indent-heuristic", pa, pb], { encoding: "utf8" });
  } catch (e) {
    out = (e as { stdout: string }).stdout;
  }
  return out.split("\n").filter((l) => l.startsWith("@@")).map((l) => l.replace(/ @@.*$/, " @@"));
}
/** A hunk as git heads it: a run of none starts at the line before it, and a count of one is left out. */
const header = (h: Hunk) => {
  const side = (s: number, n: number) => `${n ? s + 1 : s}${n === 1 ? "" : `,${n}`}`;
  return `@@ -${side(h.a, h.aLen)} +${side(h.b, h.bLen)} @@`;
};
const ours = (a: string, b: string) => diffLines(hashesOf(lineHashes(a)), hashesOf(lineHashes(b))).map(header);
const same = (a: string, b: string, why: string) => assert.deepEqual(ours(a, b), gitHunks(a, b), why);

const fn = (name: string, body: string[]) => [`export function ${name}() {`, ...body.map((l) => `  ${l}`), "}", ""].join("\n");
const base = [fn("a", ["let x = 1;", "x++;", "return x;"]), fn("b", ["return 2;"]), fn("c", ["if (x) {", "  y();", "}", "return 3;"])].join("\n");

// @req ARCH-45
test("the in-process histogram diff gives git's own hunks: insertions, deletions, replacements, moves, empty sides and a last line with no newline", () => {
  same(base, base, "no change, no hunk");
  same(base, base.replace("x++;", "x++;\n  x *= 2;"), "a line inserted");
  same(base, base.replace("  return 2;\n", ""), "a line deleted");
  same(base, base.replace("return 3;", "return 4;"), "a line replaced");
  same(base, base.replace("let x = 1;", "let x = 10;").replace("return 3;", "return 30;"), "two hunks");
  same(base, [fn("c", ["if (x) {", "  y();", "}", "return 3;"]), fn("a", ["let x = 1;", "x++;", "return x;"]), fn("b", ["return 2;"])].join("\n"), "a function moved up");
  same("", base, "a file added");
  same(base, "", "a file emptied");
  same("a\nb", "a\nb\n", "a newline added to the last line changes it");
  same("a\nb\nc\n", "x\ny\n", "nothing in common");
  same("}\n}\n}\n", "}\n}\n", "a repeated line removed slides as git slides it");
  same("a\n}\n\n}\n\nb\n", "a\n}\n\n}\n\n}\n\nb\n", "a block inserted among repeats aligns as git aligns it");
  same("b\na\na\na\nb\nb\na\na\nb\nb\n", "a\nc\nc\na\na\nb\nc\n", "a group slid down into the next merges with it, as git's does");
});

/** A seeded generator, so the random cases are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Applies hunks to `a`'s lines, taking the added lines from `b`: the diff is correct when this gives `b`. */
function apply(a: string[], b: string[], hunks: Hunk[]): string[] {
  const out: string[] = [];
  let at = 0;
  for (const h of hunks) {
    out.push(...a.slice(at, h.a), ...b.slice(h.b, h.b + h.bLen));
    at = h.a + h.aLen;
  }
  return [...out, ...a.slice(at)];
}

// @req ARCH-45
test("on 400 seeded random edits of code with repeated lines (braces, blanks), every diff is correct and at least 99% are git's own hunks", () => {
  let differ = 0;
  for (const seed of [7, 11]) differ += randomEdits(seed);
  assert.ok(differ <= 4, `${differ} of 400 differ from git`);
});

/** 200 random edits from `seed`: each diff checked by applying it; how many differ from git's. */
function randomEdits(seed: number): number {
  let differ = 0;
  const r = rng(seed);
  const pool = ["}", "", "  return x;", "  x++;", "if (a) {", "} else {", "  y();", "const z = 1;", "// note", "export function f() {"];
  const lines = (n: number) => Array.from({ length: n }, () => pool[Math.floor(r() * pool.length)]!);
  for (let i = 0; i < 200; i++) {
    const a = lines(5 + Math.floor(r() * 40));
    const b = [...a];
    for (let k = 1 + Math.floor(r() * 4); k > 0; k--) {
      const at = Math.floor(r() * (b.length + 1));
      const op = r();
      if (op < 0.4) b.splice(at, 0, ...lines(1 + Math.floor(r() * 4)));
      else if (op < 0.7) b.splice(at, 1 + Math.floor(r() * 3));
      else b.splice(at, 1, `const v${i} = ${k};`);
    }
    const text = (ls: string[]) => (ls.length ? `${ls.join("\n")}\n` : "");
    const hunks = diffLines(hashesOf(lineHashes(text(a))), hashesOf(lineHashes(text(b))));
    assert.deepEqual(apply(a, b, hunks), b, `seed ${seed} case ${i} applies`);
    if (JSON.stringify(hunks.map(header)) !== JSON.stringify(gitHunks(text(a), text(b)))) differ++;
  }
  return differ;
}

// @req ARCH-45
test("the diff is capped: past its line or work cap the changed middle (common ends trimmed) is one hunk, and a region every common line of which repeats past 64 times is replaced whole", () => {
  const a = hashesOf(lineHashes("h\na\nb\nc\nt\n"));
  const b = hashesOf(lineHashes("h\nc\nb\na\nt\n"));
  assert.deepEqual(diffLines(a, b, { lines: 4, work: DIFF_CAP.work }), [{ a: 1, aLen: 3, b: 1, bLen: 3 }], "over the line cap");
  assert.deepEqual(diffLines(a, b, { lines: DIFF_CAP.lines, work: 1 }), [{ a: 1, aLen: 3, b: 1, bLen: 3 }], "over the work cap");
  assert.ok(diffLines(a, b).length > 1, "under both caps, the histogram finds the common line");
  const brace = Array.from({ length: 70 }, () => "}");
  const rep = (ls: string[]) => hashesOf(lineHashes(`${ls.join("\n")}\n`));
  assert.deepEqual(diffLines(rep(["x", ...brace]), rep([...brace, "y"])), [{ a: 0, aLen: 71, b: 0, bLen: 71 }]);
});

// @req ARCH-45
test("line hashes are figures: one 32-bit hash per line (a last line without a newline apart), never the text", () => {
  const h = lineHashes("secret = 1\nsecret = 1\nend");
  assert.equal(hashesOf(h).length, 3);
  assert.equal(hashesOf(h)[0], hashesOf(h)[1]);
  assert.notEqual(hashesOf(lineHashes("end"))[0], hashesOf(lineHashes("end\n"))[0], "git reads a last line without its newline as another line");
  assert.ok(!h.includes("secret"));
  assert.equal(hashesOf(lineHashes("")).length, 0);
  assert.equal(hashesOf(lineHashes("a\n")).length, 1);
});

// @req ARCH-45
test("each function's lines added and deleted and its changed ranges (its own coordinates after the commit), from the hunks inside it before and after", () => {
  // a: lines 1–5 before and after; b: 7–9 before, 7–10 after (a line inserted at 9); c: 11–13 before, gone after; d: born at 12–14.
  const hunks: Hunk[] = [
    { a: 2, aLen: 1, b: 2, bLen: 1 },
    { a: 8, aLen: 0, b: 8, bLen: 1 },
    { a: 10, aLen: 3, b: 11, bLen: 3 },
  ];
  const changes = symbolChanges([{ hunks, old: [{ lineage: 1, start: 1, end: 5 }, { lineage: 2, start: 7, end: 9 }, { lineage: 3, start: 11, end: 13 }], now: [{ lineage: 1, start: 1, end: 5 }, { lineage: 2, start: 7, end: 10 }, { lineage: 4, start: 12, end: 14 }] }]);
  assert.deepEqual(changes, [
    { lineage: 1, added: 1, deleted: 1, ranges: [[3, 1, 1]] },
    { lineage: 2, added: 1, deleted: 0, ranges: [[9, 1, 0]] },
    { lineage: 3, added: 0, deleted: 3, ranges: null },
    { lineage: 4, added: 3, deleted: 0, ranges: [[12, 3, 0]] },
  ]);
  // A function moved to another file: deleted in the one, added in the other, one row.
  const moved = symbolChanges([
    { hunks: [{ a: 0, aLen: 3, b: 0, bLen: 0 }], old: [{ lineage: 9, start: 1, end: 3 }], now: [] },
    { hunks: [{ a: 0, aLen: 0, b: 0, bLen: 3 }], old: [], now: [{ lineage: 9, start: 1, end: 3 }] },
  ]);
  assert.deepEqual(moved, [{ lineage: 9, added: 3, deleted: 3, ranges: [[1, 3, 0]] }]);
  assert.deepEqual(symbolChanges([{ hunks: [{ a: 20, aLen: 1, b: 20, bLen: 1 }], old: [{ lineage: 1, start: 1, end: 5 }], now: [{ lineage: 1, start: 1, end: 5 }] }]), [], "a change outside every function is no function's");
  // A deletion inside a function is a range of none added at the line after it.
  assert.deepEqual(symbolChanges([{ hunks: [{ a: 2, aLen: 2, b: 2, bLen: 0 }], old: [{ lineage: 1, start: 1, end: 6 }], now: [{ lineage: 1, start: 1, end: 4 }] }]), [{ lineage: 1, added: 0, deleted: 2, ranges: [[3, 0, 2]] }]);
});

// @req ARCH-45
test("a function's ranges are kept to MAX_RANGES: the rest become one range to its end", () => {
  const n = MAX_RANGES + 5;
  const hunks: Hunk[] = Array.from({ length: n }, (_, i) => ({ a: 2 * i, aLen: 1, b: 2 * i, bLen: 1 }));
  const [c] = symbolChanges([{ hunks, old: [{ lineage: 1, start: 1, end: 2 * n }], now: [{ lineage: 1, start: 1, end: 2 * n }] }]);
  assert.equal(c!.added, n);
  assert.equal(c!.ranges!.length, MAX_RANGES);
  assert.deepEqual(c!.ranges!.at(-1), [2 * (MAX_RANGES - 1) + 1, 2 * (n - MAX_RANGES) + 1, 6]);
});

// @req ARCH-46
test("each line's age is carried through the hunks: a line kept keeps its commit, a line added takes this one's, and runs of one age are one run", () => {
  assert.deepEqual(carryAges(null, [], 4, 7), [[4, 7]], "a file new to the fold is all this commit's");
  assert.deepEqual(carryAges(null, [], 0, 7), [], "an empty file has no lines");
  assert.deepEqual(carryAges([], [{ a: 0, aLen: 0, b: 0, bLen: 2 }], 2, 5), [[2, 5]], "lines written into a file that was empty");
  const before: Run[] = [[3, 2], [2, 5]];
  assert.deepEqual(carryAges(before, [{ a: 1, aLen: 1, b: 1, bLen: 2 }], 6, 9), [[1, 2], [2, 9], [1, 2], [2, 5]]);
  assert.deepEqual(carryAges(before, [{ a: 3, aLen: 2, b: 3, bLen: 0 }], 3, 9), [[3, 2]], "lines deleted at the end");
  assert.deepEqual(carryAges(before, [{ a: 2, aLen: 1, b: 2, bLen: 1 }], 5, 2), [[3, 2], [2, 5]], "an added run of the same age as its neighbours joins them");
});

// ---------------------------------------------------------------- the fold's rows: symbol_changes and line_age

const T0 = Date.UTC(2026, 3, 1);
/** A function whose every line but its brace is its own: `n` body lines. */
const named = (name: string, n: number, extra: string[] = []) => `export function ${name}() {\n${[...Array.from({ length: n }, (_, i) => `const ${name}${i} = ${i};`), ...extra].map((l) => `  ${l}\n`).join("")}  return "${name}";\n}\n`;

/**
 * Six commits: m.ts's b grows (1), its c goes and d comes (2), m.ts is renamed k.ts with a's edit (3),
 * b moves to n.ts (4), a commit with no code (5), and a's lines edited again (6).
 */
function edits() {
  const r = new Repo();
  const c: string[] = [];
  c.push(r.commit("feat: m and n", { "src/m.ts": [named("a", 2), named("b", 1), named("c", 2)].join("\n"), "src/n.ts": named("n", 1) }, T0));
  c.push(r.commit("feat: b grows", { "src/m.ts": [named("a", 2), named("b", 1, ["const w0 = 0;", "const w1 = 1;"]), named("c", 2)].join("\n") }, T0 + HOUR));
  c.push(r.commit("feat: c is d", { "src/m.ts": [named("a", 2), named("b", 1, ["const w0 = 0;", "const w1 = 1;"]), named("d", 1)].join("\n") }, T0 + 2 * HOUR));
  r.git("mv", "src/m.ts", "src/k.ts");
  c.push(r.commit("refactor: m is k", { "src/k.ts": [named("a", 3), named("b", 1, ["const w0 = 0;", "const w1 = 1;"]), named("d", 1)].join("\n") }, T0 + 3 * HOUR));
  c.push(r.commit("refactor: b moves to n", { "src/k.ts": [named("a", 3), named("d", 1)].join("\n"), "src/n.ts": [named("n", 1), named("b", 1, ["const w0 = 0;", "const w1 = 1;"])].join("\n") }, T0 + 4 * HOUR));
  c.push(r.commit("docs: readme", { "README.md": "readme\n" }, T0 + 5 * HOUR));
  c.push(r.commit("fix: a", { "src/k.ts": [named("a", 1, ["const z = 9;"]), named("d", 1)].join("\n") }, T0 + 6 * HOUR));
  return { r, c };
}

/** git's hunks of one file between two commits (`git diff --histogram -U0 --no-indent-heuristic`), parsed. */
function gitFileHunks(r: Repo, from: string, to: string, a: string, b: string): Hunk[] {
  const out = r.git("-c", "diff.indentHeuristic=false", "diff", "--histogram", "-U0", "--no-color", `${from}:${a}`, `${to}:${b}`);
  return out.split("\n").flatMap((l) => {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m) return [];
    const aLen = Number(m[2] ?? 1);
    const bLen = Number(m[4] ?? 1);
    return [{ a: aLen ? Number(m[1]) - 1 : Number(m[1]), aLen, b: bLen ? Number(m[3]) - 1 : Number(m[3]), bLen }];
  });
}

/** The fold's symbol_changes at `pos`, each function by its file and name after the commit (before, for one gone). */
function changesAt(db: DatabaseSync, pos: number) {
  const name = (l: number) => {
    const s = symbolsAt(db, pos).find((x) => x.lineage === l) ?? symbolsAt(db, pos - 1).find((x) => x.lineage === l)!;
    return `${s.path}#${s.name}`;
  };
  return (db.prepare("select symbol_lineage as l, added, deleted, ranges from symbol_changes where pos = ? order by symbol_lineage").all(pos) as { l: number; added: number; deleted: number; ranges: string | null }[])
    .map((r) => ({ fn: name(r.l), added: r.added, deleted: r.deleted, ranges: r.ranges === null ? null : JSON.parse(r.ranges) }))
    .sort((x, y) => x.fn.localeCompare(y.fn));
}

/** What git says commit `pos` changed in each function: its own hunks between the files each function was in, through `symbolChanges`. */
function changesTruth(db: DatabaseSync, r: Repo, c: string[], pos: number) {
  const before = symbolsAt(db, pos - 1);
  const after = symbolsAt(db, pos);
  const spans = (sha: string, path: string, syms: typeof after) => {
    const fns = scanBlob(path, r.git("show", `${sha}:${path}`))?.functions ?? [];
    return syms.filter((s) => s.path === path).map((s) => {
      const f = fns.find((x) => x.name === s.name)!;
      return { lineage: s.lineage, start: f.startLine, end: f.endLine };
    });
  };
  const pairs = new Map<number, { a: string | null; b: string | null }>();
  for (const [id, path] of filesAt(db, pos - 1)) pairs.set(id, { a: path, b: null });
  for (const [id, path] of filesAt(db, pos)) pairs.set(id, { a: pairs.get(id)?.a ?? null, b: path });
  const files = [...pairs.values()].map(({ a, b }) => ({
    hunks: a && b ? gitFileHunks(r, c[pos - 1]!, c[pos]!, a, b) : [],
    old: a ? spans(c[pos - 1]!, a, before) : [],
    now: b ? spans(c[pos]!, b, after) : [],
  }));
  const name = (l: number) => {
    const s = after.find((x) => x.lineage === l) ?? before.find((x) => x.lineage === l)!;
    return `${s.path}#${s.name}`;
  };
  return symbolChanges(files).map((x) => ({ fn: name(x.lineage), added: x.added, deleted: x.deleted, ranges: x.ranges })).sort((x, y) => x.fn.localeCompare(y.fn));
}

/** Each line's commit at `pos` from line_age, by path: the newest row at or before it. */
function agesAt(db: DatabaseSync, pos: number): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [id, path] of filesAt(db, pos)) {
    const row = db.prepare("select runs from line_age where lineage = ? and pos_b <= ? order by pos_b desc limit 1").get(id, pos) as { runs: string } | undefined;
    if (row) out.set(path, (JSON.parse(row.runs) as Run[]).flatMap(([n, p]) => Array.from({ length: n }, () => p)));
  }
  return out;
}
/** git blame's commit of each line of `path` at `sha` (histogram, no indent heuristic), as positions. */
function blame(r: Repo, c: string[], sha: string, path: string): number[] {
  const out = r.git("-c", "diff.indentHeuristic=false", "blame", "-s", "-l", "--diff-algorithm=histogram", sha, "--", path);
  // A root commit is shown as ^ and its first 39 hex digits.
  return out.trimEnd().split("\n").map((l) => c.findIndex((sha) => sha.startsWith(/^\^?([0-9a-f]+)/.exec(l)![1]!)));
}

// @req ARCH-45 QUAL-14
test("folded, each commit's symbol_changes are its functions' lines added and deleted by git's own hunks of the commit (a rename and a move across files included), and nothing at the base", async () => {
  const { r, c } = edits();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, c.length - 1);
  assert.deepEqual(changesAt(db, 0), [], "the base is where the fold starts: no change");
  for (let pos = 1; pos < c.length; pos++) assert.deepEqual(changesAt(db, pos), changesTruth(db, r, c, pos), `changes at ${pos}`);
  assert.deepEqual(changesAt(db, 1), [{ fn: "src/m.ts#b", added: 2, deleted: 0, ranges: [[9, 2, 0]] }], "b grew by two lines at its line 9");
  assert.deepEqual(changesAt(db, 5), [], "a commit with no code changes no function");
  const moved = changesAt(db, 4).find((x) => x.fn === "src/n.ts#b")!;
  assert.ok(moved.added > 0 && moved.deleted > 0, "b, moved, is one row: deleted from k.ts and added to n.ts");
  const text = JSON.stringify(db.prepare("select * from symbol_changes").all());
  assert.ok(!/const|return|w0/.test(text), "figures only, never a line");
});

// @req ARCH-45 QUAL-14
test("each file's line ages at every commit are git blame's (histogram), carried through renames; a file new to the fold is all its commit's", async () => {
  const { r, c } = edits();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, c.length - 1);
  for (let pos = 0; pos < c.length; pos++) {
    const ages = agesAt(db, pos);
    for (const [path, lines] of ages) assert.deepEqual(lines, blame(r, c, c[pos]!, path), `${path} at ${pos}`);
    assert.deepEqual([...ages.keys()].sort(), [...filesAt(db, pos).values()].filter((p) => p.endsWith(".ts")).sort(), `every code file (not the README) has its ages at ${pos}`);
  }
  // A fold from a later base reads every line there as the base's: "at or before" it.
  const later = await prepared(r.root);
  foldAll(later, r.root, 3, c.length - 1);
  assert.deepEqual(agesAt(later, 3).get("src/k.ts"), agesAt(later, 3).get("src/k.ts")!.map(() => 3));
  assert.deepEqual(agesAt(later, 6).get("src/k.ts")!.filter((p) => p > 3), agesAt(db, 6).get("src/k.ts")!.filter((p) => p > 3));
});
