// The solid-l family (ARCH-33, plan §5 Detectors): the L (Liskov) proxy, "likely". A subtype that
// overrides a member its base implements with a body that only refuses (throws NotImplementedError,
// NotImplementedException, NotSupportedException or UnsupportedOperationException, raises Python's
// NotImplementedError, calls Kotlin's TODO()) or is empty, keyed `<Subtype>.<member>`, in TypeScript and
// JavaScript, Python, Java and Kotlin, and C#. Abstract and refusing template bases, empty base hooks,
// overrides that call super or base, interface and Protocol default methods, constructors and test code
// give none. Its accuracy is the sealed `solid-l` corpus's, judged by the one gate (`build/accuracy.ts`)
// at the proxy floors.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { joinL, readTypes, solidL } from "../src/analyze/detectors/solid-l.ts";

const CORPUS = join(import.meta.dirname, "corpus", "solid-l");

/** Every file under a corpus folder, by its path relative to the corpus folder. */
function filesUnder(rel: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(join(CORPUS, dir)).sort()) {
      const path = `${dir}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path);
      else out.push({ path, text: readFileSync(join(CORPUS, path), "utf8") });
    }
  };
  walk(rel);
  return out;
}

/** The keys solidL finds over files given as a path, then lines. */
const keysOf = (...files: [string, ...string[]][]) => solidL(files.map(([path, ...l]) => ({ path, text: l.join("\n") + "\n" }))).map((f) => f.key);
const keys = (path: string, ...l: string[]) => keysOf([path, ...l]);

// ---- what refuses, and what is empty --------------------------------------------------------------

// @req ARCH-33
test("refusals in every stack: the refusal exceptions, an error saying not implemented or not supported, and Kotlin's TODO(), as a block or an expression body", () => {
  assert.deepEqual(
    keys(
      "src/store.ts",
      "export class Store {",
      "  read(k: string): string { return this.m.get(k); }",
      "  write(k: string, v: string): void { this.m.set(k, v); }",
      "  remove(k: string): void { this.m.delete(k); }",
      "  rename(a: string, b: string): void { this.m.set(b, this.m.get(a)); }",
      "  clear(): void { this.m.clear(); }",
      "}",
      "export class Frozen extends Store {",
      "  write(k: string, v: string): void { throw new NotImplementedError('frozen'); }",
      "  override remove(k: string): void {",
      "    log('refused');",
      "    throw new errors.UnsupportedOperationError();",
      "  }",
      "  rename(): void { throw new Error(`rename is not supported on ${this.name}`); }",
      "  clear(): void { throw new Error('Not implemented'); }",
      "}",
    ),
    ["Frozen.write", "Frozen.remove", "Frozen.rename", "Frozen.clear"],
  );
  assert.deepEqual(
    keys(
      "lib/a.js",
      "class A { go() { return 1; } stop() { return 2; } halt() { return 3; } end() { return 4; } }",
      "class B extends A { go() { throw new Error('unsupported'); } stop() { throw new Error('stopped'); } halt() { throw (err); } end() { throw new Error(reason); } }",
    ),
    ["B.go"],
  );
  assert.deepEqual(
    keys(
      "src/main/java/x/Sink.java",
      "public class Sink { public void write(byte[] b) { out.write(b); } public void close() { out.close(); } }",
      "class NoSink extends Sink {",
      '  @Override public void write(byte[] b) { throw new UnsupportedOperationException("no"); }',
      '  @Override public void close() { throw new IllegalStateException("closed twice"); }',
      "}",
    ),
    ["NoSink.write"],
  );
  assert.deepEqual(
    keys(
      "src/main/kotlin/x/Birds.kt",
      "open class Bird {",
      "    open fun fly() { altitude += 1 }",
      "    open fun land() { altitude = 0 }",
      '    open fun sing(): String = "tweet"',
      "    open fun molt() { feathers = 0 }",
      "}",
      "class Penguin : Bird() {",
      "    override fun fly() = throw UnsupportedOperationException()",
      '    override fun land() { TODO("never") }',
      "    override fun sing(): String = TODO()",
      "    override fun molt() {",
      "        throw NotImplementedError()",
      "    }",
      "}",
    ),
    ["Penguin.fly", "Penguin.land", "Penguin.sing", "Penguin.molt"],
  );
  assert.deepEqual(
    keys(
      "Shop/Ledger.cs",
      "public class Ledger { public virtual void Add(int x) { _xs.Add(x); } public virtual void Drop() { _xs.Clear(); } public virtual int Sum() => _xs.Sum(); }",
      "public class Closed : Ledger",
      "{",
      "    public override void Add(int x) =>",
      '        throw new System.NotSupportedException("closed");',
      "    public override void Drop()",
      "    {",
      "        throw new NotImplementedException();",
      "    }",
      '    public override int Sum() => throw new InvalidOperationException("not supported for closed ledgers");',
      "}",
    ),
    ["Closed.Add", "Closed.Drop", "Closed.Sum"],
  );
  assert.deepEqual(
    keys(
      "app/views.py",
      "class View:",
      "    def get(self, r):",
      "        return 1",
      "    def post(self, r):",
      "        return 2",
      "    def put(self, r):",
      "        return 3",
      "class ReadOnly(View):",
      "    def get(self, r): raise NotImplementedError",
      "    def post(self, r):",
      '        """Read-only."""',
      "        log.info('refused')",
      "        raise NotImplementedError(f'{r} is read-only')",
      "    def put(self, r):",
      "        raise NotImplemented",
    ),
    ["ReadOnly.get", "ReadOnly.post", "ReadOnly.put"],
  );
});

// @req ARCH-33
test("every named refusal refuses on its own: NotSupportedError, UnsupportedError and UnsupportedException too", () => {
  assert.deepEqual(
    keys(
      "src/u.ts",
      "class A { a() { go(); } b() { go(); } c() { go(); } d() { go(); } }",
      "class B extends A {",
      "  a() { throw new UnsupportedError(); }",
      "  b() { throw new x.UnsupportedException('no'); }",
      "  c() { throw new NotSupportedError(); }",
      "  d() { throw new UnsupportedErrors(); }",
      "}",
    ),
    ["B.a", "B.b", "B.c"],
  );
  assert.deepEqual(keys("X/U.cs", "class A { public virtual void A1() { Go(); } }", "class B : A { public override void A1() => throw new UnsupportedException(); }"), ["B.A1"]);
  assert.deepEqual(keys("pkg/u.py", "class A:", "    def a(self):", "        go()", "class B(A):", "    def a(self):", "        raise UnsupportedError('no')"), ["B.a"]);
});

// @req ARCH-33
test("empty bodies: no statement, a comment alone, and Python's pass, ... or a docstring alone", () => {
  assert.deepEqual(keys("src/w.ts", "class W { a() { go(); } b() { go(); } }", "class V extends W { a() {} b() {", "  // nothing to do", "} }"), ["V.a", "V.b"]);
  assert.deepEqual(keys("X/W.cs", "class W { public virtual void A() { Go(); } }", "class V : W { public override void A() { } }"), ["V.A"]);
  assert.deepEqual(keys("src/main/kotlin/W.kt", "open class W { open fun a() { go() } }", "class V : W() { override fun a() {} }"), ["V.a"]);
  assert.deepEqual(
    keys(
      "pkg/w.py",
      "class W:",
      "    def a(self):",
      "        go()",
      "    def b(self):",
      "        go()",
      "    def c(self):",
      "        go()",
      "    def d(self):",
      "        go()",
      "class V(W):",
      "    def a(self):",
      "        pass",
      "    def b(self): ...",
      "    def c(self):",
      "        '''Nothing to do.'''",
      "    def d(self):",
      "        '''Nothing to do.'''",
      "        pass",
    ),
    ["V.a", "V.b", "V.c", "V.d"],
  );
});

// @req ARCH-33
test("a body that does anything else, refuses only under a condition or after a return, or calls super or base gives nothing", () => {
  assert.deepEqual(
    keys(
      "src/s.ts",
      "class S { a(x) { return x; } b(x) { return x; } c(x) { return x; } d(x) { return x; } e(x) { return x; } }",
      "class T extends S {",
      "  a(x) { if (!x) throw new NotImplementedError(); return 1; }",
      "  b(x) { if (x) { return 2; } return 3; }",
      "  c(x) { super.c(x); throw new NotImplementedError(); }",
      "  d(x) { return x; throw new NotImplementedError(); }",
      "  e(x) { try { go(); } finally { done(); } throw new NotImplementedError(); }",
      "}",
    ),
    ["T.e"],
  );
  assert.deepEqual(
    keys(
      "X/S.cs",
      "class S { public virtual void A() { Go(); } public virtual void B() { Go(); } }",
      "class T : S { public override void A() { base.A(); } public override void B() { if (x) throw new NotSupportedException(); Go(); } }",
    ),
    [],
  );
  assert.deepEqual(
    keys(
      "pkg/s.py",
      "class S:",
      "    def a(self):",
      "        go()",
      "    def b(self):",
      "        go()",
      "    def c(self):",
      "        go()",
      "class T(S):",
      "    def a(self):",
      "        if self.x:",
      "            raise NotImplementedError",
      "        go()",
      "    def b(self):",
      "        super().b()",
      "    def c(self):",
      "        return NotImplemented",
    ),
    [],
  );
});

// ---- what the base does ---------------------------------------------------------------------------

// @req ARCH-33
test("only a member the nearest base implements counts: abstract, refusing and empty base members, and members no base declares, give nothing", () => {
  assert.deepEqual(
    keys(
      "src/r.ts",
      "abstract class Repo {",
      "  abstract save(x: T): Promise<void>;",
      "  load(): void { throw new NotImplementedError(); }",
      "  hook(): void {}",
      "  find(id: string) { return this.rows.get(id); }",
      "}",
      "class Mid extends Repo {",
      "  find(id: string) { throw new NotImplementedError(); }",
      "}",
      "class Leaf extends Mid {",
      "  save(x: T): Promise<void> { throw new NotImplementedError(); }",
      "  load(): void {}",
      "  hook(): void { throw new NotImplementedError(); }",
      "  find(id: string) {}",
      "  extra(): void { throw new NotImplementedError(); }",
      "}",
      "class Deep extends Leaf {}",
      "class Deeper extends Deep { save(x: T): Promise<void> {} }",
    ),
    ["Mid.find"],
  );
  // A member declared without a body in a semicolon-free file is abstract, and the next member is read on its own.
  assert.deepEqual(keys("src/q.ts", "abstract class Q {", "  abstract a(): void", "  b(): number {", "    return 1", "  }", "}", "class R extends Q {", "  a() {}", "  b() {}", "}"), ["R.b"]);
  // The member is found up the chain, past a class that doesn't declare it.
  assert.deepEqual(keys("src/c.ts", "class A { run() { go(); } }", "class B extends A {}", "class C extends B { run() {} }"), ["C.run"]);
  assert.deepEqual(
    keys(
      "src/main/java/x/A.java",
      "public abstract class A {",
      "  protected abstract String format();",
      "  protected void before() { throw new UnsupportedOperationException(); }",
      '  public String name() { return "a"; }',
      "}",
      "class B extends A {",
      "  @Override protected String format() { throw new UnsupportedOperationException(); }",
      "  @Override protected void before() { }",
      "  @Override public String name() { }",
      "}",
    ),
    ["B.name"],
  );
  assert.deepEqual(
    keys(
      "src/main/kotlin/A.kt",
      "abstract class A {",
      "    abstract fun speak(): String",
      "    open fun sleep() {",
      "        TODO()",
      "    }",
      "}",
      "class B : A() {",
      "    override fun speak(): String = TODO()",
      "    override fun sleep() {}",
      "}",
    ),
    [],
  );
  assert.deepEqual(
    keys(
      "pkg/a.py",
      "import abc",
      "class A(abc.ABC):",
      "    @abc.abstractmethod",
      "    def connect(self):",
      "        return self.open()",
      "    @abstractmethod",
      "    def close(self): ...",
      "    def setup(self):",
      "        raise NotImplementedError",
      "    def teardown(self):",
      "        pass",
      "class B(A):",
      "    def connect(self):",
      "        raise NotImplementedError",
      "    def close(self):",
      "        raise NotImplementedError",
      "    def setup(self):",
      "        pass",
      "    def teardown(self):",
      "        raise NotImplementedError",
    ),
    [],
  );
  // Python's older @abc.abstractproperty marks an abstract member too, whatever its body.
  assert.deepEqual(
    keys(
      "pkg/p.py",
      "import abc",
      "class A(abc.ABC):",
      "    @abc.abstractproperty",
      "    def size(self):",
      "        return 0",
      "    @property",
      "    def name(self):",
      "        return 'a'",
      "class B(A):",
      "    def size(self):",
      "        raise NotImplementedError",
      "    def name(self):",
      "        raise NotImplementedError",
    ),
    ["B.name"],
  );
});

// @req ARCH-33
test("a member's base is looked for at most 32 classes up: one declared 32 up is found, one 33 up is not", () => {
  const chain = (up: number) =>
    keys(
      "src/chain.ts",
      "class C0 extends C1 { run() {} }",
      ...Array.from({ length: up - 1 }, (_, i) => `class C${i + 1} extends C${i + 2} {}`),
      `class C${up} { run() { go(); } }`,
    );
  assert.deepEqual(chain(1), ["C0.run"]);
  assert.deepEqual(chain(32), ["C0.run"]);
  assert.deepEqual(chain(33), []);
});

// @req ARCH-33
test("interfaces, Python Protocols and interface default methods are no base, and TypeScript's implements names none", () => {
  assert.deepEqual(
    keys(
      "src/main/java/x/I.java",
      "interface Auditable { default void audit() { log(); } }",
      "public class R implements Auditable { public void audit() { throw new UnsupportedOperationException(); } }",
      "public interface Wide extends Auditable { default void audit() { } }",
    ),
    [],
  );
  assert.deepEqual(keys("X/I.cs", "public interface IRefund { void Refund() { Log(); } }", "public class P : IRefund { public void Refund() => throw new NotSupportedException(); }"), []);
  assert.deepEqual(keys("src/main/kotlin/I.kt", "interface Swimmer { fun swim() { paddle() } }", "class Duck : Swimmer { override fun swim() = TODO() }"), []);
  assert.deepEqual(keys("src/i.ts", "class Cache { get() { return 1; } }", "class NoCache implements Cache { get() { throw new NotImplementedError(); } }"), []);
  assert.deepEqual(
    keys("pkg/p.py", "from typing import Protocol", "class Renderable(Protocol):", "    def render(self) -> str:", "        return ''", "class W(Renderable):", "    def render(self) -> str:", "        raise NotImplementedError"),
    [],
  );
});

// @req ARCH-33 ARCH-30
test("the join over stored reads, each read at a fixed path as the scan pass stores it, gives what solidL gives over the files: the join applies each real path's test rule and its language's standard collections", () => {
  const files = [
    { path: "src/base.ts", text: "export class Base { run() { go(); } stop() { go(); } }" },
    { path: "src/sub.ts", text: "export class Sub extends Base { run() {} }" },
    { path: "pkg/f.py", text: "class Frozen(dict):\n    def __setitem__(self, k, v):\n        raise NotImplementedError\n" },
    { path: "src/m.ts", text: "class Frozen2 extends dict { set(k, v) { throw new Error('not supported'); } }" },
    { path: "test/sub.test.ts", text: "export class TSub extends Base { run() {} }" },
    { path: "src/x.rs", text: "struct A;" },
  ];
  const at: Record<string, string> = { ".ts": "x.ts", ".py": "x.py", ".rs": "x.rs" };
  const reads = files.map((f) => ({ path: f.path, types: readTypes(at[f.path.slice(f.path.lastIndexOf("."))]!, f.text) }));
  assert.deepEqual(joinL(reads).map((x) => [x.key, x.path, x.base]), [["Sub.run", "src/sub.ts", "Base"], ["Frozen.__setitem__", "pkg/f.py", "dict"]], "a test file's read and another language's standard base give none");
  assert.deepEqual(joinL(reads), solidL(files));
  assert.deepEqual(joinL(null as never), []);
  assert.deepEqual(joinL([null, { path: 1, types: [] }, { path: "src/a.ts", types: null }] as never), []);
});

// @req ARCH-33
test("bases are joined across files, the same file first, and a few concrete standard collections are bases too", () => {
  assert.deepEqual(
    keysOf(
      ["src/base.ts", "export class Base { run() { go(); } stop() { go(); } }"],
      ["src/sub.ts", "import { Base } from './base';", "export class Sub extends Base { run() {} }"],
      ["src/other.ts", "class Base { stop() {} }", "class Near extends Base { stop() {} }"],
    ),
    ["Sub.run"],
  );
  assert.deepEqual(
    keys("pkg/f.py", "class Frozen(dict):", "    def __setitem__(self, k, v):", "        raise NotImplementedError", "class Odd(collections.abc.Mapping):", "    def __len__(self):", "        raise NotImplementedError"),
    ["Frozen.__setitem__"],
  );
  assert.deepEqual(
    keys(
      "src/main/java/x/L.java",
      "class Snap<E> extends java.util.ArrayList<E> { public boolean add(E e) { throw new UnsupportedOperationException(); } }",
      "class Fixed<E> extends AbstractList<E> { public boolean add(E e) { throw new UnsupportedOperationException(); } }",
    ),
    ["Snap.add"],
  );
  assert.deepEqual(
    keys(
      "X/T.cs",
      "public class Tags : Collection<string> { protected override void InsertItem(int i, string s) => throw new NotSupportedException(); }",
      "public sealed class Ro : Stream { public override void Write(byte[] b, int o, int c) => throw new NotSupportedException(); }",
    ),
    ["Tags.InsertItem"],
  );
  assert.deepEqual(keys("src/m.js", "class FrozenMap extends Map { set(k, v) { throw new Error('not supported: frozen'); } }"), ["FrozenMap.set"]);
  // A cycle of bases ends.
  assert.deepEqual(keys("src/c.ts", "class A extends B { run() {} }", "class B extends A { run() {} }", "class C extends C { run() {} }"), []);
});

// @req ARCH-33
test("each language's concrete standard collections are bases that implement every member, and no other language's are", () => {
  const STANDARD: Record<string, { path: string; names: string[]; sub: (base: string) => string }> = {
    javascript: { path: "src/s.js", names: ["Array", "Map", "Set"], sub: (b) => `class Sub${b} extends ${b} { push(x) { throw new NotImplementedError(); } }` },
    typescript: { path: "src/s.ts", names: ["Array", "Map", "Set"], sub: (b) => `class Sub${b}<T> extends ${b}<T> { push(x: T): number { throw new NotImplementedError(); } }` },
    python: { path: "pkg/s.py", names: ["dict", "list", "set"], sub: (b) => `class Sub${b}(${b}):\n    def push(self, x):\n        raise NotImplementedError` },
    java: {
      path: "src/main/java/x/S.java",
      names: ["ArrayList", "LinkedList", "HashMap", "LinkedHashMap", "TreeMap", "HashSet"],
      sub: (b) => `class Sub${b}<E> extends java.util.${b}<E> { public boolean push(E e) { throw new UnsupportedOperationException(); } }`,
    },
    kotlin: {
      path: "src/main/kotlin/S.kt",
      names: ["ArrayList", "LinkedList", "HashMap", "LinkedHashMap", "TreeMap", "HashSet"],
      sub: (b) => `class Sub${b} : ${b}<String>() {\n    override fun push(x: String) = TODO()\n}`,
    },
    csharp: { path: "X/S.cs", names: ["Collection", "List", "Dictionary", "HashSet"], sub: (b) => `public class Sub${b} : ${b}<string> { public void Push(string s) => throw new NotSupportedException(); }` },
  };
  const every = [...new Set(Object.values(STANDARD).flatMap((s) => s.names))];
  for (const [language, { path, names, sub }] of Object.entries(STANDARD)) {
    const member = language === "csharp" ? "Push" : "push";
    for (const base of every) assert.deepEqual(keys(path, sub(base)), names.includes(base) ? [`Sub${base}.${member}`] : [], `${language} ${base}`);
  }
});

// @req ARCH-33
test("at most 64 bases are looked at for a member", () => {
  const many = Array.from({ length: 64 }, (_, i) => `I${i}`).join(", ");
  assert.deepEqual(keys("X/M.cs", "class Base { public virtual void Run() { Go(); } }", `class M : ${many}, Base { public override void Run() { } }`, "class N : I0, Base { public override void Run() { } }"), ["N.Run"]);
});

// @req ARCH-33
test("constructors, test code and test doubles give nothing", () => {
  assert.deepEqual(
    keys(
      "src/c.ts",
      "class A { constructor(x) { this.x = x; } run() { go(); } }",
      "class B extends A { constructor() {} }",
      "class FakeA extends A { run() {} }",
      "class AStub extends A { run() {} }",
      "class MockingBird extends A { run() {} }",
      "class MockA extends A { run() {} }",
      "class AMock extends A { run() {} }",
      "class SpyA extends A { run() {} }",
      "class ASpy extends A { run() {} }",
      "class DummyA extends A { run() {} }",
      "class ADummy extends A { run() {} }",
      "class StubA extends A { run() {} }",
      "class AFake extends A { run() {} }",
      "class LedgerDouble extends A { run() {} }",
      "class DoubleEntry extends A { run() {} }",
      "class Spyglass extends A { run() {} }",
    ),
    ["MockingBird.run", "DoubleEntry.run", "Spyglass.run"],
  );
  assert.deepEqual(keys("X/A.cs", "class A { public A() { Go(); } public virtual void Run() { Go(); } }", "class B : A { public B() { } public override void Run() { } }"), ["B.Run"]);
  assert.deepEqual(keys("pkg/a.py", "class A:", "    def __init__(self):", "        self.x = 1", "class B(A):", "    def __init__(self):", "        pass"), []);
  for (const path of ["src/__tests__/a.ts", "src/a.spec.ts", "tests/test_a.py", "pkg/conftest.py", "src/test/java/x/A.java", "X.Tests/A.cs", "src/mocks/a.ts"])
    assert.deepEqual(keys(path, "class A { run() { go(); } }", "class B extends A { run() {} }"), [], path);
});

// ---- what a finding says --------------------------------------------------------------------------

// @req ARCH-33
test("a finding names the subtype, member, base, what the body does, its file and line, and that it is likely; each key once", () => {
  const found = solidL([
    { path: "src/a.ts", text: "class A {\n  run() { go(); }\n  stop() { go(); }\n}\n" },
    { path: "src\\b.ts", text: "class B extends A {\n  run() {}\n  run(x?: number) { throw new NotImplementedError(); }\n  stop() {\n    throw new NotImplementedError();\n  }\n}\n" },
  ]);
  assert.deepEqual(found, [
    { subtype: "B", member: "run", base: "A", body: "empty", path: "src\\b.ts", line: 2, confidence: "likely", key: "B.run" },
    { subtype: "B", member: "stop", base: "A", body: "refuses", path: "src\\b.ts", line: 4, confidence: "likely", key: "B.stop" },
  ]);
  assert.deepEqual(
    readTypes("src/a.ts", "class A extends Base implements I {\n  abstract a(): void;\n  b() { go(); }\n  c() {}\n  d() { super.d(); }\n  e() { throw new NotImplementedError(); }\n}\ninterface I {}\n"),
    [
      {
        name: "A", kind: "class", bases: ["Base"], line: 1,
        members: [
          { name: "a", line: 2, body: "abstract", callsSuper: false },
          { name: "b", line: 3, body: "implements", callsSuper: false },
          { name: "c", line: 4, body: "empty", callsSuper: false },
          { name: "d", line: 5, body: "implements", callsSuper: true },
          { name: "e", line: 6, body: "refuses", callsSuper: false },
        ],
      },
      { name: "I", kind: "interface", bases: [], line: 8, members: [] },
    ],
  );
});

// @req ARCH-33
test("headers: generic, qualified and constructed bases, Kotlin and C# base lists, Python's bases and keywords, and declarations that declare nothing", () => {
  const bases = (path: string, text: string) => readTypes(path, text).map((t) => `${t.kind} ${t.name}: ${t.bases.join(",")}`);
  assert.deepEqual(
    bases("src/a.ts", "export abstract class A<T extends X<Y>> extends ns.Base<T, U> implements I<T> {}\nconst B = class extends A {};\nclass C extends mixin(A, B) {}\nlet c = D.class; class\nE\nextends\nF {}"),
    ["class A: Base", "class C: mixin", "class E: F"],
  );
  assert.deepEqual(
    bases("src/main/java/x/A.java", "@Entity public final class A<T> extends com.x.Base<T>\n    implements Serializable, Comparable<A<T>> {}\npublic @interface Marker {}\nenum Color { RED }\nrecord R(int x) implements I {}"),
    ["class A: Base", "class R: "],
  );
  assert.deepEqual(
    bases("src/main/kotlin/A.kt", "open class A(val x: Int) : Base(x), I by impl, J {}\ndata class B(val y: Int) :\n    A(y)\nenum class C { X }\nclass D\nfun main() { val o = object : Base() {} }\ncompanion object : Base()\nobject E : Base()"),
    ["class A: Base,I,J", "class B: A", "class D: ", "class E: Base"],
  );
  assert.deepEqual(
    bases("X/A.cs", "public sealed class A<T> : Base<T>, IThing where T : class, new()\n{\n}\npublic record struct P(int X);\npublic record class Q(int X) : Base(X);\nstruct S : IEquatable<S> { }"),
    ["class A: Base,IThing", "class P: ", "class Q: Base", "class S: IEquatable"],
  );
  assert.deepEqual(
    bases("pkg/a.py", "class A(b.Base, Generic[T], metaclass=Meta):\n    pass\nclass B:\n    class Inner(A): pass\nclass P(Protocol): ...\nclass Z(zope.interface.Interface): pass"),
    ["class A: Base,Generic", "class B: ", "class Inner: A", "interface P: Protocol", "interface Z: Interface"],
  );
});

// @req ARCH-33
test("members: methods with decorators, attributes, generics, accessors and return types, but no field, property, call or initializer", () => {
  const members = (path: string, ...l: string[]) => readTypes(path, l.join("\n")).flatMap((t) => t.members.map((m) => `${t.name}.${m.name} ${m.body}`));
  assert.deepEqual(
    members(
      "src/a.ts",
      "class A {",
      "  private items: Array<(e: Event) => void> = [];",
      "  handler = () => { throw new NotImplementedError(); };",
      "  x = make(1);",
      "  @Get(':id') async find<T>(id: string): Promise<{ a: T }> { return go(); }",
      "  get size(): number { return 1; }",
      "  set size(v: number) {}",
      "  static { init(); }",
      "  *gen(): Iterable<number> { yield 1; }",
      "  fn(): () => void { return () => {}; }",
      "  shape(): { a: number } { return { a: 1 }; }",
      "}",
    ),
    ["A.find implements", "A.size implements", "A.size empty", "A.gen implements", "A.fn implements", "A.shape implements"],
  );
  assert.deepEqual(
    members(
      "src/main/java/x/A.java",
      "public class A {",
      '  @SuppressWarnings("unchecked") public <T> List<T> all() throws IOException, SQLException { return list; }',
      "  private final Runnable r = new Runnable() { public void run() { go(); } };",
      "  { init(); }",
      "  static { boot(); }",
      "  int[] grid() { return g; }",
      "  public A() { }",
      "}",
    ),
    ["A.all implements", "A.grid implements"],
  );
  assert.deepEqual(
    members(
      "X/A.cs",
      "public class A",
      "{",
      '    [Obsolete("x")] public virtual async Task<int> Get<T>(int id) where T : new()',
      "    {",
      "        return await Go();",
      "    }",
      "    public override bool CanRead => true;",
      "    public override long Position { get => _p; set => throw new NotSupportedException(); }",
      "    public virtual int? Find() => Compute(1);",
      "    public decimal Total() => Items.Sum(i => i.Q);",
      "}",
    ),
    ["A.Get implements", "A.Find implements", "A.Total implements"],
  );
  assert.deepEqual(
    members(
      "src/main/kotlin/A.kt",
      "open class A(val x: Int) {",
      "    init { check(x > 0) }",
      "    constructor() : this(1)",
      "    val y = listOf(1)",
      "    open fun <T> Map<String, T>.pick(k: String): T? = get(k)",
      "    abstract fun speak(): String",
      "    open fun area(): Int = x * x",
      "    companion object { fun of() = A(1) }",
      "    fun half",
      "}",
    ),
    ["A.pick implements", "A.speak abstract", "A.area implements"],
  );
  assert.deepEqual(
    members(
      "pkg/a.py",
      "class A:",
      "    x = 1",
      "    @property",
      "    def name(self) -> dict[str, int]:",
      "        return {}",
      "    async def fetch(self, u=(1,",
      "            2)):",
      "        def inner():",
      "            pass",
      "        return inner",
      "    @staticmethod",
      "    def make(): pass",
      "    def __init__(self):",
      "        pass",
      "    def later(self):",
      "        x = 1",
      "def top():",
      "    pass",
    ),
    ["A.name implements", "A.fetch implements", "A.make empty", "A.later implements"],
  );
  // A member may be named as a word that declares or exports elsewhere.
  assert.deepEqual(members("pkg/b.py", "class B:", "    def export(self): ...", "    def type(self): ...", "    def import_(self): ..."), ["B.export empty", "B.type empty", "B.import_ empty"]);
  assert.deepEqual(members("src/b.ts", "class B { export() {} type() {} default() {} delete() {} if() {} }"), ["B.export empty", "B.type empty", "B.default empty", "B.delete empty"]);
});

// @req ARCH-33
test("other languages, files and inputs that are no list give nothing", () => {
  for (const path of ["internal/a.go", "src/a.rs", "docs/a.md", "src/a.c", "src/Makefile", "src/a.ts.bak"])
    assert.deepEqual(keys(path, "class A { run() { go(); } }", "class B extends A { run() {} }"), [], path);
  assert.deepEqual(solidL(undefined as unknown as []), []);
  assert.deepEqual(solidL([null, { path: 1, text: 2 }, { path: "src/a.ts" }] as unknown as []), []);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req ARCH-33
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    keys(
      "src/__proto__.ts",
      "class __proto__ { constructor_() { go(); } hasOwnProperty() { go(); } toString() { go(); } 注文() { go(); } }",
      "class prototype extends __proto__ { constructor_() {} hasOwnProperty() {} toString() { throw new NotImplementedError(); } 注文() {} }",
      "class Größe extends hasOwnProperty { run() {} }",
    ),
    ["prototype.constructor_", "prototype.hasOwnProperty", "prototype.toString", "prototype.注文"],
  );
  assert.equal(({} as Record<string, unknown>).run, undefined);
  // A name holding a bidi or other format character is no name, nor is one over 128 characters.
  assert.deepEqual(keys("src/x.ts", "class A { run() { go(); } }", "class B\u202e extends A { run() {} }", "class C extends A { r\u200bun() {} }"), []);
  assert.deepEqual(keys("src/x.ts", `class ${"A".repeat(129)} { run() { go(); } }`, `class B extends ${"A".repeat(129)} { run() {} }`), []);
  // Not a string, an empty file and an empty path give nothing.
  assert.deepEqual(readTypes("src/x.ts", undefined as unknown as string), []);
  assert.deepEqual(readTypes("src/x.ts", ""), []);
  assert.deepEqual(readTypes("", "class A {}"), []);
  assert.deepEqual(readTypes(undefined as unknown as string, "class A {}"), []);
  // Unbalanced and cut-off code.
  assert.deepEqual(keys("src/x.ts", "class A { run() { go(); } }", "class B extends A { run() {"), []);
  assert.deepEqual(keys("src/x.ts", "class A { run( { go(); } }", "class B extends A { run() {} ]"), []);
  assert.deepEqual(keys("pkg/x.py", "class A(B", "    def run(self:"), []);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = filesUnder("fixtures");
  let seed = 33;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[],;:=<>\"'`.#/*\u00e9\ud83d\u202eclass interface def fun throw raise super base => TODO pass ...";
  for (let n = 0; n < 300; n++) {
    const { path, text } = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    const variants = [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)];
    for (const f of solidL(variants.map((t) => ({ path, text: t })))) assert.ok(/^[\p{L}_$][\p{L}\p{N}_$]*\.[\p{L}_$][\p{L}\p{N}_$]*$/u.test(f.key), f.key);
  }
});

