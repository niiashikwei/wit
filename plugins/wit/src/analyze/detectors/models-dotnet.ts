/**
 * .NET models (CODE-24): EF Core entities read from a project's C# files as tables, columns and foreign
 * keys, keyed `table <name>`, `column <table>.<column>` and `fk <table>.<column> -> <table>`, a literal
 * schema written `<schema>.<name>`. Pure, linear and never throwing; it reads the code scanner's tokens
 * (so comments and strings are never code) and keeps only names that read as identifiers.
 *
 * - **Reading.** Each file is read on its own into declarations (`models-dotnet-read.ts`). A type named in code
 *   resolves by simple name, preferring the qualifier written, else the referring class's namespace, its
 *   parents and the file's usings, in order.
 * - **Contexts** are classes based on `DbContext`, a name ending in `DbContext` that isn't an interface's
 *   (`I` and a capital), or another context. Their non-static `DbSet<T>` properties (base contexts' first)
 *   and the `Entity<T>()` calls of their `OnModelCreating`, then each `IEntityTypeConfiguration<T>`,
 *   register entity types. The fluent calls in an `Entity<T>(…)` statement or a configuration's `Configure`
 *   (`ToTable`, `HasNoKey`, `ToView`, `ToSqlQuery`, `ToFunction`, `Ignore`, `Property(…).HasColumnName`,
 *   `HasKey`, `OwnsOne`, `OwnsMany`, `HasOne`/`HasMany` … `HasForeignKey`) and `Ignore<T>()` and
 *   `Owned<T>()` configure them.
 * - **Entities** are the registered types and, breadth first, every class a navigation reaches from one,
 *   but no `[NotMapped]`, ignored, owned or keyless type. A subclass of an entity is stored in its root's
 *   table (TPH, with a `Discriminator` column); other bases give their properties to the classes below.
 * - **Keys and relationships** follow `HasForeignKey`, else EF Core's conventions: see `relate`.
 * - **Order.** Tables in entity order, each with its columns in member order (bases first), its subclasses'
 *   columns, the discriminator and then its shadow foreign keys; join tables last. A key is given once.
 * - **Linear work**: tokens are walked a bounded number of times, generics are read at most three deep,
 *   resolution is memoized and consults at most 64 namespaces a file, base chains are walked with explicit
 *   loops, and what chains and inherited columns add is charged to a budget that is a multiple of the input.
 */
import { languageOf } from "../code/languages.ts";
import { ID, type Work } from "../code/tokenize.ts";
import { argValue, args, closeAngle, type Decl, type File, type Member, type Method, type Reader, readFile, type TypeRef, typeRef, value } from "./models-dotnet-read.ts";
import type { ModelEntity } from "../modelTypes.ts";

const NAME = /^[\p{L}_][\p{L}\p{N}_]{0,127}$/u;
/** What a chain step or an inherited column costs from the budget, beside its key's length. */
const COPY = 16;
const MAX_PREFS = 64;
const SCALARS = new Set(
  "bool byte sbyte char decimal double float int uint long ulong short ushort string nint nuint Boolean Byte SByte Char Decimal Double Single Int16 Int32 Int64 UInt16 UInt32 UInt64 String Guid DateTime DateTimeOffset TimeSpan DateOnly TimeOnly".split(" "),
);
const COLLECTIONS = new Set("ICollection IList List IEnumerable HashSet ISet IReadOnlyCollection IReadOnlyList Collection ObservableCollection".split(" "));
const KEYLESS = new Set(["HasNoKey", "ToView", "ToSqlQuery", "ToFunction"]);
const SKIPPED = new Set(["UsingEntity", "HasData"]);

type Table = { name: string } | "bad";
/** A relationship HasForeignKey configures, by its navigation: whether that is a collection (`HasMany`), the
 *  navigation back, the dependent HasForeignKey<T> names (undefined: none given; null: none resolved) and
 *  the key (null: not a literal identifier). */
