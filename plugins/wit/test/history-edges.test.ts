// Imports resolved at fold time (DATA-15): History's file-level edges at a commit are its files'
// imports resolved against that commit's file set and config (ARCH-3's resolver, unchanged). The fold
// keeps them incrementally: each resolution records what it looked at (a file, a folder's first file,
// Java's class and package names, the include folders), a reverse index maps each of those to the
// importers that looked, and a commit re-resolves only its touched files and the importers whose
// lookups its added and removed paths answer differently; a tsconfig, go.mod or Python-roots change
// re-resolves everything. The test: at every step of random histories, the incremental edges equal a
// from-scratch resolution, and the opened and closed edges are exactly the difference.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import type { ImportKind, ResolveContext } from "../src/analyze/codebaseTypes.ts";
import { probeKeysOf, resolveContext, resolveImport } from "../src/analyze/code/resolve.ts";
import { type Config, edgeIndex, type FileState } from "../src/analyze/history/edges.ts";
import { random } from "./sim/project.ts";

type Imp = { spec: string; kind: ImportKind };
const imp = (spec: string, kind: ImportKind = "static"): Imp => ({ spec, kind });

/** Paths by language family, and the imports a file of that family may write. */
const FAMILIES: { paths: string[]; specs: Imp[] }[] = [
  {
    paths: ["src/a.ts", "src/b.ts", "src/b/index.ts", "src/c.ts", "lib/d.ts", "lib/e.tsx", "src/x.d.ts"],
    specs: ["./b", "../lib/d", "./c.js", "@app/d", "@app/e", "lodash", "./b/index", "../src/x"].map((s) => imp(s)),
  },
  {
    paths: ["pkg/__init__.py", "pkg/m.py", "pkg/sub/n.py", "src/q.py", "ns/z.py", "ns/y.py"],
    specs: [".m", "..pkg", "pkg.m", "pkg.sub.n", "q", "ns", "os"].map((s) => imp(s)),
  },
  { paths: ["go/svc/a.go", "go/svc/b.go", "go/svc/a_test.go", "go/api/h.go"], specs: ["example.com/m/go/svc", "example.com/m/go/api", "fmt"].map((s) => imp(s)) },
  {
    paths: ["java/com/x/Svc.java", "java/com/x/Util.java", "java/com/y/K.kt", "kt/com/y/L.kt"],
    specs: ["com.x.Svc", "com.x.*", "com.y.K", "com.y.L.inner", "java.util.List"].map((s) => imp(s)),
  },
  { paths: ["rs/lib.rs", "rs/util.rs", "rs/util/mod.rs", "rs/net/mod.rs", "rs/net/tcp.rs"], specs: [imp("crate::util"), imp("self::tcp"), imp("super::util"), imp("util", "include"), imp("std::io")] },
  { paths: ["c/main.c", "c/util.h", "include/api.h", "c/include/x.h", "c/sub/y.c"], specs: ["util.h", "api.h", "x.h", "../include/api.h", "./util.h", "stdio.h"].map((s) => imp(s, "include")) },
];
const CONFIGS: Config[] = [
  {},
  { tsPaths: { baseUrl: "", paths: { "@app/*": ["lib/*"] } }, goModule: "example.com/m", pythonRoots: ["", "src"] },
  { goModule: "example.com/other", pythonRoots: [""] },
];

/** The edges a from-scratch resolution gives: every import of every file, resolved, local and not to itself, as "src>dst" ids. */
function scratch(files: Map<number, FileState>, config: Config): Set<string> {
  const byPath = new Map([...files].map(([id, f]) => [f.path, id]));
  const ctx: ResolveContext = resolveContext(byPath.keys(), config);
  const out = new Set<string>();
  for (const [id, f] of files)
    for (const i of f.imports) {
      const r = resolveImport(f.path, i, ctx);
      const dst = r && !r.external ? byPath.get(r.target) : undefined;
      if (dst !== undefined && dst !== id) out.add(`${id}>${dst}`);
    }
  return out;
}
const keyed = (edges: { src: number; dst: number }[]) => edges.map((e) => `${e.src}>${e.dst}`).sort();

