// The solid-i family (ARCH-34, plan §5 Detectors): the I proxy, "likely". An implementer that stubs part of
// an interface it declares (some of the interface's members are empty or throw not-implemented while
// others do real work) is flagged, keyed `<Implementer> : <Interface>`, from TypeScript and JavaScript,
// Python, Java and Kotlin, and C# read across one project. Full implementations, abstract partial
// implementations, null objects that are no-op throughout, generated stubs, test doubles, guard clauses and
// lookalikes give none. The detector is pure, linear and never throws, and keeps only type and member
// names. Its accuracy is the sealed `solid-i` corpus's, judged by the one gate (`build/accuracy.ts`) at the
// proxy floors.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { joinI, readTypes, solidI } from "../src/analyze/detectors/solid-i.ts";

type Files = Record<string, string>;
const project = (files: Files) => Object.entries(files).map(([path, text]) => ({ path, text }));
const keys = (files: Files) => solidI(project(files)).map((f) => f.key);
const one = (path: string, ...l: string[]) => keys({ [path]: l.join("\n") + "\n" });
const CORPUS = join(import.meta.dirname, "corpus", "solid-i");

/** Every fixture project of the sealed corpus (`fixtures/<stack>/<project>`), with its files by path relative to the corpus folder. */
function fixtures(): [string, { path: string; text: string }[]][] {
  const out: [string, { path: string; text: string }[]][] = [];
  const walk = (rel: string, into: { path: string; text: string }[]): void => {
    for (const name of readdirSync(join(CORPUS, rel)).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path, into);
      else into.push({ path, text: readFileSync(join(CORPUS, path), "utf8") });
    }
  };
  for (const stack of readdirSync(join(CORPUS, "fixtures")).sort())
    for (const name of readdirSync(join(CORPUS, "fixtures", stack)).sort()) {
      const files: { path: string; text: string }[] = [];
      walk(`fixtures/${stack}/${name}`, files);
      out.push([`fixtures/${stack}/${name}`, files]);
    }
  return out;
}

// ---- TypeScript ----------------------------------------------------------------------------------

// @req ARCH-34
test("TypeScript: an implementer that stubs some members of an interface it implements and does real work in others, across files", () => {
  const files = {
    "src/ports.ts": [
      "export interface Store {",
      "  get(key: string): Promise<string | undefined>;",
      "  put(key: string, value: string): Promise<void>;",
      "  remove(key: string): Promise<void>;",
      "  readonly size?: number;",
      "}",
      "export interface Clock { now(): Date; sleep(ms: number): Promise<void> }",
    ].join("\n"),
    "src/adapters/stores.ts": [
      'import type { Store } from "../ports";',
      "export class HttpStore implements Store {",
      "  constructor(private readonly base: string) {}",
      "  async get(key: string) {",
      "    return (await fetch(`${this.base}/${key}`)).text();",
      "  }",
      '  async put(): Promise<void> { throw new Error("Not implemented"); }',
      "  async remove(key: string): Promise<void> {}",
      "}",
      "export class MemoryStore implements Store {",
      "  private m = new Map<string, string>();",
      "  async get(k: string) { return this.m.get(k); }",
      "  async put(k: string, v: string) { this.m.set(k, v); }",
      "  async remove(k: string) { this.m.delete(k); }",
      "}",
      "export default class ManualClock implements Clock {",
      "  now(): Date { return new Date(this.t); }",
      "  sleep(ms: number): Promise<void> { throw new Error('Method not implemented.'); }",
      "  private t = 0;",
      "}",
    ].join("\n"),
  };
  assert.deepEqual(solidI(project(files)), [
    { implementer: "HttpStore", interface: "Store", key: "HttpStore : Store", path: "src/adapters/stores.ts", line: 2, stubbed: ["put", "remove"], real: ["get"], confidence: "likely" },
    { implementer: "ManualClock", interface: "Clock", key: "ManualClock : Clock", path: "src/adapters/stores.ts", line: 16, stubbed: ["sleep"], real: ["now"], confidence: "likely" },
  ]);
});

// @req ARCH-34
test("TypeScript stub forms: a not-implemented or unsupported message, a custom NotImplementedError, an empty or comment-only body, an arrow property and a getter", () => {
  const head = "interface Port { a(): void; b(): void; c(): number }\n";
  const real = "  c(): number { return this.n + 1; }\n  private n = 0;\n";
  for (const stub of [
    'a() { throw new Error("not yet implemented"); }',
    'a() { throw new Error("a is not supported here"); }',
    "a() { throw new Error(`unsupported: ${this.n}`); }",
    'a() { throw new TypeError("refresh is unsupported"); }',
    "a() { throw new NotImplementedError(); }",
    'a() { throw new NotImplementedException("x"); }',
    "a() {}",
    "a() {\n    // nothing to do\n  }",
    'a = async () => { throw new Error("not implemented"); };',
    "get a(): () => void { throw new Error('not implemented'); }",
  ])
    assert.deepEqual(one("src/x.ts", head + "export class X implements Port {", "  " + stub, "  b() { console.log(1); }", real + "}"), ["X : Port"], stub);
  // A throw that says something else, or comes after a condition, is real work.
  for (const realA of ['a() { throw new Error("invalid state"); }', 'a() { if (this.n) throw new Error("not implemented"); this.n++; }', 'a() { this.n++; throw new Error("not supported"); }'])
    assert.deepEqual(one("src/x.ts", head + "export class X implements Port {", "  " + realA, "  b() { this.n--; }", real + "}"), [], realA);
});