// @req ARCH-33
test("a { left unmatched inside a matched class body, reached past a long signature, ends the member and nothing throws", () => {
  // brackets pairs `( ... )` around the `{`, so the `{` has no match while the class's own braces do.
  const text = "class A { f() (" + " a".repeat(300) + " g() { )" + " a".repeat(260) + " }";
  for (const path of ["src/main/java/x/A.java", "src/a.ts", "src/a.js", "X/A.cs", "src/main/kotlin/A.kt"]) {
    assert.deepEqual(solidL([{ path, text }]), [], path);
    assert.deepEqual(readTypes(path, text).map((t) => t.name), ["A"], path);
  }
  // The same with a TypeScript return type before the `{`.
  const typed = "class A { f() (" + " a".repeat(300) + " g(): { )" + " a".repeat(260) + " }";
  assert.deepEqual(readTypes("src/a.ts", typed).map((t) => t.name), ["A"]);
});

// @req ARCH-33
test("only names are kept: a planted secret in a refusal's message, a default, a comment or a URL is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const found = solidL([
    {
      path: "src/pay.ts",
      text: [
        "// token: ghp_planted",
        'const KEY = "sk_live_51Hx";',
        "class Gateway { refund(url = 'postgres://admin:hunter2@db/x') { go(url); } }",
        "class Gift extends Gateway { refund() { throw new Error('not supported with key sk_live_51Hx'); } }",
      ].join("\n"),
    },
    { path: "pkg/a.py", text: 'class A:\n    def b(self):\n        go("hunter2")\nclass C(A):\n    def b(self):\n        raise NotImplementedError("xoxb-planted")  # ghp_planted\n' },
    { path: "X/A.cs", text: 'class A { public virtual void B() { Go("AKIAIOSFODNN7EXAMPLE"); } }\nclass C : A { public override void B() => throw new NotSupportedException("AKIAIOSFODNN7EXAMPLE"); }' },
  ]);
  assert.deepEqual(found.map((f) => f.key), ["Gift.refund", "C.b", "C.B"]);
  const all = JSON.stringify(found);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req ARCH-33
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["src/a.ts", (k) => "class A { run() { go(); } }\n" + Array.from({ length: 40 * k }, (_, i) => `class B${i} extends A { run() { throw new NotImplementedError(); } stop() {} }\n`).join("")],
    ["src/a.ts", (k) => Array.from({ length: 40 * k }, (_, i) => `class C${i} extends C${i + 1} { run() {} }\n`).join("") + `class C${40 * k} { run() { go(); } }\n`],
    ["src/a.ts", (k) => "class A extends " + "B, ".repeat(400 * k) + "C {}\n"],
    ["src/a.ts", (k) => "class ".repeat(300 * k)],
    ["src/a.ts", (k) => "class A { " + "run(".repeat(300 * k)],
    ["src/a.ts", (k) => "class A { run() { " + "{ ".repeat(300 * k) + "throw ".repeat(300 * k)],
    ["src/a.ts", (k) => "class A { run(): " + "{ a: X } ".repeat(300 * k) + "}"],
    ["src/a.ts", (k) => "class A { run<" + "T, ".repeat(300 * k) + "() {} }"],
    ["src/main/java/x/A.java", (k) => "public class A extends B { " + Array.from({ length: 40 * k }, (_, i) => `@Override public void m${i}() { throw new UnsupportedOperationException(); }\n`).join("") + "}"],
    ["src/main/kotlin/A.kt", (k) => "open class B { open fun m() { go() } }\nclass A : B() {\n" + Array.from({ length: 40 * k }, () => "    override fun m() = TODO()\n").join("") + "}"],
    ["src/main/kotlin/A.kt", (k) => "class A {\n" + "    fun <".repeat(200 * k)],
    ["X/A.cs", (k) => "public class A : B\n{\n" + Array.from({ length: 40 * k }, (_, i) => `    public override void M${i}() => throw new NotSupportedException();\n`).join("") + "}"],
    ["pkg/a.py", (k) => "class A:\n    def run(self):\n        go()\n" + Array.from({ length: 40 * k }, (_, i) => `class B${i}(A):\n    def run(self):\n        raise NotImplementedError\n`).join("")],
    ["pkg/a.py", (k) => Array.from({ length: 100 * k }, (_, i) => `${"    ".repeat(i % 20)}class C${i}(A):\n${"    ".repeat((i % 20) + 1)}def m(self):\n${"    ".repeat((i % 20) + 2)}pass\n`).join("")],
    ["pkg/a.py", (k) => "class A(" + "B, ".repeat(400 * k) + "C):\n    pass\n"],
    ["pkg/a.py", (k) => "def f(:\n".repeat(200 * k)],
  ];
  // Many files that each declare the same base and a subtype of it: each base resolves in its own file.
  const manyFiles = (k: number) => Array.from({ length: 40 * k }, (_, i) => ({ path: `src/m${i}.ts`, text: `class B { run() { go(); } }\nclass A${i} extends B { run() {} }\n` }));
  const filesWork = (k: number) => {
    const work = { n: 0 };
    solidL(manyFiles(k), work);
    return work.n;
  };
  const f1 = filesWork(20);
  const f2 = filesWork(40);
  assert.ok(f2 <= 2.2 * f1, `many files: ${f1} -> ${f2}`);
  for (const [path, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      solidL([{ path, text }], work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${path}: ${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 8 * make(40).length, `${path}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req ARCH-33
test("on the corpus the detector's work stays within 1.3 times the code scan's for the same files", () => {
  const files = filesUnder("fixtures");
  const mine = { n: 0 };
  const scan = { n: 0 };
  solidL(files, mine);
  for (const { path, text } of files) scanSource(path, text, { work: scan });
  assert.ok(mine.n <= 1.3 * scan.n, `${mine.n} steps against the scan's ${scan.n}`);
  for (const { path, text } of files) {
    const one = { n: 0 };
    const s = { n: 0 };
    solidL([{ path, text }], one);
    scanSource(path, text, { work: s });
    assert.ok(one.n <= 1.3 * s.n, `${path}: ${one.n} steps against the scan's ${s.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req ARCH-33
test("the sealed solid-l corpus passes the proxy gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))].sort();
  const found: Record<string, string[]> = {};
  for (const fixture of fixtures) found[fixture] = solidL(filesUnder(fixture)).map((f) => f.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, "proxy");
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp} over ${score.negatives} negatives; recall ${gate.recall.value?.toFixed(3)}, precision ${gate.precision.value?.toFixed(3)}; by stack ${JSON.stringify(score.byFramework)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`solid-l gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
