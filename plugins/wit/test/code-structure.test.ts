// The scanner extension History's blob scans carry (DATA-15, HISTORY_SCAN_VERSION 1): each function's
// owner (the named classes and functions around it, outermost first) and decorators, and its body's
// winnowed fingerprint; each declared symbol's base types, members (its methods and the fields it
// assigns through `this.`/`self.`) and decorators. Read from the same tokens scanSource reads, so Now's
// figures are unchanged; every expected value is worked out beside it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanBlob, scanSource } from "../src/analyze/code/scan.ts";

const fns = (path: string, src: string) => scanBlob(path, src)!.functions.map((f) => ({ name: f.name, owner: f.owner, decorators: f.decorators }));
const syms = (path: string, src: string) => scanBlob(path, src)!.symbols.map((s) => ({ name: s.name, bases: s.bases, members: s.members, decorators: s.decorators }));

// @req DATA-15
test("a blob scan is scanSource's scan plus the structure: Now's figures are the same, and a language the scanner doesn't read gives none", () => {
  const src = "export class A {\n  m() { return 1; }\n}\nexport function f(a, b) { return a + b; }\n";
  const blob = scanBlob("a.ts", src)!;
  const now = scanSource("a.ts", src)!;
  // A method's owner path is its class, as Now's owner is (2.12): the blob scan keeps structure.ts's owner, ARCH-9's
  // (Now's) as its type, and adds the rest; so with the type as the owner, every other figure is Now's.
  assert.deepEqual(
    blob.functions.map(({ owner: _o, decorators: _d, fp: _f, type, ...f }) => ({ ...f, owner: type })),
    now.functions,
  );
  const nested = "class A {\n  m() {\n    function inner() { return 1; }\n    return inner();\n  }\n}\n";
  assert.deepEqual(scanSource("a.ts", nested)!.functions.map((f) => [f.name, f.owner]), [["m", "A"], ["inner", "A"]], "Now: a function nested in a method takes the method's owner");
  assert.deepEqual(scanBlob("a.ts", nested)!.functions.map((f) => [f.name, f.owner]), [["m", "A"], ["inner", "A.m"]], "the blob: the method names a level of its owner too");
  assert.deepEqual(scanBlob("a.ts", nested)!.functions.map((f) => [f.name, f.type]), [["m", "A"], ["inner", "A"]], "and keeps Now's as its type");
  assert.deepEqual(
    blob.symbols.map(({ bases: _b, members: _m, decorators: _d, ...s }) => s),
    now.symbols,
  );
  assert.deepEqual({ ...blob, functions: now.functions, symbols: now.symbols }, now);
  assert.equal(scanBlob("README.md", "# hi\n"), null);
});

// @req DATA-15
test("owners: a method's owner is its class; a function nested in it is owned by both, outermost first; an anonymous function names no owner level of its own", () => {
  const ts = [
    "class Shop {",
    "  buy(item) {",
    "    const pick = () => item;",
    "    function inner() { return [1].map((x) => x); }",
    "    return inner();",
    "  }",
    "}",
    "function top() { return 1; }",
    "",
  ].join("\n");
  assert.deepEqual(fns("a.ts", ts), [
    { name: "buy", owner: "Shop", decorators: [] },
    { name: "pick", owner: "Shop.buy", decorators: [] },
    { name: "inner", owner: "Shop.buy", decorators: [] },
    // The arrow inside inner: owned by Shop.buy.inner, and itself no level of anyone's owner.
    { name: "(anonymous)", owner: "Shop.buy.inner", decorators: [] },
    { name: "top", owner: null, decorators: [] },
  ]);
  const py = ["class Cart:", "    def add(self, x):", "        def check():", "            return x", "        return check()", "", "def free():", "    return 0", ""].join("\n");
  assert.deepEqual(fns("a.py", py).map((f) => [f.name, f.owner]), [["add", "Cart"], ["check", "Cart.add"], ["free", null]]);
  // Two classes in one file with a same-named method: each owned by its own class.
  const two = "class A {\n  run() { return 1; }\n}\nclass B {\n  run() { return 2; }\n}\n";
  assert.deepEqual(fns("a.ts", two).map((f) => f.owner), ["A", "B"]);
  // An interface, an enum and a trait own their methods too.
  const java = "interface Shape {\n  default double area() { return 0; }\n}\nenum Color {\n  RED;\n  String hex() { return \"f00\"; }\n}\n";
  assert.deepEqual(fns("A.java", java).map((f) => [f.name, f.owner]), [["area", "Shape"], ["hex", "Color"]]);
});