// @req ARCH-34
test("TypeScript: an interface's members include those of the project interfaces it extends; a library interface's members are its implementer's public methods", () => {
  assert.deepEqual(
    keys({
      "src/repo.ts": "export interface Readable<T> { find(id: string): T; all(): T[] }\nexport interface Repo<T> extends Readable<T> { save(t: T): void; drop(id: string): void }\n",
      "src/csv.ts": [
        "export class CsvRepo implements Repo<Row> {",
        "  find(id: string) { return this.rows.find((r) => r.id === id)!; }",
        "  all() { return this.rows; }",
        '  save(): void { throw new Error("read-only: not supported"); }',
        '  drop(): void { throw new Error("read-only: not supported"); }',
        "  private rows: Row[] = load();",
        "}",
      ].join("\n"),
    }),
    ["CsvRepo : Repo"],
  );
  assert.deepEqual(
    one(
      "src/zip.ts",
      'import * as vscode from "vscode";',
      "export class ZipFs implements vscode.FileSystemProvider {",
      "  stat(uri: vscode.Uri) { return this.zip.stat(uri.path); }",
      "  writeFile(): void { throw new Error('Method not implemented.'); }",
      "  private helper(): void { throw new Error('not implemented'); }",
      "}",
    ),
    ["ZipFs : FileSystemProvider"],
  );
  // Two library interfaces: a well-known one takes its own members, the other the rest.
  assert.deepEqual(
    one(
      "src/tree.ts",
      "export class Outline implements vscode.TreeDataProvider<number>, vscode.Disposable {",
      "  getChildren(n?: number) { return this.kids(n); }",
      "  getParent(n: number): number { throw new Error('Method not implemented.'); }",
      "  dispose(): void {}",
      "}",
    ),
    ["Outline : TreeDataProvider"],
  );
  // An empty lifecycle hook is the only member of its interface: nothing is stubbed in part.
  assert.deepEqual(one("src/hero.ts", "export class Hero implements OnInit, OnDestroy {", "  ngOnInit(): void { this.load(); }", "  ngOnDestroy(): void {}", "}"), []);
  // A library interface beside an unknown base class: the members may be the base's, so nothing is said.
  assert.deepEqual(one("src/x.ts", "export class X extends Base implements Thing {", "  a(): void {}", "  b(): void { go(); }", "}"), []);
});

// ---- Python --------------------------------------------------------------------------------------

// @req ARCH-34
test("Python: ABCs, Protocols, informal interfaces and collections.abc, with raise NotImplementedError, pass, ... and docstring-only bodies as stubs", () => {
  const files = {
    "app/ports.py": [
      "from abc import ABC, abstractmethod",
      "from typing import Protocol",
      "",
      "class Sink(ABC):",
      "    @abstractmethod",
      "    def write(self, rows): ...",
      "    @abstractmethod",
      "    def flush(self): ...",
      "",
      "class Notifier(Protocol):",
      "    def send(self, to, text): ...",
      "    def health(self): ...",
      "",
      "class Storage:",
      '    """Every backend implements these."""',
      "    def get(self, key):",
      "        raise NotImplementedError",
      "    def delete(self, key):",
      "        raise NotImplementedError",
    ].join("\n"),
    "app/impl.py": [
      "import collections.abc",
      "from collections.abc import MutableMapping",
      "from app.ports import Notifier, Sink, Storage",
      "",
      "class StdoutSink(Sink):",
      "    def write(self, rows):",
      "        for r in rows:",
      "            print(r)",
      "    def flush(self):",
      '        """stdout is line-buffered."""',
      "",
      "class Sms(Notifier):",
      "    def send(self, to, text):",
      "        self.client.send(to, text)",
      "    def health(self):",
      "        raise NotImplementedError('no health endpoint')",
      "",
      "class Disk(Storage):",
      "    def get(self, key):",
      "        return open(key).read()",
      "    def delete(self, key):",
      "        pass",
      "",
      "class Lru(MutableMapping):",
      "    def __getitem__(self, k):",
      "        return self._d[k]",
      "    def __delitem__(self, k):",
      "        raise NotImplementedError",
      "    def __init__(self):",
      "        self._d = {}",
      "",
      "class View(collections.abc.Mapping):",
      "    def __getitem__(self, k):",
      "        return self._d[k]",
      "    def __len__(self):",
      "        ...",
    ].join("\n"),
  };
  assert.deepEqual(keys(files), ["StdoutSink : Sink", "Sms : Notifier", "Disk : Storage", "Lru : MutableMapping", "View : Mapping"]);
});

// @req ARCH-34
test("Python lookalikes: an abstract partial implementation, a null object, return NotImplemented, a conditional raise, a concrete library base and a structural match", () => {
  const ports = "from abc import ABC, abstractmethod\nclass Model(ABC):\n    @abstractmethod\n    def fit(self, X): ...\n    @abstractmethod\n    def predict(self, X): ...\n    @abstractmethod\n    def save(self, p): ...\n";
  const impl = [
    "from django.core.files.storage import Storage",
    "from app.ports import Model",
    "class Ensemble(Model):",
    "    def predict(self, X):",
    "        return [m.predict(X) for m in self.members]",
    "    def save(self, p):",
    "        raise NotImplementedError",
    "class Base(Model, ABC):",
    "    def fit(self, X):",
    "        self.x = X",
    "    def save(self, p):",
    "        raise NotImplementedError",
    "class Partial(Model):",
    "    @abstractmethod",
    "    def extra(self): ...",
    "    def fit(self, X):",
    "        self.x = X",
    "    def predict(self, X):",
    "        raise NotImplementedError",
    "    def save(self, p):",
    "        pass",
    "class Null(Model):",
    "    def fit(self, X):",
    "        return self",
    "    def predict(self, X):",
    "        return []",
    "    def save(self, p):",
    "        pass",
    "class Guarded(Model):",
    "    def fit(self, X):",
    "        if not X:",
    "            raise NotImplementedError('empty data')",
    "        self.x = X",
    "    def predict(self, X):",
    "        return NotImplemented",
    "    def save(self, p):",
    "        open(p, 'w').write(str(self.x))",
    "class Attachments(Storage):",
    "    def _open(self, name):",
    "        return self.b.open(name)",
    "    def listdir(self, path):",
    "        raise NotImplementedError",
    "class Push:",
    "    def send(self, to, text):",
    "        self.fcm.send(to, text)",
    "    def send_many(self, to, text):",
    "        raise NotImplementedError",
  ].join("\n");
  assert.deepEqual(keys({ "app/ports.py": ports, "app/impl.py": impl }), []);
  // The interface itself, and a nested class, are no implementers.
  assert.deepEqual(one("app/x.py", "class Outer:", "    class Inner(Model):", "        def fit(self, X):", "            self.x = X", "        def save(self, p):", "            pass"), []);
});

