// Class cohesion (ARCH-18): per class, its methods, the possible pairs of them, and the pairs connected by a
// member both touch through `this.`/`self.` or by one calling the other. Read through scanSource, so the
// classes and methods are the scanner's own; every expected count is worked out in the comment beside it.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClassCohesion } from "../src/analyze/code/cohesion.ts";
import { scanSource } from "../src/analyze/code/scan.ts";

const classes = (path: string, src: string): ClassCohesion[] => scanSource(path, src)!.classes;

// @req ARCH-18
test("cohesion: a class whose methods all share a member is fully connected; one whose methods share none is not", () => {
  // get and set both touch this.x, inc touches this.x too: 3 methods, 3 pairs, all 3 connected
  const full = "class Counter {\n  get() { return this.x; }\n  set(v) { this.x = v; }\n  inc() { this.x++; }\n}\n";
  assert.deepEqual(classes("a.ts", full), [{ name: "Counter", line: 1, methods: 3, pairs: 3, connected: 3 }]);
  // a, b and c each touch their own field: 3 pairs, none connected
  const none = "class Bag {\n  a() { return this.p; }\n  b() { return this.q; }\n  c() { return this.r; }\n}\n";
  assert.deepEqual(classes("a.ts", none), [{ name: "Bag", line: 1, methods: 3, pairs: 3, connected: 0 }]);
});

// @req ARCH-18
test("cohesion: a call through this connects the caller and the callee; a shared call connects the callers", () => {
  // run calls this.step(): run-step connected; step and log share nothing; run and log share nothing: 1 of 3
  const call = "class Job {\n  run() { return this.step(); }\n  step() { return 1; }\n  log() { return this.out; }\n}\n";
  assert.deepEqual(classes("a.ts", call), [{ name: "Job", line: 1, methods: 3, pairs: 3, connected: 1 }]);
  // a and b both call this.helper() (not a method here, inherited): they share it, 1 of 1
  const shared = "class K {\n  a() { this.helper(); }\n  b() { this.helper(); }\n}\n";
  assert.deepEqual(classes("a.ts", shared), [{ name: "K", line: 1, methods: 2, pairs: 1, connected: 1 }]);
});

// @req ARCH-18
test("cohesion: a class with one method or none is listed with no pairs", () => {
  assert.deepEqual(classes("a.ts", "class One {\n  only() { return this.x; }\n}\nclass Empty {}\n"), [
    { name: "One", line: 1, methods: 1, pairs: 0, connected: 0 },
    { name: "Empty", line: 4, methods: 0, pairs: 0, connected: 0 },
  ]);
});

// @req ARCH-18
test("cohesion: a static or field-less method touches nothing, so it connects to nothing", () => {
  // get and put share this.v; make (static) and twice (no this) share nothing: 4 methods, 6 pairs, 1 connected
  const src = "class Box {\n  get() { return this.v; }\n  put(n) { this.v = n; }\n  static make() { return new Box(); }\n  twice(n) { return n * 2; }\n}\n";
  assert.deepEqual(classes("a.ts", src), [{ name: "Box", line: 1, methods: 4, pairs: 6, connected: 1 }]);
});

// @req ARCH-18
test("cohesion: constructors are left out (they touch every field); a nested function's members count for its method", () => {
  // constructor sets both fields and is not a method here; a's arrow touches this.p for a; b touches this.p: 1 of 1
  const ts = "class C {\n  constructor() { this.p = 1; this.q = 2; }\n  a() { return [1].map(() => this.p); }\n  b() { return this.p; }\n}\n";
  assert.deepEqual(classes("a.ts", ts), [{ name: "C", line: 1, methods: 2, pairs: 1, connected: 1 }]);
  // Java: the constructor takes the class's name; get and put share this.x
  const java = "class A {\n  int x;\n  A(int x) { this.x = x; }\n  int get() { return this.x; }\n  void put(int v) { this.x = v; }\n}\n";
  assert.deepEqual(classes("A.java", java), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 1 }]);
  // Python: __init__ is left out
  const py = "class P:\n    def __init__(self):\n        self.a = 1\n        self.b = 2\n    def f(self):\n        return self.a\n    def g(self):\n        return self.b\n";
  assert.deepEqual(classes("a.py", py), [{ name: "P", line: 1, methods: 2, pairs: 1, connected: 0 }]);
});

