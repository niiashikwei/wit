/**
 * DDD roles from base types and markers (CODE-29): aggregate roots, entities, value objects,
 * repositories, and domain and application services, read from what one file's type declarations state,
 * a DDD marker on the type or a DDD base it names, so each is held to the detector gate (roles from folder
 * and name conventions alone are the `roles-likely` family's, CODE-30). Keyed `<role> <Symbol>`, each with
 * a confidence: `high` when the marker or base comes from a DDD library or framework, `medium` when from
 * the project's own code. Pure, linear and never throwing; it reads the code scanner's tokens (so comments
 * and strings are never code) and keeps only declared type names and the names of markers and bases.
 *
 * - **Files.** TypeScript and JavaScript, Python, Java and Kotlin, and C#, outside test code by the rule
 *   shared with `roles-likely` (`inTestCode`: a test, spec, testing, e2e, fake, mock or stub folder or file
 *   word, a test source set or `*.Tests` project, the shared test-file rule's `*Test`, `*Tests`, `*Spec`,
 *   `*IT`, `test_*` and `*.spec.*` files, `conftest.py`).
 * - **Declarations.** Classes, interfaces, Java and C# records and C# structs, nested ones included (Python's
 *   at the start of a logical line). Enums, Kotlin objects and annotations, annotation types, class
 *   expressions, `Foo.class`, `Foo::class` and generic `class` constraints declare nothing. A header is read
 *   from the name to the body: generic parameters, constructor parameters and `where` constraints name no
 *   base, and a Kotlin header ends at its line unless the line ends in `:` or `,`.
 * - **Imports** bind names to where they come from: ES imports and `require`, Python's `from … import` and
 *   `import … as`, Java and Kotlin imports (wildcards too), and C# `using`s and aliases (`x.import(…)`,
 *   `import(…)` and `import.meta` are no imports, and one without its `from` ends at a declaration). A base or marker is
 *   resolved by its first dotted name's binding (a Java or C# qualified name is its own source); an unbound
 *   name is the project's own, unless the file uses an unrelated library that gives that name (no role) or
 *   opens whole (a wildcard import, a `using`, `from … import *`) a DDD library that gives it (high).
 * - **Markers**, an annotation or decorator before the type (cleared by a member, a statement or a body):
 *   jMolecules' `@AggregateRoot`, `@Entity`, `@ValueObject`, `@Repository` and `@Service`; a project's own
 *   `@AggregateRoot`, `@ValueObject` or `@DomainService`; Axon's `@Aggregate`; Spring's `@Repository`;
 *   NestJS CQRS's `@CommandHandler` and `@QueryHandler`; protean's `@<domain>.aggregate` and the like;
 *   eventsourcing's `@aggregate`.
 * - **Bases**, by their last dotted name (an import alias followed): see `baseRole`. Of several roles the
 *   first in `ORDER` wins. A type named exactly as a DDD base is that base and plays no role.
 * - **Linear work**: the tokens are walked once; an import, a marker's arguments and a declaration's
 *   header are read at most 256 tokens and never into the next declaration, and the walk resumes after
 *   what an import or a marker read; an import source is kept to 128 characters, so matching one built from
 *   a binding costs no more than that; the path is read once.
 * - **Names only**: a marker or base kept as a signal is a name as a declared one is (at most 128 characters).
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { ID, lex, OP, STR, type Tok, type Work } from "../code/tokenize.ts";
import { inTestCode } from "../code/path-words.ts";

export type Role = "aggregate-root" | "entity" | "value-object" | "repository" | "domain-service" | "application-service";
export type DeclKind = "class" | "interface" | "record" | "struct";
export type Confidence = "high" | "medium";
export type DddRole = { role: Role; symbol: string; kind: DeclKind; line: number; confidence: Confidence; signal: string; key: string };

const ORDER: Role[] = ["aggregate-root", "entity", "value-object", "repository", "domain-service", "application-service"];
const NAME = /^[\p{L}_$][\p{L}\p{N}_$]{0,127}$/u;
const MAX = 256;
/** The longest import source kept: longer than any library's name, so cutting one never changes what it matches. */
const SOURCE_MAX = 128;