// @req DATA-15
test("base types: extends and implements, a colon's list, Python's bases (keywords left out), with generics, constructor arguments and access words skipped", () => {
  assert.deepEqual(syms("a.ts", "export class A<T extends X> extends base.B<T> implements C, D {\n}\n")[0]!.bases, ["base.B", "C", "D"]);
  assert.deepEqual(syms("A.java", "public class A extends B implements C<String>, D {\n}\n")[0]!.bases, ["B", "C", "D"]);
  assert.deepEqual(syms("a.cs", "public class A : B, IC<int> where T : new() {\n}\n")[0]!.bases, ["B", "IC"]);
  assert.deepEqual(syms("a.kt", "class A(val x: Int) : B(x), C {\n}\n")[0]!.bases, ["B", "C"]);
  assert.deepEqual(syms("a.cpp", "class A : public B, private ns::C {\n};\n")[0]!.bases, ["B", "ns::C"]);
  assert.deepEqual(syms("a.py", "class A(B, mod.C, metaclass=M):\n    pass\n")[0]!.bases, ["B", "mod.C"]);
  assert.deepEqual(syms("a.py", "class A:\n    pass\n")[0]!.bases, []);
  // Nested generics closed by `>>`; a generic list never closed reads no bases.
  assert.deepEqual(syms("A.java", "class A extends B<C<D>> implements E {\n}\n")[0]!.bases, ["B", "E"]);
  assert.deepEqual(syms("A.java", "class A<T extends B {\n}\n")[0]!.bases, []);
  // A symbol that isn't a class has none.
  assert.deepEqual(syms("a.ts", "export type T = { a: number };\n")[0]!.bases, []);
});

// @req DATA-15
test("members: a class's own methods and the fields it assigns through this. or self., sorted; a nested class's are its own", () => {
  const ts = "class A {\n  constructor() { this.x = 1; this.y == 2; }\n  get() { return this.x; }\n  set(v) { this.z = v; }\n}\nclass B {\n  b() {}\n}\n";
  assert.deepEqual(syms("a.ts", ts).map((s) => [s.name, s.members]), [["A", ["constructor", "get", "set", "x", "z"]], ["B", ["b"]]]);
  const py = "class P:\n    def __init__(self):\n        self.n = 0\n    def inc(self):\n        self.n += 1\n";
  assert.deepEqual(syms("a.py", py)[0]!.members, ["__init__", "inc", "n"]);
  // A body never closed holds nothing: its methods have no owner.
  assert.deepEqual(fns("a.ts", "class Open {\n  m() {}\n").map((f) => f.owner), [null]);
  assert.deepEqual(syms("a.ts", "class Open {\n  m() { this.x = 1; }\n")[0]!.members, []);
  const nested = "class Outer {\n  o() {}\n  static Inner = class Inner {\n    i() {}\n  };\n}\n";
  assert.deepEqual(syms("a.ts", nested).map((s) => [s.name, s.members]), [["Outer", ["o"]], ["Inner", ["i"]]]);
});

