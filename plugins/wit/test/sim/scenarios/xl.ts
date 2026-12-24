/**
 * The xl size: `code` TypeScript files at HEAD in a tree of `paths` paths (the rest docs, data and
 * notes), over `commits` first-parent commits a little apart across 29 days. The first commit writes
 * every file but a flat folder (src/flat, `flat` code files in one folder), which one commit halfway
 * along adds at once; every other commit edits one code file, and the last edits a note. xl/4 is the
 * same tree over a quarter of the history, for PERF-8's linearity row (4× history in under 8× time).
 * Large enough that only the fast-import stream can write it; scaled down by passing smaller counts.
 */
import { type Files, scenario, type Step } from "../scenario-types.ts";
import { DAY, NOW } from "../time.ts";

export type XlSize = { code: number; paths: number; commits: number; flat: number };
export const XL: XlSize = { code: 20_000, paths: 100_000, commits: 20_000, flat: 10_000 };
export const XL4: XlSize = { ...XL, commits: XL.commits / 4 };
const PER_MODULE = 200;
const KINDS = [["docs", "md"], ["data", "json"], ["notes", "txt"]] as const;

const module = (i: number) => `export function f${i}(n: number): number {\n  return n > ${i % 10} ? n * ${1 + (i % 7)} : n;\n}\n`;

export function xlScenario({ code, paths, commits, flat }: XlSize = XL) {
  const pkg = code - flat;
  const files: Files = {};
  for (let i = 0; i < pkg; i++) files[`src/pkg${Math.floor(i / PER_MODULE)}/f${i}.ts`] = module(i);
  for (let i = 0; i < paths - code; i++) {
    const [dir, ext] = KINDS[i % KINDS.length]!;
    files[`${dir}/part${Math.floor(i / 1000)}/item${i}.${ext}`] = ext === "json" ? `{"item": ${i}}\n` : `item ${i}\n`;
  }
  const folder: Files = {};
  for (let i = 0; i < flat; i++) folder[`src/flat/f${i}.ts`] = module(pkg + i);
  const lastNote = Object.keys(files).at(-1)!;
  // Whole seconds apart, the last a day before NOW.
  const gap = Math.floor((29 * DAY) / Math.max(1, commits - 1) / 1000) * 1000;
  const t0 = NOW - DAY - (commits - 1) * gap;
  const half = Math.floor(commits / 2);
  const steps: Step[] = Array.from({ length: commits }, (_, i): Step => {
    const at = t0 + i * gap;
    if (i === 0) return { id: "c0", at, msg: `chore: import ${paths - flat} paths`, files };
    if (i === half) return { id: `c${i}`, at, msg: `feat: a flat folder of ${flat} files`, files: folder };
    if (i === commits - 1) return { id: `c${i}`, at, msg: "docs: edit an item", files: { [lastNote]: "item, edited\n" } };
    const k = (i * 7919) % pkg;
    return { id: `c${i}`, at, msg: `fix: f${k}`, files: { [`src/pkg${Math.floor(k / PER_MODULE)}/f${k}.ts`]: `${module(k)}// edit ${i}\n` } };
  });
  return scenario({ name: `xl-${code}-${paths}-${commits}-${flat}`, steps, expect: {} });
}