type Rel = { many: boolean; inverse: string | null; dep?: Decl | null; fk: string | null };
/** What fluent calls say about a type. */
type Fluent = { table?: Table; keyless?: boolean; ignored: Set<string>; columns: Map<string, string | null>; owned: Set<string>; key?: string | "composite"; rels: Map<string, Rel> };
type Key = { name: string } | null;
type Info = {
  /** The classes whose members are this entity's: itself and its bases up to its entity base, top first. */
  own: Decl[];
  base: Decl | null;
  root: Decl;
  props: Member[];
  /** Its scalar properties by lower-case name. */
  scalars: Map<string, Member>;
  refs: Map<Decl, number>;
  colls: Map<Decl, Member>;
};

type Ctx = Reader & {
  budget: number;
  fluent: Map<Decl, Fluent>;
  ignored: Set<Decl>;
  owned: Set<Decl>;
  setNames: Map<Decl, string>;
  entities: Decl[];
  isEntity: Set<Decl>;
  info: Map<Decl, Info>;
  baseMemo: Map<Decl, Decl | null>;
  keys: Map<Decl, Key>;
  tables: Map<Decl, string | null>;
  out: ModelEntity[];
  seen: Set<string>;
};

/** The EF Core tables, columns and foreign keys a project's C# files declare. */
export function dotnetModels(files: { path: string; text: string }[], opts: { work?: Work } = {}): ModelEntity[] {
  const work = opts.work ?? { n: 0 };
  const C: Ctx = {
    work, budget: 4096, decls: [], byName: new Map(), byNs: new Map(), fluent: new Map(), ignored: new Set(), owned: new Set(),
    setNames: new Map(), entities: [], isEntity: new Set(), info: new Map(), baseMemo: new Map(), keys: new Map(), tables: new Map(), out: [], seen: new Set(),
  };
  const partials = new Map<string, Decl>();
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || typeof f.path !== "string" || languageOf(f.path) !== "csharp" || typeof f.text !== "string") continue;
    C.budget += 4 * f.text.length;
    readFile(C, f.text, partials);
  }
  const registered = register(C);
  discover(C, registered);
  for (const e of C.entities) shape(C, e);
  for (const e of C.entities) rootOf(C, e);
  emit(C, relate(C));
  return C.out;
}

// ---- resolving names ------------------------------------------------------------------------------

/** The declaration `ref` names, seen from a class in namespace `ns` of file `F`. */
function resolve(C: Ctx, F: File, ns: string, ref: TypeRef | null): Decl | null {
  if (!ref) return null;
  const all = C.byName.get(ref.name);
  if (!all) return null;
  if (all.length === 1) return all[0]!;
  const where = `${ns}\0${ref.qual}`;
  const memoKey = `${where}\0${ref.name}`;
  const known = F.memo.get(memoKey);
  if (known !== undefined) return known;
  let prefs = F.prefs.get(where);
  if (!prefs) {
    const order = ref.qual ? [ref.qual] : [];
    for (let n = ns; order.length < MAX_PREFS; n = n.slice(0, Math.max(0, n.lastIndexOf(".")))) {
      C.work.n++;
      order.push(n);
      if (!n) break;
    }
    for (const u of F.usings.slice(0, MAX_PREFS)) order.push(u);
    prefs = new Map();
    for (const n of order) if (!prefs.has(n)) prefs.set(n, prefs.size);
    F.prefs.set(where, prefs);
  }
  let best: Decl | null = null;
  let rank = Infinity;
  if (all.length <= prefs.size) {
    for (const d of all) {
      C.work.n++;
      const r = prefs.get(d.ns) ?? Infinity;
      if (r < rank) (best = d, rank = r);
    }
  } else {
    const inNs = C.byNs.get(ref.name)!;
    for (const [n, r] of prefs) {
      C.work.n++;
      const d = inNs.get(n);
      if (d && r < rank) (best = d, rank = r);
    }
  }
  best ??= all[0]!;
  F.memo.set(memoKey, best);
  return best;
}

/** The class `d` is based on, when it is a class of the project. */
function baseOf(C: Ctx, d: Decl): Decl | null {
  let b = C.baseMemo.get(d);
  if (b === undefined) {
    const r = resolve(C, d.file, d.ns, d.bases[0] ?? null);
    b = r && r.kind === "class" && r !== d ? r : null;
    C.baseMemo.set(d, b);
  }
  return b;
}

