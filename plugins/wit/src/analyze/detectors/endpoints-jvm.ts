/**
 * JVM endpoints (CODE-18): Spring MVC and WebFlux annotated controllers in Java and Kotlin, keyed
 * `<METHOD> <resolved path>`, each with its handler `Class.method`. Pure, linear and never throwing; it
 * reads the code scanner's tokens (so comments, strings and text blocks are never code) and keeps only
 * methods, route templates and handler names.
 *
 * - A **controller** is a class annotated `@RestController` or `@Controller` (simple or qualified name).
 *   Its endpoints are the methods directly in its body with `@GetMapping`, `@PostMapping`, `@PutMapping`,
 *   `@DeleteMapping`, `@PatchMapping` or `@RequestMapping`. A nested class is a class of its own, so a
 *   nested controller has its own prefix and a nested non-controller has no endpoints; method bodies,
 *   anonymous classes, top-level functions and every other class (a Feign or HTTP-interface client, a
 *   `@Service`, an `@interface`) have none.
 * - **Paths**: each class-level `@RequestMapping` path joined to each of the method's by one `/`, with a
 *   leading `/` added, as Spring combines them; none given means "" (so both empty is `/`). Paths come
 *   from `value`, `path` or positional arguments, alone or in a Java `{…}`, a Kotlin `[…]` or `arrayOf(…)`.
 *   A `{name:regex}` variable is written `{name}`.
 * - **Methods**: the shortcut's, or `@RequestMapping`'s `method =` list, added to the class-level list;
 *   `ANY` when neither restricts it. A list with items, none of them an HTTP method, maps nothing.
 * - **Constants** (read by `code/jvm-constants.ts`): string literals, and `static final String` fields,
 *   Java interface fields (which are static final) and `const val` constants declared anywhere in the
 *   same file, joined with `+` or (Kotlin) `$NAME` / `${NAME}` templates; a local or a mutable field is
 *   no constant. A name declared twice with different values, a cycle, a call or a text block resolves to
 *   nothing, and so does a path that holds a `${…}` placeholder, `://`, `?` or `#`: such a path gives no
 *   endpoint (its siblings still do).
 * - **Linear work**: every token is visited a bounded number of times, constant chains resolve at most
 *   32 deep and once each, and the text all constants, joins and keys build is capped at a multiple of the input.
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { ID, lex, OP, type Tok, type Work } from "../code/tokenize.ts";
import { type Constants, concat, readConstants } from "../code/jvm-constants.ts";

export type Endpoint = { method: string; path: string; key: string; handler: string };

const SHORTCUTS = new Map([["GetMapping", "GET"], ["PostMapping", "POST"], ["PutMapping", "PUT"], ["DeleteMapping", "DELETE"], ["PatchMapping", "PATCH"]]);
const HTTP = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE"]);
const CONTROLLERS = new Set(["RestController", "Controller"]);
/** Words that may stand between a declaration's annotations and what they annotate. */
const MODIFIERS = new Set(
  "public private protected internal static final abstract open sealed data inner enum annotation companion value inline suspend override lateinit const synchronized default strictfp native transient volatile operator infix tailrec external actual expect"
    .split(" "),
);
/** Kotlin: a class header that reaches one of these has no body. */
const HEADER_ENDS = new Set(["fun", "val", "var"]);
const HANDLER_REACH = 64;

/** One annotation: its simple name and its arguments, split at top-level commas. */
type Annotation = { name: string; args: Tok[][] };
/** What a mapping annotation says: its paths ("" for none) and HTTP methods (empty: no restriction). */
type Mapping = { paths: string[]; methods: string[] };
/** A class being read: whether it is a controller and its class-level mapping. */
type Klass = { name: string; controller: boolean; mapping: Mapping | null };
/** A class header read but not yet opened: its name, its annotations and the bracket depth it is at. */
type Header = { name: string; annotations: Annotation[]; paren: number };
/** An open brace: the class whose body it is (null for any other block) and the bracket depth outside it. */
type Frame = { klass: Klass | null; paren: number };

/** What the passes share: the tokens, the text, the constants and the step and text budgets (keys are charged to it too). */
type Ctx = Constants;

/** The Spring endpoints declared in a Java or Kotlin file, in the order written. */
export function jvmEndpoints(file: string, text: string, work: Work = { n: 0 }): Endpoint[] {
  const language = languageOf(file);
  if (language !== "java" && language !== "kotlin") return [];
  const src = typeof text === "string" ? text : "";
  const toks = lex(src, SPECS[language]!.lex, work).toks;
  return readClasses(readConstants(toks, src, language === "kotlin", work));
}

// ---- the structure pass ---------------------------------------------------------------------------

