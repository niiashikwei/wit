/**
 * The xl size's HEAD (2.12: HEAD only): `code` TypeScript files, two hundred to a module, in a tree
 * of `paths` paths (the rest docs, data and notes), over a few commits. Large enough that only the
 * fast-import stream can write it; scaled down by passing smaller counts.
 */
import { type Files, scenario } from "../scenario-types.ts";
import { DAY, NOW } from "../time.ts";

export const XL = { code: 20_000, paths: 100_000 };
const PER_MODULE = 200;
const KINDS = [["docs", "md"], ["data", "json"], ["notes", "txt"]] as const;

const module = (i: number) => `export function f${i}(n: number): number {\n  return n > ${i % 10} ? n * ${1 + (i % 7)} : n;\n}\n`;

export function xlScenario({ code, paths } = XL) {
  const files: Files = {};
  for (let i = 0; i < code; i++) files[`src/pkg${Math.floor(i / PER_MODULE)}/f${i}.ts`] = module(i);
  for (let i = 0; i < paths - code; i++) {
    const [dir, ext] = KINDS[i % KINDS.length]!;
    files[`${dir}/part${Math.floor(i / 1000)}/item${i}.${ext}`] = ext === "json" ? `{"item": ${i}}\n` : `item ${i}\n`;
  }
  return scenario({
    name: `xl-${code}-${paths}`,
    steps: [
      { id: "c0", at: NOW - 3 * DAY, msg: `chore: import ${paths} paths`, files },
      { id: "c1", at: NOW - 2 * DAY, msg: "fix: the first module", files: { "src/pkg0/f0.ts": `${module(0)}// fixed\n` } },
      { id: "c2", at: NOW - DAY, msg: "docs: edit an item", files: { [Object.keys(files).at(-1)!]: "item, edited\n" } },
    ],
    expect: {},
  });
}