/** `d` and the classes above it, bottom first, stopping before a class that is an entity (`base`), at a
 *  cycle or when the budget is spent; each step is charged. */
function upChain(C: Ctx, d: Decl): { chain: Decl[]; base: Decl | null } {
  const chain = [d];
  const seen = new Set(chain);
  for (let c = baseOf(C, d); c && !seen.has(c); c = baseOf(C, c)) {
    C.work.n++;
    C.budget -= COPY;
    if (C.budget <= 0) break;
    if (C.isEntity.has(c)) return { chain, base: c };
    seen.add(c);
    chain.push(c);
  }
  return { chain, base: null };
}

/** Whether `d` is a DbContext: its base is one by name, or a class of the project that is one. */
function isContext(C: Ctx, d: Decl, memo: Map<Decl, boolean>): boolean {
  const path: Decl[] = [];
  let result = false;
  for (let c: Decl | null = d; c; ) {
    C.work.n++;
    const known = memo.get(c);
    if (known !== undefined) {
      result = known;
      break;
    }
    memo.set(c, false);
    path.push(c);
    const b = c.bases[0];
    if (b && (b.name === "DbContext" || (b.name.endsWith("DbContext") && !/^I[A-Z]/.test(b.name)))) {
      result = true;
      break;
    }
    c = baseOf(C, c);
  }
  for (const p of path) memo.set(p, result);
  return result;
}

// ---- registering and configuring ------------------------------------------------------------------

/** The registered entity types in order: each context's DbSets and Entity<T>() calls, then configurations. */
function register(C: Ctx): Decl[] {
  const out = new Set<Decl>();
  const add = (d: Decl | null) => {
    if (d && d.kind === "class") out.add(d);
  };
  const memo = new Map<Decl, boolean>();
  for (const d of C.decls) {
    if (d.kind !== "class" || !isContext(C, d, memo)) continue;
    for (const m of d.members) {
      C.work.n++;
      if (m.stat || m.type?.name !== "DbSet" || m.type.args?.length !== 1) continue;
      const t = resolve(C, d.file, d.ns, m.type.args[0]!);
      add(t);
      if (t && !C.setNames.has(t)) C.setNames.set(t, m.name);
    }
    for (const md of d.methods) if (md.name === "OnModelCreating") modelCreating(C, d, md, add);
  }
  for (const d of C.decls) {
    for (const b of d.bases) {
      C.work.n++;
      if (b.name !== "IEntityTypeConfiguration" || b.args?.length !== 1) continue;
      const t = resolve(C, d.file, d.ns, b.args[0]!);
      add(t);
      if (t) for (const md of d.methods) if (md.name === "Configure") fluent(C, t, md.file, md.from, md.to);
    }
  }
  for (const d of C.decls) {
    C.work.n++;
    if (d.attrs.has("Owned")) C.owned.add(d);
  }
  return [...out];
}

/** An OnModelCreating body: each `Entity<T>(…)…;` statement configures T; `Ignore<T>()` and `Owned<T>()`. */
function modelCreating(C: Ctx, ctx: Decl, md: Method, add: (d: Decl | null) => void) {
  const F = md.file;
  const { toks, match } = F;
  for (let i = md.from; i < md.to; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k !== ID || t.verb || toks[i - 1]?.t !== "." || toks[i + 1]?.t !== "<" || !(t.t === "Entity" || t.t === "Ignore" || t.t === "Owned")) continue;
    const close = closeAngle(C, F, i + 1, md.to) - 1;
    if (toks[close]?.t !== ">") continue;
    const d = resolve(C, F, ctx.ns, typeRef(C, F, i + 2, close, 0));
    if (t.t === "Ignore") {
      if (d) C.ignored.add(d);
      continue;
    }
    if (t.t === "Owned") {
      if (d) C.owned.add(d);
      continue;
    }
    add(d);
    let end = close + 1;
    while (end < md.to) {
      C.work.n++;
      const u = toks[end]!.t;
      if (u === "(" || u === "[" || u === "{") end = match[end]! < 0 ? md.to : match[end]! + 1;
      else if (u === ";" || u === ")" || u === "]" || u === "}") break;
      else end++;
    }
    if (d) fluent(C, d, F, close + 1, end);
    i = end;
  }
}