const set = (s: string) => new Set(s.split(" "));
type Group = "js" | "python" | "jvm" | "csharp";
const GROUP: Record<string, Group> = { javascript: "js", typescript: "js", python: "python", java: "jvm", kotlin: "jvm", csharp: "csharp" };
/** The words that declare a type, per language; `enum` is read only to be passed over. */
const DECL: Record<string, Set<string>> = {
  javascript: set("class"),
  typescript: set("class interface"),
  python: set("class"),
  java: set("class interface record enum"),
  kotlin: set("class interface"),
  csharp: set("class interface record struct enum"),
};
const KEYWORDS = set(
  "extends implements where of in is as from import export default new class interface record struct object type enum fun val var def return const let function async await static public private protected internal abstract sealed open data value inline partial readonly declare namespace module package this super true false null None",
);
/** A token before a declaring word that makes it no declaration: a member access, an annotation type, a Kotlin enum, annotation or companion, a class expression's context. */
const NOT_AFTER = set(". ?. :: @ enum annotation companion = ( , return : ? => [ || && ?? !");
/** Words that end what a pending marker could mark: a member or statement starts. */
const CLEARS = set("def fun val var constructor init function const let get set");
const CLEAR_OPS = set("; { } =");

/** The names a library gives. */
type Gives = { has(name: string): boolean };
/**
 * Libraries whose markers and bases name DDD roles: a marker or base bound to one makes a role's confidence
 * high. With each, the marker and base names it gives a file that opens it whole (a Java or Kotlin wildcard
 * import, a C# `using`, Python's `from … import *`): an unbound name is high only when such a library gives it.
 */
const DDD: Record<Group, [string, Gives][]> = {
  // An ES module opens no names into a file, so what one gives is never asked.
  js: (["@nestjs/cqrs", "types-ddd", "@type-ddd", "@node-ts/ddd", "@mikro-orm", "typeorm"] as const).map((l) => [l, new Set()]),
  python: [
    ["protean", set("BaseAggregate BaseEntity BaseValueObject BaseRepository BaseDomainService BaseApplicationService")],
    ["eventsourcing", set("Aggregate aggregate")],
  ],
  jvm: [
    ["org.jmolecules", set("AggregateRoot Entity ValueObject Repository Service Identifier")],
    ["org.axonframework", set("Aggregate AggregateRoot Repository")],
    ["org.springframework.data", { has: (name) => name.endsWith("Repository") }],
    ["org.springframework.stereotype", set("Repository Service")],
  ],
  csharp: [
    [
      "Volo.Abp",
      set(
        "AggregateRoot BasicAggregateRoot AuditedAggregateRoot CreationAuditedAggregateRoot FullAuditedAggregateRoot IAggregateRoot Entity IEntity AuditedEntity CreationAuditedEntity FullAuditedEntity ValueObject DomainService IDomainService IRepository IReadOnlyRepository IBasicRepository IReadOnlyBasicRepository RepositoryBase BasicRepositoryBase EfCoreRepository MongoDbRepository ApplicationService IApplicationService CrudAppService ICrudAppService ReadOnlyAppService IReadOnlyAppService AbstractKeyCrudAppService AbstractKeyReadOnlyAppService",
      ),
    ],
    ["Ardalis.SharedKernel", set("EntityBase IAggregateRoot ValueObject IRepository IReadRepository")],
    ["Ardalis.Specification", set("IRepositoryBase IReadRepositoryBase RepositoryBase")],
    ["CSharpFunctionalExtensions", set("Entity ValueObject SimpleValueObject ComparableValueObject EnumValueObject")],
    ["MediatR", set("IRequestHandler")],
  ],
};
/** Unrelated libraries that give names a DDD base or marker has, with the names they give (null: any). */
const UNRELATED: Record<Group, [string, Set<string> | null][]> = {
  js: ["@backstage", "excalibur", "nodegit", "mongoose", "ecsy", "phaser", "isomorphic-git", "simple-git"].map((l) => [l, null]),
  python: ["homeassistant", "django", "pulpcore", "pony", "github", "git", "esper"].map((l) => [l, null]),
  jvm: [
    "net.minecraft", "net.minecraftforge", "org.bukkit", "org.spongepowered", "com.badlogic.ashley", "org.eclipse.jgit", "javax.persistence", "jakarta.persistence", "org.hibernate", "android",
  ].map((l) => [l, null]),
  csharp: [
    ["Microsoft.Xrm.Sdk", set("Entity")], ["LibGit2Sharp", set("Repository")], ["OpenRiaServices", set("DomainService")],
    ["System.ServiceModel.DomainServices", set("DomainService")], ["Unity.Entities", set("Entity")], ["DefaultEcs", set("Entity")],
  ],
};