// ---- Java and Kotlin -----------------------------------------------------------------------------

// @req ARCH-34
test("Java: implements across files, nested static classes, qualified interface names, UnsupportedOperationException and its kin, and library interfaces by @Override", () => {
  const files = {
    "src/main/java/a/port/Ports.java": [
      "package a.port;",
      "public final class Ports {",
      "    public interface Feed {",
      "        long priceOf(String sku);",
      "        java.util.List<Long> history(String sku);",
      "        void subscribe(String sku, Runnable r);",
      "        default String name() { throw new UnsupportedOperationException(\"name\"); }",
      "    }",
      "}",
    ].join("\n"),
    "src/main/java/a/adapter/Feeds.java": [
      "package a.adapter;",
      "import org.apache.commons.lang3.NotImplementedException;",
      "public class Feeds {",
      "    public static class StaticFeed implements a.port.Ports.Feed {",
      "        @Override",
      "        public long priceOf(String sku) { return prices.getOrDefault(sku, 0L); }",
      "        @Override",
      "        public java.util.List<Long> history(String sku) {",
      "            throw new NotImplementedException(\"no history\");",
      "        }",
      "        @Override",
      "        public void subscribe(String sku, Runnable r) {",
      "        }",
      "    }",
      "    public static final class Range implements java.util.Iterator<Integer> {",
      "        @Override public boolean hasNext() { return next < end; }",
      "        @Override public Integer next() { return next++; }",
      "        @Override public void remove() { throw new UnsupportedOperationException(); }",
      "        public void reset() { throw new UnsupportedOperationException(); }",
      "    }",
      "    public static final class Entry2<K, V> implements Map.Entry<K, V> {",
      "        @Override public K getKey() { return key; }",
      "        @Override public V setValue(V v) { throw new IllegalStateException(\"Not implemented yet\"); }",
      "    }",
      "    record Row(String a) implements Comparable<Row> {",
      "        @Override public int compareTo(Row o) { return a.compareTo(o.a); }",
      "    }",
      "}",
    ].join("\n"),
  };
  assert.deepEqual(keys(files), ["StaticFeed : Feed", "Range : Iterator", "Entry2 : Entry"]);
});

// @req ARCH-34
test("Java lookalikes: abstract classes, a subclass refusing what its concrete base does, a marker interface beside an unknown base, anonymous classes, a guard clause and a full implementation", () => {
  const iface = "package a;\npublic interface Step { void open(); String process(String s); void close(); }\n";
  const impl = [
    "package a;",
    "public abstract class TxStep implements Step {",
    "    @Override public void open() { this.ctx = 1; }",
    "    @Override public void close() { throw new UnsupportedOperationException(); }",
    "}",
    "public class FixedList<E> extends java.util.AbstractList<E> implements java.util.RandomAccess {",
    "    @Override public E get(int i) { return items[i]; }",
    "    @Override public boolean add(E e) { throw new UnsupportedOperationException(); }",
    "}",
    "class Guarded implements Step {",
    "    @Override public void open() { if (closed) { throw new UnsupportedOperationException(\"closed\"); } run(); }",
    "    @Override public String process(String s) { return s.trim(); }",
    "    @Override public void close() { closed = true; }",
    "}",
    "class Anon {",
    "    Iterator<String> it() { return new Iterator<String>() {",
    "        public boolean hasNext() { return false; }",
    "        public void remove() { throw new UnsupportedOperationException(); }",
    "    }; }",
    "}",
    "class Once implements java.util.concurrent.Callable<String>, AutoCloseable {",
    "    @Override public String call() { return compute(); }",
    "    @Override public void close() {}",
    "}",
  ].join("\n");
  assert.deepEqual(keys({ "src/main/java/a/Step.java": iface, "src/main/java/a/Impl.java": impl }), []);
});

// @req ARCH-34
test("Kotlin: supertypes without a constructor call, TODO(), expression bodies, objects and open classes, but no abstract class or class supertype", () => {
  const files = {
    "src/main/kotlin/x/Ports.kt": [
      "interface Repo<T, ID> {",
      "    fun find(id: ID): T?",
      "    fun all(): List<T>",
      "    fun save(t: T): T",
      "}",
      "interface Pages : Repo<Page, String> { fun published(): List<Page> }",
      "interface Clock { fun now(): Instant\n    fun zone(): String }",
    ].join("\n"),
    "src/main/kotlin/x/Impl.kt": [
      "class StaticPages(pages: List<Page>) : Pages {",
      "    private val bySlug = pages.associateBy { it.slug }",
      "    override fun find(id: String): Page? = bySlug[id]",
      "    override fun all(): List<Page> = bySlug.values.toList()",
      '    override fun save(t: Page): Page = throw UnsupportedOperationException("static site")',
      "    override fun published(): List<Page> = all()",
      "}",
      "object SystemClock : Clock {",
      "    override fun now(): Instant = Instant.now()",
      '    override fun zone(): String = TODO("read the zone")',
      "}",
      "open class Lazy(private val inner: Clock) : Base(), Clock {",
      "    override fun now(): Instant {",
      "        return inner.now()",
      "    }",
      "    override fun zone(): String {",
      "        TODO()",
      "    }",
      "}",
      "abstract class Caching(protected val inner: Pages) : Pages {",
      "    override fun find(id: String): Page? = cache[id] ?: inner.find(id)",
      "    override fun save(t: Page): Page = TODO()",
      "}",
      "class Null : Clock {",
      "    override fun now(): Instant = Instant.EPOCH",
      '    override fun zone(): String = "UTC"',
      "}",
      "class Delegating : Base(), Thing {",
      "    override fun a() {}",
      "    override fun b() { go() }",
      "}",
    ].join("\n"),
  };
  assert.deepEqual(keys(files), ["StaticPages : Pages", "SystemClock : Clock", "Lazy : Clock"]);
});

