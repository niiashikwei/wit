// The scanner's declared symbols (ARCH-2): type-like declarations with their line and whether they are
// exported, plus exported top-level functions. Row: [name, kind, line, exported].
//
// Known misses (token-based, approximate by design):
// - JS/TS: `export default Name;` and `module.exports = …` do not mark a declaration exported; an exported
//   arrow or function expression (`export const f = () => …`) is not listed as a function; a class expression
//   `const A = class B {}` is listed as B.
// - Python: a class or function made in a conditional block or by assignment is not seen at top level.
// - Go: a type declared inside a function is listed too (unexported unless capitalised).
// - C and C++ have no export keyword: a declaration in a header (.h, .hpp, .hh, .hxx) counts as exported;
//   `typedef struct {…} Name;`, unions and functions are not listed.
// - C# namespaces and Rust/TS modules are listed as kind "module"; a C# namespace counts as exported.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SymbolScan } from "../src/analyze/codebaseTypes.ts";
import { scanSource } from "../src/analyze/code/scan.ts";

type Row = [string, SymbolScan["kind"], number, boolean];
const symbols = (path: string, src: string): Row[] => scanSource(path, src)!.symbols.map((s) => [s.name, s.kind, s.line, s.exported]);
const lines = (...l: string[]) => l.join("\n") + "\n";

// @req ARCH-2
test("TypeScript and JavaScript: classes, interfaces, type aliases, enums, namespaces and exported top-level functions", () => {
  assert.deepEqual(symbols("a.ts", lines(
    "export class A {}",
    "class B extends A {}",
    "export interface I { x: number }",
    "interface J {}",
    "export type T = string;",
    "type U<X> = X[];",
    "export enum E { A }",
    "const enum F { B }",
    "export namespace N { export class Inner {} }",
    "export function f() {}",
    "function g() { function nested() {} }",
    "export default class D {}",
    "export abstract class Abs {}",
    'declare module "m" {}',
    'const o = { type: "x", class: 1, interface: 2 };',
    "x.type = 1; Foo.class; y?.interface;",
    "export async function h() {}",
    "export { B, g };",
    "export default function () {}",
    "export declare class Dec {}",
    "module M { }",
    "let type = 1, enum2 = type;",
    "export default class {}",
  )), [
    ["A", "class", 1, true], ["B", "class", 2, true], ["I", "interface", 3, true], ["J", "interface", 4, false], ["T", "type", 5, true],
    ["U", "type", 6, false], ["E", "enum", 7, true], ["F", "enum", 8, false], ["N", "module", 9, true], ["Inner", "class", 9, true],
    ["f", "function", 10, true], ["g", "function", 11, true], ["D", "class", 12, true], ["Abs", "class", 13, true], ["h", "function", 17, true],
    ["Dec", "class", 20, true], ["M", "module", 21, false],
  ]);
  assert.deepEqual(symbols("a.js", "export class A {}\nfunction f() {}\nexport function g() {}\nclass B {}\n"), [["A", "class", 1, true], ["g", "function", 3, true], ["B", "class", 4, false]]);
  // generators; a re-export names nothing local; an export list not followed by `from`
  assert.deepEqual(symbols("a.ts", lines(
    "export function* gen() {}",
    "export default function* () {}",
    "class C {}",
    'export { C } from "./c";',
    "interface K {}",
    "export { K }",
    "class L {}",
    'class Ctor { constructor() {} toString() { return ""; } }',
  )), [["gen", "function", 1, true], ["C", "class", 3, false], ["K", "interface", 5, true], ["L", "class", 7, false], ["Ctor", "class", 8, false]]);
});

// @req ARCH-2
test("Python: top-level names not starting with _ are exported; nested classes are listed, functions only when top-level and exported", () => {
  assert.deepEqual(symbols("a.py", lines(
    "class A:",
    "    class Inner:",
    "        pass",
    "class _Private:",
    "    def method(self):",
    "        pass",
    "def public():",
    "    def nested(): pass",
    "def _helper():",
    "    pass",
    "",
    "async def run():",
    "    pass",
    "@decorator",
    "class Dec(Base, metaclass=M): pass",
    'x = "class Fake:"',
    "x = 1; class Semi: pass",
    "class",
    "def",
  )), [["A", "class", 1, true], ["Inner", "class", 2, false], ["_Private", "class", 4, false], ["public", "function", 7, true], ["run", "function", 12, true], ["Dec", "class", 15, true]]);
});

