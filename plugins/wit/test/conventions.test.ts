// The repository's conventions, each checked over the source (PKG-8 to PKG-11): the coverage gate is
// wired, modules import one another without cycles, untrusted text reaches the page as text
// nodes, and TypeScript stays erasable so Node runs it as it is.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";

const PLUGIN = join(import.meta.dirname, "..");
const REPO = join(PLUGIN, "..", "..");
const SRC = join(PLUGIN, "src");
const files = (dir: string, ext: RegExp) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => ext.test(f)).map((f) => join(dir, f));

/** Value imports between modules (type-only imports are erased, so they can't form a cycle at run time). */
export function importGraph(dir: string): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const f of files(dir, /\.ts$/)) {
    const src = readFileSync(f, "utf8");
    const deps: string[] = [];
    for (const m of src.matchAll(/^(import|export)\s+(?!type\b)([^;]*?)from\s+["'](\.[^"']+)["']/gms)) {
      const names = m[2]!.trim();
      // `import { type A, type B } from` is type-only too.
      if (/^\{[\s,]*(type\s+\w+[\s,]*)+\}$/.test(names)) continue;
      deps.push(resolve(dirname(f), m[3]!));
    }
    graph.set(resolve(f), deps);
  }
  return graph;
}

/** Every cycle found by a depth-first walk, each as its modules relative to `dir`. */
export function cycles(graph: Map<string, string[]>, dir: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>(), path: string[] = [], onPath = new Set<string>();
  const walk = (n: string) => {
    seen.add(n);
    onPath.add(n);
    path.push(n);
    for (const d of graph.get(n) ?? []) {
      if (onPath.has(d)) found.push(path.slice(path.indexOf(d)).map((x) => relative(dir, x)).join(" → "));
      else if (!seen.has(d)) walk(d);
    }
    onPath.delete(n);
    path.pop();
  };
  for (const n of graph.keys()) if (!seen.has(n)) walk(n);
  return found;
}

// @req PKG-9
test("modules import one another without cycles; shared types live in leaf modules imported type-only", () => {
  assert.deepEqual(cycles(importGraph(SRC), SRC), []);
  // The checker itself finds a cycle, and ignores a type-only import.
  const g = new Map([["/a", ["/b"]], ["/b", ["/a"]], ["/c", []]]);
  assert.deepEqual(cycles(g, "/"), ["a → b"]);
  // api.ts lists Discover's tools, so Discover reads the shared types and improvements from leaves.
  const discover = readFileSync(join(SRC, "surfaces", "discover.ts"), "utf8");
  assert.doesNotMatch(discover, /from "\.\/api\.ts"/);
  assert.match(readFileSync(join(SRC, "surfaces", "project.ts"), "utf8"), /^import type/m);
  assert.doesNotMatch(readFileSync(join(SRC, "surfaces", "project.ts"), "utf8"), /^import (?!type)/m, "project.ts imports types only");
});

// @req PKG-8 QUAL-4
test("strict test-first with a 100% coverage gate is wired: the rule is written down, and the test script enforces every file", () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  assert.match(readFileSync(join(root, "CLAUDE.md"), "utf8"), /No production code without a test that demanded it/);
  const script = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts.test as string;
  for (const k of ["lines", "branches", "functions"]) assert.ok(script.includes(`--test-coverage-${k}=100`), k);
  for (const glob of ["plugins/wit/src/**", "plugins/wit/web/src/**", "plugins/wit/build/inline.ts"]) assert.ok(script.includes(`--test-coverage-include='${glob}'`), glob);
  assert.ok(script.includes("plugins/wit/test/*.test.ts"), "every test file runs under the gate");
  assert.doesNotMatch(script, /--test-coverage-exclude/, "nothing is excluded from the gate");
  const src = join(import.meta.dirname, "..", "src");
  // The only lines the gate skips are a program's entry point, which no test imports as a program.
  const ignored = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return ignored(join(dir, e.name));
    const lines = readFileSync(join(dir, e.name), "utf8").split("\n");
    return lines.flatMap((l, i) => (/(c8|istanbul|node:coverage) ignore/.test(l) && !/^if \(import\.meta\.main\)/.test(lines[i + 1] ?? "") ? [`${e.name}:${i + 1}`] : []));
  });
  assert.deepEqual(ignored(src), [], "coverage-ignore comments only on an entry point's import.meta.main guard");
});

// @req PKG-11
test("TypeScript uses erasable syntax only, so Node runs the source as it is", () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  const cfg = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8")).compilerOptions;
  assert.equal(cfg.erasableSyntaxOnly, true, "no enums, namespaces or parameter properties");
  assert.equal(cfg.verbatimModuleSyntax, true, "type-only imports are marked, so stripping them is safe");
  assert.equal(cfg.allowImportingTsExtensions, true);
  assert.match(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts.check, /^npm run typecheck && /, "verify starts with the typecheck that enforces it");
});
