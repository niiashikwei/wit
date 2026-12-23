// Owners (ARCH-9, 2.12's symbol level): each function the scanner finds carries the class, struct, interface,
// impl or object it is a method of (`FnScan.owner`), nested owners joined with "." (Outer.Inner), null for a
// free function. A function nested in a method takes the method's owner; its name stays as the scanner gives
// it. Read through scanSource, so the functions are the scanner's own; every expectation is from the source
// beside it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanSource } from "../src/analyze/code/scan.ts";

/** [name, owner] of each function found, in source order. */
const owned = (path: string, src: string) => scanSource(path, src)!.functions.map((f) => [f.name, f.owner]);

// @req ARCH-9
test("owners in TypeScript: two classes with a same-named method, an overload, a nested class and an arrow inside a method", () => {
  const src = [
    "class Reader {",
    "  read(): string { return \"a\"; }",
    "  parse(s: string): number;", // overload signatures have no body: only the implementation is a function
    "  parse(s: number): number;",
    "  parse(s: any): number { return [s].map((x) => x.length)[0]; }",
    "  make() { class Part { size() { return 1; } } return Part; }",
    "}",
    "class Writer<T> implements Sink<T> {",
    "  read(): string { return \"b\"; }",
    "  handler = () => 1;",
    "}",
    "function free() { return 1; }",
    "export const arrow = () => 2;",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.ts", src), [
    ["read", "Reader"],
    ["parse", "Reader"],
    ["(anonymous)", "Reader"], // the arrow inside parse: the class, and its name stays
    ["make", "Reader"],
    ["size", "Reader.Part"], // a class declared inside a method nests in the method's class
    ["read", "Writer"],
    ["handler", "Writer"],
    ["free", null],
    ["arrow", null],
  ]);
});