function fluentOf(C: Ctx, d: Decl): Fluent {
  let f = C.fluent.get(d);
  if (!f) C.fluent.set(d, (f = { ignored: new Set(), columns: new Map(), owned: new Set(), rels: new Map() }));
  return f;
}

/** The fluent calls in `[from, to)` about `d`: table, keyless, ignored and renamed properties, key, owned
 *  navigations and `HasOne`/`HasMany` … `HasForeignKey` relationships. What an `OwnsOne`, `OwnsMany`,
 *  `UsingEntity` or `HasData` call holds is not `d`'s. */
function fluent(C: Ctx, d: Decl, F: File, from: number, to: number) {
  const { toks, match } = F;
  const fl = fluentOf(C, d);
  const none = () => ({ nav: null as string | null, many: false, inverse: null as string | null });
  let rel = none();
  for (let i = from; i < to; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k !== ID || t.verb || toks[i - 1]?.t !== ".") continue;
    const open = toks[i + 1]?.t === "<" ? closeAngle(C, F, i + 1, to) : i + 1;
    if (toks[open]?.t !== "(" || match[open]! < 0) continue;
    const a = args(C, F, open);
    const member = lambdaMember(F, a.length === 1 ? a[0] : undefined);
    const named = () => member ?? argValue(C, F, a.length === 1 ? a[0] : undefined);
    if (t.t === "ToTable") {
      const named = a.find((x) => x.name === "schema");
      const s = named ?? (a[1] && !lambda(C, F, a[1]) ? a[1] : undefined);
      if (!a[0] || lambda(C, F, a[0])) continue;
      const name = value(C, F, a[0].from, a[0].to);
      const schema = s ? value(C, F, s.from, s.to) : undefined;
      fl.table = name && NAME.test(name) && (schema === undefined || (schema && NAME.test(schema))) ? { name: schema ? `${schema}.${name}` : name } : "bad";
    } else if (KEYLESS.has(t.t)) fl.keyless = true;
    else if (t.t === "Ignore" && member) fl.ignored.add(member);
    else if (t.t === "HasKey") fl.key = named() ?? "composite";
    else if (t.t === "HasOne" || t.t === "HasMany") rel = { nav: named(), many: t.t === "HasMany", inverse: null };
    else if (t.t === "WithOne" || t.t === "WithMany") rel.inverse = named();
    else if (t.t === "HasForeignKey") {
      const v = named();
      const generic = open !== i + 1;
      const dep = generic ? resolve(C, F, d.ns, typeRef(C, F, i + 2, open - 1, 0)) : undefined;
      if (rel.nav) fl.rels.set(rel.nav, { many: rel.many, inverse: rel.inverse, dep, fk: v && NAME.test(v) && !(generic && rel.many) ? v : null });
      rel = none();
    }
    else if (t.t === "OwnsOne" || t.t === "OwnsMany") {
      const first = lambdaMember(F, a[0]);
      if (first) fl.owned.add(first);
      const generic = open !== i + 1 ? resolve(C, F, d.ns, typeRef(C, F, i + 2, open - 1, 0)) : null;
      if (generic) C.owned.add(generic);
      i = match[open]!;
    } else if (SKIPPED.has(t.t)) i = match[open]!;
    else if (t.t === "Property" && member) {
      for (let k = match[open]! + 1; toks[k]?.t === "." && toks[k + 1]?.k === ID && toks[k + 1]!.t !== "Property"; ) {
        C.work.n++;
        const o = toks[k + 2]?.t === "<" ? closeAngle(C, F, k + 2, to) : k + 2;
        if (toks[o]?.t !== "(" || match[o]! < 0) break;
        if (toks[k + 1]!.t === "HasColumnName") {
          const v = argValue(C, F, args(C, F, o)[0]);
          fl.columns.set(member, v && NAME.test(v) ? v : null);
        }
        k = match[o]! + 1;
      }
    }
  }
}

