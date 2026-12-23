// The static code scanner's pure core (CODE-1..CODE-4): a Lizard-style token scanner, approximate by design.
// Every expected number below was counted by hand from the fixture under test/fixtures/code-scan/;
// the comment on each row says how. Row: [name, startLine, endLine, nloc, params, cyclomatic, cognitive, nesting].
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { maintainability } from "../src/analyze/code/measure.ts";
import { languageOf, scanSource, type FileScan } from "../src/analyze/code/scan.ts";

const FIX = join(import.meta.dirname, "fixtures", "code-scan");
const fixture = (name: string) => readFileSync(join(FIX, name), "utf8");
type Row = [string, number, number, number, number, number, number, number];
const rows = (r: FileScan | null): Row[] =>
  r!.functions.map((f) => [f.name, f.startLine, f.endLine, f.nloc, f.params, f.cyclomatic, f.cognitive, f.nesting]);

// @req CODE-1
test("languageOf maps the phase-1 extensions and leaves everything else unanalysed", () => {
  const cases: [string, string | null][] = [
    ["a.js", "javascript"], ["a.jsx", "javascript"], ["a.mjs", "javascript"], ["a.cjs", "javascript"],
    ["src/a.ts", "typescript"], ["a.tsx", "typescript"], ["a.mts", "typescript"], ["a.cts", "typescript"],
    ["a.py", "python"], ["a.go", "go"], ["A.java", "java"], ["a.kt", "kotlin"], ["a.kts", "kotlin"],
    ["a.cs", "csharp"], ["a.rs", "rust"], ["a.c", "c"], ["a.h", "c"],
    ["a.cc", "cpp"], ["a.cpp", "cpp"], ["a.cxx", "cpp"], ["a.hpp", "cpp"], ["a.hh", "cpp"], ["a.hxx", "cpp"],
    ["A.JS", "javascript"], ["a.rb", null], ["a.php", null], ["Makefile", null], ["a.", null], [".js", null],
    ["dir.js/readme", null], ["a.json", null], ["", null],
  ];
  for (const [path, lang] of cases) assert.equal(languageOf(path), lang, path);
  assert.equal(scanSource("a.rb", "def x; end"), null);
});

// @req CODE-1
test("JavaScript: functions, arrows, methods, class-field arrows, generators and nested functions", () => {
  const r = scanSource("sample.js", fixture("sample.js"))!;
  assert.equal(r.language, "javascript");
  assert.equal(r.approximate, true);
  // nloc 68: every line but the header comment, the blank lines, and the two comment-only lines (15, 73).
  assert.equal(r.nloc, 68);
  assert.deepEqual(rows(r), [
    ["plain", 2, 5, 4, 2, 1, 0, 0], // no decisions; the keywords sit in a string
    // cyc 1+if+&&+for+if+if(else if)+||+?: = 8; cog if1 &&1 for(1+1) if(1+2) else-if1 ||1 else1 ?:(1+1) = 12;
    // nesting: for body inside if body = 2 (the braceless inner if opens no block); nloc 13 lines - 1 comment.
    ["branches", 7, 19, 12, 2, 8, 12, 2],
    ["arrow", 21, 21, 1, 1, 1, 0, 0], // the inner arrow is its own function
    ["(anonymous)", 21, 21, 1, 1, 2, 0, 0], // ?? adds 1 to cyclomatic, nothing to cognitive
    ["add", 25, 28, 4, 1, 2, 1, 1], // if at depth 0: cog 1; its braces are one structural block
    ["walk", 29, 33, 5, 1, 3, 2, 1], // while + &&: cyc 3, cog 1+1
    ["size", 34, 34, 1, 0, 1, 0, 0],
    ["fact", 37, 39, 3, 1, 2, 2, 0], // ?: cyc+1 cog+1, recursion cog+1
    ["outer", 41, 46, 6, 1, 1, 0, 0], // inner's || is not added to outer
    ["inner", 42, 44, 3, 1, 2, 1, 0],
    ["kind", 48, 56, 9, 1, 3, 1, 1], // two cases cyc+2 (default not), the switch cog+1
    // do cog+1; catch cyc+1 cog(1+1); the trailing while cyc+1 only: cyc 3, cog 3; nesting do > catch = 2
    ["retry", 58, 68, 11, 1, 3, 3, 2],
    ["strings", 70, 75, 5, 1, 2, 1, 0], // regex, template and comment keywords ignored; one && counts
    ["handler", 78, 78, 1, 0, 1, 0, 0], // named by its property key
    ["method", 79, 79, 1, 2, 3, 1, 0], // destructured parameter counts once; a && b && c is one run: cog 1
  ]);
});

// @req CODE-1
test("TypeScript: generics, return types, this-parameters, and type-only arrows are not functions", () => {
  const r = scanSource("sample.ts", fixture("sample.ts"))!;
  assert.equal(r.language, "typescript");
  assert.equal(r.nloc, 20); // 8 + 1 + 3 + 1 + 7
  assert.deepEqual(rows(r), [
    // `this` is not a parameter; ?. does not count, ?? does; for cog 1, if cog 1+1: cyc 4, cog 3
    ["load", 2, 9, 8, 2, 4, 3, 1],
    ["sum", 16, 16, 1, 1, 1, 0, 0], // `type Handler = (...) => void` and the interface's callback type are skipped
    ["(anonymous)", 16, 16, 1, 2, 1, 0, 0],
    ["constructor", 19, 19, 1, 1, 1, 0, 0],
    ["run", 20, 23, 4, 2, 3, 1, 0], // ?: cyc+1 cog+1, ?? cyc+1; `fallback?:` is an optional parameter, not a ternary
  ]);
});

// @req CODE-1
test("Python: indentation bodies, decorators, methods, nested defs, lambdas, match and async", () => {
  const r = scanSource("sample.py", fixture("sample.py"))!;
  assert.equal(r.language, "python");
  assert.equal(r.nloc, 50); // the docstring is code (a string statement); comment and blank lines are not
  assert.deepEqual(rows(r), [
    ["plain", 5, 7, 3, 2, 1, 0, 0],
    ["fib", 11, 14, 4, 1, 2, 2, 1], // decorator line is outside; if cog 1, recursion cog 1
    // self and the bare * are not parameters; cyc for if and elif or + inline if = 7;
    // cog for1 if(1+1) and1 elif1 or1 else1 inline-if(1+0) = 8; nesting for > if = 2
    ["total", 18, 28, 10, 2, 7, 8, 2],
    ["build", 31, 32, 2, 1, 4, 2, 0], // comprehension for and if, `or`: cyc 4; inline if 1 + or 1: cog 2
    // the lambda's inline if counts here (cyc+1, cog+1); two excepts cyc+2 cog+2; nloc includes inner's lines
    ["outer", 35, 44, 10, 1, 4, 3, 1],
    ["inner", 36, 37, 2, 1, 2, 1, 0],
    ["shape", 47, 54, 8, 1, 3, 1, 1], // two arms count, `case _` does not; match cog 1
    ["fetch_all", 57, 64, 8, 1, 4, 3, 2], // async for cyc+1 cog1, while cyc+1 cog2, comprehension for cyc+1
  ]);
});