// ---- C# ------------------------------------------------------------------------------------------

// @req ARCH-34
test("C#: base-list interfaces, NotImplementedException and NotSupportedException, expression bodies, properties, explicit implementations and library interfaces", () => {
  const files = {
    "src/Core/IRepo.cs": [
      "namespace Core;",
      "public interface IReadRepo<T> where T : class",
      "{",
      "    Task<T?> GetAsync(int id);",
      "    int Count { get; }",
      "}",
      "public interface IRepo<T> : IReadRepo<T> where T : class",
      "{",
      "    Task AddAsync(T item);",
      "    Task DeleteAsync(T item);",
      "    event EventHandler Changed;",
      "}",
    ].join("\n"),
    "src/Infra/Repos.cs": [
      "namespace Infra",
      "{",
      "    public class DapperRepo : IRepo<Order>",
      "    {",
      "        public async Task<Order?> GetAsync(int id)",
      "        {",
      "            using var c = _f.Open();",
      "            return await c.QuerySingleAsync<Order>(\"select\", new { id });",
      "        }",
      "        public int Count => throw new NotImplementedException();",
      "        public Task AddAsync(Order item) => _db.InsertAsync(item);",
      "        public Task DeleteAsync(Order item)",
      "        {",
      "            throw new NotSupportedException(\"soft delete only\");",
      "        }",
      "        public event EventHandler? Changed { add { } remove { } }",
      "    }",
      "    public class BoolConverter : IValueConverter",
      "    {",
      "        public object Convert(object value, Type t, object p, CultureInfo c) => value is true ? Visibility.Visible : Visibility.Collapsed;",
      "        public object ConvertBack(object value, Type t, object p, CultureInfo c) { throw new NotImplementedException(); }",
      "    }",
      "    public struct Range : IEnumerator<int>",
      "    {",
      "        public int Current => _current;",
      "        object IEnumerator.Current => Current;",
      "        public bool MoveNext() => ++_current < _end;",
      "        public void Reset() => throw new NotSupportedException();",
      "        public void Dispose() { }",
      "    }",
      "    public sealed class VmErrors : ViewModelBase, IDataErrorInfo",
      "    {",
      "        public string Error { get { throw new NotImplementedException(); } }",
      "        public string this[string column] => column == \"Email\" ? Validate() : string.Empty;",
      "    }",
      "}",
    ].join("\n"),
  };
  assert.deepEqual(keys(files), ["DapperRepo : IRepo", "BoolConverter : IValueConverter", "Range : IEnumerator", "VmErrors : IDataErrorInfo"]);
});

// @req ARCH-34
test("C# lookalikes: IDisposable beside real work, overrides of a base class, a null object, an abstract class, a guard clause and Allman-style full implementations", () => {
  assert.deepEqual(
    one(
      "src/A.cs",
      "public class Worker : IDisposable",
      "{",
      "    public void DoWork() { _queue.Process(); }",
      "    public void Dispose() { }",
      "}",
      "public class Throttled : System.IO.Stream",
      "{",
      "    public override int Read(byte[] b, int o, int c) => _inner.Read(b, o, c);",
      "    public override void Write(byte[] b, int o, int c) => throw new NotSupportedException();",
      "}",
      "public class NullLogger : ILogger",
      "{",
      "    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => NullScope.Instance;",
      "    public bool IsEnabled(LogLevel level) => false;",
      "    public void Log<TState>(LogLevel l, EventId e, TState s, Exception? x, Func<TState, Exception?, string> f) { }",
      "}",
      "public abstract class BaseCheck : ICheck",
      "{",
      "    public void Flag(string id) { _n++; }",
      "    public int Strikes(string id) => throw new NotImplementedException();",
      "}",
      "public class Shipping : IShipping",
      "{",
      "    public decimal Quote(string c)",
      "    {",
      "        if (c != \"NL\")",
      "        {",
      "            throw new NotSupportedException(c);",
      "        }",
      "        return 2m;",
      "    }",
      "    public void Ship(string c)",
      "    {",
      "        _carrier.Book(c);",
      "    }",
      "}",
    ),
    [],
  );
});

// @req ARCH-34
test("the row's other stub forms and types: RuntimeException and InvalidOperationException saying not implemented, Python's raise NotImplemented, Java and C# records, and a Kotlin sealed class as abstract", () => {
  const java = (cls: string) => one("src/main/java/a/A.java", "interface Port { void a(); void b(); }", cls);
  assert.deepEqual(java('class A implements Port { public void a() { throw new RuntimeException("not implemented yet"); } public void b() { go(); } }'), ["A : Port"]);
  assert.deepEqual(java('class A implements Port { public void a() { throw new RuntimeException("disk full"); } public void b() { go(); } }'), []);
  assert.deepEqual(java("record R(int n) implements Port { public void a() {} public void b() { go(n); } }"), ["R : Port"]);
  const cs = (cls: string) => one("src/A.cs", "public interface IPort { void A(); void B(); }", cls);
  assert.deepEqual(cs('public class Impl : IPort { public void A() => throw new InvalidOperationException("Not supported here"); public void B() { Go(); } }'), ["Impl : IPort"]);
  assert.deepEqual(cs('public class Impl : IPort { public void A() => throw new InvalidOperationException("closed"); public void B() { Go(); } }'), []);
  assert.deepEqual(cs("public record R(int N) : IPort { public void A() { } public void B() { Go(N); } }"), ["R : IPort"]);
  assert.deepEqual(
    keys({ "app/port.py": "class Port(ABC):\n    @abstractmethod\n    def a(self): ...\n    @abstractmethod\n    def b(self): ...\n", "app/impl.py": "class Impl(Port):\n    def a(self):\n        raise NotImplemented\n    def b(self):\n        go()\n" }),
    ["Impl : Port"],
  );
  assert.deepEqual(one("src/main/kotlin/A.kt", "interface Port { fun a()\n fun b() }", "sealed class S : Port {\n    override fun a() = TODO()\n    override fun b() { go() }\n}"), []);
  assert.deepEqual(one("src/main/kotlin/A.kt", "interface Port { fun a()\n fun b() }", "class S : Port {\n    override fun a() = TODO()\n    override fun b() { go() }\n}"), ["S : Port"]);
});

