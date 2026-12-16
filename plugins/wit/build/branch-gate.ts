/**
 * The coverage gate Node's own report can't be trusted to be: every branch and function in the
 * included files must be taken by some test (QUAL-13).
 *
 * V8 leaves out a block range whose count equals its parent's, and Node merges the per-process
 * coverage files in an order that changes from run to run, so its report usually counts a branch
 * no process took as covered. Here each process is read on its own: a range is taken when, in any
 * process that loaded the file, the innermost range around its start ran at least once.
 *
 * Run after the tests with NODE_V8_COVERAGE set: `node build/branch-gate.ts <dir> <path prefix>...`
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

type Range = { startOffset: number; endOffset: number; count: number };
export type Script = { url: string; functions: { ranges: Range[] }[] };
export type Gap = { file: string; line: number; code: string };

/** Lines the coverage gate ignores: `node:coverage ignore next N`, and `disable` … `enable`. */
export function ignoredLines(source: string): Set<number> {
  const out = new Set<number>();
  let off = false;
  source.split("\n").forEach((text, i) => {
    const n = i + 1;
    if (/node:coverage disable/.test(text)) off = true;
    if (off) out.add(n);
    if (/node:coverage enable/.test(text)) off = false;
    const next = /node:coverage ignore next(?: (\d+))?/.exec(text);
    if (next) for (let k = 1; k <= Number(next[1] ?? 1); k++) out.add(n + k);
  });
  return out;
}

/** How often the innermost range around `offset` ran in one process. */
function countAt(ranges: Range[], offset: number): number {
  let best = ranges[0]!;
  for (const r of ranges)
    if (r.startOffset <= offset && offset < r.endOffset && r.endOffset - r.startOffset < best.endOffset - best.startOffset) best = r;
  return best.count;
}

/** Ranges in the included files that no process took, each once, by file and line. */
export function untaken(processes: Script[][], read: (path: string) => string, include: string[], root: string): Gap[] {
  const byFile = new Map<string, Range[][]>();
  for (const scripts of processes)
    for (const s of scripts) {
      if (!s.url.startsWith("file://")) continue;
      const file = relative(root, fileURLToPath(s.url));
      if (!include.some((p) => file.startsWith(p))) continue;
      byFile.set(file, [...(byFile.get(file) ?? []), s.functions.flatMap((f) => f.ranges)]);
    }
  const gaps: Gap[] = [];
  for (const [file, procs] of byFile) {
    const source = read(join(root, file));
    const ignored = ignoredLines(source);
    const seen = new Set<string>();
    for (const r of procs.flat()) {
      const key = `${r.startOffset}:${r.endOffset}`;
      if (r.count > 0 || seen.has(key)) continue;
      seen.add(key);
      const line = source.slice(0, r.startOffset).split("\n").length;
      if (ignored.has(line) || procs.some((ranges) => countAt(ranges, r.startOffset) > 0)) continue;
      gaps.push({ file, line, code: source.slice(r.startOffset, r.endOffset).split("\n")[0]!.trim() });
    }
  }
  return gaps.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Read every process's coverage file in `dir` and judge it. */
export function gate(dir: string, root: string, include: string[]): { ok: boolean; text: string } {
  const files = readdirSync(dir).filter((f) => /^coverage-.*\.json$/.test(f));
  if (!files.length) return { ok: false, text: `No V8 coverage files in ${dir}: was NODE_V8_COVERAGE set for the test run?` };
  const processes = files.map((f) => (JSON.parse(readFileSync(join(dir, f), "utf8")) as { result: Script[] }).result);
  const gaps = untaken(processes, (p) => readFileSync(p, "utf8"), include, root);
  if (gaps.length) return { ok: false, text: `Branches or functions no test reaches (${gaps.length}):\n${gaps.map((g) => `  ${g.file}:${g.line}  ${g.code}`).join("\n")}` };
  return { ok: true, text: `Every branch and function is reached by a test (${files.length} processes merged).` };
}

/* node:coverage ignore next 6 */
if (import.meta.main) {
  const [dir, ...include] = process.argv.slice(2);
  const r = gate(dir!, process.cwd(), include);
  console.log(r.text);
  if (!r.ok) process.exit(1);
}