/** Walks the tokens once: annotations, class headers and bodies, and the endpoints of controller members. */
function readClasses(C: Ctx): Endpoint[] {
  const { toks } = C;
  const out: Endpoint[] = [];
  const stack: Frame[] = [{ klass: null, paren: 0 }];
  let paren = 0;
  let pending: Annotation[] = [];
  let header = null as Header | null;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    const top = stack[stack.length - 1]!;
    if (t.k === OP && t.t === "@") {
      const read = readAnnotation(C, i);
      if (read.annotation) pending.push(read.annotation);
      i = read.next - 1;
      continue;
    }
    if (t.k === ID) {
      if (paren === top.paren && isClassKeyword(C, i)) {
        header = { name: nameOf(toks[i + 1]), annotations: pending, paren };
        pending = [];
        continue;
      }
      if (MODIFIERS.has(t.t)) continue;
      if (header?.paren === paren && HEADER_ENDS.has(t.t)) header = null;
    }
    if (pending.length) {
      if (top.klass?.controller) endpointsOf(C, top.klass, pending, i, out);
      pending = [];
    }
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[") paren++;
    else if ((t.t === ")" || t.t === "]") && paren > top.paren) paren--;
    else if (t.t === "{") {
      const opens = header?.paren === paren ? header : null;
      stack.push({ klass: opens && klassOf(C, opens.name, opens.annotations), paren });
      if (opens) header = null;
    } else if (t.t === "}" && stack.length > 1) {
      paren = stack.pop()!.paren;
      if (header && header.paren >= paren) header = null;
    } else if (t.t === ";" && header?.paren === paren) header = null;
  }
  return out;
}

/** Whether the word at `i` starts a class, interface, object, enum or record declaration. */
function isClassKeyword(C: Ctx, i: number): boolean {
  const { toks } = C;
  const prev = toks[i - 1]?.t;
  if (prev === "." || prev === "::") return false;
  const next = toks[i + 1];
  switch (toks[i]!.t) {
    case "class":
    case "interface":
      return true;
    case "object":
      return C.kotlin;
    case "enum":
      return next?.t !== "class";
    case "record":
      return !C.kotlin && next?.k === ID && (toks[i + 2]?.t === "(" || toks[i + 2]?.t === "<");
    default:
      return false;
  }
}

/** A declared name, without Kotlin's backticks ("" when the token is no name). */
function nameOf(t: Tok | undefined): string {
  if (t?.k !== ID) return "";
  return t.t.startsWith("`") ? t.t.slice(1, -1) : t.t;
}

/** A class from its annotations: a controller or not, and its class-level `@RequestMapping`. */
function klassOf(C: Ctx, name: string, annotations: Annotation[]): Klass {
  const controller = annotations.some((a) => CONTROLLERS.has(a.name));
  const request = controller ? annotations.find((a) => a.name === "RequestMapping") : undefined;
  return { name, controller, mapping: request ? mappingOf(C, request) : { paths: [""], methods: [] } };
}

/**
 * The annotation at `i` (an `@`) and the index after it: its name (the last part of a qualified one,
 * after a Kotlin use-site target such as `get:`) and its arguments. No annotation for `@interface`,
 * Kotlin's `@[…]`, or arguments that never close.
 */
function readAnnotation(C: Ctx, i: number): { annotation: Annotation | null; next: number } {
  const { toks } = C;
  let j = i + 1;
  if (toks[j]?.k === ID && toks[j + 1]?.t === ":" && toks[j + 2]?.k === ID) j += 2;
  if (toks[j]?.k !== ID || toks[j]!.t === "interface") return { annotation: null, next: i + 1 };
  let name = toks[j]!.t;
  for (j++; toks[j]?.t === "." && toks[j + 1]?.k === ID; j += 2) {
    C.work.n++;
    name = toks[j + 1]!.t;
  }
  if (toks[j]?.t !== "(") return { annotation: { name, args: [] }, next: j };
  const args: Tok[][] = [];
  let arg: Tok[] = [];
  let depth = 1;
  for (let k = j + 1; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && (t.t === "(" || t.t === "[" || t.t === "{")) depth++;
    else if (t.k === OP && (t.t === ")" || t.t === "]" || t.t === "}")) depth--;
    if (depth === 0) {
      if (arg.length) args.push(arg);
      return { annotation: { name, args }, next: k + 1 };
    }
    if (depth === 1 && t.t === ",") {
      args.push(arg);
      arg = [];
    } else arg.push(t);
  }
  return { annotation: null, next: toks.length };
}