// @req ARCH-18
test("cohesion: a method belongs to the innermost class around it; a nested class's methods are its own", () => {
  // Outer: a and b share this.x (1 of 1); Inner: c and d share nothing (0 of 1), and their tokens are not Outer's
  const ts = "class Outer {\n  a() { return this.x; }\n  b() {\n    class Inner {\n      c() { return this.x; }\n      d() { return this.y; }\n    }\n    return this.x;\n  }\n}\n";
  assert.deepEqual(classes("a.ts", ts), [
    { name: "Outer", line: 1, methods: 2, pairs: 1, connected: 1 },
    { name: "Inner", line: 4, methods: 2, pairs: 1, connected: 0 },
  ]);
  const py = "class Outer:\n    def a(self):\n        return self.x\n    class Inner:\n        def c(self):\n            return self.y\n        def d(self):\n            return self.y\n    def b(self):\n        return self.x\n";
  assert.deepEqual(classes("a.py", py), [
    { name: "Outer", line: 1, methods: 2, pairs: 1, connected: 1 },
    { name: "Inner", line: 4, methods: 2, pairs: 1, connected: 1 },
  ]);
});

// @req ARCH-18
test("cohesion in each language with classes: Python self, Java, C#, Kotlin, C++ this->", () => {
  // Python: area and grow share self.r; name touches self.label: 1 of 3; the class body ends where the indentation does
  const py = "class Circle(Shape):\n    def area(self):\n        return self.r * self.r\n    def grow(self, k):\n        self.r *= k\n    def name(self):\n        return self.label\n\ndef free():\n    return 1\n";
  assert.deepEqual(classes("a.py", py), [{ name: "Circle", line: 1, methods: 3, pairs: 3, connected: 1 }]);
  // Java: a, b share this.n; c calls this.a(): all 3 connected (a-b by n, a-c by the call; b-c share nothing) = 2 of 3
  const java = "public class J {\n  int a() { return this.n; }\n  void b() { this.n = 0; }\n  int c() { return this.a(); }\n}\n";
  assert.deepEqual(classes("J.java", java), [{ name: "J", line: 1, methods: 3, pairs: 3, connected: 2 }]);
  // TypeScript: a heritage clause on the next line, indented; the first method holds an arrow, which is not a method
  const ts = "export class T<V>\n    extends Base<V> {\n  a() { return [1].map(() => this.v); }\n  b() { return this.v; }\n}\n";
  assert.deepEqual(classes("a.ts", ts), [{ name: "T", line: 1, methods: 2, pairs: 1, connected: 1 }]);
  // C#: an Allman brace on its own line; Get (expression-bodied) and Put share this.x: 1 of 1
  const cs = "public class S\n{\n  int x;\n  public int Get() => this.x;\n  public void Put(int v) { this.x = v; }\n}\n";
  assert.deepEqual(classes("a.cs", cs), [{ name: "S", line: 1, methods: 2, pairs: 1, connected: 1 }]);
  // Kotlin: a primary constructor's parentheses before the body; get and put share this.x
  const kt = "class K(var x: Int) {\n  fun get() = this.x\n  fun put(v: Int) { this.x = v }\n  fun other() = 1\n}\n";
  assert.deepEqual(classes("a.kt", kt), [{ name: "K", line: 1, methods: 3, pairs: 3, connected: 1 }]);
  // C++: this->x; the constructor and the destructor (named like the class) are left out
  const cpp = "class A {\n public:\n  A() : x(0) {}\n  ~A() {}\n  int get() { return this->x; }\n  void set(int v) { this->x = v; }\n private:\n  int x;\n};\n";
  assert.deepEqual(classes("a.cpp", cpp), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 1 }]);
  // a C++ struct with methods is a class here too
  assert.deepEqual(classes("a.cpp", "struct P {\n  int a() { return this->v; }\n  int b() { return this->v; }\n};\n"), [{ name: "P", line: 1, methods: 2, pairs: 1, connected: 1 }]);
});