// @req DATA-15
test("decorators and annotations: the @ names (and C#'s bracketed attributes) written before a class or function, dotted names whole, arguments skipped, modifiers and return types passed over", () => {
  const ts = "@Component({ selector: \"x\" })\nexport class A {\n  @Input() @log.it m() {}\n  n() {}\n}\n";
  assert.deepEqual(syms("a.ts", ts)[0]!.decorators, ["Component"]);
  assert.deepEqual(fns("a.ts", ts).map((f) => [f.name, f.decorators]), [["m", ["Input", "log.it"]], ["n", []]]);
  const java = "class S {\n  int k = 1;\n  @Override\n  @Size(max = 3)\n  public List<String> names() { return null; }\n}\n";
  assert.deepEqual(fns("A.java", java).map((f) => f.decorators), [["Override", "Size"]]);
  const py = "@dataclass\nclass D:\n    @functools.lru_cache(maxsize=None)\n    def f(self):\n        return 1\n    x = 1\n    def g(self):\n        return 2\n";
  assert.deepEqual(syms("a.py", py)[0]!.decorators, ["dataclass"]);
  assert.deepEqual(fns("a.py", py).map((f) => f.decorators), [["functools.lru_cache"], []]);
  // A decorated declaration earlier on the line doesn't lend the next one its decorator.
  const kt = "@A fun a() = 1\nfun b() = 2\n";
  assert.deepEqual(fns("a.kt", kt).map((f) => [f.name, f.decorators]), [["a", ["A"]], ["b", []]]);
  // Python's "main" symbol has no token to look back from.
  assert.deepEqual(syms("a.py", "@x\nif __name__ == \"__main__\":\n    run()\n").map((s) => [s.name, s.decorators]), [["main", []]]);
  // A modifier on a line of its own is passed over; a statement before the declaration ends the walk.
  assert.deepEqual(fns("A.java", "class S {\n  @Override\n  public\n  void m() {}\n}\n").map((f) => f.decorators), [["Override"]]);
  assert.deepEqual(fns("a.js", "@a const v = b\nfunction f() {}\ng[0]()\nfunction h() {}\n").map((f) => [f.name, f.decorators]), [["f", []], ["h", []]]);
  // C#'s attributes: each name in the brackets before a declaration (arguments and a `return:` target skipped); an array type's empty brackets are none.
  const cs = "[Serializable]\n[Table(\"orders\"), System.Obsolete]\npublic class Order : Entity {\n  [HttpGet(\"/x\")]\n  [return: NotNull]\n  public string Get(int id) { return \"\"; }\n  public int[] Ids() { return null; }\n  [Pure] public int N() { return 1; }\n}\n";
  assert.deepEqual(syms("a.cs", cs).map((s) => [s.name, s.decorators]), [["Order", ["Serializable", "Table", "System.Obsolete"]]]);
  assert.deepEqual(fns("a.cs", cs).map((f) => [f.name, f.decorators]), [["Get", ["HttpGet", "NotNull"]], ["Ids", []], ["N", ["Pure"]]]);
  // Brackets elsewhere are never attributes: a TypeScript index before a function.
  assert.deepEqual(fns("a.ts", "const xs = [a, b]\nfunction f() {}\n").map((f) => [f.name, f.decorators]), [["f", []]]);
  // A dotted name longer than 16 parts isn't read as a decorator.
  const long = Array.from({ length: 18 }, (_, i) => `p${i}`).join(".");
  assert.deepEqual(syms("a.ts", `@${long}\nclass X {}\n`)[0]!.decorators, []);
});

// @req DATA-15
test("a function's fingerprint is its body's winnowed token hashes with names collapsed: a renamed copy has the same one, a different body a different one", () => {
  const body = "  let total = 0;\n  for (const x of xs) { if (x > 0) total += x * 2; else total -= 1; }\n  return total;\n";
  const a = scanBlob("a.ts", `function sum(xs) {\n${body}}\n`)!.functions[0]!.fp;
  const renamed = scanBlob("a.ts", `function add(ys) {\n${body.replaceAll("total", "acc").replaceAll("xs", "ys")}}\n`)!.functions[0]!.fp;
  const other = scanBlob("a.ts", "function other(xs) {\n  while (xs.length) xs.pop();\n  return xs.length === 0 ? null : undefined;\n}\n")!.functions[0]!.fp;
  assert.ok(a.length > 0);
  assert.deepEqual(renamed, a);
  assert.ok(other.every((h) => !a.includes(h)) || other.join() !== a.join());
  assert.deepEqual([...a].sort((x, y) => x - y), a, "sorted, each once");
  assert.equal(new Set(a).size, a.length);
});

// @req DATA-15
test("the structure keeps the scan linear: doubling the input at most doubles the steps", () => {
  const unit = "@dec\nclass A extends B {\n  @m one() { this.x = 1; return () => this.x; }\n  two() { class C extends D { three() {} } }\n}\n";
  const work = (k: number) => {
    const w = { n: 0 };
    scanBlob("a.ts", unit.repeat(k), { work: w });
    return w.n;
  };
  const [w1, w2] = [work(20), work(40)];
  assert.ok(w1 > 0);
  assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2}`);
});
