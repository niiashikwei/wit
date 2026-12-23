/**
 * The canvas seed: a HEAD with `files` code files, a hundred to a module (src/m0, src/m1, …), each
 * a small module of its own (no imports, so no flags) with a size that varies from file to file.
 * The Map's canvas path is checked on it with `limits.SVG_MAX_NODES + 1` files, one more than SVG draws.
 */
import { type Files, scenario } from "../scenario-types.ts";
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
