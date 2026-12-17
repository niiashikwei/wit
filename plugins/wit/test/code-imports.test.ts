// The scanner's imports (ARCH-1): every import as written, with its line and kind, read from the token stream
// so imports inside strings and comments never count. Row: [spec, line, kind, names].
//
// Known misses (the scanner is token-based, approximate by design):
// - JS/TS: a template literal with an interpolation, or any computed specifier (`require(name)`), is not an
//   import; `export default from` and `export =` are not read; TS `import x = A.B` (a namespace alias) is not one.
// - Python: `importlib.import_module("x")` and `__import__` are not imports; `import` only counts at the start
//   of a logical line (so `if x: import y` on one line is missed).
// - C and C++: only a quoted `#include "x"` written whole on one directive line; a macro include is missed.
// - C#: `using` aliases record the aliased name; extern aliases are not read.
// - Rust: a nested group `use a::{b::{c, d}}` records the outer item `b` as the name.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImportScan } from "../src/analyze/codebaseTypes.ts";
import { scanSource } from "../src/analyze/code/scan.ts";

type Row = [string, number, ImportScan["kind"], string[]];
const imports = (path: string, src: string): Row[] => scanSource(path, src)!.imports.map((i) => [i.spec, i.line, i.kind, i.names]);
const lines = (...l: string[]) => l.join("\n") + "\n";

// @req ARCH-1
test("JavaScript and TypeScript: import, export … from, side-effect imports, require and import() with a literal", () => {
  const src = lines(
    'import a from "./a";',
    "import * as ns from './ns';",
    'import { b, c as d } from "./bc";',
    'import e, { f } from "ef";',
    'import type { T } from "./types";',
    'import "./side.css";',
    'export * from "./all";',
    'export * as all2 from "./all2";',
    'export { g, h as i } from "@scope/gh/deep";',
    'export type { U } from "./u";',
    'const r = require("./r");',
    "const m = await import('./m');",
    "const y = require(`./tpl`);",
    "import {",
    "  multi,",
    "  line,",
    '} from "./multi";',
    "import def, * as rest from './both';",
    "import json from './data.json' with { type: 'json' };",
  );
  const want: Row[] = [
    ["./a", 1, "static", ["default"]], ["./ns", 2, "static", []], ["./bc", 3, "static", ["b", "c"]], ["ef", 4, "static", ["default", "f"]],
    ["./types", 5, "static", ["T"]], ["./side.css", 6, "static", []], ["./all", 7, "reexport", []], ["./all2", 8, "reexport", []],
    ["@scope/gh/deep", 9, "reexport", ["g", "h"]], ["./u", 10, "reexport", ["U"]], ["./r", 11, "require", []], ["./m", 12, "dynamic", []],
    ["./tpl", 13, "require", []], ["./multi", 14, "static", ["multi", "line"]], ["./both", 18, "static", ["default"]], ["./data.json", 19, "static", ["default"]],
  ];
  assert.deepEqual(imports("a.js", src), want);
  assert.deepEqual(imports("a.ts", src + 'import x = require("./x");\nexport import Y = require("./y");\n'), [...want, ["./x", 20, "require", []], ["./y", 21, "require", []]]);
  // TypeScript's type-only forms, import() with options, and a binding named `type`
  assert.deepEqual(imports("a.ts", lines(
    'export type * from "./t";',
    'import type * as NS from "./ns2";',
    'import type Def from "./d";',
    'import { type } from "./kw";',
    'import { type A, B } from "./ab";',
    'const j = await import("./opt", { with: { type: "json" } });',
  )), [["./t", 1, "reexport", []], ["./ns2", 2, "static", []], ["./d", 3, "static", ["default"]], ["./kw", 4, "static", ["type"]], ["./ab", 5, "static", ["A", "B"]], ["./opt", 6, "dynamic", []]]);
});

// @req ARCH-1
test("JavaScript: imports in strings, comments and templates are not imports; neither are computed specifiers", () => {
  const src = lines(
    '// import a from "./comment";',
    '/* require("./block") */',
    "const s = \"import x from './str'\";",
    "const t = `require('./tpl')`;",
    'const p = obj.require("./prop");',
    "const q = obj?.import;",
    "const u = require(variable);",
    'const v = import(name + ".js");',
    "const w = import(`./${n}`);",
    "const meta = import.meta.url;",
    "export { local };",
    "export const k = 1;",
    'export default "./x";',
    "const z = require('./two', 'args');",
    "const re = /import x from 'y'/;",
    "const re2 = require(/x/);",
    "const req = require;",
    'import a "./x";',
    'const un = require("unterminated',
  );
  assert.deepEqual(imports("a.js", src), []);
});