// One table for the brace languages, which share one tokenizer and one function finder.
const BRACE: [file: string, language: string, nloc: number, functions: Row[]][] = [
  ["sample.go", "go", 42, [
    ["Area", 10, 12, 3, 0, 1, 0, 0], // a method on a receiver; the interface's Area() has no func keyword
    // if || for, two cases (default not): cyc 6; if1 ||1 for1 switch(1+1): cog 5; for > switch: nesting 2
    ["classify", 14, 29, 16, 2, 6, 5, 2],
    // for, two select cases, if: cyc 5; for1 select(1+1) if(1+2): cog 6; worker's && stays in worker
    ["pump", 31, 45, 15, 2, 5, 6, 3],
    ["(anonymous)", 32, 34, 3, 1, 2, 1, 0], // a func literal is its own function
    ["Map", 47, 49, 3, 2, 1, 0, 0], // type parameters are not parameters; func(T) U in the list is a type
  ]],
  ["Sample.java", "java", 38, [
    ["Orders", 8, 10, 3, 2, 1, 0, 0], // commas inside <...> do not split parameters
    // for, if, ?:, and the lambda's if (a lambda is not a function here): cyc 5;
    // for1 if(1+1) ?:(1+1) lambda-if1: cog 6; `? extends` is a wildcard, not a ternary
    ["collect", 13, 23, 11, 2, 5, 6, 1],
    ["depth", 25, 33, 9, 1, 3, 3, 1], // ?: catch: cyc 3; ?:1 catch1 recursion1: cog 3; '}' is a char
    ["label", 35, 43, 9, 1, 5, 4, 1], // two cases, && and ?: : cyc 5; switch1 &&1 ?:(1+1): cog 4
  ]],
  ["sample.kt", "kotlin", 20, [
    ["total", 5, 11, 7, 1, 3, 4, 1], // for, if-expression: cyc 3; for1 if(1+1) else1: cog 4
    // expression body; ?: and two arms (else does not count, nor the lambda's ->): cyc 4; when: cog 1
    ["label", 13, 17, 5, 1, 4, 1, 1],
    ["firstOk", 19, 22, 4, 1, 3, 2, 0], // extension function; the lambda's if and && count here
  ]],
  ["sample.cs", "csharp", 21, [
    ["Repo", 8, 8, 1, 1, 1, 0, 0], // `: base(name)` is an initializer, not the name
    // foreach, if, ||, two ?: : cyc 6; foreach1 if(1+1) ||1 ?:(1+1) ?:1: cog 7; `T?` is nullable, the
    // interpolated and verbatim strings hide their keywords and their ??
    ["Count", 10, 20, 11, 2, 6, 7, 1],
    ["IsBig", 22, 22, 1, 1, 2, 1, 0], // expression-bodied member; property accessors are not functions
  ]],
  ["sample.rs", "rust", 27, [
    ["name", 7, 7, 1, 0, 1, 0, 0], // &self is not a parameter; `area` has no body; 'static is a lifetime
    // for, two arms (_ not), the guard's if, &&, the closure's ||, if, else if: cyc 9;
    // for1 match(1+1) guard-if(1+2) &&1 ||1 if1 else-if1 else1: cog 11; the ? operator does not count
    ["parse", 11, 24, 14, 2, 9, 11, 2],
    ["apply", 27, 32, 6, 1, 1, 0, 0], // a where clause between the signature and the body
  ]],
  ["sample.c", "c", 24, [
    ["clamp", 7, 12, 6, 3, 3, 2, 0], // if, else if: cyc 3, cog 2
    // while && two cases ?: : cyc 6; while1 &&1 switch(1+1) goto1 ?:1: cog 6; (void) is no parameter
    ["main", 14, 27, 14, 0, 6, 6, 2],
  ]],
  ["sample.cpp", "cpp", 22, [
    ["Grid", 9, 9, 1, 2, 1, 0, 0], // initializer list with () and {} members
    ["at", 13, 15, 3, 2, 1, 0, 0], // const noexcept between ) and {
    // the lambda's ||, for, if, &&, catch: cyc 6; ||1 for1 if(1+1) &&1 catch(1+2): cog 8;
    // T&& and auto&& are references, not decisions; the raw string hides its keywords
    ["fill", 17, 25, 9, 2, 6, 8, 3],
    ["size", 30, 30, 1, 0, 1, 0, 0],
  ]],
];

const braceCase = (i: number) => {
  const [file, language, nloc, expected] = BRACE[i]!;
  const r = scanSource(file, fixture(file))!;
  assert.equal(r.language, language);
  assert.equal(r.nloc, nloc);
  assert.deepEqual(rows(r), expected);
};

// @req CODE-1
test("Go: hand-counted functions in sample.go", () => braceCase(0));

// @req CODE-1
test("Java: hand-counted functions in Sample.java", () => braceCase(1));

// @req CODE-1
test("Kotlin: hand-counted functions in sample.kt", () => braceCase(2));

// @req CODE-1
test("C#: hand-counted functions in sample.cs", () => braceCase(3));

// @req CODE-1
test("Rust: hand-counted functions in sample.rs", () => braceCase(4));

// @req CODE-1
test("C: hand-counted functions in sample.c", () => braceCase(5));

// @req CODE-1
test("C++: hand-counted functions in sample.cpp", () => braceCase(6));

// ---- CODE-2: cyclomatic complexity ----

/** The one function in a snippet: [cyclomatic, cognitive, nesting, params, nloc]. */
const one = (path: string, src: string) => {
  const r = scanSource(path, src)!;
  assert.equal(r.functions.length, 1, `${path}: ${JSON.stringify(r.functions.map((f) => f.name))}`);
  const f = r.functions[0]!;
  return [f.cyclomatic, f.cognitive, f.nesting, f.params, f.nloc];
};