/** `x => x.P`: the member P, or null. */
function lambdaMember(F: File, a: { from: number; to: number } | undefined): string | null {
  const t = F.toks;
  if (!a || a.to - a.from !== 5 || t[a.from]!.k !== ID || t[a.from + 1]!.t !== "=>" || t[a.from + 2]!.t !== t[a.from]!.t || t[a.from + 3]!.t !== "." || t[a.from + 4]!.k !== ID) return null;
  return t[a.from + 4]!.t;
}

/** Whether an argument is a lambda. */
function lambda(C: Ctx, F: File, a: { from: number; to: number }): boolean {
  for (let i = a.from; i < a.to; i++) {
    C.work.n++;
    if (F.toks[i]!.t === "=>") return true;
  }
  return false;
}

// ---- entities -------------------------------------------------------------------------------------

function excluded(C: Ctx, d: Decl): boolean {
  return C.ignored.has(d) || C.owned.has(d) || d.attrs.has("NotMapped") || d.attrs.has("Keyless") || C.fluent.get(d)?.keyless === true;
}

function ignoredProp(C: Ctx, e: Decl, m: Member): boolean {
  return m.attrs.has("NotMapped") || C.fluent.get(e)?.ignored.has(m.name) === true || C.fluent.get(m.owner)?.ignored.has(m.name) === true;
}

/** A navigation property: the class it reaches and whether it is a collection. */
function navOf(C: Ctx, e: Decl, m: Member): { target: Decl; coll: boolean } | null {
  const t = m.type;
  if (!t || t.array || !m.pub || m.stat || !m.get || ignoredProp(C, e, m)) return null;
  const coll = COLLECTIONS.has(t.name) && t.args?.length === 1;
  if (!coll && (t.args || !m.set)) return null;
  const target = resolve(C, m.owner.file, m.owner.ns, coll ? t.args![0]! : t);
  return target && target.kind === "class" ? { target, coll } : null;
}

/** Whether a type maps to a column: a built-in, an enum of the project, their nullable forms, `byte[]`,
 *  or (not `inner`) an array or collection of them. */
function scalar(C: Ctx, d: Decl, t: TypeRef | null, inner: boolean): boolean {
  if (!t) return false;
  if (t.array) return !inner && (t.name === "byte" || t.name === "Byte" || scalar(C, d, { ...t, array: false }, true));
  if (t.args) {
    if (t.args.length !== 1) return false;
    if (t.name === "Nullable") return scalar(C, d, t.args[0]!, inner);
    return !inner && COLLECTIONS.has(t.name) && scalar(C, d, t.args[0]!, true);
  }
  if (SCALARS.has(t.name) && (!t.qual || t.qual === "System")) return true;
  return resolve(C, d.file, d.ns, t)?.kind === "enum";
}

function isColumn(C: Ctx, e: Decl, m: Member): boolean {
  return m.pub && !m.stat && m.get && m.set && !ignoredProp(C, e, m) && scalar(C, m.owner, m.type, false);
}

/** The members of `d`'s classes up to its entity base, top first; inherited members are charged. */
function membersOf(C: Ctx, d: Decl): { props: Member[]; own: Decl[]; base: Decl | null } {
  const { chain, base } = upChain(C, d);
  const own = chain.reverse();
  const props: Member[] = [];
  for (const c of own) {
    if (c !== d) C.budget -= COPY * c.members.length;
    if (C.budget <= 0 && c !== d) continue;
    for (const m of c.members) (C.work.n++, props.push(m));
  }
  return { props, own, base };
}

/** The entities: the registered types and, breadth first, every class their navigations reach. */
function discover(C: Ctx, registered: Decl[]) {
  for (const [d, fl] of C.fluent) {
    if (!fl.owned.size) continue;
    for (const m of membersOf(C, d).props) {
      const n = fl.owned.has(m.name) ? navOf(C, d, { ...m, set: true }) : null;
      if (n) C.owned.add(n.target);
    }
  }
  const add = (d: Decl) => {
    if (!C.isEntity.has(d) && !excluded(C, d)) (C.isEntity.add(d), C.entities.push(d));
  };
  for (const d of registered) add(d);
  for (let i = 0; i < C.entities.length; i++) {
    const e = C.entities[i]!;
    for (const m of membersOf(C, e).props) {
      const n = navOf(C, e, m);
      if (n) add(n.target);
    }
  }
}