// @req ARCH-1
test("JavaScript: malformed imports at the end of the file stop cleanly", () => {
  for (const src of ["import { a, b from", "import a from", "import", "import(", "require(", "require(\"x\"", "export * from", "export {", "import {", "import a, {", "export * as", 'import "', "import x = require(", "import x ="])
    assert.deepEqual(imports("a.ts", src), [], JSON.stringify(src));
  assert.deepEqual(imports("a.js", 'import { a from "./x";\nimport b from "./y";'), [["./x", 1, "static", ["a"]], ["./y", 2, "static", ["default"]]]);
  assert.deepEqual(imports("a.js", 'import { a,\nimport b from "./b";'), [["./b", 2, "static", ["default"]]]);
});

// @req ARCH-1
test("Python: import a.b, import a as b, c, from .a import b, relative dots, parenthesised and starred names", () => {
  const src = lines(
    "import os",
    "import a.b.c as abc, d",
    "from . import sib",
    "from .pkg.mod import (x,",
    "    y as z)",
    "from .. import up",
    "from ...deep import thing",
    "from pkg import *",
    's = "import notme"',
    "# import notme2",
    "def f():",
    "    import inner",
    "    raise ValueError() from err",
    "x = (yield from gen)",
    "from __future__ import annotations",
    "from .... import far",
    "from a import b \\",
    "    , c",
  );
  assert.deepEqual(imports("a.py", src), [
    ["os", 1, "static", []], ["a.b.c", 2, "static", []], ["d", 2, "static", []], [".", 3, "static", ["sib"]], [".pkg.mod", 4, "static", ["x", "y"]],
    ["..", 6, "static", ["up"]], ["...deep", 7, "static", ["thing"]], ["pkg", 8, "static", []], ["inner", 12, "static", []],
    ["__future__", 15, "static", ["annotations"]], ["....", 16, "static", ["far"]], ["a", 17, "static", ["b", "c"]],
  ]);
  for (const src of ["from", "from x", "from x import", "import", "from . import (", "import a.", "from x import (a,", "import ,"])
    assert.doesNotThrow(() => imports("a.py", src), src);
  assert.deepEqual(imports("a.py", "from x import (a,"), [["x", 1, "static", ["a"]]]);
  assert.deepEqual(imports("a.py", "import a.\nimport b"), [["a", 1, "static", []], ["b", 2, "static", []]]);
  assert.deepEqual(imports("a.py", "from x\nimport y"), [["y", 2, "static", []]]);
});

// @req ARCH-1
test("Go: single, aliased, dot, blank and grouped imports", () => {
  const src = lines(
    "package main",
    "",
    'import "fmt"',
    'import f "os"',
    "import (",
    '\t"strings"',
    '\t. "math"',
    '\t_ "embed"',
    '\tstr "strconv"',
    '\t// "commented"',
    ")",
    'import ( "a"; "b" )',
    'var s = "import \\"x\\""',
    "import `raw/path`",
  );
  assert.deepEqual(imports("a.go", src), [
    ["fmt", 3, "static", []], ["os", 4, "static", []], ["strings", 6, "static", []], ["math", 7, "static", []], ["embed", 8, "static", []],
    ["strconv", 9, "static", []], ["a", 12, "static", []], ["b", 12, "static", []], ["raw/path", 14, "static", []],
  ]);
  assert.deepEqual(imports("a.go", 'import (\n\t"x"'), [["x", 2, "static", []]]);
  for (const src of ["import", "import (", "import f", "import ("]) assert.deepEqual(imports("a.go", src), [], src);
});

// @req ARCH-1
test("Java and Kotlin: import, static import, wildcard and alias", () => {
  assert.deepEqual(imports("A.java", lines(
    "package a.b;",
    "import java.util.List;",
    "import static org.junit.Assert.assertEquals;",
    "import com.x.*;",
    "// import no.Way;",
    'class A { String s = "import x.Y;"; }',
    "import broken.",
    "import ;",
  )), [["java.util.List", 2, "static", []], ["org.junit.Assert.assertEquals", 3, "static", []], ["com.x.*", 4, "static", []], ["broken", 7, "static", []]]);
  assert.deepEqual(imports("a.kt", lines(
    "package a",
    "import a.b.C",
    "import a.b.D as E",
    "import a.b.*",
    'val s = "import x.y"',
    "import `weird`.name",
  )), [["a.b.C", 2, "static", []], ["a.b.D", 3, "static", []], ["a.b.*", 4, "static", []], ["`weird`.name", 6, "static", []]]);
  assert.deepEqual(imports("a.kt", "import"), []);
});

