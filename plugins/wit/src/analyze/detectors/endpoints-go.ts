/**
 * Go endpoints (CODE-20): gin and net/http routes read from one Go file, keyed `<METHOD> <resolved
 * path>`, each with its handler's name. Pure, linear and never throwing; it reads the code scanner's
 * tokens (so comments and strings are never code) and keeps only methods, route templates and handler
 * names.
 *
 * - A file is read when it imports `github.com/gin-gonic/gin` or `net/http` (by any alias; a dot or blank
 *   import is not read) and isn't a `_test.go` file.
 * - A **router** is `gin.Default()`, `gin.New()`, `http.NewServeMux()`, `&http.ServeMux{}` or
 *   `http.DefaultServeMux`; a gin router's `Group(prefix, …)`; or a variable, parameter or struct field
 *   declared `*gin.Engine`, `*gin.RouterGroup`, `gin.IRouter`, `gin.IRoutes` or `(*)http.ServeMux`.
 *   Variables are bound in their block (`:=` declares, `=` rebinds); a field is a router wherever reached.
 * - **Routes**: gin's verb methods, `Any` (`ANY`), `Handle(method, path)` and `Match([]string{…}, path)`;
 *   a mux's (or the default mux's) `HandleFunc` and `Handle`, whose pattern `[METHOD ][host]/path` gives
 *   its method or `ANY`, the host dropped.
 * - **Mounts**: a function or method declared once in the file with a router parameter is mounted at each
 *   router a call in the file passes there (with none, the parameter is a root); `Handle(p, h)` whose
 *   handler is a router, bare or wrapped in calls such as `http.StripPrefix(prefix, …)`, mounts it at the
 *   stripped prefix and is no endpoint itself.
 * - **Paths** join as gin joins them (one `/` between, a trailing `/` kept); gin's `:name` and `*name`
 *   and net/http's `{name...}` are written `{name}` and `{$}` is dropped. A path is literals, same-file
 *   `const` strings and `http.Method*` names joined with `+`; anything else, or a path holding `://`, an
 *   `@` before its first `/`, `?` or `#`, gives no endpoint.
 * - **Linear work**: brackets are matched once, every chain and argument list is read once, constants
 *   resolve at most 32 deep and once each, router paths are memoised and at most 64 per router, and the
 *   text all constants, paths and keys build is capped at a multiple of the input.
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { ID, lex, OP, STR, type Tok, type Work } from "../code/tokenize.ts";

export type Endpoint = { method: string; path: string; key: string; handler: string };

type Kind = "gin" | "mux";
type Range = [number, number];
/** A router: its kind, its own prefix (null when it can't be read) and the routers it is reached through (none: a root). */
type Node = { kind: Kind; prefix: string | null; ups: Node[]; paths?: string[]; busy?: boolean };
/** A route registered on a router, in source order; a `Handle` may turn out to mount its handler instead. */
type Reg = { node: Node; methods: string[]; path: string | null; handler: Range | null; mount: Range | null; mounted: boolean };
/** A chain of selectors and calls read from its first token: where it ends and the router it is, if any. */
type Chain = { end: number; node: Node | null };
/** A block scope: the names it declared and the bracket depth outside it. */
type Frame = { names: string[]; paren: number };
/** A signature read but not yet opened: its named parameters and the line its body must open on. */
type Pending = { line: number; params: [string, Node | null][] };

type Ctx = {
  toks: Tok[];
  text: string;
  work: Work;
  /** Characters left for resolved constants, paths and keys. */
  budget: number;
  /** For each bracket, the index of its partner (-1 when it has none). */
  match: Int32Array;
  gin: string | null;
  http: string | null;
  consts: Map<string, Range[]>;
  values: Map<string, string | null>;
  busy: Set<string>;
  depth: number;
  /** Names declared with a router type anywhere in the file, as struct fields are. */
  fields: Map<string, Kind>;
  fieldNodes: Map<string, Node>;
  defaultMux: Node | null;
  scope: Map<string, (Node | null)[]>;
  chains: Map<number, Chain>;
  regs: Reg[];
  calls: { name: string; open: number }[];
  /** Each function's parameters by position (a router's node, else null); null when declared twice. */
  decls: Map<string, (Node | null)[] | null>;
};