// @req CODE-2
test("cyclomatic counts each decision token once, and never ?. or Rust's ?", () => {
  const cases: [string, string, number][] = [
    ["a.js", "function f(a) { return a?.b?.c; }", 1], // optional chaining is not a decision
    ["a.js", "function f(a) { return a ?? b ?? c; }", 3],
    ["a.js", "function f(a) { do { a--; } while (a > 0); }", 2], // do-while once, via while
    ["a.js", "function f(a) { a ||= 1; a &&= 2; a ??= 3; }", 1], // logical assignment is not counted
    ["a.ts", "function f(a: string | null): a is string { return a !== null; }", 1],
    ["a.py", "def f(a):\n    return [x for x in a if x for y in x if y]\n", 5], // 2 for + 2 if clauses
    ["a.py", "def f(a):\n    if a:\n        pass\n    elif a > 1:\n        pass\n    elif a > 2:\n        pass\n    else:\n        pass\n", 4],
    ["a.py", "def f(a):\n    while a:\n        try:\n            a -= 1\n        except E:\n            break\n", 3],
    ["a.go", "func f(c chan int) {\n\tselect {\n\tcase <-c:\n\tcase c <- 1:\n\tdefault:\n\t}\n}\n", 3], // select cases
    ["a.rs", "fn f(a: Option<i32>) -> Option<i32> { let b = a?; Some(b) }", 1], // ? is propagation
    ["a.rs", "fn f(a: i32) -> i32 { match a { 1 | 2 => 0, 3 => 1, _ => 2 } }", 3], // arms, not alternatives
    ["a.rs", "fn f(v: Vec<i32>) { let g = move || v.len(); g(); }", 1], // an empty closure's || is not or
    ["a.kt", "fun f(a: Int?): Int = a ?: 0", 2], // Elvis counts like ??
    ["a.kt", "fun f(a: Int) = when { a > 1 -> 1\n a < 0 -> 2\n else -> 3 }", 3],
    ["a.cs", "int F(int? a) { return a ?? 0; }", 2],
    ["A.java", "class C { void f(int a) { while (a > 0) a--; for (;;) {} } }", 3],
    ["a.cpp", "int f(int a) { return a > 0 ? (a > 9 ? 2 : 1) : 0; }", 3], // nested ternaries
    ["a.c", "int f(int a) { switch (a) { case 1: case 2: return 1; default: return 0; } }", 3],
    ["A.java", "class C { void f() { List<?> a = null; Map<?, ?> b = null; } }", 1], // wildcards are not ternaries
  ];
  for (const [path, src, cyc] of cases) assert.equal(one(path, src)[0], cyc, `${path}: ${src}`);
});

