// Import resolution (ARCH-3): a specifier maps to a tracked file, to an external package by name, or to null
// (an unresolvable relative path). Pure over the tracked-file list. Row: [from, spec, kind, expected].
//
// Known misses (approximate by design):
// - JS/TS: `package.json` "exports"/"main" of a workspace package and tsconfig `extends` are not read; with
//   `paths` but no `baseUrl`, a bare specifier is also probed from the repository root.
// - Python: an absolute import is looked up under the source roots only, not beside the importing script.
// - Go, Java/Kotlin wildcard and namespace-package imports name a folder, so the target is that folder's
//   first file (in path order, Go test files last): right for module-level edges, coarse for file-level ones.
// - Java/Kotlin: a Kotlin top-level function import resolves to its package folder's first file.
// - C#: `using` names a namespace, not a file, so every using is external (by its first name).
// - Rust: `use name::…` of a crate-local module without `crate::` (2015 style) counts as external.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImportKind, Resolved, ResolveContext } from "../src/analyze/codebaseTypes.ts";
import { resolveContext, resolveImport } from "../src/analyze/code/resolve.ts";

type Row = [string, string, ImportKind, Resolved];
const file = (target: string): Resolved => ({ target, external: false });
const ext = (target: string): Resolved => ({ target, external: true });
const check = (ctx: ResolveContext, rows: Row[]) => {
  for (const [from, spec, kind, want] of rows) assert.deepEqual(resolveImport(from, { spec, kind }, ctx), want, `${from}: ${spec}`);
};

// @req ARCH-3
test("JS/TS: relative paths with extension and index probing, .js written for a .ts file, and package names", () => {
  const ctx = resolveContext([
    "src/a.ts", "src/b.tsx", "src/util/index.ts", "src/lib.js", "src/c.mts", "src/d.cts", "src/view.tsx", "src/types.d.ts", "src/style.css",
    "index.js", "src/deep/x.ts", "src/both.ts", "src/both.js",
  ]);
  check(ctx, [
    ["src/main.ts", "./a", "static", file("src/a.ts")],
    ["src/main.ts", "./a.ts", "static", file("src/a.ts")],
    ["src/main.ts", "./a.js", "static", file("src/a.ts")], // NodeNext style
    ["src/main.ts", "./b", "static", file("src/b.tsx")],
    ["src/main.ts", "./view.jsx", "static", file("src/view.tsx")],
    ["src/main.ts", "./c.mjs", "static", file("src/c.mts")],
    ["src/main.ts", "./d.cjs", "static", file("src/d.cts")],
    ["src/main.ts", "./util", "static", file("src/util/index.ts")],
    ["src/main.ts", "./lib", "require", file("src/lib.js")],
    ["src/main.ts", "./lib.js", "static", file("src/lib.js")],
    ["src/main.ts", "./types", "static", file("src/types.d.ts")],
    ["src/main.ts", "./style.css", "static", file("src/style.css")],
    ["src/main.ts", "./both", "static", file("src/both.ts")], // .ts is tried before .js
    ["src/deep/x.ts", "../a", "dynamic", file("src/a.ts")],
    ["src/deep/x.ts", "../../index", "static", file("index.js")],
    ["src/deep/x.ts", "../..", "static", file("index.js")],
    ["src/deep/x.ts", ".", "static", null], // no index here
    ["src/main.ts", "./missing", "static", null],
    ["src/main.ts", "../../../outside", "static", null], // above the repository
    ["src/main.ts", "/abs/path", "static", null],
    ["src/main.ts", "react", "static", ext("react")],
    ["src/main.ts", "react-dom/client", "static", ext("react-dom")],
    ["src/main.ts", "@scope/pkg/deep/x", "reexport", ext("@scope/pkg")],
    ["src/main.ts", "@scope", "static", ext("@scope")],
    ["src/main.ts", "node:fs", "static", ext("node:fs")],
    ["a.js", "./src/a", "static", file("src/a.ts")],
    ["src/main.ts", "./a/../b", "static", file("src/b.tsx")],
  ]);
});

// @req ARCH-3
test("JS/TS: tsconfig baseUrl and paths, longest prefix first, before the package name", () => {
  const files = ["src/app/x.ts", "src/lib/y/index.ts", "src/exact.ts", "src/shared/z.ts", "lib/fallback.ts"];
  const ctx = resolveContext(files, {
    tsPaths: { baseUrl: "src", paths: { "@app/*": ["app/*"], "@app/special/*": ["shared/*"], "exact": ["exact.ts"], "@multi/*": ["nowhere/*", "lib/*"], "@none/*": ["gone/*"] } },
  });
  check(ctx, [
    ["src/main.ts", "@app/x", "static", file("src/app/x.ts")],
    ["src/main.ts", "@app/special/z", "static", file("src/shared/z.ts")],
    ["src/main.ts", "exact", "static", file("src/exact.ts")],
    ["src/main.ts", "@multi/y", "static", file("src/lib/y/index.ts")], // the first target that exists
    ["src/main.ts", "@none/q", "static", ext("@none/q")],
    ["src/main.ts", "lib/y", "static", file("src/lib/y/index.ts")], // baseUrl-relative
    ["src/main.ts", "app/x.js", "static", file("src/app/x.ts")],
    ["src/main.ts", "lodash", "static", ext("lodash")],
  ]);
  const root = resolveContext(files, { tsPaths: { baseUrl: "", paths: { "~/*": ["src/*"] } } });
  check(root, [["src/main.ts", "~/exact", "static", file("src/exact.ts")], ["src/main.ts", "lib/fallback", "static", file("lib/fallback.ts")]]);
});