// @req ARCH-34
test("the library table names each interface's members, so an extra stubbed member beside AutoCloseable, Comparator, IAsyncDisposable or IComparer is not part of it", () => {
  assert.deepEqual(one("src/main/java/a/A.java", "class Pool implements AutoCloseable { public void close() {} public void lease() { go(); } }"), []);
  assert.deepEqual(one("src/main/java/a/A.java", "class ByName implements Comparator<User> { @Override public int compare(User a, User b) { return a.name.compareTo(b.name); } public void reset() {} }"), []);
  assert.deepEqual(one("src/A.cs", "public class Pool : IAsyncDisposable { public async ValueTask DisposeAsync() { } public void Lease() { Go(); } }"), []);
  assert.deepEqual(one("src/A.cs", "public class ByName : IComparer<User> { public int Compare(User a, User b) => string.Compare(a.Name, b.Name); public void Reset() { } }"), []);
  // An interface the table doesn't know takes the implementer's public members instead.
  assert.deepEqual(one("src/main/java/a/A.java", "class Pool implements Leasing { public void close() {} public void lease() { go(); } }"), ["Pool : Leasing"]);
});

// ---- what is never an implementer ----------------------------------------------------------------

// @req ARCH-34 ARCH-30
test("the join over stored reads, each read at a fixed path as the scan pass stores it, gives what solidI gives over the files: the join applies each real path's test and generated rules and its language's family", () => {
  const port = "export interface Port { a(): void; b(): void }\n";
  const cls = (name: string) => `export class ${name} implements Port {\n  a() { throw new Error("not implemented"); }\n  b() { this.n++; }\n}\n`;
  const files = [
    { path: "src/port.ts", text: port },
    { path: "src/impl.ts", text: cls("Impl") },
    { path: "src/impl.test.ts", text: cls("Tested") },
    { path: "src/generated/gen.ts", text: cls("Gen") },
    { path: "src/head.ts", text: `// @generated\n${cls("Head")}` },
    { path: "app/port.py", text: "class Port:\n    def a(self):\n        raise NotImplementedError\n" },
    { path: "src/x.rs", text: "struct A;" },
  ];
  const at: Record<string, string> = { ".ts": "x.ts", ".py": "x.py", ".rs": "x.rs" };
  const reads = files.map((f) => ({ path: f.path, types: readTypes(at[f.path.slice(f.path.lastIndexOf("."))]!, f.text) }));
  assert.deepEqual(joinI(reads).map((x) => [x.key, x.path]), [["Impl : Port", "src/impl.ts"]]);
  assert.deepEqual(joinI(reads), solidI(files));
  assert.deepEqual(joinI(null as never), []);
  assert.deepEqual(joinI([null, { path: 1, types: { interfaces: [], classes: [] } }, { path: "src/a.ts", types: null }] as never), []);
});

// @req ARCH-34
test("test code, test doubles and generated code are never implementers", () => {
  const port = "export interface Port { a(): void; b(): void }\n";
  const cls = (name: string) => `export class ${name} implements Port {\n  a() { throw new Error("not implemented"); }\n  b() { this.n++; }\n}\n`;
  assert.deepEqual(keys({ "src/port.ts": port, "src/impl.ts": cls("Impl") }), ["Impl : Port"]);
  for (const file of ["test/fakes/impl.ts", "src/__tests__/impl.ts", "src/impl.test.ts", "src/impl.spec.ts", "src/testing/impl.ts", "tests/Shop.Tests/Impl.ts"])
    assert.deepEqual(keys({ "src/port.ts": port, [file]: cls("Impl") }), [], file);
  for (const name of ["FakePort", "MockPort", "StubPort", "SpyPort", "DummyPort"]) assert.deepEqual(keys({ "src/port.ts": port, "src/impl.ts": cls(name) }), [], name);
  // A class named as a null object is no implementer, even when part of it does real work; a word that only starts the same way is a name.
  for (const name of ["NullPort", "NoOpPort", "NoopPort", "NopPort", "NilPort", "EmptyPort"]) assert.deepEqual(keys({ "src/port.ts": port, "src/impl.ts": cls(name) }), [], name);
  for (const name of ["Nullable", "Nopal", "Nilson", "Emptying"]) assert.deepEqual(keys({ "src/port.ts": port, "src/impl.ts": cls(name) }), [`${name} : Port`], name);
  for (const file of ["src/generated/impl.ts", "src/__generated__/impl.ts", "src/impl.generated.ts", "src/impl_pb.ts"])
    assert.deepEqual(keys({ "src/port.ts": port, [file]: cls("Impl") }), [], file);
  for (const head of ["// Code generated by protoc-gen-ts_proto. DO NOT EDIT.", "// <auto-generated />", "// @generated"])
    assert.deepEqual(keys({ "src/port.ts": port, "src/impl.ts": `${head}\n${cls("Impl")}` }), [], head);
  assert.deepEqual(one("src/main/java/a/A.java", "interface P { void a(); void b(); }", '@Generated("x") class A implements P { public void a() {} public void b() { go(); } }'), []);
  assert.deepEqual(one("src/A.cs", "public interface IP { void A(); void B(); }", '[GeneratedCode("x", "1")] public class P : IP { public void A() { } public void B() { Go(); } }'), []);
  assert.deepEqual(one("app/x_pb2_grpc.py", "class P:\n    def a(self):\n        raise NotImplementedError\n    def b(self):\n        raise NotImplementedError\nclass S(P):\n    def a(self):\n        pass\n    def b(self):\n        go()\n"), []);
  assert.deepEqual(one("src/main/java/a/A.java", "interface P { void a(); void b(); }", "class A implements P { public void a() {} public void b() { go(); } }"), ["A : P"]);
});