/** Adds the endpoints a controller member's mapping annotations declare; the member starts at `at`. */
function endpointsOf(C: Ctx, klass: Klass, annotations: Annotation[], at: number, out: Endpoint[]) {
  let handler: string | null = null;
  for (const a of annotations) {
    if (!SHORTCUTS.has(a.name) && a.name !== "RequestMapping") continue;
    const mine = mappingOf(C, a);
    if (!mine || !klass.mapping) continue;
    handler ??= handlerAt(C, klass, at);
    const methods = [...klass.mapping.methods];
    for (const m of mine.methods) if (!methods.includes(m)) methods.push(m);
    if (!methods.length) methods.push("ANY");
    for (const outer of klass.mapping.paths)
      for (const inner of mine.paths) {
        const cost = outer.length + inner.length + 1;
        if (C.budget < cost) return;
        C.budget -= cost;
        C.work.n += cost;
        const path = routeOf(outer, inner);
        if (path === null) continue;
        for (const method of methods) {
          const key = `${method} ${path}`;
          C.budget -= key.length;
          C.work.n += key.length;
          if (C.budget < 0) return;
          out.push({ method, path, key, handler });
        }
      }
  }
}

/** The member's handler, `Class.method`: the first name called like a function within reach of `at`, or the class alone. */
function handlerAt(C: Ctx, klass: Klass, at: number): string {
  const { toks } = C;
  for (let k = at; k < Math.min(toks.length, at + HANDLER_REACH); k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && (t.t === "{" || t.t === "}" || t.t === ";" || t.t === "=")) break;
    if (t.k === ID && toks[k + 1]?.t === "(") return `${klass.name}.${nameOf(t)}`;
  }
  return klass.name;
}

// ---- mappings and paths ---------------------------------------------------------------------------

/** What a mapping annotation maps, or null when its method list names no HTTP method. */
function mappingOf(C: Ctx, a: Annotation): Mapping | null {
  const fixed = SHORTCUTS.get(a.name);
  let paths: string[] | null = null;
  const methods: string[] = fixed ? [fixed] : [];
  let listed = 0;
  for (const arg of a.args) {
    const [name, value] = argument(arg);
    if (name === null || name === "value" || name === "path") {
      const list = itemsOf(value);
      if (!list.length) continue;
      paths ??= [];
      for (const item of list) {
        const s = concat(C, item);
        if (s !== null) paths.push(s);
      }
    } else if (name === "method" && !fixed) {
      for (const item of itemsOf(value)) {
        listed++;
        const m = lastName(item);
        if (m !== null && HTTP.has(m) && !methods.includes(m)) methods.push(m);
      }
    }
  }
  if (listed && !methods.length) return null;
  return { paths: paths ?? [""], methods };
}

/** An argument's name and value: `name = value`, or a positional value (null name). */
function argument(arg: Tok[]): [string | null, Tok[]] {
  if (arg.length >= 2 && arg[0]!.k === ID && arg[1]!.t === "=") return [arg[0]!.t, arg.slice(2)];
  return [null, arg];
}

/** The items of an array value (`{…}`, `[…]` or `arrayOf(…)`), or the value as its only item; empty items are dropped. */
function itemsOf(value: Tok[]): Tok[][] {
  const first = value[0]?.t;
  const last = value[value.length - 1]?.t;
  let inner: Tok[];
  if ((first === "{" && last === "}") || (first === "[" && last === "]")) inner = value.slice(1, -1);
  else if (first === "arrayOf" && value[1]?.t === "(" && last === ")") inner = value.slice(2, -1);
  else return [value];
  const items: Tok[][] = [];
  let item: Tok[] = [];
  let depth = 0;
  for (const t of inner) {
    if (t.k === OP && (t.t === "(" || t.t === "[" || t.t === "{")) depth++;
    else if (t.k === OP && (t.t === ")" || t.t === "]" || t.t === "}")) depth--;
    if (depth === 0 && t.t === ",") {
      if (item.length) items.push(item);
      item = [];
    } else item.push(t);
  }
  if (item.length) items.push(item);
  return items;
}

/** The last name of a dotted name (`RequestMethod.GET` is `GET`), or null when the item is anything else. */
function lastName(item: Tok[]): string | null {
  if (item.length % 2 === 0) return null;
  for (let k = 0; k < item.length; k++) if (k % 2 ? item[k]!.t !== "." : item[k]!.k !== ID) return null;
  return item[item.length - 1]!.t;
}

/** A path joined as Spring joins a class's and a method's, `{name:regex}` written `{name}`; null when it can't be a route template. */
function routeOf(outer: string, inner: string): string | null {
  const slash = (p: string) => (p && !p.startsWith("/") ? `/${p}` : p);
  let a = slash(outer);
  const b = slash(inner);
  if (a.endsWith("/") && b.startsWith("/")) a = a.slice(0, -1);
  const path = a + b || "/";
  if (/\$\{|:\/\/|[?#]/.test(path)) return null;
  let out = "";
  let depth = 0;
  let regex = false;
  for (const c of path) {
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 1 && !regex) {
      regex = true;
      continue;
    }
    if (regex && depth === 0) {
      regex = false;
      out += "}";
    } else if (!regex) out += c;
  }
  return out;
}