// @req ARCH-9
test("owners in JavaScript: classes, a class expression named by its variable, and object literals own nothing", () => {
  const src = [
    "class A { m() { return 1; } }",
    "const B = class { m() { return 2; } };",
    "const obj = { m() { return 3; }, class: 1 };",
    "class C extends mixin(A) { static s() { return 4; } get g() { return obj.class; } }",
    "export default class { anon() { return 5; } }",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.js", src), [["m", "A"], ["m", "B"], ["m", null], ["s", "C"], ["g", "C"], ["anon", null]]);
});

// @req ARCH-9
test("owners in Python: methods, a nested class, a def inside a method, and free functions", () => {
  const src = [
    "class Outer:",
    "    def a(self):",
    "        def helper():",
    "            return 1",
    "        return helper()",
    "",
    "    class Inner(Base):",
    "        def b(self):",
    "            return 2",
    "",
    "    def c(self):",
    "        return 3",
    "",
    "def free():",
    "    return lambda x: x",
    "",
    "class Other:",
    "    async def a(self):",
    "        return 4",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.py", src), [["a", "Outer"], ["helper", "Outer"], ["b", "Outer.Inner"], ["c", "Outer"], ["free", null], ["a", "Other"]]);
});

// @req ARCH-9
test("owners in Go: the receiver's type, pointer or not, generic or unnamed; a func literal in a method takes its owner", () => {
  const src = [
    "package p",
    "",
    "type Stack struct{ items []int }",
    "",
    "func (s *Stack) Push(v int) {",
    "\ts.items = append(s.items, v)",
    "\tgo func() { _ = v }()",
    "}",
    "",
    "func (s Stack) Len() int { return len(s.items) }",
    "",
    "func (m *Map[K, V]) Get(k K) V { var v V; return v }",
    "",
    "func (*Stack) Reset() {}",
    "",
    "func Free() int { return 1 }",
    "",
    "func Generic[T any](v T) T { return v }",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.go", src), [["Push", "Stack"], ["(anonymous)", "Stack"], ["Len", "Stack"], ["Get", "Map"], ["Reset", "Stack"], ["Free", null], ["Generic", null]]);
});

// @req ARCH-9
test("owners in Java: nested classes, an interface's default method, an enum's and a record's methods, an anonymous class", () => {
  const src = [
    "public class Outer {",
    "  static class Inner {",
    "    void m() { }",
    "  }",
    "  interface Shape { default double area() { return 0; } }",
    "  enum Color { RED; String label() { return \"r\"; } }",
    "  record Point(int x, int y) { int sum() { return x + y; } }",
    "  void n() {",
    "    Runnable r = new Runnable() { public void run() { } };",
    "  }",
    "}",
    "class Box<T extends Comparable<T>> extends Base implements Sized { int size() { return 1; } }",
    "",
  ].join("\n");
  assert.deepEqual(owned("A.java", src), [
    ["m", "Outer.Inner"], ["area", "Outer.Shape"], ["label", "Outer.Color"], ["sum", "Outer.Point"], ["n", "Outer"],
    ["run", "Outer"], // an anonymous class's method: the class around it
    ["size", "Box"],
  ]);
});

// @req ARCH-9
test("owners in C#: classes, a nested struct, an interface, a record and expression-bodied members; a namespace owns nothing", () => {
  const src = [
    "namespace App.Core {",
    "  public partial class Shop : IShop {",
    "    public int Total() { return 1; }",
    "    public int Twice(int x) => x * 2;",
    "    public struct Line { public int Sum() { return 0; } }",
    "  }",
    "  public interface IThing { void Do() { } }",
    "  public record Order(int Id) { public int Next() => Id + 1; }",
    "  public class Repo<T> where T : class { public T Get() { return default; } }",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.cs", src), [["Total", "Shop"], ["Twice", "Shop"], ["Sum", "Shop.Line"], ["Do", "IThing"], ["Next", "Order"], ["Get", "Repo"]]);
});

// @req ARCH-9
test("owners in Rust: impl blocks (inherent and trait, generic, with where), a trait's default method, free functions", () => {
  const src = [
    "struct Wrapper<T>(T);",
    "",
    "impl<T> Wrapper<T> {",
    "    fn new(v: T) -> Self { Wrapper(v) }",
    "}",
    "",
    "impl<T: fmt::Display> fmt::Display for Wrapper<T> where T: Clone {",
    "    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { write!(f, \"x\") }",
    "}",
    "",
    "impl<T> From<Vec<Vec<T>>> for Grid {",
    "    fn from(v: Vec<Vec<T>>) -> Self { Grid }",
    "}",
    "",
    "trait Greet: Named {",
    "    fn hi(&self) -> String { String::from(\"hi\") }",
    "}",
    "",
    "impl Greet for (u8, u8) {",
    "    fn hi(&self) -> String { String::new() }",
    "}",
    "",
    "fn free() -> i32 { let c = |x: i32| x + 1; c(1) }",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.rs", src), [["new", "Wrapper"], ["fmt", "Wrapper"], ["from", "Grid"], ["hi", "Greet"], ["hi", null], ["free", null]]);
});

// @req ARCH-9
test("owners in Kotlin: classes, an inner class, an unnamed companion (its class) and a named one, objects, interfaces, enums", () => {
  const src = [
    "class Repo(val db: Db) : Base() {",
    "    fun load(): Int { return 1 }",
    "    companion object {",
    "        fun create(): Repo = Repo(Db())",
    "    }",
    "    inner class Cursor {",
    "        fun next(): Int = 0",
    "    }",
    "}",
    "class Plain(val a: Int)",
    "fun after() { }",
    "object Registry {",
    "    fun get(): Int = 2",
    "    companion object Factory { fun make() = 1 }",
    "}",
    "interface Named {",
    "    fun name(): String = \"n\"",
    "}",
    "enum class Kind { A, B; fun label() = \"k\" }",
    "fun top() = listOf(1).map { it + 1 }",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.kt", src), [
    ["load", "Repo"], ["create", "Repo"], ["next", "Repo.Cursor"], ["after", null], ["get", "Registry"], ["make", "Registry.Factory"],
    ["name", "Named"], ["label", "Kind"], ["top", null],
  ]);
});

// @req ARCH-9
test("owners in C++: methods in classes and structs, out-of-class definitions by their qualifier; template parameters and C own nothing", () => {
  const src = [
    "namespace ns {",
    "class Shape final : public Base {",
    " public:",
    "  virtual double area() const { return 0; }",
    "  struct Pt { int sum() { return 0; } };",
    "};",
    "}",
    "double ns::Shape::perimeter() const { return 1; }",
    "ns::Shape::~Shape() { }",
    "template <class T> T identity(T v) { return v; }",
    "int Counter::next() { return [](int x) { return x; }(1); }",
    "struct Fwd;",
    "friend class Pal;",
    "static int helper(void) { return 2; }",
    "",
  ].join("\n");
  assert.deepEqual(owned("a.cpp", src), [["area", "Shape"], ["sum", "Shape.Pt"], ["perimeter", "ns.Shape"], ["Shape", "ns.Shape"], ["identity", null], ["next", "Counter"], ["helper", null]]);
  assert.deepEqual(owned("a.c", "struct point { int x; };\nint add(int a, int b) { return a + b; }\n"), [["add", null]]);
});

// @req ARCH-9
test("owners past type parameters that hold braces: a generic base with an object type, a parameter defaulting to one", () => {
  assert.deepEqual(owned("a.tsx", "class App extends React.Component<{}, State> { render() { return 1; } }\n"), [["render", "App"]]);
  assert.deepEqual(owned("a.ts", "class Box<T = {}> { get() { return 1; } }\n"), [["get", "Box"]]);
  assert.deepEqual(owned("a.ts", "class Grid<T extends Map<string, Array<{ a: 1 }>>> { at() { return 1; } }\n"), [["at", "Grid"]]);
});

// @req ARCH-9
test("owners in Rust: an impl only where an item starts, so a return or parameter type's impl Trait owns nothing", () => {
  assert.deepEqual(owned("a.rs", "fn make() -> impl Fn() { fn inner() {} }\n"), [["make", null], ["inner", null]]);
  assert.deepEqual(owned("a.rs", "fn take(x: impl Trait) { fn inner() {} }\n"), [["take", null], ["inner", null]]);
});

// @req ARCH-9
test("owners on malformed input: an unclosed class, a keyword at the end of the file, a class with no name or body", () => {
  assert.deepEqual(owned("a.ts", "class Open {\n  m() { return 1; }\n"), [["m", "Open"]]);
  assert.deepEqual(owned("a.ts", "function f() {}\nclass"), [["f", null]]);
  assert.deepEqual(owned("a.ts", "class X\nfunction f() {}\n"), [["f", null]]);
  assert.deepEqual(owned("a.rs", "impl\nfn f() {}\n"), [["f", null]]);
  assert.deepEqual(owned("a.rs", "impl Foo;\nfn f() {}\n"), [["f", null]]);
  assert.deepEqual(owned("a.py", "class\ndef f():\n    pass\n"), [["f", null]]);
  assert.deepEqual(owned("a.go", "func (s *Stack Push() {}\n"), []);
});