const GIN_PATH = "github.com/gin-gonic/gin";
const HTTP_PATH = "net/http";
const VERBS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const GIN_TYPES = new Set(["Engine", "RouterGroup", "IRouter", "IRoutes"]);
const HTTP_METHODS = new Map(
  ["Get", "Head", "Post", "Put", "Patch", "Delete", "Connect", "Options", "Trace"].map((m) => [`Method${m}`, m.toUpperCase()]),
);
const METHOD = /^[A-Z]{1,20}$/;
const OPEN_OF = new Map([[")", "("], ["]", "["], ["}", "{"]]);
const ENDS = new Set([";", ")", "]", "}", ","]);
const ESCAPES = new Map([["a", "\x07"], ["b", "\b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"], ["v", "\v"]]);
const KEYWORDS = SPECS.go!.keywords;
const MAX_DEPTH = 32;
const MAX_PATHS = 64;

/** The gin and net/http endpoints registered in a Go file, in the order written. */
export function goEndpoints(file: string, text: string, work: Work = { n: 0 }): Endpoint[] {
  if (languageOf(file) !== "go" || file.endsWith("_test.go")) return [];
  const src = typeof text === "string" ? text : "";
  const toks = lex(src, SPECS.go!.lex, work).toks;
  const C: Ctx = {
    toks, text: src, work, budget: 4 * src.length + 4096, match: matchBrackets(toks, work), gin: null, http: null, consts: new Map(), values: new Map(),
    busy: new Set(), depth: 0, fields: new Map(), fieldNodes: new Map(), defaultMux: null, scope: new Map(), chains: new Map(), regs: [], calls: [], decls: new Map(),
  };
  readImports(C);
  if (C.gin === null && C.http === null) return [];
  readDeclarations(C);
  walk(C);
  link(C);
  return emit(C);
}

// ---- the passes -----------------------------------------------------------------------------------

/** Each bracket's partner, matched by kind; a closer that doesn't close the innermost open bracket is ignored. */
function matchBrackets(toks: Tok[], work: Work): Int32Array {
  const match = new Int32Array(toks.length).fill(-1);
  const open: number[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[" || t.t === "{") open.push(i);
    else if (OPEN_OF.has(t.t) && toks[open[open.length - 1]!]?.t === OPEN_OF.get(t.t)) {
      const at = open.pop()!;
      match[at] = i;
      match[i] = at;
    }
  }
  return match;
}

/** The names gin and net/http are imported as. */
function readImports(C: Ctx) {
  const { toks, match } = C;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    if (!isWord(C, i, "import")) continue;
    const open = i + 1;
    if (toks[open]?.t === "(" && match[open]! > open) {
      for (let k = open + 1; k < match[open]!; k++) if (toks[k]!.k === STR) importSpec(C, k, open);
      i = match[open]!;
    } else if (toks[open]?.k === STR) importSpec(C, open, i);
    else if (toks[open + 1]?.k === STR) importSpec(C, open + 1, i);
  }
}

/** One import: its path at `k`, with the alias before it on the same line (after `floor`). */
function importSpec(C: Ctx, k: number, floor: number) {
  const path = literal(C, C.toks[k]!);
  const prev = C.toks[k - 1]!;
  const alias = k - 1 > floor && prev.line === C.toks[k]!.line && (prev.k === ID || prev.t === ".") ? prev.t : null;
  if (alias === "_" || alias === ".") return;
  if (path === GIN_PATH) C.gin = alias ?? "gin";
  else if (path === HTTP_PATH) C.http = alias ?? "http";
}

/** String constants, and the names declared with a router type (struct fields among them). */
function readDeclarations(C: Ctx) {
  const { toks, match } = C;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k !== ID || toks[i - 1]?.t === ".") continue;
    if (t.t === "const") {
      const open = i + 1;
      if (toks[open]?.t === "(" && match[open]! > open) {
        for (let k = open + 1; k < match[open]!; ) {
          C.work.n++;
          const starts = k === open + 1 || toks[k]!.line > toks[k - 1]!.end || toks[k - 1]!.t === ";";
          k = toks[k]!.k === ID && starts ? constEntry(C, k, match[open]!) : k + 1;
        }
      } else if (toks[open]?.k === ID) i = constEntry(C, open, toks.length) - 1;
    } else if (!KEYWORDS.has(t.t)) {
      const type = routerType(C, i + 1);
      if (type && !C.fields.has(t.t)) C.fields.set(t.t, type.kind);
    }
  }
}