// @req ARCH-34
test("comments and strings declare and stub nothing; an interface's own default method and an object literal are no implementers", () => {
  assert.deepEqual(
    one(
      "src/x.ts",
      "interface Port { a(): string; b(): void }",
      "// class Commented implements Port { a() { throw new Error('not implemented'); } }",
      'const s = "class InString implements Port {}";',
      "export const literal: Port = { a: () => 'x', b() { throw new Error('not implemented'); } };",
      "export class Real implements Port {",
      "  a(): string {",
      "    // throw new Error('not implemented')",
      '    return "throw new Error(\'not implemented\')" + this.x;',
      "  }",
      "  b(): void { console.warn('b is not implemented in v1'); }",
      "}",
    ),
    [],
  );
  assert.deepEqual(one("src/main/java/a/A.java", "interface Exporter { byte[] csv(); default String type() { throw new UnsupportedOperationException(); } }"), []);
});

// @req ARCH-34
test("each flag says its implementer, interface, file, line, stubbed and real members and that it is likely; paths use either slash and other files give nothing", () => {
  assert.deepEqual(
    solidI([{ path: "src\\a\\x.ts", text: "\n\ninterface P { a(): void; b(): number; c(): void }\nexport class X implements P {\n  a() {}\n  b() { return this.n * 2; }\n  c() { throw new Error('not implemented'); }\n}\n" }]),
    [{ implementer: "X", interface: "P", key: "X : P", path: "src\\a\\x.ts", line: 4, stubbed: ["a", "c"], real: ["b"], confidence: "likely" }],
  );
  for (const file of ["src/x.go", "src/x.rs", "docs/x.md", "src/Makefile", "src/x.ts.bak"])
    assert.deepEqual(keys({ [file]: "interface P { a(): void; b(): void }\nclass X implements P { a() {} b() { go(); } }\n" }), [], file);
  // The per-file reader gives what the join needs, and only names.
  const types = readTypes("src/x.ts", "interface P { a(): void }\nclass X implements P { a() {} }\n");
  assert.deepEqual(types.interfaces.map((i) => i.name), ["P"]);
  assert.deepEqual(types.classes.map((c) => [c.name, c.members.map((m) => [m.name, m.body])]), [["X", [["a", "stub"]]]]);
});

// ---- what each member's body is -------------------------------------------------------------------

/** Each class's members as [name, body], and whether the class is skipped. */
const bodies = (path: string, ...l: string[]) => readTypes(path, l.join("\n") + "\n").classes.map((c) => [c.name, c.skip, c.members.map((m) => `${m.explicit === "" ? "" : `${m.explicit}.`}${m.name} ${m.body}${m.open ? "" : " (hidden)"}`)]);

// @req ARCH-34
test("member bodies, TypeScript: empty or only semicolons is a stub; a constant, a parameter or an empty value is trivial; interpolation, calls and fields are real", () => {
  assert.deepEqual(
    bodies(
      "src/a.ts",
      "class A implements P {",
      "  a() { ; }",
      "  b() { return; }",
      `  c() { return ${Array(20).fill("1").join(" + ")}; }`,
      "  d(x: number) { return x; }",
      "  e() { return `${this.n}`; }",
      "  f() { return [null, -1, 'x']; }",
      "  g() { return Object.freeze([]); }",
      '  h = function named() { throw new Error("not implemented"); };',
      "  i = function () { return Status.OK; };",
      '  j = async x => { throw new Error("unsupported"); };',
      "  k = (x: number) => x;",
      "  private n = (0);",
      "  private o() { return of<number>(); }",
      "  p() { throw new Error(`x`); }",
      "  q() { throw err; }",
      "  r() { throw new Error; }",
      '  s() { throw "not implemented"; }',
      "  t() { return this.x; }",
      "  u() { return 1; go(); }",
      "  static v() {}",
      "  constructor() {}",
      "  [key: string]: unknown;",
      "}",
    ),
    [["A", false, ["a stub", "b trivial", "c real", "d trivial", "e real", "f trivial", "g real", "h stub", "i trivial", "j stub", "k trivial", "o trivial (hidden)", "p real", "q real", "r real", "s real", "t real", "u real"]]],
  );
});

// @req ARCH-34
test("member bodies, C#: accessors, expression bodies, indexers and explicit implementations; constructors, statics, fields and nested types are no members", () => {
  assert.deepEqual(
    bodies(
      "src/A.cs",
      "[Serializable] public sealed class A : IP",
      "{",
      "    public int X => ;",
      "    public int Y { get { return 0; } }",
      "    public int Z { get; set; }",
      "    public int W { get => throw new NotImplementedException(); set => _w = value; }",
      "    public event EventHandler E { add { } remove { } }",
      "    public int V { [Obsolete] get { return 1; } }",
      "    public int K { }",
      "    public string this[int i] => i.ToString();",
      "    void IDisposable.Dispose() { }",
      "    int IList<int>.Count => throw new NotSupportedException();",
      "    [return: NotNull] public string J() => $\"{X}\";",
      "    public A() { }",
      "    ~A() { }",
      "    public static int S() => 1;",
      "    public int F;",
      "    public int G = 5;",
      "    public int I { get; } = 3;",
      "    void Hidden() { }",
      "    public class Inner : IP { }",
      "}",
      '[GeneratedCode("x", "1")] class B : IP { }',
      "public abstract class C : IP { }",
    ),
    [
      ["A", false, ["X real", "Y trivial", "Z real", "W real", "E stub", "V trivial", "this real", "IDisposable.Dispose stub", "IList.Count stub", "J real", "I real", "Hidden stub (hidden)"]],
      ["Inner", false, []],
      ["B", true, []],
      ["C", true, []],
    ],
  );
});