// @req ARCH-3
test("Python: modules and packages under the source roots, relative imports by package, the top module when external", () => {
  const files = ["pkg/__init__.py", "pkg/mod.py", "pkg/sub/__init__.py", "pkg/sub/leaf.py", "src/core/__init__.py", "src/core/api.py", "ns/only.py", "ns/alpha.py", "top.py", "stubs/s.pyi"];
  const ctx = resolveContext(files, { pythonRoots: ["", "src"] });
  check(ctx, [
    ["app.py", "pkg", "static", file("pkg/__init__.py")],
    ["app.py", "pkg.mod", "static", file("pkg/mod.py")],
    ["app.py", "pkg.sub", "static", file("pkg/sub/__init__.py")],
    ["app.py", "pkg.sub.leaf", "static", file("pkg/sub/leaf.py")],
    ["app.py", "core.api", "static", file("src/core/api.py")], // under src/
    ["app.py", "top", "static", file("top.py")],
    ["app.py", "ns", "static", file("ns/alpha.py")], // a namespace package: its first module
    ["app.py", "stubs.s", "static", file("stubs/s.pyi")],
    ["app.py", "os.path", "static", ext("os")],
    ["app.py", "requests", "static", ext("requests")],
    ["pkg/sub/leaf.py", ".", "static", file("pkg/sub/__init__.py")],
    ["pkg/sub/leaf.py", "..", "static", file("pkg/__init__.py")],
    ["pkg/sub/leaf.py", "..mod", "static", file("pkg/mod.py")],
    ["pkg/sub/leaf.py", ".leaf", "static", file("pkg/sub/leaf.py")],
    ["pkg/mod.py", ".sub.leaf", "static", file("pkg/sub/leaf.py")],
    ["pkg/mod.py", ".nothing", "static", null],
    ["pkg/mod.py", "...", "static", null], // above the repository
    ["top.py", ".", "static", null], // no package at the root
  ]);
  check(resolveContext(files), [["app.py", "core.api", "static", ext("core")]]); // the default root is the repository's
});

// @req ARCH-3
test("Go: imports under the module path resolve to the package folder; anything else is external", () => {
  const files = ["go.mod", "main.go", "internal/store/a_test.go", "internal/store/store.go", "internal/store/z.go", "pkg/only_test.go", "docs/readme.md"];
  const ctx = resolveContext(files, { goModule: "example.com/app" });
  check(ctx, [
    ["main.go", "example.com/app/internal/store", "static", file("internal/store/store.go")], // test files last
    ["main.go", "example.com/app", "static", file("main.go")],
    ["main.go", "example.com/app/pkg", "static", file("pkg/only_test.go")],
    ["main.go", "example.com/app/docs", "static", null], // no Go file there
    ["main.go", "example.com/app/missing", "static", null],
    ["main.go", "example.com/application", "static", ext("example.com/application")],
    ["main.go", "fmt", "static", ext("fmt")],
    ["main.go", "net/http", "static", ext("net")],
    ["main.go", "github.com/user/repo/sub/pkg", "static", ext("github.com/user/repo")],
  ]);
  check(resolveContext(files), [["main.go", "example.com/app/internal/store", "static", ext("example.com/app/internal")]]);
});

// @req ARCH-3
test("Java and Kotlin: by package folder, under any source root, classes, members, nested classes and wildcards", () => {
  const files = [
    "app/src/main/java/com/acme/core/Service.java", "app/src/main/java/com/acme/core/Util.java", "app/src/main/kotlin/com/acme/ui/View.kt",
    "app/src/main/kotlin/com/acme/ui/Helpers.kt", "Root.java", "other/com/acme/core/Service.txt", "zlegacy/com/acme/core/Service.java", // the first in path order wins
  ];
  const ctx = resolveContext(files);
  check(ctx, [
    ["X.java", "com.acme.core.Service", "static", file("app/src/main/java/com/acme/core/Service.java")],
    ["X.java", "com.acme.core.Service.method", "static", file("app/src/main/java/com/acme/core/Service.java")], // a static member
    ["X.java", "com.acme.core.Service.Inner.deep", "static", file("app/src/main/java/com/acme/core/Service.java")],
    ["X.kt", "com.acme.ui.View", "static", file("app/src/main/kotlin/com/acme/ui/View.kt")],
    ["X.kt", "com.acme.core.Util", "static", file("app/src/main/java/com/acme/core/Util.java")], // Kotlin importing Java
    ["X.java", "com.acme.core.*", "static", file("app/src/main/java/com/acme/core/Service.java")],
    ["X.kt", "com.acme.ui.helperFn", "static", file("app/src/main/kotlin/com/acme/ui/Helpers.kt")], // a top-level function: its folder
    ["X.java", "Root", "static", file("Root.java")],
    ["X.java", "java.util.List", "static", ext("java.util")],
    ["X.java", "org.junit.*", "static", ext("org.junit")],
    ["X.kt", "kotlinx.coroutines.flow.Flow", "static", ext("kotlinx.coroutines")],
    ["X.java", "lonely", "static", ext("lonely")],
  ]);
});