// @req ARCH-2
test("Go: structs, interfaces and other types, grouped or not, and top-level functions; exported means a capital first letter", () => {
  assert.deepEqual(symbols("a.go", lines(
    "package p",
    "type Server struct { a int }",
    "type handler interface { }",
    "type ID = string",
    "type count int",
    "type (",
    "\tPair struct{}",
    "\top func(int) int",
    "\tReader interface{ Read() }",
    ")",
    "func Run() {}",
    "func run() {}",
    "func (s *Server) Method() {}",
    "func F[T any]() {}",
    "func g() { switch x.(type) {} }",
    "type Gen[T any] struct{ v T }",
    "type Odd[",
    "type",
    "type (",
  )), [
    ["Server", "struct", 2, true], ["handler", "interface", 3, false], ["ID", "type", 4, true], ["count", "type", 5, false], ["Pair", "struct", 7, true],
    ["op", "type", 8, false], ["Reader", "interface", 9, true], ["Run", "function", 11, true], ["F", "function", 14, true],
    ["Gen", "struct", 16, true], ["Odd", "type", 17, true],
  ]);
});

// @req ARCH-2
test("Java: classes, interfaces, enums, records and annotations; exported means public", () => {
  assert.deepEqual(symbols("A.java", lines(
    "package a;",
    "public class A {",
    "  private static class Inner {}",
    "  public interface Cb {}",
    "  enum Mode { X }",
    "  public record R(int x) {}",
    "  Class<?> c = A.class;",
    "  void f() { int record = 1; }",
    "}",
    "@interface Ann {}",
    '@Deprecated(since = "1") public final class B {}',
    "public enum E { A, B }",
  )), [
    ["A", "class", 2, true], ["Inner", "class", 3, false], ["Cb", "interface", 4, true], ["Mode", "enum", 5, false], ["R", "class", 6, true],
    ["Ann", "interface", 10, false], ["B", "class", 11, true], ["E", "enum", 12, true],
  ]);
});

// @req ARCH-2
test("Kotlin: classes, objects, interfaces, enums, type aliases and top-level functions; exported unless private or internal", () => {
  assert.deepEqual(symbols("a.kt", lines(
    "class A",
    "private class B",
    "internal object O",
    "data class D(val x: Int)",
    "enum class E { X }",
    "sealed interface S",
    "fun interface F { fun run() }",
    "typealias Alias = Int",
    "object Single {",
    "  companion object {}",
    "  fun member() = 1",
    "}",
    "fun top() = 1",
    "private fun hidden() {}",
    "fun String.ext() = 1",
    "val k = A::class",
    "protected class P",
    "fun <T> generic(t: T) = t",
    "internal fun",
    "fun",
  )), [
    ["A", "class", 1, true], ["B", "class", 2, false], ["O", "object", 3, false], ["D", "class", 4, true], ["E", "enum", 5, true], ["S", "interface", 6, true],
    ["F", "interface", 7, true], ["Alias", "type", 8, true], ["Single", "object", 9, true], ["top", "function", 13, true], ["ext", "function", 15, true],
    ["P", "class", 17, true], ["generic", "function", 18, true],
  ]);
});

// @req ARCH-2
test("C#: namespaces, classes, structs, interfaces, enums and records; exported means public", () => {
  assert.deepEqual(symbols("a.cs", lines(
    "namespace App.Core {",
    "  public class A {}",
    "  internal sealed class B {}",
    "  public partial struct S {}",
    "  public interface I {}",
    "  enum E {}",
    "  public record R(int X);",
    "  public record struct RS(int X);",
    "  record class RC(int X);",
    "  public static class Ext { public static void M() {} }",
    "  class G<T> where T : class {}",
    "}",
    "namespace File.Scoped;",
  )), [
    ["App.Core", "module", 1, true], ["A", "class", 2, true], ["B", "class", 3, false], ["S", "struct", 4, true], ["I", "interface", 5, true],
    ["E", "enum", 6, false], ["R", "class", 7, true], ["RS", "struct", 8, true], ["RC", "class", 9, false], ["Ext", "class", 10, true],
    ["G", "class", 11, false], ["File.Scoped", "module", 13, true],
  ]);
});

// @req ARCH-2
test("Rust: structs, enums, traits, type aliases, modules and top-level functions; exported means pub", () => {
  assert.deepEqual(symbols("a.rs", lines(
    "pub struct S;",
    "struct P { x: i32 }",
    "pub(crate) enum E { A }",
    "pub trait T {}",
    "type Alias = i32;",
    "pub mod m { pub fn inner() {} }",
    "mod file;",
    "pub fn run() {}",
    "fn private() {}",
    "impl S { pub fn method() {} }",
    "pub async fn a() {}",
    'pub unsafe extern "C" fn e() {}',
    "fn main() { struct Local; }",
    "let f: fn(i32) -> i32;",
  )), [
    ["S", "struct", 1, true], ["P", "struct", 2, false], ["E", "enum", 3, true], ["T", "trait", 4, true], ["Alias", "type", 5, false], ["m", "module", 6, true],
    ["file", "module", 7, false], ["run", "function", 8, true], ["a", "function", 11, true], ["e", "function", 12, true], ["Local", "struct", 13, false],
  ]);
});