/** An entity's members, its entity base and root, and its columns and navigations by name and target. */
function shape(C: Ctx, e: Decl) {
  const { props, own, base } = membersOf(C, e);
  const info: Info = { own, base, root: e, props, scalars: new Map(), refs: new Map(), colls: new Map() };
  for (const m of props) {
    C.work.n++;
    if (isColumn(C, e, m)) {
      if (!info.scalars.has(m.name.toLowerCase())) info.scalars.set(m.name.toLowerCase(), m);
      continue;
    }
    const n = navOf(C, e, m);
    if (n && !n.coll) info.refs.set(n.target, (info.refs.get(n.target) ?? 0) + 1);
    else if (n && !info.colls.has(n.target)) info.colls.set(n.target, m);
  }
  C.info.set(e, info);
}

/** The entity at the top of `e`'s hierarchy, whose table it shares. */
function rootOf(C: Ctx, e: Decl): Decl {
  const path = new Set<Info>();
  let d = e;
  for (let info = C.info.get(d)!; info.base && info.root === d && !path.has(info); info = C.info.get(d)!) {
    C.work.n++;
    path.add(info);
    d = info.base;
  }
  const root = C.info.get(d)!.root;
  for (const info of path) info.root = root;
  return root;
}

/** An entity's full table name, or null when its name isn't a literal identifier. */
function tableOf(C: Ctx, e: Decl): string | null {
  const r = C.info.get(e)!.root;
  let t = C.tables.get(r);
  if (t !== undefined) return t;
  let table = C.fluent.get(r)?.table;
  const attr = r.attrs.get("Table");
  if (!table && attr) {
    const name = attr.pos[0];
    const schema = attr.named.get("Schema");
    table = name && NAME.test(name) && (!attr.named.has("Schema") || (schema && NAME.test(schema))) ? { name: attr.named.has("Schema") ? `${schema}.${name}` : name } : "bad";
  }
  t = table === "bad" ? null : (table?.name ?? C.setNames.get(r) ?? r.name);
  C.tables.set(r, t);
  return t;
}

/** An entity's primary key property: `HasKey`, `[PrimaryKey]` or one `[Key]`, else `Id`, else `<class>Id`
 *  (on its root); null when composite, missing or named by a literal that isn't an identifier. */
function keyOf(C: Ctx, e: Decl): Key {
  const r = C.info.get(e)!.root;
  if (C.keys.has(r)) return C.keys.get(r)!;
  const info = C.info.get(r)!;
  const fl = C.fluent.get(r)?.key;
  const pk = info.own.map((c) => c.attrs.get("PrimaryKey")).find(Boolean);
  const marked = info.props.filter((m) => m.attrs.has("Key"));
  let key: Key;
  if (fl) key = fl !== "composite" && NAME.test(fl) ? { name: fl } : null;
  else if (pk) {
    const v = pk.pos.length === 1 ? pk.pos[0] : null;
    key = v && NAME.test(v) ? { name: v } : null;
  }
  else if (marked.length) key = marked.length === 1 ? { name: marked[0]!.name } : null;
  else {
    const m = info.scalars.get("id") ?? info.scalars.get(`${r.name.toLowerCase()}id`);
    key = m ? { name: m.name } : null;
  }
  C.keys.set(r, key);
  return key;
}

/** The name EF Core gives a shadow or join-table key: the key alone when it starts with `base`, else both. */
const shadowName = (base: string, key: string) => (key.toLowerCase().startsWith(base.toLowerCase()) ? key : base + key);

/** How many reference navigations of `b` (and its entity bases) reach `a`. */
function refsTo(C: Ctx, b: Decl, a: Decl): number {
  let n = 0;
  for (let d: Decl | null = b, steps = 0; d && steps < 64; d = C.info.get(d)!.base, steps++) (C.work.n++, (n += C.info.get(d)!.refs.get(a) ?? 0));
  return n;
}

type Relations = { fks: Map<Decl, Map<Member, string>>; shadows: Map<Decl, { name: string; target: string }[]>; joins: { name: string; cols: [string, string][] }[] };