/** One `NAME [string] = expr` constant at `k`; returns the index after it. */
function constEntry(C: Ctx, k: number, limit: number): number {
  const { toks } = C;
  let j = k + 1;
  if (toks[j]?.k === ID && toks[j]!.t === "string") j++;
  if (j >= limit || toks[j]!.t !== "=") return k + 1;
  const end = expressionEnd(C, j + 1, limit);
  const name = toks[k]!.t;
  const ranges = C.consts.get(name);
  if (ranges) ranges.push([j + 1, end]);
  else C.consts.set(name, [[j + 1, end]]);
  return end;
}

/** Where an expression starting at `j` ends: a new line not after `+`, or a separator at its own level. */
function expressionEnd(C: Ctx, j: number, limit: number): number {
  const { toks, match } = C;
  let k = j;
  while (k < limit) {
    const t = toks[k]!;
    if (k > j && t.line > toks[k - 1]!.end && toks[k - 1]!.t !== "+") break;
    if (t.k === OP && ENDS.has(t.t)) break;
    C.work.n++;
    k = t.k === OP && match[k]! > k ? match[k]! + 1 : k + 1;
  }
  return k;
}

/** The router type `[*]pkg.Name` at `k`, if it is one. */
function routerType(C: Ctx, k: number): { kind: Kind; end: number } | null {
  const { toks } = C;
  const j = toks[k]?.t === "*" ? k + 1 : k;
  const pkg = toks[j];
  const name = toks[j + 2];
  if (pkg?.k !== ID || toks[j + 1]?.t !== "." || name?.k !== ID) return null;
  if (pkg.t === C.gin && GIN_TYPES.has(name.t)) return { kind: "gin", end: j + 3 };
  if (pkg.t === C.http && name.t === "ServeMux") return { kind: "mux", end: j + 3 };
  return null;
}

/** Walks the tokens once: scopes, signatures, bindings, chains and the routes they register. */
function walk(C: Ctx) {
  const { toks } = C;
  const frames: Frame[] = [{ names: [], paren: 0 }];
  const pending = new Map<number, Pending>();
  let paren = 0;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    const top = frames[frames.length - 1]!;
    if (t.k === ID) {
      if (toks[i - 1]?.t === ".") continue;
      if (t.t === "func") {
        const sig = signature(C, i);
        if (sig) pending.set(paren, sig);
      } else if (t.t === "var") {
        const type = toks[i + 1]?.k === ID ? routerType(C, i + 2) : null;
        if (type) declare(C, top, toks[i + 1]!.t, root(type.kind));
      } else if (!KEYWORDS.has(t.t)) chain(C, i);
      continue;
    }
    if (t.k !== OP) continue;
    if (t.t === ":=" || t.t === "=") assign(C, i, t.t === ":=", top);
    else if (t.t === "(" || t.t === "[") paren++;
    else if ((t.t === ")" || t.t === "]") && paren > top.paren) pending.delete(paren--);
    else if (t.t === "{") {
      const sig = pending.get(paren);
      pending.delete(paren);
      const frame: Frame = { names: [], paren };
      frames.push(frame);
      if (sig?.line === t.line) for (const [name, node] of sig.params) declare(C, frame, name, node);
    } else if (t.t === "}" && frames.length > 1) {
      const frame = frames.pop()!;
      for (const name of frame.names) C.scope.get(name)!.pop();
      paren = frame.paren;
    }
  }
}

