/**
 * Small TypeScript sources for the lifecycle seeds, written so that what a seed declares is what the
 * files hold: a module imports exactly the files named, a branchy function has the cyclomatic
 * complexity asked for, and every source change ships with a test change unless the step declares a
 * TDD event. Pure text; no file is read.
 */
import type { Files, Flag, Step } from "../scenario-types.ts";

/** A module that imports each of `deps` (paths relative to it) and exports `name`; `rev` marks an edit. */
export const ts = (name: string, deps: string[] = [], rev = 0) =>
  `${deps.map((d, i) => `import * as d${i} from "${d}";\n`).join("")}export const ${name} = ${deps.length ? deps.map((_, i) => `Object.keys(d${i}).length`).join(" + ") : "1"};\n${rev ? `// revision ${rev}\n` : ""}`;

/** Import lines for `deps` (paths relative to the importing file), before a body that need not use them. */
export const imports = (deps: string[], body: string) => `${deps.map((d, i) => `import * as d${i} from "${d}";\n`).join("")}${body}`;

/** A function whose cyclomatic complexity is `k` + 1 (`k` branches); Wit's limit is 10. */
export const branchy = (name: string, k: number) =>
  `export function ${name}(n: number): number {\n  let r = 0;\n${Array.from({ length: k }, (_, i) => `  if (n > ${i}) r += ${i + 1};\n`).join("")}  return r;\n}\n`;

/** A test of the module at `subject` (relative to test/); `rev` marks an edit. */
export const spec = (subject: string, rev = 0) =>
  `import assert from "node:assert/strict";\nimport test from "node:test";\nimport * as m from "${subject}";\n\ntest("${subject} loads (${rev})", () => {\n  assert.ok(Object.keys(m).length > 0);\n});\n`;

/** The test file for a source path: src/api/routes.ts → test/api-routes.test.ts. */
export const testOf = (path: string) => `test/${path.slice(4, -3).replaceAll("/", "-")}.test.ts`;

/** A source file with its test, changed together: no TDD event. */
export const withTest = (path: string, content: string, rev: number): Files => ({ [path]: content, [testOf(path)]: spec(`../${path}`, rev) });

/** A cycle of files (or modules), by declared id. */
export const cycle = (id: string, ...subjects: string[]): Flag => ({ id, family: "cycles", rule: "file-cycle", subjects });
/** A cycle of modules (the folders a module key collapses files to), by declared id. */
export const moduleCycle = (id: string, ...modules: string[]): Flag => ({ id, family: "cycles", rule: "module-cycle", subjects: modules });
/** A test changed after its code was changed with none: the git-proxy TDD event ("likely"). */
export const testAfter = (id: string, path: string): Flag => ({ id, family: "tdd", rule: "test-after", subjects: [path], likely: true });
/** A function over the complexity limit, by declared id: severity 1 at 1.2×, 3 at 2.4× (each at least 20% from a bucket edge). */
export const complex = (id: string, path: string, severity: 1 | 3): Flag => ({ id, family: "complexity", rule: "cyclomatic", severity, subjects: [path] });
/** Complexity 12 (severity 1) or 24 (severity 3). */
export const branchesFor = (severity: 1 | 3) => (severity === 1 ? 11 : 23);
/** A layer rule broken from one file to another. */
export const layerBreak = (id: string, from: string, to: string): Flag => ({ id, family: "coupling", rule: "layer-break", subjects: [from, to] });
/** Source changed with no test change: the git-proxy TDD event ("likely"). */
export const noTest = (id: string, path: string): Flag => ({ id, family: "tdd", rule: "no-test", subjects: [path], likely: true });

/** The id of the i-th commit: c00, c01, … */
export const cid = (i: number) => `c${String(i).padStart(2, "0")}`;

/**
 * Main-line steps c00, c01, … `gap` apart from `t0`. Each is `more[i]` merged over a default: an edit
 * of one of three work files (src/work/w0.ts …, touched by no finding) with its test.
 */
export function commits(n: number, t0: number, gap: number, more: Record<number, Partial<Step>> = {}): Step[] {
  return Array.from({ length: n }, (_, i) => {
    const path = `src/work/w${i % 3}.ts`;
    return { id: cid(i), at: t0 + i * gap, msg: `chore: work ${i}`, files: withTest(path, ts(`w${i % 3}`, [], i + 1), i + 1), ...more[i] };
  });
}

/** An annotated release tag. */
export const release = (name: string) => ({ name, message: `Release ${name}` });