/**
 * Foreign keys by EF Core's conventions. A reference navigation N from A to entity B has as its key the
 * property `[ForeignKey]` names on N, else the property whose `[ForeignKey]` names N, else the first of
 * `<N><key>`, `<N>Id`, `<B><key>`, `<B>Id` (B's key, any case), else a shadow named `<N><key>` (the key
 * alone when it starts with N) — unless B has a reference back to A, which makes A the principal of a
 * one-to-one. A collection navigation from A to B with no reference back is B's key `<A><key>` or
 * `<A>Id`, else a shadow; two collections of each other make a join table `<X><Y>` (class names in
 * order) with `<navigation to X><X's key>` and `<navigation to Y><Y's key>`.
 */
function relate(C: Ctx): Relations {
  const R: Relations = { fks: new Map(), shadows: new Map(), joins: [] };
  const done = new Set<string>();
  const index = new Map(C.entities.map((e, i) => [e, i]));
  const fk = (e: Decl, m: Member, target: string) => {
    const map = R.fks.get(e) ?? R.fks.set(e, new Map()).get(e)!;
    if (!map.has(m)) map.set(m, target);
  };
  const shadow = (e: Decl, name: string, target: string) => (R.shadows.get(C.info.get(e)!.root) ?? R.shadows.set(C.info.get(e)!.root, []).get(C.info.get(e)!.root)!).push({ name, target });
  // Relationships HasForeignKey configures: their navigations (both ends) take no conventional key, and
  // a readable key is given on the dependent, to the principal.
  const skip = new Map<Decl, Set<string>>();
  const skipNav = (d: Decl, nav: string) => (skip.get(d) ?? skip.set(d, new Set()).get(d)!).add(nav);
  for (const a of C.entities) {
    for (const m of C.info.get(a)!.props) {
      C.work.n++;
      const rel = C.fluent.get(a)?.rels.get(m.name);
      const n = rel ? navOf(C, a, m) : null;
      if (!rel || !n || n.coll !== rel.many || !C.isEntity.has(n.target)) continue;
      skipNav(a, m.name);
      if (rel.inverse) skipNav(n.target, rel.inverse);
      const dep = rel.many ? n.target : rel.dep === undefined ? a : rel.dep;
      const principal = dep === a ? n.target : a;
      const tp = tableOf(C, principal);
      if (!rel.fk || (dep !== a && dep !== n.target) || tp === null) continue;
      const p = C.info.get(dep)!.scalars.get(rel.fk.toLowerCase());
      if (p) fk(dep, p, tp);
      else shadow(dep, rel.fk, tp);
    }
  }
  for (const a of C.entities) {
    const A = C.info.get(a)!;
    const named = new Map<string, Member>();
    for (const m of A.props) {
      const x = m.attrs.get("ForeignKey")?.pos[0];
      if (x && A.scalars.get(m.name.toLowerCase()) === m && !named.has(x)) named.set(x, m);
    }
    for (const m of A.props) {
      C.work.n++;
      const n = navOf(C, a, m);
      if (!n || !C.isEntity.has(n.target) || skip.get(a)?.has(m.name)) continue;
      const b = n.target;
      const ta = tableOf(C, a);
      const tb = tableOf(C, b);
      if (ta === null || tb === null) continue;
      if (!n.coll) {
        const attr = m.attrs.get("ForeignKey");
        if (attr) {
          const v = attr.pos[0];
          if (v && NAME.test(v)) {
            const p = A.scalars.get(v.toLowerCase());
            if (p) fk(a, p, tb);
            else shadow(a, v, tb);
          }
          continue;
        }
        const k = keyOf(C, b);
        const p = named.get(m.name) ?? (k ? [m.name + k.name, `${m.name}Id`, b.name + k.name, `${b.name}Id`].map((c) => A.scalars.get(c.toLowerCase())).find(Boolean) : undefined);
        if (p) fk(a, p, tb);
        else if (k && refsTo(C, b, a) - (a === b ? 1 : 0) <= 0) shadow(a, shadowName(m.name, k.name), tb);
        continue;
      }
      if (refsTo(C, b, a) > 0) continue;
      const back = a === b ? undefined : C.info.get(b)!.colls.get(a);
      const ka = keyOf(C, a);
      if (back) {
        const kb = keyOf(C, b);
        const [i, j] = [index.get(a)!, index.get(b)!];
        const pair = i < j ? `${i} ${j}` : `${j} ${i}`;
        if (!ka || !kb || done.has(pair)) continue;
        done.add(pair);
        const sides: [Decl, string][] = [[a, shadowName(back.name, ka.name)], [b, shadowName(m.name, kb.name)]];
        if (b.name < a.name) sides.reverse();
        R.joins.push({ name: sides[0]![0].name + sides[1]![0].name, cols: sides.map(([d, col]) => [col, tableOf(C, d)!]) });
        continue;
      }
      if (!ka) continue;
      const B = C.info.get(b)!;
      const p = [a.name + ka.name, `${a.name}Id`].map((c) => B.scalars.get(c.toLowerCase())).find(Boolean);
      if (p) fk(b, p, ta);
      else shadow(b, shadowName(a.name, ka.name), ta);
    }
  }
  return R;
}