// @req DATA-15
test("incremental edges equal a from-scratch resolution at every step of random histories, in every language, through adds, deletes, renames, edits and config changes", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const rnd = random(seed);
    const family = FAMILIES.flatMap((f) => f.paths.map((p) => ({ path: p, specs: f.specs })));
    const specsOf = (path: string) => family.find((f) => f.path === path)!.specs;
    const files = new Map<number, FileState>();
    let config = CONFIGS[seed % CONFIGS.length]!;
    let next = 1;
    const index = edgeIndex([], config);
    let before = new Set<string>();
    for (let step = 0; step < 60; step++) {
      const used = new Set([...files.values()].map((f) => f.path));
      const free = family.filter((f) => !used.has(f.path));
      const ids = [...files.keys()];
      const changes: { id: number; state: FileState | null }[] = [];
      const pickImports = (path: string) => specsOf(path).filter(() => rnd.next() < 0.4);
      const op = rnd.int(6);
      if ((op <= 1 || !ids.length) && free.length) {
        const f = rnd.pick(free);
        changes.push({ id: next++, state: { path: f.path, imports: pickImports(f.path) } });
      } else if (op === 2 && ids.length) changes.push({ id: rnd.pick(ids), state: null });
      else if (op === 3 && ids.length && free.length) {
        // A rename keeps the file's identity; it may also change what it imports.
        const id = rnd.pick(ids);
        const to = rnd.pick(free).path;
        changes.push({ id, state: { path: to, imports: rnd.next() < 0.5 ? files.get(id)!.imports : pickImports(to) } });
      } else if (op === 4 && ids.length) {
        const id = rnd.pick(ids);
        changes.push({ id, state: { path: files.get(id)!.path, imports: pickImports(files.get(id)!.path) } });
      }
      // Now and then several changes in one commit (a path no other change took).
      const extra = free.at(-1)?.path;
      if (rnd.next() < 0.3 && extra && !changes.some((c) => c.state?.path === extra)) changes.push({ id: next++, state: { path: extra, imports: pickImports(extra) } });
      const newConfig = op === 5 ? CONFIGS[rnd.int(CONFIGS.length)]! : null;
      for (const c of changes) {
        if (c.state) files.set(c.id, c.state);
        else files.delete(c.id);
      }
      if (newConfig) config = newConfig;
      const r = index.update(changes, newConfig);
      const after = scratch(files, config);
      assert.deepEqual(index.edges().map((e) => `${e.src}>${e.dst}`).sort(), [...after].sort(), `seed ${seed} step ${step}`);
      assert.deepEqual(keyed(r.opened), [...after].filter((e) => !before.has(e)).sort(), `opened, seed ${seed} step ${step}`);
      assert.deepEqual(keyed(r.closed), [...before].filter((e) => !after.has(e)).sort(), `closed, seed ${seed} step ${step}`);
      before = after;
    }
  }
});

// @req DATA-15
test("the reverse index re-resolves only the importers a commit's paths answer differently, and every importer when the config changes", () => {
  const files: { id: number; state: FileState }[] = [];
  for (let i = 0; i < 50; i++) files.push({ id: i + 1, state: { path: `src/m${i}.ts`, imports: [imp(`./m${(i + 1) % 50}`), imp("react")] } });
  files.push({ id: 100, state: { path: "web/page.ts", imports: [imp("./missing")] } });
  const index = edgeIndex(files, {});
  assert.equal(index.edges().length, 50);
  // A file in a folder nobody looks in: nobody is resolved again but the new file itself.
  assert.equal(index.update([{ id: 200, state: { path: "docs/notes.md", imports: [] } }], null).resolved, 1);
  // The file one importer looked for: that importer alone, and its edge opens.
  const r = index.update([{ id: 201, state: { path: "web/missing.ts", imports: [] } }], null);
  assert.equal(r.resolved, 2);
  assert.deepEqual(keyed(r.opened), ["100>201"]);
  // Deleting a file closes the edges into it, resolving only its importers.
  const d = index.update([{ id: 7, state: null }], null);
  assert.deepEqual(keyed(d.closed), ["6>7", "7>8"]);
  assert.equal(d.resolved, 1);
  // A config change resolves every importer.
  assert.equal(index.update([], { tsPaths: { baseUrl: "", paths: {} } }).resolved, 52);
});

// @req DATA-15
test("a resolution reports every lookup it made, and a path's probe keys name the lookups its arrival or departure answers differently", () => {
  const seen: string[] = [];
  const ctx = { ...resolveContext(["src/a.ts", "java/com/x/Svc.java", "include/api.h"]), probe: (k: string) => seen.push(k) };
  assert.equal(resolveImport("src/a.ts", imp("./b"), ctx), null);
  assert.ok(seen.includes("f:src/b.ts") && seen.includes("f:src/b/index.ts"));
  seen.length = 0;
  resolveImport("java/com/y/U.java", imp("com.x.Svc"), ctx);
  assert.ok(seen.includes("jf:x/Svc"));
  seen.length = 0;
  resolveImport("c/main.c", imp("api.h", "include"), ctx);
  assert.ok(seen.includes("inc"));
  assert.deepEqual(probeKeysOf("src/b.ts"), ["f:src/b.ts", "d:src"]);
  assert.deepEqual(probeKeysOf("java/com/y/K.kt"), ["f:java/com/y/K.kt", "d:java/com/y", "jf:y/K", "jd:com/y"]);
  assert.deepEqual(probeKeysOf("a/include/x.h"), ["f:a/include/x.h", "d:a/include", "inc"]);
  assert.deepEqual(probeKeysOf("top.ts"), ["f:top.ts", "d:"]);
});

// @req DATA-15 PERF-8
test("the edge index keeps nothing for a file whose resolution looked nothing up (no imports: most of xl's 100,000 files), where it kept an empty set each, 19 MB of the filler's heap at xl's base (PERF-8's filler RSS)", () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, state: { path: `assets/f${i}.png`, imports: [] } }));
  // Warmed first, so the code it compiles isn't counted.
  edgeIndex(files(100), {});
  const many = files(20_000);
  gc();
  const before = process.memoryUsage().heapUsed;
  const index = edgeIndex(many, {});
  gc();
  const each = (process.memoryUsage().heapUsed - before) / many.length;
  assert.equal(index.edges().length, 0);
  // Its file, path and the resolver's file set alone: some 130 bytes a file (with an empty set each, 330).
  assert.ok(each < 200, `${each.toFixed(0)} bytes a file`);
});
