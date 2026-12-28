/**
 * DDD roles from conventions (CODE-30): entities, value objects, repositories, and domain and
 * application services, read from one file's folders, file name and declared type names alone, so each is
 * "likely" (roles from base types, decorators and `wit.json` are the `roles` family's, CODE-29). Keyed
 * `<role> <Symbol>`. Pure, linear and never throwing; it reads the code scanner's tokens (so comments and
 * strings are never code) and keeps only declared type names.
 *
 * - **Files.** TypeScript and JavaScript, Python, Java and Kotlin, and C#. A file is read by its path's
 *   words: each folder and the file name without its extension, lower-cased, whole with `.`, `-` and `_`
 *   dropped and split at them (`value-objects` is `valueobjects`, `value` and `objects`; `Ordering.Domain`
 *   is `ordering` and `domain`). Test code (by the rule shared with `roles`, `isTestPath`: a test, spec,
 *   mock, fake or stub folder or file word, `*Test`, `*Tests`, `*Spec` or `*IT` files, `conftest.py`) and generated code (a `generated` or `obj`
 *   folder, `.g.cs`, `.Designer.cs`, `_pb2.py`, `.pb.ts` and other generated names, an auto-generated
 *   header in the first 1,000 characters, or a `@Generated`, `[GeneratedCode]` or `[CompilerGenerated]`
 *   mark) give none.
 * - **Declarations.** Classes, interfaces, TypeScript type aliases, Java and C# records and C# structs;
 *   Python's only at the top level. Enums, Kotlin objects and annotations, `Foo.class`, `Foo::class`,
 *   class expressions and generic `class` constraints declare nothing. A type whose bases name an
 *   exception, error, event, command or enum, a `Fake`, `Mock`, `Stub`, `Spy`, `Dummy` or `Test` name, a
 *   DDD base class (`Entity`, `AggregateRoot`, `ValueObject`, …), a name ending in a non-role word (`Error`,
 *   `Event`, `Command`, `Dto`, `Controller`, `Factory`, `Mapper`, `Context`, `UnitOfWork`, …) or in a past
 *   participle (`OrderPlaced`, an event) has no role.
 * - **Roles**, the first that holds:
 *   1. **repository**: named `*Repository` or `*Repo`, or `*RepositoryAdapter` / `*RepositoryImpl`;
 *   2. a **service** named `*Service` or `*ServiceImpl` (not `*ApiService`, `*HttpService`,
 *      `*ClientService`, `*RestService` or `*GrpcService`): none in a file that uses an HTTP client library
 *      or under a client, http, external, integration, gateway or proxy folder; else a **domain service**
 *      under `domain` and not `application`, and an **application service** anywhere else;
 *   3. **value object**: named `*Id` or `*ID` after a lower-case letter or digit, `*VO` or `*ValueObject`;
 *   4. **application service**: a `*UseCase`, `*Handler`, `*Interactor` or `*Queries` under `application` or
 *      `usecases`;
 *   5. **repository**: a class or interface under a `repositories` or `repository` folder or file;
 *   6. **value object**: a class, record or struct under a `valueobjects` or `vo` folder or file;
 *   7. **domain service**: a class under both `domain` and a `services` folder or file;
 *   8. outside an events, commands, exceptions, errors or DTO folder or file: **entity** for a class named
 *      `*Entity`, or under `domain` (a record, struct, Kotlin data or value class there is a **value
 *      object**), or under an `entities` or `aggregates` folder or a `*.entity` file.
 * - **Linear work**: the tokens are walked once; a declaration's header is read to its body, at most 256
 *   tokens and never into the next declaration; the path is read once and the header check reads at most
 *   1,000 characters.
 * - **Two halves** (History, ARCH-39): `readLikely` is what the text says wherever the file sits (its declared
 *   types that could play a role, by their names, kinds and bases, and whether it uses an HTTP client; none in
 *   generated code), which History's scan pass stores per blob; `likelyRolesAt` is the path's rule over that
 *   read (the folder and file-name words, test and generated paths), applied per request at each file's real
 *   path. `rolesLikely` is the rule over the read at one path.
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { ID, lex, OP, type Tok, type Work } from "../code/tokenize.ts";
import { isTestPath, pathWords } from "../code/path-words.ts";

export type Role = "entity" | "value-object" | "repository" | "domain-service" | "application-service";
export type DeclKind = "class" | "interface" | "type" | "record" | "struct";
export type LikelyRole = { role: Role; symbol: string; kind: DeclKind; line: number; confidence: "likely"; key: string };

const NAME = /^[\p{L}_][\p{L}\p{N}_]{0,127}$/u;
const HEADER_MAX = 256;
const HEAD_CHARS = 1000;

const set = (s: string) => new Set(s.split(" "));
/** The words that declare a type, per language; `enum` is read only to be passed over. */
const DECL: Record<string, Set<string>> = {
  javascript: set("class interface type enum"),
  typescript: set("class interface type enum"),
  python: set("class"),
  java: set("class interface record enum"),
  kotlin: set("class interface"),
  csharp: set("class interface record struct enum"),
};
const KEYWORDS = set(
  "extends implements where of in is as from import export default new class interface record struct object type enum fun val var def return const let function async await static public private protected internal abstract sealed open data value inline partial readonly declare namespace module package this super true false null None",
);
/** A token before `class` that makes it no declaration: a member access, an annotation, or a Kotlin enum, annotation or companion. */
const NOT_AFTER = set(". ?. :: @ enum annotation companion record");
/** A token that continues a header on a new line. */
const HEADER_GOES_ON = set(": , ) > extends implements where with");