// @req ARCH-34
test("member bodies, Java and Kotlin: @Override and override make a member public to a library interface; Kotlin getters, values and expression bodies", () => {
  assert.deepEqual(
    bodies(
      "src/main/java/a/A.java",
      '@javax.annotation.Generated("x") public class G implements P { }',
      '@SuppressWarnings("x") public final class A implements P {',
      "    @java.lang.Override public void a() { return; }",
      "    public <T> T b(T x) { return x; }",
      "    void c() {}",
      "    @Override",
      "    public java.util.List<String> d() { return java.util.Collections.emptyList(); }",
      "}",
    ),
    [
      ["G", true, []],
      ["A", false, ["a trivial", "b trivial", "c stub (hidden)", "d trivial"]],
    ],
  );
  assert.deepEqual(
    bodies(
      "src/main/kotlin/A.kt",
      "sealed class S : P",
      "class A(val n: Int) : P {",
      "    override val x: Int get() = 1",
      "    override val y: Int = 3",
      "    override val z: Int",
      "    override val w = TODO()",
      "    val v = 1",
      "    override fun a() {",
      "    }",
      "    fun b() = 1",
      '    override fun c(): String = "n=$n"',
      "    init { println(n) }",
      "    constructor() : this(0)",
      "    companion object { const val K = 1 }",
      "}",
    ),
    [["A", false, ["x trivial", "y trivial", "w stub", "a stub", "b trivial (hidden)", "c real"]]],
  );
});

// @req ARCH-34
test("member bodies, Python: docstrings, pass and ... are stubs, a bare or constant return is trivial, other raises and f-strings are real; ABCMeta makes an interface", () => {
  assert.deepEqual(
    bodies(
      "app/a.py",
      "class A(Base, foo=1):",
      "    x = 1",
      "    def a(self):",
      '        """doc"""',
      "        pass",
      "    def b(self):",
      "        return",
      "    def c(self, x):",
      "        return x",
      "    def d(self):",
      '        return f"{self.x}"',
      "    def e(self):",
      '        raise ValueError("bad")',
      "    async def f(self):",
      "        ...",
      "    @property",
      "    def g(self):",
      "        return self._g",
      "    def h(self) -> Dict[str, int]:",
      "        return {}",
      "    class Inner:",
      "        def i(self):",
      "            return 1",
      "    def j(self): return None",
    ),
    [["A", false, ["a stub", "b trivial", "c trivial", "d real", "e real", "f stub", "g real", "h trivial", "j trivial"]]],
  );
  const types = readTypes("app/b.py", "class Base(metaclass=ABCMeta):\n    @abc.abstractmethod\n    def run(self): ...\n    def help(self):\n        return 1\n");
  assert.deepEqual(types.interfaces, [{ name: "Base", members: ["run"], abstract: ["run"], extends: [] }]);
  assert.deepEqual(keys({ "app/b.py": "class Base(metaclass=ABCMeta):\n    @abc.abstractmethod\n    def run(self): ...\n    @abc.abstractmethod\n    def stop(self): ...\n", "app/c.py": "class C(Base):\n    def run(self):\n        go()\n    def stop(self):\n        pass\n" }), ["C : Base"]);
});

// ---- hostile inputs ------------------------------------------------------------------------------

// @req ARCH-34
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    one(
      "src/x.ts",
      "interface __proto__ { constructor2(): void; toString(): string }",
      "interface hasOwnProperty { 注文(): void; größe(): number }",
      "class constructor implements __proto__ { constructor2() {} toString() { return this.a + 1; } }",
      "class Ünit implements hasOwnProperty { 注文() { throw new Error('not implemented'); } größe() { return this.n * 2; } }",
    ),
    ["constructor : __proto__", "Ünit : hasOwnProperty"],
  );
  assert.equal(({} as Record<string, unknown>).likely, undefined);
  // A name over 128 characters, or holding a format character, is no name.
  assert.deepEqual(one("src/x.ts", "interface P { a(): void; b(): void }", `class ${"A".repeat(129)} implements P { a() {} b() { go(); } }`, "class B\u202eC implements P { a() {} b() { go(); } }"), []);
  // A Python method's name is held to the same rule.
  assert.deepEqual(bodies("app/a.py", "class A:", `    def ${"a".repeat(129)}(self):`, "        pass", "    def b\u00ADc(self):", "        pass", "    def b(self):", "        go()"), [["A", false, ["b real"]]]);
  // Not an array, not a string, empty input and junk entries give nothing.
  assert.deepEqual(solidI(undefined as never), []);
  assert.deepEqual(solidI([null, { path: 3 }, { path: "a.ts" }, { path: "a.ts", text: 5 }] as never), []);
  assert.deepEqual(solidI([{ path: "src/x.ts", text: "" }]), []);
  assert.deepEqual(readTypes(undefined as never, undefined as never), { interfaces: [], classes: [] });

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 34;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[],;:=<>\"'`.#/*\u00e9\ud83d\u202eclass interface implements override throw raise TODO pass def fun";
  for (let n = 0; n < 200; n++) {
    const [, files] = corpus[Math.floor(rnd() * corpus.length)]!;
    const { path, text } = files[Math.floor(rnd() * files.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 800));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    const damaged = [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)].map((t) => ({ path, text: t }));
    for (const f of solidI([...files, ...damaged])) assert.match(f.key, /^\S+ : \S+$/u);
  }
});