// @req ARCH-18
test("cohesion: a class with no body, and the languages without classes, list none or no methods", () => {
  // Kotlin data class with no body, then another declaration on the next line: no body found, not listed
  assert.deepEqual(classes("a.kt", "data class D(val x: Int)\nfun f() { return }\n"), []);
  // ...or at the end of the file
  assert.deepEqual(classes("a.kt", "class D(val x: Int)"), []);
  // C# positional record ending at `;`
  assert.deepEqual(classes("a.cs", "public record R(int X);\n"), []);
  // a body-less class closed by the block around it on the same line (the object around it is listed)
  assert.deepEqual(classes("a.kt", "object O { class A }\n"), [{ name: "O", line: 1, methods: 0, pairs: 0, connected: 0 }]);
  // interfaces and enums are not classes
  assert.deepEqual(classes("a.ts", "interface I {\n  a(): void;\n}\nenum E { A }\n"), []);
  // Go, Rust and C have no classes with this
  assert.deepEqual(classes("a.go", "type T struct{ x int }\nfunc (t *T) A() int { return t.x }\n"), []);
  assert.deepEqual(classes("a.rs", "struct S { x: i32 }\nimpl S {\n  fn a(&self) -> i32 { self.x }\n}\n"), []);
  assert.deepEqual(classes("a.c", "struct S { int x; };\nint f(void) { return 1; }\n"), []);
  // a function outside every class is no method, before a class or after one
  assert.deepEqual(classes("a.ts", "function f() { return this.x; }\nclass A {}\n"), [{ name: "A", line: 2, methods: 0, pairs: 0, connected: 0 }]);
  assert.deepEqual(classes("a.ts", "class A {}\nfunction f() { return this.x; }\n"), [{ name: "A", line: 1, methods: 0, pairs: 0, connected: 0 }]);
  // a name used like a class's on another line, and `this` as the file's last token or without a member after it
  assert.deepEqual(classes("a.ts", "class A {\n  f() { return A; }\n  g() { return this; }\n}\nnew A();\n"), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 0 }]);
  assert.deepEqual(classes("a.ts", "class A {\n  f() { use(this, y); }\n  g() { return this.y; }\n}\n"), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 0 }]);
  // a member of something else than this is not the class's own
  assert.deepEqual(classes("a.ts", "class A {\n  f() { return other.x; }\n  g() { return other.x; }\n}\n"), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 0 }]);
  assert.deepEqual(classes("a.py", "class A:\n    def f(self):\n        return self.x\n    def g(self):\n        return self"), [{ name: "A", line: 1, methods: 2, pairs: 1, connected: 0 }]);
  // a class body never closed holds no methods
  assert.deepEqual(classes("a.ts", "class A {\n  f() { return this.x; }\n  g() { return this.x; }\n"), [{ name: "A", line: 1, methods: 0, pairs: 0, connected: 0 }]);
  // the search for a body stops at `;` or `}`, so a later class's body is its own
  assert.deepEqual(classes("a.cs", "public record R(int X); public class Q { }\n"), [{ name: "Q", line: 1, methods: 0, pairs: 0, connected: 0 }]);
  assert.deepEqual(classes("a.kt", "object O { class A }; class B { }\n"), [
    { name: "O", line: 1, methods: 0, pairs: 0, connected: 0 },
    { name: "B", line: 1, methods: 0, pairs: 0, connected: 0 },
  ]);
  // a Python class with no methods ends where the next definition starts, which is not its method
  assert.deepEqual(classes("a.py", "class E:\n    x = 1\ndef f(self):\n    return self.x\n"), [{ name: "E", line: 1, methods: 0, pairs: 0, connected: 0 }]);
});