// @req ARCH-2
test("C and C++: structs, classes, enums and namespaces with a body; a header's declarations count as exported", () => {
  const src = lines(
    "struct Point { int x; };",
    "struct Point p;",
    "typedef struct { int y; } Anon;",
    "enum Color { RED };",
    "class Widget : public Base {",
    "  class Nested {};",
    "};",
    "enum class Mode : int { A };",
    "namespace ns { }",
    "template <class T> struct Box {};",
    "class Fwd;",
    "class Final final {};",
    "struct",
  );
  const want: Row[] = [
    ["Point", "struct", 1, true], ["Color", "enum", 4, true], ["Widget", "class", 5, true], ["Nested", "class", 6, true], ["Mode", "enum", 8, true],
    ["ns", "module", 9, true], ["Box", "struct", 10, true], ["Final", "class", 12, true],
  ];
  assert.deepEqual(symbols("a.hpp", src), want);
  assert.deepEqual(symbols("a.cpp", src), want.map(([n, k, l]) => [n, k, l, false]));
  assert.deepEqual(symbols("a.h", "struct S { int a; };\n"), [["S", "struct", 1, true]]);
  assert.deepEqual(symbols("a.c", "struct S { int a; };\n"), [["S", "struct", 1, false]]);
  // names that are Object properties are names like any other
  assert.deepEqual(symbols("a.c", "enum constructor { A };\nenum toString;\nint __proto__;\n"), [["constructor", "enum", 1, false]]);
});

/** Work for scanning src, from the scanner's step counter. */
const workOf = (path: string, src: string) => {
  const work = { n: 0 };
  scanSource(path, src, { work });
  return work.n;
};

// @req ARCH-2
test("linear work on symbols: doubling the input at most doubles the steps", () => {
  const units: [string, (k: number) => string][] = [
    ["a.ts", (k) => "export class A {}\nexport { " + "a, ".repeat(50 * k) + "}\n"],
    ["a.ts", (k) => "export ".repeat(50 * k) + "class"],
    ["a.go", (k) => "type (\n" + "\tA struct{}\n".repeat(30 * k)],
    ["a.kt", (k) => "fun <".repeat(50 * k)],
    ["a.py", (k) => "class A:\n    pass\n".repeat(30 * k)],
    ["a.cs", (k) => "namespace " + "a.".repeat(50 * k)],
  ];
  for (const [path, make] of units) {
    const w1 = workOf(path, make(20));
    const w2 = workOf(path, make(40));
    assert.ok(w2 <= 2.2 * w1, `${path}: ${w1} -> ${w2} for ${make(1).slice(0, 30)}`);
    assert.ok(w2 <= 600 * make(40).length, `${path}: ${w2} steps`);
  }
});

// @req ARCH-2
test("a file that runs itself is marked with a main symbol: import.meta.main or require.main in JS/TS, __name__ == \"__main__\" in Python", () => {
  assert.deepEqual(symbols("src/tuner.ts", "export function f() {}\nif (import.meta.main) f();\n").at(-1), ["main", "main", 2, false]);
  assert.deepEqual(symbols("bin/x.js", "if (require.main === module) run();\n"), [["main", "main", 1, false]]);
  assert.deepEqual(symbols("tool.py", "def run():\n    pass\n\nif __name__ == '__main__':\n    run()\n").at(-1), ["main", "main", 4, false]);
  assert.deepEqual(symbols("tool.py", 'if __name__ == "__main__": run()\n').at(-1), ["main", "main", 1, false]);
  // Only the real check: a string or comment saying it, another property, or another comparison is not.
  assert.deepEqual(symbols("a.ts", "// if (import.meta.main)\nconst s = 'import.meta.main';\nconst u = import.meta.url;\n"), []);
  assert.deepEqual(symbols("a.py", "x = '__name__ == \"__main__\"'\nif __name__ == 'other': pass\nif __name__ == MAIN: pass\n"), [], "a string saying it, another name, or a variable");
  assert.deepEqual(symbols("a.ts", "if (import.meta.main) a();\nif (import.meta.main) b();\n").filter(([, k]) => k === "main").length, 1, "marked once");
  assert.equal(symbols("a.go", "package main\nfunc main() {}\n").some(([, k]) => k === "main"), false, "Go has its own rule (main packages)");
});