// ---- output ---------------------------------------------------------------------------------------

/** A column's name: the fluent HasColumnName, else `[Column]`'s, else the property's; null when unreadable. */
function columnName(C: Ctx, e: Decl, m: Member): string | null {
  for (const d of [e, m.owner]) {
    const cols = C.fluent.get(d)?.columns;
    if (cols?.has(m.name)) return cols.get(m.name)!;
  }
  const attr = m.attrs.get("Column");
  if (!attr || !attr.pos.length) return m.name;
  const v = attr.pos[0];
  return v && NAME.test(v) ? v : null;
}

/** Every entity in output order (tables, their columns and keys, then join tables), made as it is asked for. */
function* rows(C: Ctx, R: Relations): Generator<[ModelEntity["kind"], string, string?, string?]> {
  const derived = new Map<Decl, Decl[]>();
  for (const e of C.entities) {
    const r = C.info.get(e)!.root;
    if (r !== e) (derived.get(r) ?? derived.set(r, []).get(r)!).push(e);
  }
  for (const e of C.entities) {
    const table = tableOf(C, e);
    if (C.info.get(e)!.root !== e || table === null) continue;
    yield ["table", table];
    const below = derived.get(e) ?? [];
    for (const d of [e, ...below]) {
      for (const m of C.info.get(d)!.props) {
        if (isColumn(C, d, m)) {
          const name = columnName(C, d, m);
          const target = R.fks.get(d)?.get(m);
          if (name !== null) yield ["column", table, name];
          if (name !== null && target !== undefined) yield ["fk", table, name, target];
          continue;
        }
        const n = navOf(C, d, m);
        if (!n || n.coll || !C.owned.has(n.target)) continue;
        for (const c of upChain(C, n.target).chain) for (const p of c.members) if (isColumn(C, n.target, p)) yield ["column", table, `${m.name}_${p.name}`];
      }
    }
    if (below.length) yield ["column", table, "Discriminator"];
    for (const s of R.shadows.get(e) ?? []) yield* [["column", table, s.name], ["fk", table, s.name, s.target]] as [ModelEntity["kind"], string, string, string?][];
  }
  for (const j of R.joins) {
    yield ["table", j.name];
    for (const [col, target] of j.cols) yield* [["column", j.name, col], ["fk", j.name, col, target]] as [ModelEntity["kind"], string, string, string?][];
  }
}

/** Gives each row once, until the budget is spent. */
function emit(C: Ctx, R: Relations) {
  for (const [kind, table, column, target] of rows(C, R)) {
    const key = kind === "table" ? `table ${table}` : kind === "column" ? `column ${table}.${column}` : `fk ${table}.${column} -> ${target}`;
    C.work.n++;
    if (C.seen.has(key)) continue;
    C.budget -= key.length + COPY;
    if (C.budget <= 0) return;
    C.seen.add(key);
    const e: ModelEntity = { kind, framework: "efcore", table, key };
    if (column !== undefined) e.column = column;
    if (target !== undefined) e.target = target;
    C.out.push(e);
  }
}