/** One function per language with a loop, an if and a boolean operator, and a slot line to fill. */
const TEMPLATES: [path: string, src: string, ifStmt: string, noise: string][] = [
  ["t.js", "function f(a, b) {\n  let x = a;\n  for (const v of b) {\n    if (v && x) { x = v; }\n  }\n  //S\n  return x;\n}\n",
    "if (a > 1) { x = 2; }", "x = \"if && ||\" + 'case ? :' + `while ${\"for\"}` + /if|&&|\\/catch/.source; /* if && */ // while"],
  ["t.ts", "export function f(a: number, b: number[]): number {\n  let x = a;\n  for (const v of b) {\n    if (v && x) { x = v; }\n  }\n  //S\n  return x;\n}\n",
    "if (a > 1) { x = 2; }", "const s: string = `case ${a ? \"if\" : \"for\"} && ||`; /* if */"],
  ["t.py", "def f(a, b):\n    x = a\n    for v in b:\n        if v and x:\n            x = v\n    #S\n    return x\n",
    "if a > 1:\n        x = 2", "x = \"if and or\" + 'elif' + \"\"\"for\nwhile\"\"\" + r'\\if' + f\"{a} if\"  # if and or"],
  ["t.go", "func f(a int, b []int) int {\n\tx := a\n\tfor _, v := range b {\n\t\tif v > 0 && x > 0 {\n\t\t\tx = v\n\t\t}\n\t}\n\t//S\n\treturn x\n}\n",
    "if a > 1 {\n\t\tx = 2\n\t}", "_ = \"if && ||\" + `case\nselect` // for"],
  ["T.java", "class T {\n  int f(int a, int[] b) {\n    int x = a;\n    for (int v : b) {\n      if (v > 0 && x > 0) { x = v; }\n    }\n    //S\n    return x;\n  }\n}\n",
    "if (a > 1) { x = 2; }", "String s = \"if && || ? :\" + \"\"\"\n case while\"\"\" + 'c'; /* catch */"],
  ["t.kt", "fun f(a: Int, b: List<Int>): Int {\n    var x = a\n    for (v in b) {\n        if (v > 0 && x > 0) { x = v }\n    }\n    //S\n    return x\n}\n",
    "if (a > 1) { x = 2 }", "val s = \"if ${a} && ||\" + \"\"\"when ->\"\"\" /* if /* nested */ for */"],
  ["t.cs", "class T {\n  int F(int a, int[] b) {\n    int x = a;\n    foreach (var v in b) {\n      if (v > 0 && x > 0) { x = v; }\n    }\n    //S\n    return x;\n  }\n}\n",
    "if (a > 1) { x = 2; }", "var s = $\"if {a} && || ?\" + @\"case \\ while\" + \"\"\"for\"\"\";"],
  ["t.rs", "fn f(a: i32, b: Vec<i32>) -> i32 {\n    let mut x = a;\n    for v in b {\n        if v > 0 && x > 0 { x = v; }\n    }\n    //S\n    x\n}\n",
    "if a > 1 { x = 2; }", "let s = r#\"if \"&&\" ||\"# ; let c = '\\''; let b = b\"while\"; /* /* if */ for */"],
  ["t.c", "int f(int a, int *b) {\n    int x = a;\n    for (int i = 0; i < 3; i++) {\n        if (b[i] > 0 && x > 0) { x = b[i]; }\n    }\n    //S\n    return x;\n}\n",
    "if (a > 1) { x = 2; }", "const char *s = \"if && || ? :\"; char c = '{'; /* while */"],
  ["t.cpp", "int f(int a, int *b) {\n    int x = a;\n    for (int i = 0; i < 3; i++) {\n        if (b[i] > 0 && x > 0) { x = b[i]; }\n    }\n    //S\n    return x;\n}\n",
    "if (a > 1) { x = 2; }", "auto s = R\"d(if && || \" while)d\" ; auto t = u8\"case\"; int n = 1'000;"],
];
const slot = (src: string, line: string) => src.replace(/^[ \t]*(?:\/\/|#)S$/m, (m) => m.replace(/(?:\/\/|#)S$/, line));
const metrics = (path: string, src: string) => scanSource(path, src)!.functions.map((f) => [f.params, f.cyclomatic, f.cognitive, f.nesting]);

// @req CODE-2
test("property: adding one if raises cyclomatic by exactly one, in every language", () => {
  for (const [path, src, ifStmt] of TEMPLATES) {
    const base = one(path, slot(src, ""));
    assert.deepEqual(base.slice(0, 2), [4, 4], `${path} base: for + if + && + 1`);
    for (let k = 1; k <= 4; k++) {
      const more = one(path, slot(src, Array(k).fill(ifStmt).join(path.endsWith(".py") ? "\n    " : "\n  ")));
      assert.equal(more[0], base[0]! + k, `${path}: ${k} more if`);
    }
  }
});

// @req CODE-2
test("property: keywords inside strings, comments, regex and template literals never count", () => {
  for (const [path, src, , noise] of TEMPLATES) {
    assert.deepEqual(metrics(path, slot(src, noise)), metrics(path, slot(src, "")), path);
  }
});

// ---- CODE-3: cognitive complexity, nesting, parameters, nloc ----

// @req CODE-3
test("cognitive follows the Sonar whitepaper's worked examples and rules", () => {
  // Whitepaper, sumOfPrimes: for +1, nested for +2, nested if +3, labelled continue +1 = 7; cyclomatic 4.
  const sumOfPrimes = "class P {\n  int sumOfPrimes(int max) {\n    int total = 0;\n    OUT: for (int i = 1; i <= max; ++i) {\n      for (int j = 2; j < i; ++j) {\n        if (i % j == 0) {\n          continue OUT;\n        }\n      }\n      total += i;\n    }\n    return total;\n  }\n}\n";
  assert.deepEqual(one("P.java", sumOfPrimes).slice(0, 3), [4, 7, 3]);
  // Whitepaper, getWords: a switch is +1 however many cases; cyclomatic counts the cases.
  const getWords = "class W {\n  String getWords(int number) {\n    switch (number) {\n      case 1: return \"one\";\n      case 2: return \"a couple\";\n      case 3: return \"a few\";\n      default: return \"lots\";\n    }\n  }\n}\n";
  assert.deepEqual(one("W.java", getWords).slice(0, 3), [4, 1, 1]);
  const cases: [string, string, number][] = [
    ["a.js", "function f(a, b, c, d) { return a && b && c || d; }", 2], // one per change of operator
    ["a.js", "function f(a, b, c) { return a && (b || c) && a; }", 3], // && then || then && again
    ["a.js", "function f(a, b) { x = a && b; y = a && b; }", 2], // runs end at a statement
    ["a.js", "function f(a) { if (a) {} else if (a > 1) {} else if (a > 2) {} else {} }", 4], // else-if chain flat
    ["a.js", "function f(a) { if (a) { if (a > 1) { if (a > 2) {} } } }", 6], // 1 + 2 + 3
    ["a.js", "function f(a) { for (;;) { break; } outer: for (;;) { continue outer; } }", 3], // labelled jumps +1
    ["a.c", "int f(int a) { if (a) goto end; end: return 0; }", 2], // goto +1
    ["a.py", "def f(a):\n    return f(a - 1) if a else 0\n", 2], // inline if +1, recursion +1
    ["a.py", "def f(a, b, c):\n    return a and b or c and a\n", 3],
    ["a.go", "func f(a int) int {\n\tswitch {\n\tcase a > 1:\n\t\tif a > 2 {\n\t\t\treturn 1\n\t\t}\n\t}\n\treturn 0\n}\n", 3], // switch 1, if 1+1
    ["a.rs", "fn f(a: i32) { loop { if a > 1 { break; } } }", 3], // loop is a loop: 1, if 1+1
    ["a.kt", "fun f(a: Int) { try { g() } catch (e: Exception) { if (a > 1) h() } }", 3], // catch 1, if 1+1
  ];
  for (const [path, src, cog] of cases) assert.equal(one(path, src)[1], cog, `${path}: ${src}`);
});

// @req CODE-3
test("nesting is the deepest structural block; braceless bodies and plain blocks open none", () => {
  const cases: [string, string, number][] = [
    ["a.js", "function f() { return 1; }", 0],
    ["a.js", "function f(a) { if (a) return 1; }", 0],
    ["a.js", "function f(a) { { { if (a) {} } } }", 1], // bare blocks are not structural
    ["a.js", "function f(a) { while (a) { try { if (a) { for (;;) {} } } finally {} } }", 3],
    ["a.py", "def f(a):\n    with a:\n        if a:\n            for x in a:\n                while x:\n                    pass\n", 3],
    ["a.cs", "void F(int a) { lock (o) { switch (a) { case 1: if (a > 0) { } break; } } }", 2],
  ];
  for (const [path, src, nest] of cases) assert.equal(one(path, src)[2], nest, `${path}: ${src}`);
});

// @req CODE-3
test("parameters: declared ones, with self, cls, this, Python's bare * and /, and C's (void) left out", () => {
  const cases: [string, string, number][] = [
    ["a.js", "function f() {}", 0],
    ["a.js", "function f(a, b = [1, 2], { c, d }, [e, g], ...rest) {}", 5],
    ["a.js", "const f = x => x;", 1],
    ["a.js", "const f = (a, b,) => a;", 2], // trailing comma
    ["a.ts", "function f(this: Foo, a: Map<string, number>, b?: (x: number, y: number) => void) {}", 2],
    ["a.py", "def f(self, a, /, b, *args, c=1, **kw):\n    pass\n", 5],
    ["a.py", "def f(cls):\n    pass\n", 0],
    ["a.py", "def f(a, self):\n    pass\n", 2], // only a leading self is the receiver
    ["a.go", "func f(a, b int, c string, d ...int) {\n}\n", 4],
    ["A.java", "class A { void f(final Map<String, List<Integer>> m, int... xs) {} }", 2],
    ["a.kt", "fun f(a: Int = 1, b: (Int, Int) -> Int) {}", 2],
    ["a.cs", "static class A { static int F(this string s, ref int a, out int b, params int[] c) { b = 0; return 0; } }", 4],
    ["a.rs", "fn f(&mut self, a: &'a str, (b, c): (i32, i32)) {}", 2],
    ["a.rs", "fn f(self: Box<Self>) {}", 0],
    ["a.c", "int f(void) { return 0; }", 0],
    ["a.c", "int f(void *p) { return 0; }", 1],
    ["a.cpp", "void f(std::map<int, int>&& m, const T& t) {}", 2],
  ];
  for (const [path, src, n] of cases) assert.equal(one(path, src)[3], n, `${path}: ${src}`);
});

// @req CODE-3
test("nloc counts lines holding code: blank and comment-only lines are left out, multi-line strings count", () => {
  const js = "function f() {\n\n  // only a comment\n  /* a block\n     comment */\n  const s = `one\ntwo\nthree`;\n  return s; // trailing comment\n}\n";
  const r = scanSource("a.js", js)!;
  assert.equal(r.nloc, 6); // lines 1, 6, 7, 8, 9, 10
  assert.equal(r.functions[0]!.nloc, 6);
  assert.deepEqual([r.functions[0]!.startLine, r.functions[0]!.endLine], [1, 10]);
  const py = "def f():\n    '''doc\n    string'''\n\n    # comment\n    return 1\n";
  assert.equal(scanSource("a.py", py)!.functions[0]!.nloc, 4);
  assert.equal(scanSource("a.c", "#define X 1 \\\n  + 2\nint y;\n")!.nloc, 3); // a continued directive is code
  assert.equal(scanSource("a.py", "x = 1 + \\\n    2\n")!.nloc, 2);
});

const rename = (src: string) => src.replace(/\bx\b/g, "totalValue").replace(/\bv\b/g, "item").replace(/\ba\b/g, "first").replace(/\b[fF]\b/g, "renamed");
const reformat = (path: string, src: string) => {
  const body = path.endsWith(".py")
    ? src.replace(/^( +)/gm, (m) => " ".repeat(m.length / 2)) // two-space indentation
    : path.endsWith(".go")
      ? src
      : src.replace(/\s*\{/g, "\n{"); // Allman braces
  return body.split("\n").map((l) => (l ? "  " + l.replace(/\t/g, "    ") : l)).join("\n\n"); // shifted, double spaced
};

// @req CODE-3
test("property: reformatting, renaming and adding comments change no metric", () => {
  for (const [path, src] of TEMPLATES) {
    const base = slot(src, "");
    const want = metrics(path, base);
    assert.deepEqual(metrics(path, reformat(path, base)), want, `${path} reformatted`);
    assert.deepEqual(metrics(path, rename(base)), want, `${path} renamed`);
    assert.equal(scanSource(path, rename(base))!.functions[0]!.name, "renamed");
    const commented = base.split("\n").map((l) => (path.endsWith(".py") ? `${l}  # note` : `${l} /* note */`).replace(/^ +# note$/, "")).join("\n");
    assert.deepEqual(metrics(path, commented), want, `${path} commented`);
    assert.equal(scanSource(path, commented)!.functions[0]!.nloc, scanSource(path, base)!.functions[0]!.nloc, `${path} nloc`);
  }
});

// ---- CODE-4: robustness and performance ----

const LANG_PATHS = ["a.js", "a.ts", "a.py", "a.go", "A.java", "a.kt", "a.cs", "a.rs", "a.c", "a.cpp"];
/** A deterministic pseudo-random byte string (binary-looking, NULs included). */
const noise = (len: number, seed: number) => {
  let x = seed;
  let out = "";
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out += String.fromCharCode(x % 256);
  }
  return out;
};
const MALFORMED: [string, string][] = [
  ["empty", ""],
  ["whitespace", " \t\r\n\n  \n"],
  ["unterminated string", 'function f() { const s = "if (x) {\n  return 1;\n}\nx = \'abc'],
  ["unterminated template", "function f() { return `a ${ b ? `c ${ d"],
  ["unterminated triple", 'def f():\n    """never closed\n    if x:\n'],
  ["unterminated block comment", "int f() { /* if (a) { "],
  ["unbalanced open", "function f( { if (a) { { { while ("],
  ["unbalanced close", "} } ) ] function g() { } } } ) ) fn x() }"],
  ["binary", noise(4000, 7)],
  ["binary with keywords", noise(2000, 3) + "{ if ( && || ? : def fn func fun => -> }" + noise(2000, 5)],
  ["lone quotes and slashes", "'\"`/\\'\"` / /[ /( R\"( r#\" @\" $\" ''' \"\"\" #"],
  ["huge single line", "function f(a) { return " + "a && b || ".repeat(30000) + "c; }"],
  ["deep nesting", "function f() {" + "(".repeat(20000) + "[".repeat(20000) + "{".repeat(20000)],
  ["deep templates", "x = " + "`${".repeat(20000)],
  ["deep functions", "function f() {".repeat(5000)],
  ["arrow chain", "const f = " + "x => ".repeat(20000) + "x;"],
  ["deep python", Array.from({ length: 3000 }, (_, i) => " ".repeat(i) + "def f" + i + "(a):").join("\n")],
];

// @req CODE-4
test("malformed input never throws and still gives a well-formed answer, in every language", () => {
  for (const path of LANG_PATHS) {
    for (const [label, src] of MALFORMED) {
      const r = scanSource(path, src);
      assert.ok(r, `${path} ${label}`);
      assert.equal(r.approximate, true);
      assert.equal(r.language, languageOf(path));
      assert.ok(Number.isInteger(r.nloc) && r.nloc >= 0, `${path} ${label} nloc`);
      for (const f of r.functions) {
        assert.ok(f.startLine >= 1 && f.endLine >= f.startLine && f.nloc >= 0 && f.nloc <= f.endLine - f.startLine + 1, `${path} ${label} ${f.name} lines`);
        assert.ok(f.cyclomatic >= 1 && f.cognitive >= 0 && f.nesting >= 0 && f.params >= 0, `${path} ${label} ${f.name} counts`);
      }
    }
  }
  assert.equal(scanSource("a.js", undefined as unknown as string)!.nloc, 0); // not a string: an empty file
  assert.deepEqual(scanSource("a.py", "")!.functions, []);
});

// @req CODE-4
test("the answer is deterministic and carries names only, never source text", () => {
  for (const [file] of BRACE) assert.deepEqual(scanSource(file, fixture(file)), scanSource(file, fixture(file)));
  const secret = "SECRET-TOKEN-a1b2c3";
  for (const path of LANG_PATHS) {
    const src = path.endsWith(".py") ? `def f(a):\n    return "${secret}" if a else '${secret}'  # ${secret}\n` : `int f(int a) { return a ? "${secret}" : 0; } // ${secret}`;
    const out = JSON.stringify(scanSource(path, path.endsWith(".js") || path.endsWith(".ts") ? `function f(a) { return a ? "${secret}" : 0; } // ${secret}` : src));
    assert.ok(!out.includes(secret), path);
    for (const f of scanSource(path, fixture(path === "A.java" ? "Sample.java" : `sample.${path.split(".")[1]}`))!.functions) {
      assert.match(f.name, /^(?:[\p{L}_$#][\p{L}\p{N}_$]*|\(anonymous\))$/u, `${path}: ${f.name}`);
    }
  }
});

/** Work for scanning src, from the tokenizer's and finder's step counter (passed in: the scanner keeps no state). */
const workOf = (path: string, src: string) => {
  const work = { n: 0 };
  scanSource(path, src, { work });
  return work.n;
};

// @req CODE-4
test("linear work: doubling the input at most doubles the steps, pathological inputs included", () => {
  // Each input grows with k; the pathological ones grow the troublesome run itself, not copies of it.
  const units: [string, (k: number) => string][] = [
    ...[["a.js", "sample.js"], ["a.ts", "sample.ts"], ["a.py", "sample.py"], ...BRACE.map(([file]) => [file, file])].map(
      ([path, file]) => [path!, (k: number) => fixture(file!).repeat(k)] as [string, (k: number) => string],
    ),
    ["a.js", (k) => "x = " + "x => ".repeat(20 * k) + "1;\n"], // arrow chains
    ["a.js", (k) => "function f(a = ".repeat(10 * k) + ") {}".repeat(10 * k)], // functions in default values
    ["a.js", (k) => "/[ ".repeat(50 * k)], // regex starts that never close
    ["a.ts", (k) => "type T = " + "(a: number) => ".repeat(20 * k) + "void;\n"],
    ["a.cpp", (k) => "R\"abc ".repeat(50 * k) + "x".repeat(200) + "\n"], // raw-string prefixes with no (
    ["a.cs", (k) => "@".repeat(100 * k) + "$".repeat(100 * k) + "\n"],
    ["a.kt", (k) => "fun f() = " + "g { ".repeat(20 * k) + "\n"],
    ["a.kt", (k) => "`".repeat(50 * k)],
    ["a.py", (k) => "def f(a):\n" + "    x = a if a else b\n".repeat(20 * k)],
    ["A.java", (k) => "class A { int f(int a) { return " + "a ? ".repeat(30 * k) + "1; } }\n"],
    ["a.go", (k) => "func f() {\n" + "\tx := func(a int) int { return a }\n".repeat(20 * k) + "}\n"],
    ["a.cs", (k) => "class A : ".repeat(50 * k)], // owner keywords whose body never comes
    ["a.rs", (k) => "impl<".repeat(50 * k) + "\n"],
    ["a.ts", (k) => "class A { m() { ".repeat(20 * k) + "} }".repeat(20 * k)], // owners nested in methods nested in owners
  ];
  for (const [path, make] of units) {
    const w1 = workOf(path, make(20));
    const w2 = workOf(path, make(40));
    assert.ok(w1 > 0, `${path}: the counter passed in is counted`);
    const len = make(40).length;
    assert.ok(w2 <= 2.2 * w1, `${path}: ${w1} -> ${w2} for ${make(1).slice(0, 30)}`);
    assert.ok(w2 <= 600 * len, `${path}: ${w2} steps for ${len} chars`);
  }
});

// Timing is meaningless under coverage (instrumented, files in parallel); the work guard above still runs there.
const timing = process.env.NODE_V8_COVERAGE ? "timings are meaningless under coverage" : false;

// @req CODE-4
test("a generated 100,000-line file scans in under 1.5 s, for each family", { skip: timing }, () => {
  const gen: [string, string][] = [
    ["big.ts", "export function f(a: number, b: number[]): number {\n  let x = a;\n  for (const v of b) {\n    if (v > 0 && x > 0) { x = v; }\n  }\n  const g = (y: number) => y ?? 0;\n  // comment\n  return x > 1 ? g(x) : 0;\n}\n\n"],
    ["big.py", "def f(a, b):\n    x = a\n    for v in b:\n        if v and x:\n            x = v\n    # comment\n    y = [i for i in b if i]\n    return x if y else 0\n\n\n"],
    ["Big.java", "class T {\n  int f(int a, int[] b) {\n    int x = a;\n    for (int v : b) {\n      if (v > 0 && x > 0) { x = v; }\n    }\n    return x > 1 ? x : 0;\n  }\n}\n\n"],
  ];
  for (const [path, unit] of gen) {
    const src = unit.repeat(Math.ceil(100_000 / (unit.split("\n").length - 1)));
    assert.ok(src.split("\n").length >= 100_000);
    const t0 = performance.now();
    const r = scanSource(path, src)!;
    const ms = performance.now() - t0;
    assert.ok(r.functions.length >= 9000, path);
    assert.ok(ms < 1500, `${path}: ${ms.toFixed(0)} ms`);
  }
});

// ---- Edge constructs, one row each: [path, source, expected [name, startLine, endLine, params, cyclomatic][]] ----
type Brief = [string, number, number, number, number];
const brief = (path: string, src: string): Brief[] =>
  scanSource(path, src)!.functions.map((f) => [f.name, f.startLine, f.endLine, f.params, f.cyclomatic]);

// @req CODE-1
test("literal edge cases end where the language says, so the if after them is the only decision", () => {
  const IF = " if (a) {} }";
  const cases: [string, string, Brief[]][] = [
    ["a.js", "function f(a) { x = `a\\`${ {k: '}', [\"]\"]: 1} }\\\n${`${a}`}`;" + IF, [["f", 1, 2, 1, 2]]], // escapes, nested braces and quotes
    ["a.js", "function f(a) { x = `${\n a }`;" + IF, [["f", 1, 2, 1, 2]]], // a newline inside ${}
    ["a.js", "function f(a) { x = \"a\\\nb\";" + IF, [["f", 1, 2, 1, 2]]], // a continued string line
    ["a.js", "function f(a) { x = a++ / 2 / 1; y = b[0] / 2 / 1; z = {} / 1 / 2;" + IF, [["f", 1, 1, 1, 2]]], // division, not regex
    ["a.js", "function f(a) { x = /[/]if/.test(a) ? 1 : 2; return /\\/if/; }", [["f", 1, 1, 1, 2]]], // / inside a class, escaped /
    ["a.js", "function f(a) { x = 1 /\nif (a) {} }", [["f", 1, 2, 1, 2]]], // an unterminated regex start is division
    ["a.js", "function f(a) { x = g(/ 2,\n 3);" + IF, [["f", 1, 2, 1, 2]]], // a regex start cut by a line end is division
    ["a.js", "function f(a) { return typeof /if/ }\nx = /[abc", [["f", 1, 1, 1, 1]]], // regex after a keyword; unterminated at the end
    ["a.cs", "int F(int a) { var s = $\"{{if}} {a ? \"x\" : \"y\"} {(a > 0 ? 1 : 2)}\";" + IF, [["F", 1, 1, 1, 2]]], // interpolation and {{
    ["a.cs", "int F(int a) { var s = $@\"say \"\"if\"\" {a}\nwhile\"; var t = @$\"{a}\";" + IF, [["F", 1, 2, 1, 2]]], // verbatim interpolated, multi-line
    ["a.cs", "int F(int a) { var s = @\"say \"\"if\"\" \\\"; var r = \"\"\"\"x \"\"\" if\"\"\"\";" + IF, [["F", 1, 1, 1, 2]]], // "" escapes, raw with 4 quotes
    ["a.rs", "fn f(a: bool) { let x = b'{'; let y = c\"if\"; let z = br##\"if\"#\"##; let w = '\\u{7b}';" + IF.replace("(a)", "a"), [["f", 1, 1, 1, 2]]],
    ["a.rs", "fn f(a: bool) { let s = \"multi\nline if\";" + IF.replace("(a)", "a"), [["f", 1, 2, 1, 2]]], // Rust strings may span lines
    ["a.rs", "fn f(a: bool) { let r#y = \"if\";" + IF.replace("(a)", "a"), [["f", 1, 1, 1, 2]]], // a raw identifier r#y is no raw string; the string after it is
    ["a.cpp", "int f(int a) { auto s = u8\"if\"; auto c = L'{'; auto r = R\"x(\nif )\" )x\"; auto n = 0x1E+1 + 1e+5 + 1'000;" + IF, [["f", 1, 2, 1, 2]]],
    ["a.cpp", "int f(int a) {" + IF + "\nauto r = R\"x(never closed if (a) {", [["f", 1, 1, 1, 2]]],
    ["a.c", "#define X(a) \\\r\n  if (a) {}\r\nint f(int a) {" + IF, [["f", 3, 3, 1, 2]]], // CRLF continuation of a directive
    ["a.py", "def f(a):\r\n    x = 1 + \\\r\n        2\r\n    if a:\r\n        pass\r\n", [["f", 1, 5, 1, 2]]], // CRLF continuation
    ["a.py", "def f(a):\n    x = rb'if' + Rb\"and\" + f'''{a}\nor'''\n    if a:\n        pass\n", [["f", 1, 5, 1, 2]]],
    ["a.kt", "fun f(a: Boolean) { val `if` = 1; val s = \"${\"if\"}\"\n val t = `unclosed\n" + IF.trim(), [["f", 1, 3, 1, 2]]],
    ["a.go", "func f(a bool) { s := `if\nfor`" + IF.replace("(a)", "a") + "\n", [["f", 1, 2, 1, 2]]],
  ];
  for (const [path, src, want] of cases) assert.deepEqual(brief(path, src), want, `${path}: ${JSON.stringify(src)}`);
});

// @req CODE-1
test("function finding edge cases: names, generics, overloads, initializers, declarations without bodies", () => {
  const cases: [string, string, Brief[]][] = [
    ["a.js", "const f = async (x) => x;\nconst g = async function () {};\nfunction* h() { yield 1; }", [["f", 1, 1, 1, 1], ["g", 2, 2, 0, 1], ["h", 3, 3, 0, 1]]],
    ["a.js", "x = { \"k\": () => 1, [a] => 2 }", [["(anonymous)", 1, 1, 0, 1]]], // a string key names nothing; [a] => is no arrow
    ["a.js", "function f(a, [b) {}", [["f", 1, 1, 2, 1]]], // an unmatched bracket inside the parameters
    ["a.ts", "function f(a: string): void;\nfunction f(a: any) { return a; }", [["f", 2, 2, 1, 1]]], // an overload has no body
    ["a.ts", "const h: Map<string, Fn[]> = (e) => e;\nconst k = (a): string | null => a;\nobj.m = (a) => a;", [["h", 1, 1, 1, 1], ["k", 2, 2, 1, 1], ["m", 3, 3, 1, 1]]],
    ["a.ts", "function f(cb: (x: number) => void, g: () => Promise<number>): void {}\nconst a = () => Foo.bar;\nconst b = () => any.x;\nconst c = () => Foo\nconst d = 1;",
      [["f", 1, 1, 2, 1], ["a", 2, 2, 0, 1], ["b", 3, 3, 0, 1], ["c", 4, 4, 0, 1]]], // type arrows skipped, value arrows kept
    ["a.ts", "class A { kind(): \"a\" | \"b\" { return \"a\"; } }\ninterface I", [["kind", 1, 1, 0, 1]]], // literal return types; an interface at the end
    ["a.ts", "type T = <X>(x: X) => X;\nx = (a: number): Map<K, V[]> => new Map();", [["x", 2, 2, 1, 1]]],
    ["a.py", "def f[T](x: T) -> T:\n    return x\ndef g:\n    pass\n", [["f", 1, 2, 1, 1]]], // type parameters; a broken def is skipped
    ["a.go", "type S struct {\n\tF func(int) int\n}\nfunc f() struct{", []], // a func type is no function; an unclosed struct{ return type
    ["a.go", "func f() (int", []],
    ["a.go", "func f(", []],
    ["a.kt", "fun interface Op { fun run(a: Int): Int }\ninterface I {\n    fun a(): Int\n    fun b()\n        : Int {\n        return 1\n    }\n}",
      [["b", 4, 7, 0, 1]]], // `fun interface` is a type and run has no body; a declaration without a body ends at its line
    ["a.kt", "fun <T> f(a: T)\n    where T : Comparable<T>,\n          T : Any {\n}\nfun g() = 1", [["f", 1, 4, 1, 1], ["g", 5, 5, 0, 1]]],
    ["a.rs", "type F = fn(i32) -> i32;\nfn apply(f: fn(i32) -> i32) -> i32 { f(1) }\nfn tail()", [["apply", 2, 2, 1, 1]]],
    ["a.cs", "List<int> A() => null;\nint[] B() => null;\nint? C() => null;\nvoid D(Action a) => a();\nvoid E() { Run(() => 1); }\nx) => 1;",
      [["A", 1, 1, 0, 1], ["B", 2, 2, 0, 1], ["C", 3, 3, 0, 1], ["D", 4, 4, 1, 1], ["E", 5, 5, 0, 1]]],
    ["a.cpp", "void f() noexcept(true) {}\nint a, g(int x) { return x; }\nauto h = [](int a) : x(a), y(b) {};\na), k(int x) {}", [["f", 1, 1, 0, 1], ["g", 2, 2, 1, 1], ["y", 3, 3, 1, 1], ["k", 4, 4, 1, 1]]],
    ["A.java", "class A { void f() {} }\nx) { }\nObject o = new Object() { };\n@Ann(1) class B {}", [["f", 1, 1, 0, 1]]], // anonymous classes and annotations are not functions
  ];
  for (const [path, src, want] of cases) assert.deepEqual(brief(path, src), want, `${path}: ${JSON.stringify(src)}`);
});

// @req ARCH-16
test("Halstead volume per function: operators are operator tokens and keywords, operands names, numbers and strings", () => {
  const vol = (path: string, src: string) => scanSource(path, src)!.functions.map((f) => [f.name, f.halstead]);
  // function add ( a , b ) { return a + b ; }
  // operators: function ( , ) { return + ; } = 9 total, 9 distinct; operands: add a b a b = 5 total, 3 distinct
  // N = 14, n = 12: V = 14 * log2(12) = 14 * 3.58496 = 50.19 -> 50.2
  assert.deepEqual(vol("a.ts", "function add(a, b) {\n  return a + b;\n}\n"), [["add", 50.2]]);
  // def add ( a , b ) : return a + b
  // operators: def ( , ) : return + = 7 total, 7 distinct; operands: add a b a b = 5 total, 3 distinct
  // N = 12, n = 10: V = 12 * log2(10) = 12 * 3.32193 = 39.86 -> 39.9
  assert.deepEqual(vol("a.py", "def add(a, b):\n    return a + b\n"), [["add", 39.9]]);
  // func add ( a int , b int ) int { return a + b }; `int` is a predeclared name in Go, not a keyword
  // operators: func ( , ) { return + } = 8 total, 8 distinct; operands: add a int b int int a b = 8 total, 4 distinct
  // N = 16, n = 12: V = 16 * log2(12) = 16 * 3.58496 = 57.36 -> 57.4
  assert.deepEqual(vol("a.go", "func add(a int, b int) int {\n\treturn a + b\n}\n"), [["add", 57.4]]);
  // a string and a number are operands; a nested function's tokens are its own
  // outer: function outer ( ) { return 1 ; } -> operators function ( ) { return ; } 7/7, operands outer 1 2/2:
  // N = 9, n = 9: 9 * log2(9) = 9 * 3.16993 = 28.53 -> 28.5
  // inner: function inner ( ) { return "s" ; } -> operators function ( ) { return ; } 7/7, operands inner "s" 2/2: 28.5
  // C: a function starts at its name (the return type is outside it), and a preprocessor line inside it is
  // neither: f ( int a ) { return a ; }; operators ( int ) { return ; } = 7 total, 7 distinct; operands f a a =
  // 3 total, 2 distinct; N = 10, n = 9: V = 10 * log2(9) = 10 * 3.16993 = 31.70 -> 31.7
  assert.deepEqual(vol("a.c", "int f(int a) {\n#ifdef X\n  return a;\n#endif\n}\n"), [["f", 31.7]]);
  assert.deepEqual(vol("a.js", 'function outer() {\n  function inner() { return "s"; }\n  return 1;\n}\n'), [["outer", 28.5], ["inner", 28.5]]);
});

// @req ARCH-16
test("maintainability: the Visual Studio index from volume, cyclomatic and lines, floored at 0, ln(0) guarded", () => {
  // (171 - 5.2 ln 50.2 - 0.23 * 1 - 16.2 ln 3) * 100 / 171 = (171 - 20.363 - 0.23 - 17.797) * 100 / 171 = 77.549 -> 77.5
  assert.equal(maintainability(50.2, 1, 3), 77.5);
  assert.equal(maintainability(1e9, 200, 100_000), 0, "a huge function floors at 0");
  // V and LOC below 1 count as 1 (ln 1 = 0): (171 - 0.23 * 2) * 100 / 171 = 99.73 -> 99.7
  assert.equal(maintainability(0, 2, 0), 99.7);
  assert.equal(maintainability(0.5, 0, 0.5), 100);
});

// @req ARCH-15
test("scanSource returns the file's clone fingerprints, from the language's keywords", () => {
  const body = "  let total = 0;\n  for (const item of xs) {\n    if (item.size > limit) total += item.size * 2;\n    else total -= 1;\n  }\n  return [total, xs.length];\n";
  const a = scanSource("a.ts", `function sum(xs, limit) {\n${body}}\n`)!;
  const b = scanSource("b.ts", `function sum(xs, limit) {\n${body.replaceAll("total", "t")}}\n`)!;
  assert.ok(a.fingerprints.length > 0);
  assert.deepEqual(a.fingerprints, b.fingerprints, "renamed names match");
  assert.equal(a.fingerprints[0]!.startLine, 1);
  assert.deepEqual(scanSource("a.py", "x = 1\n")!.fingerprints, [], "under 50 tokens");
});

// @req ARCH-19
test("assertions per file: assert…, expect and should calls and chains, once per chain, in every language", () => {
  const asserts = (path: string, src: string) => scanSource(path, src)!.asserts;
  // JS/TS: assert(…), assert.equal(…), expect(…).toBe(…), x.should.equal(…); a chain counts once; outside functions too
  assert.equal(asserts("a.test.ts", 'import assert from "node:assert";\nassert(ok);\ntest("t", () => {\n  assert.equal(a, 1);\n  assert.deepStrictEqual(b, []);\n  expect(c).toBe(2);\n  x.should.equal(3);\n});\n'), 5);
  // Java: assertEquals(…), Assertions.assertTrue(…) once, assertThat(…).isEqualTo(…) once
  assert.equal(asserts("T.java", "class T {\n  @Test void t() {\n    assertEquals(1, a);\n    Assertions.assertTrue(b);\n    assertThat(c).isEqualTo(2);\n  }\n}\n"), 3);
  // C#: Assert.Equal(…), Assert.That(…), result.Should().Be(…)
  assert.equal(asserts("T.cs", "class T {\n  [Fact] public void A() {\n    Assert.Equal(1, a);\n    Assert.That(b);\n    r.Should().Be(3);\n  }\n}\n"), 3);
  // Kotlin: assertEquals(…), assertTrue(…)
  assert.equal(asserts("T.kt", "class T {\n  @Test fun t() {\n    assertEquals(1, a)\n    assertTrue(b)\n  }\n}\n"), 2);
  // Python: the assert statement, self.assertEqual(…), assert with parentheses once
  assert.equal(asserts("test_a.py", "def test_a():\n    assert a == 1\n    assert (b)\nclass T(TestCase):\n    def test_b(self):\n        self.assertEqual(c, 2)\n        if d: assert e\n"), 4);
  // Go: t.Error…, t.Fatal… on t, b or tb; not on another receiver, nor other methods of t
  assert.equal(asserts("a_test.go", "func TestA(t *testing.T) {\n\tt.Errorf(\"x\")\n\tt.Fatal(\"y\")\n\ttb.Error(1)\n\terrs.Error()\n\tt.Log(\"z\")\n\tt.Errorf\n}\n"), 3);
  // Rust: assert!, assert_eq!, assert_ne! macros; not a method named like one, nor Result::expect
  assert.equal(asserts("a.rs", "#[test]\nfn t() {\n    assert!(a);\n    assert_eq!(b, 1);\n    assert_ne!(c, 2);\n    r.expect(\"x\");\n    assert_x(d);\n}\n"), 3);
  // C/C++: assert(…), gtest's ASSERT_…/EXPECT_…
  assert.equal(asserts("a.cpp", "TEST(A, B) {\n  assert(x);\n  ASSERT_EQ(1, a);\n  EXPECT_TRUE(b);\n}\n"), 3);
  assert.equal(asserts("a.c", "int main(void) {\n  assert(x);\n  return 0;\n}\n"), 1);
});

// @req ARCH-19
test("assertions per file: definitions, constructions and bare names are not assertions", () => {
  const asserts = (path: string, src: string) => scanSource(path, src)!.asserts;
  // a JS function or method named assert…, a TS method with a return type, an error constructed, a name not called
  assert.equal(asserts("a.ts", "function assertOk(x) { if (!x) throw new AssertionError(); }\nclass V {\n  assertValid(v) { return v; }\n  assertNum(v: unknown): asserts v is number {}\n}\nconst { strict } = assert;\nlet expected = expect;\n"), 0);
  // Java: a method declared with throws or a body; C#: expression-bodied
  assert.equal(asserts("A.java", "class A {\n  void assertGood(int x) throws E { }\n  void assertBad() { }\n}\n"), 0);
  assert.equal(asserts("A.cs", "class A {\n  bool AssertGood(int x) => x > 0;\n}\n"), 0);
  // Python: def assert…, raise AssertionError(…), except AssertionError:
  assert.equal(asserts("a.py", "def assert_ok(x):\n    raise AssertionError(x)\ntry:\n    pass\nexcept AssertionError:\n    pass\n"), 0);
  // Kotlin and Go and Rust definitions
  assert.equal(asserts("a.kt", "fun assertOk(x: Int) { }\n"), 0);
  assert.equal(asserts("a.go", "func (t *T) Errorf(f string) {}\n"), 0);
  assert.equal(asserts("a.rs", "fn assert_ok(x: i32) {}\n"), 0);
  // C: a helper defined with a body
  assert.equal(asserts("a.c", "static void assert_ok(int x) { }\n"), 0);
});