const GENERATED_WORDS = set("generated autogenerated obj");
const GENERATED_FILE = /(?:\.g|\.g\.i|\.designer|_pb2|_pb2_grpc|_pb|\.pb|\.generated)\.[^./]+$/;
const GENERATED_HEAD = /auto[- ]?generated|@generated\b|\bdo not edit\b|^[ \t]*(?:\/\/+|#+|\/?\*+)[ \t]*(?:code )?generated (?:by|with|from)\b/im;
/** Marks that put a file's types in generated code, after `@`, `.` or `[`. */
const GENERATED_MARKS = set("Generated GeneratedCode GrpcGenerated CompilerGenerated");

/** Type names that show an HTTP client wherever they appear. */
const HTTP_TYPES = set("HttpClient RestTemplate WebClient RestClient OkHttpClient FeignClient IHttpClientFactory HttpService HttpClientModule Retrofit RestRequest");
/** Library names that show an HTTP client when they aren't a member of something else. */
const HTTP_LIBS = set("axios got fetch requests httpx aiohttp urllib urllib3 urlopen okhttp3 retrofit2 feign RestSharp Refit superagent undici");
/** Words before `fetch` that make it a method being declared, not the HTTP call. */
const DEFINES = set("async function def fun get set");
const CLIENT_DIRS = set("client clients http external integration integrations gateway gateways proxy proxies");

const BASE_NAMES = set("Entity BaseEntity IEntity AggregateRoot Aggregate IAggregateRoot ValueObject DomainEvent Event Enumeration");
const TEST_DOUBLE = /^(?:Fake|Mock|Stub|Spy|Dummy|Test)(?=\p{Lu})/u;
const NON_ROLE =
  /(?:Error|Exception|Event|Command|Query|Dto|DTO|Request|Response|ViewModel|Controller|Module|Config|Configuration|Options|Settings|Mapper|Factory|Builder|Mother|Fixture|Fixtures|Test|Tests|Spec|Specs|Mock|Fake|Stub|Spy|Listener|Subscriber|Middleware|Extensions|Context|Snapshot|Migration|Schema|Validator|Serializer|Client|Api|UnitOfWork|Bus)$/;
/** The last word a past participle (`Placed`, `Ended`), as events are named; not `Seed` or `Shed`. */
const PAST = /\p{Lu}\p{Ll}+[^e\P{Ll}]ed$/u;
const BAD_BASE = /(?:Exception|Error|Event|Command|Enum|Enumeration)$/;
const REPOSITORY = /[\p{L}\p{N}_](?:Repository|Repo)$|Repository(?:Adapter|Impl)$/u;
const SERVICE = /[\p{L}\p{N}_](?:Service|ServiceImpl)$/u;
const NOT_A_SERVICE = /(?:Api|Http|Client|Rest|Grpc)Service(?:Impl)?$/;
const VALUE = /[\p{Ll}\p{N}](?:Id|ID|VO|Vo|ValueObject)$/u;
const APP_CLASS = /[\p{L}\p{N}_](?:UseCase|Handler|Interactor|Queries)$/u;
const ENTITY_NAME = /[\p{L}\p{N}_]Entity$/u;

/** What a file's path says: its words (folders and file name), its folders' words, and whether it is test or generated code. */
type Place = { words: Set<string>; dirs: Set<string>; skip: boolean };

function placeOf(path: string, work: Work): Place {
  const p = pathWords(path, work);
  const words = new Set(p.words);
  const dirs = new Set(p.dirs);
  const skip = isTestPath(p) || [...GENERATED_WORDS].some((w) => dirs.has(w)) || GENERATED_FILE.test(p.file.toLowerCase());
  return { words, dirs, skip };
}

/** A declared type, its header's facts, before its role is given. */
type Decl = { name: string; kind: DeclKind; line: number; valueLike: boolean; badBase: boolean };
/** A declared type that could play a role wherever its file sits: its name, kind, line, and whether it is value-like. */
export type LikelyDecl = Omit<Decl, "badBase">;
/** What a file's text says for its likely roles, wherever it sits (see the header). */
export type LikelyRead = { http: boolean; decls: LikelyDecl[] };

/** A path's language and place when its types are read for roles: a class language's, neither test nor generated code. */
function placeAt(path: unknown, work: Work): Place | null {
  const file = typeof path === "string" ? path : "";
  const language = languageOf(file);
  if (!language || !DECL[language]) return null;
  const place = placeOf(file, work);
  return place.skip ? null : place;
}

/** The DDD roles a file's types likely play, in declaration order, each key once. `work` counts steps for the linear-work tests. */
export function rolesLikely(path: string, text: string, work: Work = { n: 0 }): LikelyRole[] {
  const place = placeAt(path, work);
  return place ? rolesIn(place, readLikely(path, text, work)) : [];
}

/** The rule over a stored read at `path`, a file's real path (History's, per request): rolesLikely's answer for that text there. */
export function likelyRolesAt(path: string, read: LikelyRead, work: Work = { n: 0 }): LikelyRole[] {
  const place = placeAt(path, work);
  return place ? rolesIn(place, read) : [];
}

/** What a text says for its likely roles at `path`'s language, wherever it sits (see the header): nothing outside the class languages or in generated code. */
export function readLikely(path: string, text: string, work: Work = { n: 0 }): LikelyRead {
  const none: LikelyRead = { http: false, decls: [] };
  const language = languageOf(typeof path === "string" ? path : "");
  const decl = language ? DECL[language] : undefined;
  if (!language || !decl) return none;
  const src = typeof text === "string" ? text : "";
  const head = src.slice(0, HEAD_CHARS);
  work.n += head.length;
  if (GENERATED_HEAD.test(head)) return none;
  const toks = lex(src, SPECS[language]!.lex, work).toks;

  let http = false;
  let generated = false;
  const decls: Decl[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.k !== ID) continue;
    const prev = toks[i - 1]?.t ?? "";
    if (HTTP_TYPES.has(t.t) || (HTTP_LIBS.has(t.t) && prev !== "." && prev !== "?." && !(t.t === "fetch" && DEFINES.has(prev)))) http = true;
    if (GENERATED_MARKS.has(t.t) && (prev === "@" || prev === "." || prev === "[")) generated = true;
    if (decl.has(t.t)) {
      const d = declAt(toks, i, language, work);
      if (d) decls.push(d);
    }
  }
  if (generated) return none;
  const kept = decls.filter((d) => !noRole(d)).map(({ badBase: _, ...d }) => d);
  return { http: kept.length > 0 && http, decls: kept };
}

