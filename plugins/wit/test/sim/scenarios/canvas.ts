/**
 * The canvas seed: a HEAD with `files` code files, a hundred to a module (src/m0, src/m1, …), each
 * a small module of its own (no imports, so no flags) with a size that varies from file to file.
 * The Map's canvas path is checked on it with `limits.SVG_MAX_NODES + 1` files, one more than SVG draws.
 */
import { type Files, scenario } from "../scenario-types.ts";
import { cycle } from "./code.ts";
import { DAY, NOW } from "../time.ts";

const PER_MODULE = 100;

export function canvasSeed(files: number) {
  const code: Files = {};
  for (let i = 0; i < files; i++) code[`src/m${Math.floor(i / PER_MODULE)}/f${i}.ts`] = `export const f${i} = ${JSON.stringify("x".repeat(i % 17))};\n`;
  const modules = Object.fromEntries(Array.from({ length: Math.ceil(files / PER_MODULE) }, (_, m) => [`src/m${m}`, {}]));
  return scenario({
    name: `canvas-${files}`,
    steps: [{ id: "c0", at: NOW - DAY, msg: `feat: ${files} files`, files: code }],
    expect: { head: { modules } },
  });
}

/**
 * The canvas seed through time: `files` code files at c0 (release v1.0.0), then c1 changes src/m3/f300.ts, c2 makes
 * src/m3/f301.ts and f302.ts import each other (a cycle), and c3 deletes src/m4/f400.ts (release v1.1.0). History's
 * canvas path is checked on it with SVG_MAX_NODES + 2 files: HEAD has one more than SVG draws, and the range's union
 * (HEAD's files and the deleted one) two more.
 */
export function canvasHistorySeed(files: number) {
  const [c0] = canvasSeed(files).steps;
  const mod = (i: number) => `src/m${Math.floor(i / PER_MODULE)}/f${i}.ts`;
  return scenario({
    name: `canvas-history-${files}`,
    steps: [
      { ...c0!, at: NOW - 4 * DAY, tag: { name: "v1.0.0", message: "Release v1.0.0" } },
      { id: "c1", at: NOW - 3 * DAY, msg: "fix: f300", files: { [mod(300)]: "export const f300 = \"changed\";\n" } },
      {
        id: "c2", at: NOW - 2 * DAY, msg: "feat: f301 and f302 read each other",
        files: { [mod(301)]: "import * as d0 from \"./f302.ts\";\nexport const f301 = Object.keys(d0).length;\n", [mod(302)]: "import * as d0 from \"./f301.ts\";\nexport const f302 = Object.keys(d0).length;\n" },
        introduces: [cycle("k-m3", mod(301), mod(302))],
      },
      { id: "c3", at: NOW - DAY, msg: "chore: drop f400", files: { [mod(400)]: null }, tag: { name: "v1.1.0", message: "Release v1.1.0" } },
    ],
    expect: { head: { modules: Object.fromEntries(Array.from({ length: Math.ceil(files / PER_MODULE) }, (_, m) => [`src/m${m}`, {}])) } },
  });
}