const AGGREGATE = set("AggregateRoot IAggregateRoot Aggregate BaseAggregate");
const ENTITY = set("Entity IEntity EntityBase BaseEntity FullAuditedEntity AuditedEntity CreationAuditedEntity");
const VALUE = set("ValueObject IValueObject BaseValueObject Identifier");
const DOMAIN_SERVICE = set("DomainService IDomainService BaseDomainService");
const APP_SERVICE = set("UseCase IUseCase CommandHandler ICommandHandler QueryHandler IQueryHandler IRequestHandler");
/** The DDD base types themselves: a type named so plays no role. */
const BASES = new Set([
  ...AGGREGATE, ...ENTITY, ...VALUE, ...DOMAIN_SERVICE, ...APP_SERVICE,
  ...set("Repository IRepository IReadRepository IRepositoryBase IReadRepositoryBase RepositoryBase AbstractRepository BaseRepository ApplicationService IApplicationService BaseApplicationService"),
]);
/** Base names that are DDD bases only from one library. */
const ONLY_FROM: Record<string, string> = { BaseEntity: "protean", Identifier: "org.jmolecules" };

/** The role a base names by its last dotted name, or null. */
function baseRole(name: string): Role | null {
  if (AGGREGATE.has(name) || name.endsWith("AggregateRoot")) return "aggregate-root";
  if (ENTITY.has(name)) return "entity";
  if (VALUE.has(name)) return "value-object";
  if (name.endsWith("Repository") || name === "RepositoryBase") return "repository";
  if (DOMAIN_SERVICE.has(name)) return "domain-service";
  if (name.endsWith("ApplicationService") || name.endsWith("AppService") || APP_SERVICE.has(name)) return "application-service";
  return null;
}

/** A marker's role by its last name, and whether it needs a DDD library's binding (else any binding but an unrelated one). */
const JVM_MARKERS: Record<string, [Role, boolean]> = {
  AggregateRoot: ["aggregate-root", false],
  Aggregate: ["aggregate-root", false],
  Entity: ["entity", true],
  ValueObject: ["value-object", false],
  Repository: ["repository", false],
  Service: ["domain-service", true],
  DomainService: ["domain-service", false],
};
const JS_MARKERS: Record<string, [Role, boolean]> = { CommandHandler: ["application-service", false], QueryHandler: ["application-service", false] };
const PROTEAN: Record<string, Role> = {
  aggregate: "aggregate-root", entity: "entity", value_object: "value-object", repository: "repository", domain_service: "domain-service", application_service: "application-service",
};

/** A dotted name as written (`ddd.ValueObject`, `org.jmolecules.ddd.annotation.Entity`). */
type Ref = string[];
type Decl = { name: string; kind: DeclKind; line: number; markers: Ref[]; bases: Ref[] };
/** What an import binds a local name to: where it comes from and the name it has there (`*` for a module). */
type Binding = { source: string; name: string };
/**
 * What a file's imports say. `open` lists where an unbound name may come from: every import's source in
 * Python and JavaScript (where a bound name never is unbound, so only a qualifier like Pony's `db` is),
 * and wildcard imports and `using`s in Java, Kotlin and C#.
 */