/** A `func` at `i`: its parameters (to bind in its body) and, when it has a name, its declaration. */
function signature(C: Ctx, i: number): Pending | null {
  const { toks, match } = C;
  let j = i + 1;
  if (toks[j]?.t === "(" && match[j]! > j && toks[match[j]! + 1]?.k === ID && /^[([]$/.test(toks[match[j]! + 2]?.t ?? "")) j = match[j]! + 1;
  let name: string | null = null;
  if (toks[j]?.k === ID) {
    name = toks[j]!.t;
    C.chains.set(j, { end: j + 1, node: null });
    j++;
    if (toks[j]?.t === "[" && match[j]! > j) j = match[j]! + 1;
  }
  if (toks[j]?.t !== "(" || match[j]! < j) return null;
  const params = parameters(C, j);
  if (name !== null) C.decls.set(name, C.decls.has(name) ? null : params.map((p) => p[1]));
  return { line: toks[match[j]!]!.end, params: params.filter((p): p is [string, Node | null] => p[0] !== null) };
}

/** A parameter list's names and routers by position; a name without a type takes the next one's. */
function parameters(C: Ctx, open: number): [string | null, Node | null][] {
  const { toks } = C;
  const out: [string | null, Node | null][] = [];
  let kind: Kind | null = null;
  const items = args(C, open);
  for (let p = items.length - 1; p >= 0; p--) {
    const [s, e] = items[p]!;
    const named = toks[s]!.k === ID;
    if (named && e - s >= 2) {
      const type = routerType(C, s + 1);
      kind = type?.end === e ? type.kind : null;
    }
    out.push([named ? toks[s]!.t : null, named && kind ? root(kind) : null]);
  }
  return out.reverse();
}

/** `name := expr` or `name = expr` at `q`: binds the name to the router the expression is, or to none. */
function assign(C: Ctx, q: number, define: boolean, frame: Frame) {
  const { toks } = C;
  const lhs = toks[q - 1];
  const before = toks[q - 2]?.t;
  if (lhs?.k !== ID || before === "." || before === ",") return;
  const s = toks[q + 1]?.t === "&" ? q + 2 : q + 1;
  let node: Node | null = null;
  if (toks[s]?.k === ID && !KEYWORDS.has(toks[s]!.t)) {
    const c = chain(C, s);
    const next = toks[c.end];
    if (!next || next.line > toks[c.end - 1]!.end || ENDS.has(next.t)) node = c.node;
  }
  const stack = C.scope.get(lhs.t);
  if (!define && stack?.length) stack[stack.length - 1] = node;
  else declare(C, frame, lhs.t, node);
}

function declare(C: Ctx, frame: Frame, name: string, node: Node | null) {
  const stack = C.scope.get(name);
  if (stack) stack.push(node);
  else C.scope.set(name, [node]);
  frame.names.push(name);
}

const root = (kind: Kind): Node => ({ kind, prefix: "", ups: [] });

/**
 * The chain of selectors and calls that starts at `i` (read once): the router it ends as, if any. On
 * the way it registers routes and groups, and notes calls that may hand a router to a function.
 */
function chain(C: Ctx, i: number): Chain {
  const memo = C.chains.get(i);
  if (memo) return memo;
  const { toks, match } = C;
  const first = toks[i]!.t;
  let pkg = first === C.gin ? "gin" : first === C.http ? "http" : null;
  let node = pkg ? null : (C.scope.get(first)?.at(-1) ?? null);
  let j = i + 1;
  if (toks[j]?.t === "(" && match[j]! > j) {
    C.calls.push({ name: first, open: j });
    pkg = null;
    node = null;
    j = match[j]! + 1;
  }
  while (toks[j]?.t === "." && toks[j + 1]?.k === ID) {
    C.work.n++;
    const member = toks[j + 1]!.t;
    const open = j + 2;
    const call = toks[open]?.t === "(" && match[open]! > open;
    j = call ? match[open]! + 1 : open;
    if (pkg === "gin") node = call && (member === "Default" || member === "New") ? root("gin") : null;
    else if (pkg === "http") {
      if (member === "ServeMux" && toks[open]?.t === "{" && match[open]! > open) {
        node = root("mux");
        j = match[open]! + 1;
      } else node = httpMember(C, member, call ? open : -1);
    } else if (node) node = call ? routerCall(C, node, member, open) : null;
    else {
      if (call) C.calls.push({ name: member, open });
      const field = call ? undefined : C.fields.get(member);
      node = field ? fieldNode(C, member, field) : null;
    }
    pkg = null;
  }
  const out = { end: j, node };
  C.chains.set(i, out);
  return out;
}

/** `http.<member>`, called at `open` (or -1): a new mux, the default mux, or a route on the default mux. */
function httpMember(C: Ctx, member: string, open: number): Node | null {
  if (open < 0) return member === "DefaultServeMux" ? defaultMux(C) : null;
  if (member === "NewServeMux") return root("mux");
  if (member === "HandleFunc" || member === "Handle") routerCall(C, defaultMux(C), member, open);
  return null;
}

function defaultMux(C: Ctx): Node {
  return (C.defaultMux ??= root("mux"));
}

function fieldNode(C: Ctx, name: string, kind: Kind): Node {
  let node = C.fieldNodes.get(name);
  if (!node) C.fieldNodes.set(name, (node = root(kind)));
  return node;
}

/** `router.<member>(…)` called at `open`: registers a route or makes a group; the router the chain goes on with, if any. */
function routerCall(C: Ctx, node: Node, member: string, open: number): Node | null {
  const a = args(C, open);
  if (node.kind === "mux") {
    if (member === "HandleFunc" || member === "Handle") muxRoute(C, node, a, member === "Handle");
    return null;
  }
  if (member === "Group") return { kind: "gin", prefix: a[0] ? ginPath(evalString(C, a[0])) : null, ups: [node] };
  if (member === "Use") return node;
  if (VERBS.has(member) || member === "Any") ginRoute(C, node, [member === "Any" ? "ANY" : member], a, 0);
  else if (member === "Handle") ginRoute(C, node, a[0] ? [methodOf(C, a[0])].filter((m) => m !== null) : [], a, 1);
  else if (member === "Match") ginRoute(C, node, a[0] ? methodList(C, a[0]) : [], a, 1);
  else return null;
  return node;
}

function ginRoute(C: Ctx, node: Node, methods: string[], a: Range[], at: number) {
  const path = a[at] ? ginPath(evalString(C, a[at])) : null;
  if (path === null || !methods.length) return;
  C.regs.push({ node, methods, path, handler: a.length > at + 1 ? a[a.length - 1]! : null, mount: null, mounted: false });
}

function muxRoute(C: Ctx, node: Node, a: Range[], handle: boolean) {
  const pattern = a[0] ? muxPattern(evalString(C, a[0])) : null;
  const mount = handle && a[1] ? a[1] : null;
  if (!pattern && !mount) return;
  C.regs.push({ node, methods: [pattern?.method ?? "ANY"], path: pattern?.path ?? null, handler: a[1] ?? null, mount, mounted: false });
}

/** A method named by a string expression: an upper-case token, else null. */
function methodOf(C: Ctx, r: Range): string | null {
  const v = evalString(C, r);
  return v !== null && METHOD.test(v) ? v : null;
}

/** `[]string{…}`: the methods it names that can be read. */
function methodList(C: Ctx, [s, e]: Range): string[] {
  const { toks, match } = C;
  if (toks[s]!.t !== "[" || toks[s + 1]?.t !== "]" || toks[s + 2]?.t !== "string" || toks[s + 3]?.t !== "{" || match[s + 3]! !== e - 1) return [];
  return args(C, s + 3).map((r) => methodOf(C, r)).filter((m) => m !== null);
}

/** The top-level arguments of the bracket opened at `open`, as token ranges. */
function args(C: Ctx, open: number): Range[] {
  const { toks, match } = C;
  const close = match[open]!;
  const out: Range[] = [];
  let s = open + 1;
  for (let k = open + 1; k < close; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && t.t === ",") {
      out.push([s, k]);
      s = k + 1;
    } else if (match[k]! > k) k = match[k]!;
  }
  if (s < close) out.push([s, close]);
  return out;
}

// ---- mounts and paths -----------------------------------------------------------------------------

/** Mounts each function parameter at the routers its calls pass, and each Handle's router handler under its router. */
function link(C: Ctx) {
  for (const { name, open } of C.calls) {
    const params = C.decls.get(name);
    if (!params) continue;
    const a = args(C, open);
    for (let p = 0; p < params.length && p < a.length; p++) {
      const v = valueOf(C, a[p]!);
      if (params[p] && v) params[p]!.ups.push(v);
    }
  }
  for (const reg of C.regs) {
    const m = reg.mount && mountOf(C, reg.mount, 0);
    if (!m) continue;
    m.node.ups.push({ kind: m.node.kind, prefix: m.prefix, ups: [reg.node] });
    reg.mounted = true;
  }
}

/** The router an argument is, when the whole argument is one chain (or its address). */
function valueOf(C: Ctx, [s, e]: Range): Node | null {
  const start = C.toks[s]?.t === "&" ? s + 1 : s;
  const c = C.chains.get(start);
  return c && c.end === e ? c.node : null;
}

/** A handler that is a router, alone or as the last argument of wrapping calls: the router and the prefix StripPrefix takes off. */
function mountOf(C: Ctx, r: Range, depth: number): { node: Node; prefix: string | null } | null {
  const { toks, match } = C;
  C.work.n++;
  const v = valueOf(C, r);
  if (v) return { node: v, prefix: "" };
  const [s, e] = r;
  if (depth >= MAX_DEPTH || toks[s]!.k !== ID) return null;
  let k = s + 1;
  while (toks[k]?.t === "." && toks[k + 1]?.k === ID) k += 2;
  let open = k;
  if (toks[open]?.t !== "(" || match[open]! < open) return null;
  while (toks[match[open]! + 1]?.t === "(" && match[match[open]! + 1]! > match[open]!) open = match[open]! + 1;
  if (match[open]! + 1 !== e) return null;
  const a = args(C, open);
  const inner = a.length ? mountOf(C, a[a.length - 1]!, depth + 1) : null;
  if (!inner) return null;
  const strip = open === k && k === s + 3 && toks[s]!.t === C.http && toks[s + 2]!.t === "StripPrefix";
  if (!strip) return inner;
  const raw = a.length === 2 ? evalString(C, a[0]!) : null;
  const prefix = raw === null || unsafe(raw) || inner.prefix === null ? null : join(raw, inner.prefix);
  return { node: inner.node, prefix };
}

/** The paths a router is reached at (memoised, at most 64): its prefix under each of its ups', or alone for a root. */
function pathsOf(C: Ctx, node: Node, depth: number): string[] {
  if (node.paths) return node.paths;
  if (node.busy || depth > MAX_DEPTH || node.prefix === null) return [];
  node.busy = true;
  const out = new Set<string>();
  const add = (base: string) => {
    if (C.budget < 0) return;
    const p = join(base, node.prefix!);
    C.work.n += p.length + 1;
    C.budget -= p.length;
    if (C.budget >= 0) out.add(p);
  };
  if (!node.ups.length) add("");
  for (const up of node.ups) {
    for (const base of pathsOf(C, up, depth + 1)) if (out.size < MAX_PATHS) add(base);
  }
  node.busy = false;
  return (node.paths = [...out]);
}

/** The endpoints of every route that isn't a mount, in source order, within the text cap. */
function emit(C: Ctx): Endpoint[] {
  const out: Endpoint[] = [];
  for (const reg of C.regs) {
    if (reg.mounted || reg.path === null) continue;
    const handler = reg.handler ? handlerName(C, reg.handler) : "";
    for (const base of pathsOf(C, reg.node, 0)) {
      const path = join(base, reg.path) || "/";
      for (const method of reg.methods) {
        C.work.n += path.length + 1;
        C.budget -= 2 * path.length + method.length + 1;
        if (C.budget < 0) return out;
        out.push({ method, path, key: `${method} ${path}`, handler });
      }
    }
  }
  return out;
}

/** A handler that is a name or selector (`h`, `h.List`), else "". */
function handlerName(C: Ctx, [s, e]: Range): string {
  if ((e - s) % 2 === 0) return "";
  let name = "";
  for (let k = s; k < e; k++) {
    const t = C.toks[k]!;
    if ((k - s) % 2 ? t.t !== "." : t.k !== ID) return "";
    name += t.t;
  }
  return name;
}

/** Joins a prefix and a path as gin does: one `/` between, a trailing `/` kept. */
function join(a: string, b: string): string {
  return b ? `${a}/${b}`.replace(/\/{2,}/g, "/") : a;
}

/** A path that holds a URL, user info, a query or a fragment. */
function unsafe(raw: string): boolean {
  const at = raw.indexOf("@");
  const slash = raw.indexOf("/");
  return raw.includes("://") || /[?#]/.test(raw) || (at >= 0 && (slash < 0 || at < slash));
}

/** A gin path with `:name` and `*name` written `{name}`; null when it can't be a route. */
function ginPath(raw: string | null): string | null {
  if (raw === null || unsafe(raw)) return null;
  return raw.split("/").map((seg) => (seg.length > 1 && (seg[0] === ":" || seg[0] === "*") ? `{${seg.slice(1)}}` : seg)).join("/");
}

/** A net/http pattern `[METHOD ][host]/path`: its method (null for any) and path, `{name...}` written `{name}` and `{$}` dropped. */
function muxPattern(raw: string | null): { method: string | null; path: string } | null {
  if (raw === null) return null;
  const space = raw.search(/[ \t]/);
  const method = space < 0 ? null : raw.slice(0, space);
  const rest = space < 0 ? raw : raw.slice(space + 1).replace(/^[ \t]+/, "");
  const slash = rest.indexOf("/");
  if ((method !== null && !METHOD.test(method)) || slash < 0 || unsafe(rest)) return null;
  return { method, path: rest.slice(slash).replace(/\{([^{}]*)\.\.\.\}/g, "{$1}").replaceAll("{$}", "") };
}

// ---- strings and constants ------------------------------------------------------------------------

/** A string expression: literals, constants and `http.Method*` names joined with `+`; null for anything else. */
function evalString(C: Ctx, [s, e]: Range, depth = 0): string | null {
  const { toks, match } = C;
  if (depth > MAX_DEPTH || s >= e) return null;
  let out = "";
  for (let k = s; k < e; ) {
    C.work.n++;
    const t = toks[k]!;
    const next = k + 1 < e ? toks[k + 1] : undefined;
    let part: string | null = null;
    if (t.k === STR) part = literal(C, t);
    else if (t.t === "(" && match[k]! > k && match[k]! < e) {
      part = evalString(C, [k + 1, match[k]!], depth + 1);
      k = match[k]!;
    } else if (t.k === ID && next?.t === "." && t.t === C.http && k + 2 < e) {
      part = HTTP_METHODS.get(toks[k + 2]!.t) ?? null;
      k += 2;
    } else if (t.k === ID && next?.t !== "." && next?.t !== "(") part = constant(C, t.t);
    if (part === null) return null;
    out += part;
    C.work.n += part.length;
    C.budget -= part.length;
    if (C.budget < 0) return null;
    k++;
    if (k < e && (toks[k]!.t !== "+" || ++k === e)) return null;
  }
  return out;
}

/** A constant's value: null when it isn't a string constant, is declared twice with different values, or is cyclic or too deep. */
function constant(C: Ctx, name: string): string | null {
  const known = C.values.get(name);
  if (known !== undefined) return known;
  const exprs = C.consts.get(name);
  if (!exprs || C.busy.has(name) || C.depth >= MAX_DEPTH) return null;
  C.busy.add(name);
  C.depth++;
  let value: string | null | undefined;
  for (const r of exprs) {
    const v = r[0] < r[1] ? evalString(C, r) : null;
    value = v === null || (value !== undefined && v !== value) ? null : v;
    if (value === null) break;
  }
  C.depth--;
  C.busy.delete(name);
  C.values.set(name, value!);
  return value!;
}

/** A string literal's value: escapes decoded, raw strings as written (without carriage returns); null for a rune or an unclosed string. */
function literal(C: Ctx, t: Tok): string | null {
  const raw = C.text.slice(t.at, t.to);
  C.work.n += raw.length;
  if (raw[0] === "`") return raw.length > 1 && raw.endsWith("`") ? raw.slice(1, -1).replaceAll("\r", "") : null;
  if (raw.length < 2 || raw[0] !== '"' || !raw.endsWith('"')) return null;
  const body = raw.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; ) {
    const c = body[i]!;
    if (c !== "\\") {
      out += c;
      i++;
      continue;
    }
    if (i + 1 >= body.length) return null;
    const [s, next] = escape(body, i + 1);
    out += s;
    i = next;
  }
  return out;
}

/** The escape whose letter is at `j` (after the backslash): its text and the index after it. */
function escape(body: string, j: number): [string, number] {
  const c = body[j]!;
  const width = c === "x" ? 2 : c === "u" ? 4 : c === "U" ? 8 : 0;
  if (width) {
    const hex = body.slice(j + 1, j + 1 + width);
    const code = parseInt(hex, 16);
    return hex.length === width && /^[0-9a-fA-F]+$/.test(hex) && code <= 0x10ffff ? [String.fromCodePoint(code), j + 1 + width] : [c, j + 1];
  }
  const octal = body.slice(j, j + 3);
  if (/^[0-7]{3}$/.test(octal)) return [String.fromCharCode(parseInt(octal, 8)), j + 3];
  return [ESCAPES.get(c) ?? c, j + 1];
}

function isWord(C: Ctx, i: number, word: string): boolean {
  const t = C.toks[i]!;
  return t.k === ID && t.t === word && C.toks[i - 1]?.t !== ".";
}