// @req ARCH-1
test("C#: using directives, static and alias, not using statements", () => {
  assert.deepEqual(imports("a.cs", lines(
    "using System;",
    "using System.Collections.Generic;",
    "using static System.Math;",
    "using Alias = Some.Name.Space;",
    "global using Foo.Bar;",
    "// using Not.This;",
    "namespace N {",
    "  using Inner.Ns;",
    "  void F() {",
    "    using (var x = Open()) {}",
    "    using var y = Open();",
    '    var s = "using No.Str;";',
    "  }",
    "}",
    "using Broken.",
  )), [
    ["System", 1, "use", []], ["System.Collections.Generic", 2, "use", []], ["System.Math", 3, "use", []], ["Some.Name.Space", 4, "use", []],
    ["Foo.Bar", 5, "use", []], ["Inner.Ns", 8, "use", []],
  ]);
  for (const src of ["using", "using static", "using A =", "using A"]) assert.deepEqual(imports("a.cs", src), [], src);
});

// @req ARCH-1
test("Rust: use paths, groups, globs and aliases, and mod x; declarations", () => {
  assert.deepEqual(imports("a.rs", lines(
    "use std::collections::HashMap;",
    "use crate::a::{b, c::d, e as f};",
    "use super::*;",
    "use self::x as y;",
    "pub use ::serde::Serialize;",
    "mod inner;",
    "pub mod outer;",
    "mod inline { fn f() {} }",
    'fn g() { let s = "use x::y;"; }',
    "// use no::way;",
    "use a::{b::{c, d}, e};",
    "pub(crate) use z;",
  )), [
    ["std::collections::HashMap", 1, "use", []], ["crate::a", 2, "use", ["b", "c::d", "e"]], ["super", 3, "use", []], ["self::x", 4, "use", []],
    ["serde::Serialize", 5, "use", []], ["inner", 6, "include", []], ["outer", 7, "include", []], ["a", 11, "use", ["b", "e"]], ["z", 12, "use", []],
  ]);
  assert.deepEqual(imports("a.rs", "use a::{b,"), [["a", 1, "use", ["b"]]]);
  for (const src of ["use", "use ;", "mod", "mod x", "use a::"]) assert.doesNotThrow(() => imports("a.rs", src), src);
  assert.deepEqual(imports("a.rs", "mod x"), []);
});

// @req ARCH-1
test("C and C++: quoted #include only; angle-bracket system headers, macros, comments and strings are left out", () => {
  const src = lines(
    "#include <stdio.h>",
    '#include "local.h"',
    '#  include "sub/dir.h"',
    '// #include "commented.h"',
    '/* #include "block.h" */',
    'const char *s = "#include \\"str.h\\"";',
    "#include MACRO",
    '#include "unterminated',
    '#define X "#include \\"no.h\\""',
    '#include"tight.h" // trailing comment',
    "#include",
  );
  const want: Row[] = [["local.h", 2, "include", []], ["sub/dir.h", 3, "include", []], ["tight.h", 10, "include", []]];
  assert.deepEqual(imports("a.c", src), want);
  assert.deepEqual(imports("a.cpp", src), want);
});

/** Work for scanning src, from the scanner's step counter. */
const workOf = (path: string, src: string) => {
  const work = { n: 0 };
  scanSource(path, src, { work });
  return work.n;
};

// @req ARCH-1
test("linear work on imports: doubling the input at most doubles the steps, pathological imports included", () => {
  const units: [string, (k: number) => string][] = [
    ["a.ts", (k) => 'import { a, b as c } from "./x";\n'.repeat(20 * k)],
    ["a.ts", (k) => "import { " + "a, ".repeat(50 * k)], // an import that never closes
    ["a.js", (k) => "require(".repeat(50 * k) + "import(".repeat(50 * k)],
    ["a.py", (k) => "from " + ".".repeat(50 * k) + " import " + "a, ".repeat(50 * k) + "\n"],
    ["a.py", (k) => "import " + "a.".repeat(50 * k) + "\n"],
    ["a.go", (k) => "import (\n" + '\t"x"\n'.repeat(20 * k)],
    ["A.java", (k) => "import " + "a.".repeat(50 * k) + "\n"],
    ["a.cs", (k) => "using " + "a.".repeat(50 * k) + "\n"],
    ["a.rs", (k) => "use a::{" + "b::{".repeat(30 * k)],
    ["a.c", (k) => '#include "x.h"\n'.repeat(30 * k)],
  ];
  for (const [path, make] of units) {
    const w1 = workOf(path, make(20));
    const w2 = workOf(path, make(40));
    assert.ok(w2 <= 2.2 * w1, `${path}: ${w1} -> ${w2} for ${make(1).slice(0, 30)}`);
    assert.ok(w2 <= 600 * make(40).length, `${path}: ${w2} steps`);
  }
});