// @req ARCH-3
test("C and C++: quoted includes relative to the file, then the project's include folders; C# usings are external", () => {
  const files = ["src/a.c", "src/a.h", "src/sub/b.h", "include/proj/api.h", "lib/include/other.h", "common.h"];
  const ctx = resolveContext(files);
  check(ctx, [
    ["src/a.c", "a.h", "include", file("src/a.h")],
    ["src/a.c", "sub/b.h", "include", file("src/sub/b.h")],
    ["src/sub/b.h", "../a.h", "include", file("src/a.h")],
    ["src/a.c", "proj/api.h", "include", file("include/proj/api.h")],
    ["src/a.c", "other.h", "include", file("lib/include/other.h")],
    ["src/a.c", "common.h", "include", file("common.h")], // the repository root counts as an include folder
    ["src/a.cpp", "./missing.h", "include", null],
    ["src/a.cpp", "../../../x.h", "include", null],
    ["src/a.c", "config.h", "include", ext("config.h")], // generated or system: by name
    ["src/a.c", "zlib/zlib.h", "include", ext("zlib")],
    ["a.cs", "System.Collections.Generic", "use", ext("System")],
    ["a.cs", "MyApp.Core", "use", ext("MyApp")],
  ]);
});

// @req ARCH-3
test("Rust: mod x; beside the module file, crate/self/super paths inside the crate, other crates external", () => {
  const files = ["Cargo.toml", "src/lib.rs", "src/net.rs", "src/net/http.rs", "src/db/mod.rs", "src/db/pool.rs", "src/util.rs", "tools/main.rs", "tools/cli.rs"];
  const ctx = resolveContext(files);
  check(ctx, [
    ["src/lib.rs", "net", "include", file("src/net.rs")],
    ["src/lib.rs", "db", "include", file("src/db/mod.rs")],
    ["src/net.rs", "http", "include", file("src/net/http.rs")],
    ["src/db/mod.rs", "pool", "include", file("src/db/pool.rs")],
    ["src/lib.rs", "gone", "include", null],
    ["src/db/pool.rs", "crate::net::http::Client", "use", file("src/net/http.rs")],
    ["src/db/pool.rs", "crate::util", "use", file("src/util.rs")],
    ["src/db/pool.rs", "crate::Thing", "use", file("src/lib.rs")],
    ["src/db/pool.rs", "super::Pool", "use", file("src/db/mod.rs")],
    ["src/db/mod.rs", "super::util::helper", "use", file("src/util.rs")],
    ["src/db/mod.rs", "self::pool::Conn", "use", file("src/db/pool.rs")],
    ["src/net.rs", "self::http", "use", file("src/net/http.rs")],
    ["src/net.rs", "self::Local", "use", file("src/net.rs")],
    ["src/db/pool.rs", "super::super::util", "use", file("src/util.rs")],
    ["tools/cli.rs", "crate::cli", "use", file("tools/cli.rs")],
    ["orphan/x.rs", "crate::y", "use", null], // no crate root above it
    ["src/db/pool.rs", "crate::nothing::here", "use", file("src/lib.rs")],
    ["src/lib.rs", "super::x", "use", null], // above the crate
    ["src/lib.rs", "std::collections::HashMap", "use", ext("std")],
    ["src/lib.rs", "serde", "use", ext("serde")],
  ]);
});

// @req ARCH-3
test("resolution is total: unknown languages and odd specifiers give null or a name, never an error", () => {
  const ctx = resolveContext(["a.ts"]);
  assert.equal(resolveImport("a.rb", { spec: "x", kind: "static" }, ctx), null);
  assert.equal(resolveImport("a.ts", { spec: "", kind: "static" }, ctx), null);
  assert.equal(resolveImport("a.py", { spec: "", kind: "static" }, ctx), null);
  assert.deepEqual(resolveContext(new Set(["b.ts"])).files, new Set(["b.ts"]));
  // the folder index is built once per file set and reused
  const big = resolveContext(Array.from({ length: 2000 }, (_, i) => `d${i % 50}/f${i}.go`), { goModule: "m" });
  for (let i = 0; i < 2000; i++) assert.deepEqual(resolveImport("main.go", { spec: `m/d${i % 50}`, kind: "static" }, big)?.external, false);
});