// @req ARCH-34
test("only names are kept: a planted secret in a message, a default, a comment or a URL is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = [
    ...solidI([
      {
        path: "src/pay.ts",
        text: [
          "// token: ghp_planted",
          "interface Gateway { charge(): void; refund(): void }",
          "export class Stripe implements Gateway {",
          '  charge(key = "sk_live_51Hx") { this.post("postgres://admin:hunter2@db/x", key); }',
          '  refund(): void { throw new Error("not implemented: hunter2 AKIAIOSFODNN7EXAMPLE"); }',
          "}",
        ].join("\n"),
      },
      { path: "app/repo.py", text: 'from abc import ABC\nclass Repo(ABC):\n    def get(self): ...\n    def put(self): ...\nclass Pg(Repo):\n    password = "hunter2"  # xoxb-planted\n    def get(self):\n        return self.db.get()\n    def put(self):\n        raise NotImplementedError("xoxb-planted")\n' },
    ]),
  ];
  assert.deepEqual(out.map((f) => f.key), ["Stripe : Gateway", "Pg : Repo"]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ---------------------------------------------------------------------------------

// @req ARCH-34
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["src/a.ts", (k) => "interface P { a(): void; b(): void }\n" + Array.from({ length: 40 * k }, (_, i) => `export class C${i} implements P {\n  a() {}\n  b() { go(); }\n}\n`).join("")],
    ["src/a.ts", (k) => Array.from({ length: 40 * k }, (_, i) => `interface P${i} extends P${i + 1} { m${i}(): void }\n`).join("") + "class X implements P0 { m0() {} m1() { go(); } }\n"],
    ["src/a.ts", (k) => "class X implements " + "A, ".repeat(400 * k) + "B { a() {} b() { go(); } }\n"],
    ["src/a.ts", (k) => "class X implements P {\n" + "  a() { throw new Error(".repeat(200 * k) + "\n}\n"],
    ["src/a.ts", (k) => "class ".repeat(300 * k)],
    ["src/a.ts", (k) => "class A implements B {".repeat(300 * k)],
    ["src/a.ts", (k) => "class X implements P { a" + " <".repeat(300 * k) + " }\n"],
    ["src/a.ts", (k) => "class A<".repeat(300 * k)],
    ["src/main/java/A.java", (k) => "class A<".repeat(300 * k)],
    ["src/a.ts", (k) => "interface P {" + Array.from({ length: 40 * k }, (_, i) => ` a${i}(): void;`).join("") + " }\n" + Array.from({ length: 40 * k }, (_, i) => `class C${i} implements P, Q { a0() {} b() { go(); } }\n`).join("")],
    ["src/a.ts", (k) => "interface P {" + " a(): void;".repeat(400 * k) + " }\nclass X implements P {" + " a() {}".repeat(400 * k) + " b() { go(); } }\n"],
    ["app/a.py", (k) => "class P:\n    def a(self):\n        raise NotImplementedError\n" + Array.from({ length: 40 * k }, (_, i) => `class C${i}(P):\n    def a(self):\n        pass\n    def b(self):\n        go()\n`).join("")],
    ["app/a.py", (k) => "class X(" + "A, ".repeat(400 * k) + "B):\n    pass\n"],
    ["app/a.py", (k) => "class X(P):\n" + "    def a(self):\n        raise NotImplementedError(\n".repeat(200 * k)],
    ["src/main/java/A.java", (k) => "interface P { void a(); void b(); }\n" + Array.from({ length: 40 * k }, (_, i) => `class C${i} implements P { @Override public void a() {} @Override public void b() { go(); } }\n`).join("")],
    ["src/main/java/A.java", (k) => "class A implements java.util.Iterator<" + "List<".repeat(200 * k) + "X" + ">".repeat(200 * k) + "> { }\n"],
    ["src/main/kotlin/A.kt", (k) => "interface P { fun a()\n fun b() }\n" + Array.from({ length: 40 * k }, (_, i) => `class C${i} : P {\n    override fun a() = TODO()\n    override fun b() = go(${i})\n}\n`).join("")],
    ["src/main/kotlin/A.kt", (k) => "class X : P {\n" + "    override fun a() = listOf(".repeat(200 * k) + "\n}\n"],
    ["src/A.cs", (k) => "public interface IP { void A(); void B(); }\n" + Array.from({ length: 40 * k }, (_, i) => `public class C${i} : IP\n{\n    public void A() => throw new NotImplementedException();\n    public void B() { Go(); }\n}\n`).join("")],
    ["src/A.cs", (k) => "public class X : IP { public int P { get { " + "{ ".repeat(300 * k) + "} } }\n"],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      solidI([{ path: file, text }], work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 6 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
  // Many files naming the same interfaces: the join is linear in the files too.
  const many = (k: number) => [
    { path: "src/p.ts", text: "export interface P { a(): void; b(): void }\n" },
    ...Array.from({ length: 200 * k }, (_, i) => ({ path: `src/c${i}.ts`, text: `export class C${i} implements P { a() {} b() { go(); } }\n` })),
  ];
  const work1 = { n: 0 };
  const work2 = { n: 0 };
  solidI(many(1), work1);
  solidI(many(2), work2);
  assert.ok(work2.n <= 2.2 * work1.n, `${work1.n} -> ${work2.n}`);
});

// @req ARCH-34
test("on the corpus the detector's work stays within 1.3 times the code scan's for the same files", () => {
  for (const [fixture, files] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    solidI(files, mine);
    for (const f of files) scanSource(f.path, f.text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${fixture}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ---------------------------------------------------------------------------

// @req ARCH-34
test("the sealed solid-i corpus passes the proxy gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [fixture, files] of fixtures()) found[fixture] = solidI(files).map((f) => f.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, "proxy");
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp} over ${score.negatives} negatives; recall ${gate.recall.value?.toFixed(3)}, precision ${gate.precision.value?.toFixed(3)}; by stack ${JSON.stringify(score.byFramework)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`solid-i gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