/** The roles a read's types play at a place, each key once. */
function rolesIn(place: Place, read: LikelyRead): LikelyRole[] {
  const out: LikelyRole[] = [];
  const seen = new Set<string>();
  for (const d of read.decls) {
    const role = roleOf(d, place, read.http);
    if (!role) continue;
    const key = `${role} ${d.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ role, symbol: d.name, kind: d.kind, line: d.line, confidence: "likely", key });
  }
  return out;
}

/** The type the declaring word at `i` declares, with its header read; null when it declares none. */
function declAt(toks: Tok[], i: number, language: string, work: Work): Decl | null {
  const t = toks[i]!;
  const prev = toks[i - 1]?.t ?? "";
  if (NOT_AFTER.has(prev) || t.t === "enum") return null;
  if (language === "python" && t.col !== 0) return null;
  let at = i + 1;
  let kind: DeclKind = t.t === "interface" ? "interface" : t.t === "type" ? "type" : t.t === "record" ? "record" : t.t === "struct" ? "struct" : "class";
  // C#'s `record struct X` and `record class X`.
  if (kind === "record" && (toks[at]?.t === "struct" || toks[at]?.t === "class")) at++;
  const nameTok = toks[at];
  if (!nameTok || nameTok.k !== ID || KEYWORDS.has(nameTok.t) || !NAME.test(nameTok.t)) return null;
  work.n += nameTok.t.length;
  // A TypeScript alias is `type Name =` or `type Name<…> =` at the start of a statement.
  if (kind === "type" && ((!["", "export", "declare", ";", "}", "{"].includes(prev) && !t.bol) || (toks[at + 1]?.t !== "=" && toks[at + 1]?.t !== "<"))) return null;
  const valueLike = kind === "record" || kind === "struct" || (language === "kotlin" && (prev === "data" || prev === "value" || prev === "inline"));
  return { name: nameTok.t, kind, line: nameTok.line, valueLike, badBase: kind !== "type" && badBases(toks, at, language, work) };
}

/** Whether the header after the name at `at` names a base that is an exception, error, event, command or enum. */
function badBases(toks: Tok[], at: number, language: string, work: Work): boolean {
  const python = language === "python";
  const decl = DECL[language]!;
  let depth = 0;
  let angle = 0;
  let bad = false;
  for (let j = at + 1; j < toks.length && j <= at + HEADER_MAX; j++) {
    work.n++;
    const u = toks[j]!;
    if (u.k === OP) {
      if (depth === 0 && (u.t === "{" || u.t === ";" || (python && u.t === ":") || (!python && u.t === "=" ))) break;
      if (u.t === "(" || u.t === "[") depth++;
      else if ((u.t === ")" || u.t === "]") && depth > 0) depth--;
      else if (u.t === "<") angle++;
      else if (u.t === ">" && angle > 0) angle--;
      continue;
    }
    if (u.bol && (python || (depth === 0 && !HEADER_GOES_ON.has(u.t)))) break;
    // A declaring word ends the header: at the top level always, and inside an unclosed `(` or `[` when a name follows it.
    if (u.k === ID && decl.has(u.t) && (depth === 0 || toks[j + 1]?.k === ID)) break;
    if (u.k === ID && angle === 0 && depth === (python ? 1 : 0) && BAD_BASE.test(u.t)) bad = true;
  }
  return bad;
}

const any = (words: Set<string>, ...of: string[]) => of.some((w) => words.has(w));

/** Whether a declared type plays no role wherever it sits: by its bases or the words in its name. */
const noRole = (d: Decl) => d.badBase || TEST_DOUBLE.test(d.name) || BASE_NAMES.has(d.name) || NON_ROLE.test(d.name) || PAST.test(d.name);

/** The role a declared type that could play one likely plays where it is, or null. */
function roleOf(d: LikelyDecl, place: Place, http: boolean): Role | null {
  const { name, kind } = d;
  const w = place.words;
  const domain = w.has("domain");
  const application = any(w, "application", "usecases", "usecase");
  if (REPOSITORY.test(name)) return "repository";
  if (SERVICE.test(name)) {
    if (NOT_A_SERVICE.test(name) || http || any(place.dirs, ...CLIENT_DIRS)) return null;
    return domain && !application ? "domain-service" : "application-service";
  }
  if (VALUE.test(name)) return "value-object";
  const classLike = kind === "class" || kind === "record" || kind === "struct";
  if (application && APP_CLASS.test(name) && kind !== "type") return "application-service";
  if (kind === "type") return null;
  if ((kind === "class" || kind === "interface") && any(w, "repositories", "repository", "repos")) return "repository";
  if (!classLike) return null;
  if (any(w, "valueobjects", "valueobject", "vo", "vos")) return "value-object";
  if (domain && any(w, "services", "service")) return "domain-service";
  if (any(w, "events", "event", "commands", "command", "exceptions", "exception", "errors", "error", "dto", "dtos")) return null;
  if (ENTITY_NAME.test(name)) return "entity";
  if (domain) return d.valueLike ? "value-object" : "entity";
  if (any(w, "entities", "entity", "aggregates", "aggregate", "aggregatesmodel")) return "entity";
  return null;
}