type File = { group: Group; bindings: Map<string, Binding>; open: string[]; whole: string[]; declared: Set<string> };
/** What `open` gives an unbound name: the names unrelated libraries give (or all of them), and each DDD library opened whole, by its first source. */
type Open = { unrelatedAll: boolean; unrelated: Set<string>; ddd: [string, Gives][]; protean: boolean };
type Source = { kind: "ddd" | "unrelated" | "own"; source: string; name: string };
type Found = { role: Role; confidence: Confidence; signal: string };

const matches = (source: string, lib: string) => source === lib || source.startsWith(`${lib}/`) || source.startsWith(`${lib}.`);

/** The DDD roles a file's types play by their markers and bases, in declaration order, each key once. `work` counts steps for the linear-work tests. */
export function roles(path: string, text: string, work: Work = { n: 0 }): DddRole[] {
  const file = typeof path === "string" ? path : "";
  const language = languageOf(file);
  const decl = language ? DECL[language] : undefined;
  if (!language || !decl || inTestCode(file, work)) return [];
  const src = typeof text === "string" ? text : "";
  const toks = lex(src, SPECS[language]!.lex, work).toks;
  const f: File = { group: GROUP[language]!, bindings: new Map(), open: [], whole: [], declared: new Set() };

  const imports = importsOf(toks, src, f, work);
  const decls: Decl[] = [];
  let pending: Ref[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.k === OP) {
      if (t.t === "@" && toks[i + 1]?.k === ID && toks[i + 1]!.t !== "interface") {
        const [ref, next] = dottedAt(toks, i + 1, work);
        pending.push(ref);
        i = (toks[next]?.t === "(" ? pastGroup(toks, next, decl, work) : next) - 1;
      } else if (CLEAR_OPS.has(t.t)) pending = [];
      continue;
    }
    if (t.k !== ID) continue;
    const next = IMPORTS.has(t.t) ? READ_IMPORT[f.group](imports, i) : i;
    if (next > i) {
      i = next - 1;
      continue;
    }
    if (CLEARS.has(t.t)) pending = [];
    if (!decl.has(t.t)) continue;
    const d = declAt(toks, i, language, work);
    if (d) {
      d.markers = pending;
      decls.push(d);
      f.declared.add(d.name);
    }
    pending = [];
  }

  const open = openOf(f, work);
  const out: DddRole[] = [];
  const seen = new Set<string>();
  for (const d of decls) {
    const found = BASES.has(d.name) ? null : roleOf(d, f, open, work);
    if (!found) continue;
    const key = `${found.role} ${d.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ role: found.role, symbol: d.name, kind: d.kind, line: d.line, confidence: found.confidence, signal: found.signal, key });
  }
  return out;
}

const IMPORTS = set("import from using require");

/** The dotted name at `i` (`a.b.C`, at most `MAX` parts), and the index after it. */
function dottedAt(toks: Tok[], i: number, work: Work): [Ref, number] {
  const parts = [toks[i]!.t];
  let j = i + 1;
  while (toks[j]?.t === "." && toks[j + 1]?.k === ID && parts.length < MAX) {
    work.n++;
    parts.push(toks[j + 1]!.t);
    j += 2;
  }
  return [parts, j];
}

/** The index past the group opening at `i`: past its match, or at a declaration inside it, or `MAX` tokens on. */
function pastGroup(toks: Tok[], i: number, decl: Set<string>, work: Work): number {
  let depth = 0;
  const end = Math.min(toks.length, i + MAX);
  for (let j = i; j < end; j++) {
    work.n++;
    const u = toks[j]!;
    if (u.k === ID && decl.has(u.t) && toks[j + 1]?.k === ID) return j;
    if (u.k !== OP) continue;
    if (u.t === "(" || u.t === "[" || u.t === "{") depth++;
    else if ((u.t === ")" || u.t === "]" || u.t === "}") && --depth === 0) return j + 1;
  }
  return end;
}

/** What an import reader reads with: the file's tokens and text, and where it puts what an import says. */
type Imports = {
  toks: Tok[];
  f: File;
  work: Work;
  /** Binds a local name to a source and the name it has there. */
  bind: (local: string, source: string, name: string) => void;
  /** The text inside the string token at `k`. */
  str: (k: number) => string;
};
/** Reads the import at `i` into the file's bindings; returns the index after it, or `i` when there is none. */
type ImportReader = (c: Imports, i: number) => number;

function importsOf(toks: Tok[], src: string, f: File, work: Work): Imports {
  return {
    toks,
    f,
    work,
    // A name that is no name binds nothing; a source is kept to its first `SOURCE_MAX` characters.
    bind: (local, source, name) => {
      if (name === "*" || NAME.test(name)) f.bindings.set(local, { source: source.length > SOURCE_MAX ? source.slice(0, SOURCE_MAX) : source, name });
    },
    str: (k) => {
      const u = toks[k]!;
      work.n += u.to - u.at;
      return src.slice(u.at + 1, u.to - 1);
    },
  };
}

const MEMBER = set(". ?.");

/** ES imports and `require`. */
function jsImport(c: Imports, i: number): number {
  const { toks, f, work, bind, str } = c;
  const t = toks[i]!;
  // `x.import(…)`, `import(…)` and `import.meta` start no import statement.
  if (t.t === "import") return MEMBER.has(toks[i - 1]?.t ?? "") || toks[i + 1]?.t === "(" || toks[i + 1]?.t === "." ? i : esImport(c, i);
  if (t.t !== "require" || toks[i + 1]?.t !== "(" || toks[i + 2]?.k !== STR || toks[i + 3]?.t !== ")") return i;
  const source = str(i + 2);
  f.open.push(source);
  // `x = require(…)` binds a module; `{ a, b: c } = require(…)` binds its names, read back from the `=`.
  if (toks[i - 1]?.t === "=" && toks[i - 2]?.k === ID) bind(toks[i - 2]!.t, source, "*");
  else if (toks[i - 1]?.t === "=" && toks[i - 2]?.t === "}")
    for (let k = i - 3, n = 0; k >= 0 && n < MAX && toks[k]!.t !== "{"; k--, n++) {
      work.n++;
      const u = toks[k]!;
      if (u.k !== ID || toks[k - 1]?.t === ":") continue;
      if (toks[k + 1]?.t === ":" && toks[k + 2]?.k === ID) bind(toks[k + 2]!.t, source, u.t);
      else bind(u.t, source, u.t);
    }
  return i + 4;
}

/** What ends an ES import that has no `from` yet: a statement's end, the next import or export, or a declaration. */
const ES_STOPS = set("; import export class interface");
/** An ES import at `i`: default, namespace and named bindings, type-only ones too. */
function esImport(c: Imports, i: number): number {
  const { toks, f, work, bind, str } = c;
  const found: [string, string][] = [];
  const end = Math.min(toks.length, i + MAX);
  for (let j = i + 1; j < end; j++) {
    work.n++;
    const u = toks[j]!;
    if (u.t === "from" && toks[j + 1]?.k === STR) {
      const source = str(j + 1);
      f.open.push(source);
      for (const [local, name] of found) bind(local, source, name);
      return j + 2;
    }
    if (u.k === STR || ES_STOPS.has(u.t)) return j;
    if (u.k !== ID && u.t !== "*") continue;
    if (toks[j + 1]?.t === "as" && toks[j + 2]?.k === ID) {
      found.push([toks[j + 2]!.t, u.t === "*" ? "*" : u.t]);
      j += 2;
    } else if (u.k === ID && u.t !== "type") found.push([u.t, u.t]);
  }
  return end;
}

/** Python's `from … import` (relative ones and `*` too) and `import … as`, at the start of a logical line. */
function pyImport(c: Imports, i: number): number {
  const { toks, f, work, bind } = c;
  const t = toks[i]!;
  if (!t.bol || t.t === "using" || t.t === "require") return i;
  if (t.t === "from") {
    let j = i + 1;
    let dots = "";
    for (; toks[j]?.k === OP && /^\.+$/.test(toks[j]!.t); j++) dots += toks[j]!.t;
    const [mod, k] = toks[j]?.k === ID && toks[j]!.t !== "import" ? dottedAt(toks, j, work) : [[], j];
    if (toks[k]?.t !== "import") return i;
    const source = dots + mod.join(".");
    f.open.push(source);
    if (toks[k + 1]?.t === "*") f.whole.push(source);
    return pyNames(toks, k + 1, false, (local, name) => bind(local, source, name), work);
  }
  return pyNames(toks, i + 1, true, (local, name) => {
    f.open.push(name);
    if (local === name) bind(name.split(".")[0]!, name.split(".")[0]!, "*");
    else bind(local, name, "*");
  }, work);
}

/** Java and Kotlin imports: static ones, wildcards and Kotlin's `as`. */
function jvmImport(c: Imports, i: number): number {
  const { toks, f, work, bind } = c;
  const t = toks[i]!;
  if (t.t !== "import" || !t.bol) return i;
  let j = i + 1;
  if (toks[j]?.t === "static") j++;
  if (toks[j]?.k !== ID) return i;
  const [parts, k0] = dottedAt(toks, j, work);
  let k = k0;
  const source = parts.slice(0, -1).join(".");
  if (toks[k]?.t === "." && toks[k + 1]?.t === "*") {
    f.open.push(parts.join("."));
    f.whole.push(parts.join("."));
    k += 2;
  } else if (toks[k]?.t === "as" && toks[k + 1]?.k === ID) {
    bind(toks[k + 1]!.t, source, parts.at(-1)!);
    k += 2;
  } else bind(parts.at(-1)!, source, parts.at(-1)!);
  return k;
}

/** C#: `using A.B;`, `using static A.B;`, `global using A.B;` and `using X = A.B.C;`. */
function csImport(c: Imports, i: number): number {
  const { toks, f, work, bind } = c;
  if (toks[i]!.t !== "using") return i;
  let j = i + 1;
  // `using static` brings in a type's members, not a namespace's types.
  const members = toks[j]?.t === "static";
  if (members) j++;
  if (toks[j]?.k !== ID) return i;
  if (toks[j + 1]?.t === "=" && toks[j + 2]?.k === ID) {
    const [parts, k] = dottedAt(toks, j + 2, work);
    bind(toks[j]!.t, parts.slice(0, -1).join("."), parts.at(-1)!);
    return k;
  }
  const [parts, k] = dottedAt(toks, j, work);
  if (toks[k]?.t !== ";") return i;
  if (!members) {
    f.open.push(parts.join("."));
    f.whole.push(parts.join("."));
  }
  return k;
}

/** Each language's import reader: a new language adds its own. */
const READ_IMPORT: Record<Group, ImportReader> = { js: jsImport, python: pyImport, jvm: jvmImport, csharp: csImport };

/** Python's imported names from `i` to the logical line's end: `A`, `A as B`, a parenthesised list, and dotted modules after `import`. */
function pyNames(toks: Tok[], i: number, modules: boolean, each: (local: string, name: string) => void, work: Work): number {
  let j = i;
  const end = Math.min(toks.length, i + MAX);
  for (; j < end && !toks[j]!.bol; j++) {
    work.n++;
    if (toks[j]!.k !== ID) continue;
    const [parts, k] = modules ? dottedAt(toks, j, work) : [[toks[j]!.t], j + 1];
    const name = parts.join(".");
    if (toks[k]?.t === "as" && toks[k + 1]?.k === ID) {
      each(toks[k + 1]!.t, name);
      j = k + 1;
    } else {
      each(name, name);
      j = k - 1;
    }
  }
  return j;
}

/** The type the declaring word at `i` declares, with its header's bases; null when it declares none. */
function declAt(toks: Tok[], i: number, language: string, work: Work): Decl | null {
  const t = toks[i]!;
  if (t.t === "enum") return null;
  if (language === "python" ? !t.bol : NOT_AFTER.has(toks[i - 1]?.t ?? "")) return null;
  let at = i + 1;
  const kind: DeclKind = t.t === "interface" ? "interface" : t.t === "record" ? "record" : t.t === "struct" ? "struct" : "class";
  // C#'s `record struct X` and `record class X`.
  if (kind === "record" && (toks[at]?.t === "struct" || toks[at]?.t === "class")) at++;
  const nameTok = toks[at];
  if (!nameTok || nameTok.k !== ID || KEYWORDS.has(nameTok.t) || !NAME.test(nameTok.t)) return null;
  // `record` is a plain word elsewhere: a record declaration goes on with its components, generics or base list.
  if (t.t === "record" && !["(", "<", ":", ";", "{", "implements"].includes(toks[at + 1]?.t ?? "")) return null;
  work.n += nameTok.t.length;
  const bases = language === "python" ? pythonBases(toks, at, work) : headerBases(toks, at, language, work);
  return { name: nameTok.t, kind, line: nameTok.line, markers: [], bases };
}

/** A C-family header's bases after the name at `at`: `extends` and `implements` lists, or a C# or Kotlin `:` list. */
function headerBases(toks: Tok[], at: number, language: string, work: Work): Ref[] {
  const decl = DECL[language]!;
  const kotlin = language === "kotlin";
  const colon = kotlin || language === "csharp";
  const bases: Ref[] = [];
  let depth = 0;
  let angle = 0;
  let inList = false;
  let expect = false;
  const end = Math.min(toks.length, at + 1 + MAX);
  for (let j = at + 1; j < end; j++) {
    work.n++;
    const u = toks[j]!;
    const top = depth === 0 && angle === 0;
    // A Kotlin header ends at its line, unless the line ends in `:` or `,` or the next starts with one.
    if (kotlin && u.bol && top && !CONTINUES.has(toks[j - 1]!.t) && !CONTINUES.has(u.t)) break;
    if (u.k === OP) {
      if (top && (u.t === "{" || u.t === ";" || u.t === "=>" || u.t === "=")) break;
      if (top && ((u.t === ":" && colon) || (u.t === "," && inList))) inList = expect = true;
      else if (u.t === "(" || u.t === "[") depth++;
      else if ((u.t === ")" || u.t === "]") && depth > 0) depth--;
      else if (u.t === "<" && depth === 0) angle++;
      else if (u.t === ">" && depth === 0 && angle > 0) angle--;
      continue;
    }
    // A declaring word ends the header: at the top level always, and inside an unclosed group when a name follows it.
    if (u.k === ID && decl.has(u.t) && (top || toks[j + 1]?.k === ID)) break;
    if (!top || u.k !== ID) continue;
    if (u.t === "where" || u.t === "permits") break;
    if (u.t === "extends" || u.t === "implements") inList = expect = true;
    else if (inList && expect) {
      const [ref, k] = dottedAt(toks, j, work);
      bases.push(ref);
      expect = false;
      j = k - 1;
    }
  }
  return bases;
}
const CONTINUES = set(": ,");

/** A Python class's bases: the names in its parentheses, keyword arguments and subscripts passed over. */
function pythonBases(toks: Tok[], at: number, work: Work): Ref[] {
  const bases: Ref[] = [];
  if (toks[at + 1]?.t !== "(") return bases;
  let depth = 0;
  let expect = true;
  const end = Math.min(toks.length, at + 1 + MAX);
  for (let j = at + 1; j < end; j++) {
    work.n++;
    const u = toks[j]!;
    if (u.k === OP) {
      if (u.t === "(" || u.t === "[") depth++;
      else if ((u.t === ")" || u.t === "]") && --depth === 0) break;
      else if (u.t === "," && depth === 1) expect = true;
      continue;
    }
    if (u.k === ID && u.t === "class" && toks[j + 1]?.k === ID) break;
    if (depth !== 1 || u.k !== ID || !expect) continue;
    expect = false;
    if (toks[j + 1]?.t === "=") continue;
    const [ref, k] = dottedAt(toks, j, work);
    bases.push(ref);
    j = k - 1;
  }
  return bases;
}

/** What the file's open sources give an unbound name, computed once. */
function openOf(f: File, work: Work): Open {
  const o: Open = { unrelatedAll: false, unrelated: new Set(), ddd: [], protean: false };
  for (const s of f.open) {
    work.n++;
    for (const [lib, names] of UNRELATED[f.group])
      if (matches(s, lib)) {
        if (names) for (const n of names) o.unrelated.add(n);
        else o.unrelatedAll = true;
      }
    if (matches(s, "protean")) o.protean = true;
  }
  const opened = new Set<string>();
  for (const s of f.whole) {
    work.n++;
    for (const [lib, gives] of DDD[f.group])
      if (!opened.has(lib) && matches(s, lib)) {
        opened.add(lib);
        o.ddd.push([s, gives]);
      }
  }
  return o;
}

/** Where a dotted name comes from, and the name it has there. */
function resolve(ref: Ref, f: File, open: Open, work: Work): Source {
  work.n += ref.length;
  const first = ref[0]!;
  let name = ref.at(-1)!;
  let source: string | null = null;
  const bound = f.bindings.get(first);
  if (bound) {
    source = bound.source;
    if (bound.name !== "*") {
      if (ref.length === 1) name = bound.name;
      else {
        // Matching a built name reads all of it.
        source = `${bound.source}.${bound.name}`;
        work.n += source.length;
      }
    }
  } else if (ref.length > 1 && (f.group === "jvm" || f.group === "csharp")) source = ref.slice(0, -1).join(".");
  if (source !== null) {
    const unrelated = UNRELATED[f.group].some(([lib, names]) => matches(source, lib) && (!names || names.has(name)));
    return { kind: unrelated ? "unrelated" : DDD[f.group].some(([lib]) => matches(source, lib)) ? "ddd" : "own", source, name };
  }
  if (f.declared.has(first)) return { kind: "own", source: "", name };
  // Unbound: an unrelated library the file opens rules out the names it gives; a DDD library opened whole
  // gives the names it has, and any other is the project's own.
  if (open.unrelatedAll || open.unrelated.has(name)) return { kind: "unrelated", source: "", name };
  for (const [source, gives] of open.ddd) if (gives.has(name)) return { kind: "ddd", source, name };
  return { kind: "own", source: "", name };
}

/** A declared type's role from its markers and bases: of several, the first in `ORDER`. */
function roleOf(d: Decl, f: File, open: Open, work: Work): Found | null {
  let best: Found | null = null;
  const offer = (role: Role, src: Source, signal: string) => {
    if (src.kind === "unrelated" || (best && ORDER.indexOf(best.role) <= ORDER.indexOf(role))) return;
    best = { role, confidence: src.kind === "ddd" ? "high" : "medium", signal };
  };
  // A marker or base kept as a signal is a name, as a declared one is.
  for (const m of d.markers) {
    if (!m.every((p) => NAME.test(p))) continue;
    const src = resolve(m, f, open, work);
    if (f.group === "python") {
      const last = m.at(-1)!;
      if (m.length > 1 && Object.hasOwn(PROTEAN, last)) offer(PROTEAN[last]!, { ...src, kind: open.protean ? "ddd" : "own" }, `@${m.join(".")}`);
      else if (m.length === 1 && src.name === "aggregate" && matches(src.source, "eventsourcing.domain")) offer("aggregate-root", src, "@aggregate");
      continue;
    }
    const table = f.group === "jvm" ? JVM_MARKERS : f.group === "js" ? JS_MARKERS : null;
    const hit = table && Object.hasOwn(table, src.name) ? table[src.name]! : null;
    if (hit && (!hit[1] || src.source.startsWith("org.jmolecules"))) offer(hit[0], src, `@${src.name}`);
  }
  for (const b of d.bases) {
    const src = resolve(b, f, open, work);
    if (!NAME.test(src.name)) continue;
    const role = baseRole(src.name);
    const only = Object.hasOwn(ONLY_FROM, src.name) ? ONLY_FROM[src.name]! : null;
    if (role && (!only || src.source.startsWith(only))) offer(role, src, src.name);
  }
  return best;
}
