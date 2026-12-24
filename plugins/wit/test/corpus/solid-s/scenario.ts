/**
 * The S corpus (single responsibility, "likely"; §3's design breach): 40 commits that pile new code
 * into a source file already at least 400 lines long (LARGE_FILE in design.ts) and 40 that don't,
 * each labelled in expect.json with whether it is a breach, the file and its lines before the commit.
 * The boundary sits at 399/400: appending to a 400-line file is a breach, to a 399-line file is not.
 * The negatives are small files, deletions only, large non-source files, new large files, and merges
 * that bring in a side commit's breach (the side commit is the breach; the merge is not). No detector
 * runs on it yet: its labels are the right answers `code.largeFileBreaches` is measured against.
 */
import { type Files, scenario, type Step } from "../../sim/scenario-types.ts";
import { DAY, HOUR, NOW } from "../../sim/time.ts";

const T0 = NOW - 10 * DAY;
const steps: Step[] = [];
const size = new Map<string, number>();
const tag = (path: string) => path.replace(/\W/g, "_");
/** Lines `from` to `to` (exclusive) of a file: one statement each, so every line is code. */
const body = (path: string, from: number, to: number) => Array.from({ length: to - from }, (_, i) => (path.endsWith(".md") ? `Line ${from + i}.\n` : `export const ${tag(path)}_${from + i} = ${from + i};\n`)).join("");
const text = (path: string) => body(path, 0, size.get(path)!);
let tip: string | undefined;
const commit = (msg: string, files: Files, more: Partial<Step> = {}) => {
  const id = `c${String(steps.length).padStart(2, "0")}`;
  steps.push({ id, at: T0 + steps.length * HOUR, msg, files, ...more });
  if ((more.branch ?? "main") === "main") tip = id;
  return id;
};
/** The file with `n` more lines (fewer when negative). */
const grow = (path: string, n: number): Files => {
  size.set(path, size.get(path)! + n);
  return { [path]: text(path) };
};
const make = (path: string, n: number): Files => {
  size.set(path, n);
  return { [path]: text(path) };
};

const EDGE400 = [0, 1, 2, 3, 4].map((k) => `src/edge400/f${k}.ts`);
const EDGE399 = [0, 1, 2, 3, 4].map((k) => `src/edge399/f${k}.ts`);
const BIG = [401, 450, 500, 600, 800, 1000, 2000].map((n, k) => [`src/big/f${k}.ts`, n] as const);
const SMALL = Array.from({ length: 10 }, (_, k) => [`src/small/f${k}.ts`, 50 + 15 * k] as const);
const DOCS = Array.from({ length: 7 }, (_, k) => `docs/big${k}.md`);
const SIDE = [0, 1, 2, 3, 4].map((k) => `src/side/f${k}.ts`);

// c00: every file at its starting size.
commit("feat: the files", Object.assign({}, ...EDGE400.map((p) => make(p, 400)), ...EDGE399.map((p) => make(p, 399)), ...BIG.map(([p, n]) => make(p, n)), ...SMALL.map(([p, n]) => make(p, n)), ...DOCS.map((p) => make(p, 500)), ...SIDE.map((p) => make(p, 700))));
// c01–c05: 5 lines onto a 400-line file: breaches, at the boundary.
for (const p of EDGE400) commit(`feat: more in ${p}`, grow(p, 5));
// c06–c10: 5 lines onto a 399-line file: not breaches, at the boundary.
for (const p of EDGE399) commit(`feat: more in ${p}`, grow(p, 5));
// c11–c40: new code onto large files.
for (let i = 0; i < 30; i++) commit(`feat: more in big f${i % 7}`, grow(BIG[i % 7]![0], 3 + (i % 4)));
// c41–c50: new code onto small files.
for (const [p] of SMALL) commit(`feat: more in ${p}`, grow(p, 4));
// c51–c58: lines deleted from large files, nothing added.
for (let i = 0; i < 8; i++) commit(`chore: trim big f${i % 7}`, grow(BIG[i % 7]![0], -10));
// c59–c65: lines added to large documents, not source.
for (const p of DOCS) commit(`docs: more in ${p}`, grow(p, 20));
// c66–c70: new large files.
for (let k = 0; k < 5; k++) commit(`feat: fresh f${k}`, make(`src/fresh/f${k}.ts`, 500));
// c71–c80: a side commit piling code into a large file (a breach), then the merge that brings it in (not one).
for (const [k, p] of SIDE.entries()) {
  const base = tip!;
  const side = commit(`feat: more in ${p}`, grow(p, 6), { branch: `side/${k}`, parents: [base] });
  commit(`Merge branch 'side/${k}'`, {}, { parents: [base, side] });
}

export const corpus = scenario({ name: "corpus-solid-s", steps, expect: {} });
