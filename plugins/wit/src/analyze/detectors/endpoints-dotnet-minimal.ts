/**
 * The minimal-API pass of the endpoints-dotnet detector (CODE-19): `MapGet`, `MapPost`, `MapPut`,
 * `MapDelete`, `MapPatch` and `MapMethods` calls, each under the prefixes of the route group its receiver
 * is. One forward walk keeps, for every call's `(`, the value of the call (the prefixes of a group, or the
 * root), and for every name in scope the value assigned to it, so a receiver's value is found in one step:
 * a call chain's last call, or a variable. An expression that is one of several (`c ? x : y`, `x ?? y`)
 * has their value when they agree and no known value when they don't, and a `switch` expression has none,
 * so a route is never given one branch's prefix as a guess. A method declared in the file binds its parameters to the
 * values its calls pass (an extension method's receiver included); the walk repeats, at most five
 * times, until those bindings stop changing, so a group passed down a chain of up to four methods,
 * declared in any order, reaches the calls inside them. Bindings that haven't settled by then (a
 * deeper chain, or a method that passes a group back round to itself) are no prefix: one last walk
 * takes every parameter a call reaches as unknown, so no route is given a guessed prefix. Pure, linear
 * and never throwing.
 */
import { ID, OP, PP, STR, type Tok } from "../code/tokenize.ts";
import { type Ctx, canonical, charge, concatAt, expressionEnd, literal } from "./endpoints-dotnet-strings.ts";
import { type Found, genericStart, isDot, type Method } from "./endpoints-dotnet-structure.ts";

/** A receiver's route prefixes ([""] for the root), or null when a prefix isn't known. */
type Value = string[] | null;
/** What the calls of a method pass to one of its parameters. */
type Binding = { prefixes: string[]; unknown: boolean };
type Bindings = Map<string, Map<number, Binding>>;
/** A block, or an expression-bodied method (`arrow`), with the method it is the body of. */
type Frame = { id: number; paren: number; arrow: boolean; fn: string; pending: { name: string; paren: number; at: number } | null };
/** An open `(`: the depth inside it, and the file-local method it calls with its arguments' values. */
type Open = { at: number; paren: number; call: { name: string; shift: number; start: number; values: Value[] } | null };
/** Where an expression forks: the token that ends a branch before a `:` or `??`, or -1 for a `switch`. */
type Fork = { at: number; end: number };

/** The route methods and the HTTP method each maps (`MapMethods`: the ones it lists). */
const MAP_VERBS = new Map([["MapGet", "GET"], ["MapPost", "POST"], ["MapPut", "PUT"], ["MapDelete", "DELETE"], ["MapPatch", "PATCH"], ["MapMethods", ""]]);
const ROOT: Value = [""];
const PASSES = 5;
const MAX_LIST = 16;
const METHODS_REACH = 256;
const VERB = /^[A-Za-z]+$/;

/** The minimal-API endpoints of the file, given the methods with a body the structure pass found and where every method declaration's parameters open (no call). */
export function readMinimal(C: Ctx, methods: Method[], decls: Set<number>): Found[] {
  if (!mapsAny(C)) return [];
  const bodies = new Map<number, Method>();
  /** Each declared method's name, and whether a method of that name is an extension method (its first parameter is `this`). */
  const byName = new Map<string, boolean>();
  for (const m of methods) {
    bodies.set(m.body, m);
    byName.set(m.name, byName.get(m.name) || !!m.params[0]?.self);
  }
  let bound: Bindings = new Map();
  for (let pass = 0; pass < PASSES; pass++) {
    const next: Bindings = new Map();
    const out = walk(C, bodies, byName, decls, bound, next);
    if (same(C, next, bound)) return out;
    bound = next;
  }
  return walk(C, bodies, byName, decls, unsettled(C, bound), new Map());
}

/** Bindings that take every parameter a call reaches as unknown. */
function unsettled(C: Ctx, b: Bindings): Bindings {
  const out: Bindings = new Map();
  for (const [name, params] of b) {
    const each = new Map<number, Binding>();
    for (const k of params.keys()) {
      C.work.n++;
      each.set(k, { prefixes: [], unknown: true });
    }
    out.set(name, each);
  }
  return out;
}

/** Whether the file calls a `Map…` route method on a receiver at all: when it doesn't, there is nothing to walk for. */
function mapsAny(C: Ctx): boolean {
  const { toks } = C;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k === ID && MAP_VERBS.has(t.t) && isDot(toks[i - 1]) && toks[i + 1]?.t === "(") return true;
  }
  return false;
}

/** One walk: the endpoints under the bindings `bound`, recording in `next` what this walk's calls bind. */
function walk(C: Ctx, bodies: Map<number, Method>, byName: Map<string, boolean>, decls: Set<number>, bound: Bindings, next: Bindings): Found[] {
  const { toks } = C;
  const found: Found[] = [];
  const frames: Frame[] = [{ id: 0, paren: 0, arrow: false, fn: "", pending: null }];
  const open: boolean[] = [true];
  const vars = new Map<string, { v: Value; frame: number }[]>();
  const calls = new Map<number, Value>();
  const match = new Map<number, number>();
  const forks = new Map<number, Fork[]>();
  const opens: Open[] = [];
  let paren = 0;

  const lookup = (name: string): Value => {
    const list = vars.get(name);
    while (list?.length && !open[list[list.length - 1]!.frame]) {
      C.work.n++;
      list.pop();
    }
    return list?.length ? list[list.length - 1]!.v : ROOT;
  };
  const bind = (name: string, v: Value) => {
    const frame = frames[frames.length - 1]!.id;
    (vars.get(name) ?? vars.set(name, []).get(name)!).push({ v, frame });
  };
  /** The value of the expression that ends at `j`: the call a `)` closes, or a variable. */
  const valueAt = (j: number): Value => {
    if (toks[j]?.t === "!") j--;
    const t = toks[j];
    if (t?.k === OP && t.t === ")") {
      const o = match.get(j) ?? -1;
      return calls.has(o) ? calls.get(o)! : ROOT;
    }
    if (t?.k === ID && !isDot(toks[j - 1])) return lookup(t.t);
    return ROOT;
  };
  /**
   * The value of the expression from `since` to `end` at depth `depth`: its last token's, or, when it
   * forks, the value every branch has (null when they differ or a `switch` picks one). The forks read
   * are dropped, so each is read once.
   */
  const valueOf = (depth: number, since: number, end: number): Value => {
    let v = valueAt(end);
    const list = forks.get(depth);
    while (list?.length && list[list.length - 1]!.at >= since) {
      C.work.n++;
      const f = list.pop()!;
      const w = f.end < 0 ? null : valueAt(f.end);
      if (v !== null && (w === null || w.length !== v.length || w.some((p, k) => p !== v![k]))) v = null;
    }
    return v;
  };
  const fork = (at: number, end: number) => (forks.get(paren) ?? forks.set(paren, []).get(paren)!).push({ at, end });
  const enter = (at: number, arrow: boolean) => {
    const method = bodies.get(at);
    const id = open.length;
    open.push(true);
    frames.push({ id, paren, arrow, fn: method?.fn ?? frames[frames.length - 1]!.fn, pending: null });
    if (method) for (const [k, p] of method.params.entries()) bind(p.name, boundValue(bound, method.name, k));
  };
  const leave = () => {
    const f = frames.pop()!;
    open[f.id] = false;
    return f;
  };

  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k === PP) continue;
    const top = frames[frames.length - 1]!;
    if (t.k === ID) {
      if (t.t === "switch") fork(i, -1);
      if (MAP_VERBS.has(t.t) && isDot(toks[i - 1]) && toks[i + 1]?.t === "(") endpoint(C, i, valueAt(i - 2), top.fn, found);
      continue;
    }
    if (t.k !== OP) continue;
    switch (t.t) {
      case "{":
        enter(i, false);
        break;
      case "}":
        while (frames.length > 1 && frames[frames.length - 1]!.arrow) leave();
        if (frames.length > 1) paren = leave().paren;
        while (opens.length && opens[opens.length - 1]!.paren >= paren) opens.pop();
        break;
      case "=>":
        if (bodies.has(i)) enter(i, true);
        break;
      case ";":
        if (top.pending && top.pending.paren === paren) {
          bind(top.pending.name, valueOf(paren, top.pending.at, i - 1));
          top.pending = null;
        }
        if (top.arrow && top.paren === paren) leave();
        break;
      case "=": {
        const before = toks[i - 2];
        const declares = !before || before.t === "var" || before.k === ID || [">", "?", "]", ";", "{", "}"].includes(before.t);
        if (toks[i - 1]?.k === ID && declares && paren === top.paren) top.pending = { name: toks[i - 1]!.t, paren, at: i };
        break;
      }
      case "(":
        opens.push({ at: i, paren, call: decls.has(i) ? null : callAt(C, i, valueAt, byName, next, calls) });
        paren++;
        break;
      case ")": {
        const o = opens[opens.length - 1];
        if (!o || paren <= top.paren) break;
        opens.pop();
        paren = o.paren;
        match.set(i, o.at);
        if (toks[o.at - 1]?.k !== ID && (forks.get(paren + 1)?.at(-1)?.at ?? -1) > o.at) calls.set(o.at, valueOf(paren + 1, o.at, i - 1));
        if (o.call) {
          if (i > o.call.start) o.call.values.push(valueOf(paren + 1, o.call.start, i - 1));
          for (const [k, v] of o.call.values.entries()) add(C, next, o.call.name, k + o.call.shift, v);
        }
        break;
      }
      case ",": {
        const o = opens[opens.length - 1];
        if (o?.call && paren === o.paren + 1) {
          if (i > o.call.start) o.call.values.push(valueOf(paren, o.call.start, i - 1));
          o.call.start = i + 1;
        }
        break;
      }
      case ":":
        if (toks[i - 1]?.k !== ID || (toks[i - 2]?.t !== "(" && toks[i - 2]?.t !== ",")) fork(i, i - 1);
        break;
      case "??":
        fork(i, i - 1);
        break;
      case "[":
        paren++;
        break;
      case "]":
        if (paren > top.paren && paren > (opens[opens.length - 1]?.paren ?? -1) + 1) paren--;
        break;
    }
  }
  return found;
}

/**
 * The value of the call whose `(` is at `i`, kept in `calls`: `MapGroup` adds its prefix to its
 * receiver's, another method on a receiver passes the receiver's value on, and anything else is the
 * root. A call of a method declared in the file is returned to collect its arguments; an extension
 * call binds its receiver to the method's first parameter now.
 */
function callAt(C: Ctx, i: number, valueAt: (j: number) => Value, byName: Map<string, boolean>, next: Bindings, calls: Map<number, Value>): Open["call"] {
  const { toks } = C;
  let n = i - 1;
  if (toks[n]?.t === ">") n = genericStart(C, n);
  const name = toks[n];
  if (n < 0 || name?.k !== ID) {
    calls.set(i, ROOT);
    return null;
  }
  const dotted = isDot(toks[n - 1]);
  const receiver = dotted ? valueAt(n - 2) : ROOT;
  calls.set(i, name.t === "MapGroup" && dotted ? group(C, receiver, i + 1) : receiver);
  const extension = byName.get(name.t);
  if (extension === undefined) return null;
  const shift = dotted && extension ? 1 : 0;
  if (shift) add(C, next, name.t, 0, receiver);
  return { name: name.t, shift, start: i + 1, values: [] };
}

/** A receiver's prefixes each joined to the prefix at `from` (the first argument of a `MapGroup`), or null when either isn't known. */
function group(C: Ctx, receiver: Value, from: number): Value {
  const prefix = pathAt(C, from);
  if (receiver === null || prefix === null) return null;
  const out: string[] = [];
  for (const p of receiver) {
    if (!charge(C, p.length + prefix.length + 1)) return null;
    out.push(`${p}/${prefix}`);
  }
  return out;
}

/** The path argument starting at `from`: its resolved text when it ends the argument list or is followed by another, else null. */
function pathAt(C: Ctx, from: number): string | null {
  const end = expressionEnd(C, from);
  const after = C.toks[end];
  if (end < 0 || (after && after.t !== "," && after.t !== ")")) return null;
  return concatAt(C, from, end);
}

/** Adds the endpoints of the `Map…` call whose name is at `n`, under its receiver's prefixes. */
function endpoint(C: Ctx, n: number, receiver: Value, fn: string, found: Found[]) {
  const { toks } = C;
  const path = pathAt(C, n + 2);
  if (receiver === null || path === null) return;
  const end = expressionEnd(C, n + 2);
  let verbs = [MAP_VERBS.get(toks[n]!.t)!];
  let handlerAt = end + 1;
  if (!verbs[0]) {
    if (toks[end]?.t !== ",") return;
    const listed = methodsAt(C, end + 1);
    verbs = listed.verbs;
    handlerAt = listed.next + 1;
    if (!verbs.length || toks[listed.next]?.t !== ",") handlerAt = -1;
  } else if (toks[end]?.t !== ",") handlerAt = -1;
  if (!verbs.length) return;
  const handler = handlerAt < 0 ? fn : (handlerName(C, handlerAt) ?? fn);
  for (const p of receiver) {
    const route = canonical(C, `${p}/${path}`);
    if (route === null) continue;
    for (const method of verbs) {
      const key = `${method} ${route}`;
      if (!charge(C, key.length)) return;
      found.push({ at: n, e: { method, path: route, key, handler } });
    }
  }
}

/** The HTTP methods a `MapMethods` list argument names (strings, `HttpMethods.X`, `HttpMethod.X`), and the index of the `,` or `)` that ends it. */
function methodsAt(C: Ctx, from: number): { verbs: string[]; next: number } {
  const { toks } = C;
  const verbs: string[] = [];
  let depth = 0;
  let k = from;
  for (; k < toks.length && k - from < METHODS_REACH; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.t === "(" || t.t === "[" || t.t === "{") depth++;
    else if (t.t === ")" || t.t === "]" || t.t === "}") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && t.t === ",") break;
    let verb: string | null = null;
    if (t.k === STR) verb = literal(C, t);
    else if (t.k === ID && toks[k - 1]?.t === "." && (toks[k - 2]?.t === "HttpMethods" || toks[k - 2]?.t === "HttpMethod")) verb = t.t;
    if (verb && VERB.test(verb) && !verbs.includes(verb.toUpperCase()) && verbs.length < MAX_LIST) verbs.push(verb.toUpperCase());
  }
  return { verbs, next: k };
}

/** A handler passed as a method group at `k` (`GetTodo`, `TodoHandlers.GetTodo`), written as its last two names; null for a lambda or anything else. */
function handlerName(C: Ctx, k: number): string | null {
  const { toks } = C;
  if (toks[k]?.k !== ID) return null;
  const names = [toks[k]!.t];
  for (k++; toks[k]?.t === "." && toks[k + 1]?.k === ID; k += 2) {
    C.work.n++;
    names.push(toks[k + 1]!.t);
  }
  return toks[k]?.t === ")" || toks[k]?.t === "," ? names.slice(-2).join(".") : null;
}

// ---- bindings -------------------------------------------------------------------------------------

/** Records that a call passes `v` to parameter `k` of the methods named `name`. */
function add(C: Ctx, next: Bindings, name: string, k: number, v: Value) {
  const params = next.get(name) ?? next.set(name, new Map()).get(name)!;
  const b = params.get(k) ?? params.set(k, { prefixes: [], unknown: false }).get(k)!;
  if (v === null) b.unknown = true;
  else
    for (const p of v) {
      C.work.n++;
      if (b.prefixes.length < MAX_LIST && !b.prefixes.includes(p)) b.prefixes.push(p);
    }
}

/** What parameter `k` of `name` is bound to: the prefixes its calls pass, null when they pass only unknown ones, the root when none calls it. */
function boundValue(bound: Bindings, name: string, k: number): Value {
  const b = bound.get(name)?.get(k);
  if (!b) return ROOT;
  return b.prefixes.length ? b.prefixes : null;
}

/**
 * Whether two walks bound the same parameters to the same prefixes, in the same order, and the same
 * unknowns. Which parameters a walk binds doesn't depend on the bindings it walks under, so after the
 * first walk both hold the same names and parameters. Each prefix's text was charged when it was built.
 */
function same(C: Ctx, a: Bindings, b: Bindings): boolean {
  if (a.size !== b.size) return false;
  for (const [name, params] of a)
    for (const [k, v] of params) {
      const w = b.get(name)!.get(k)!;
      C.work.n += 1 + v.prefixes.length;
      if (w.unknown !== v.unknown || w.prefixes.length !== v.prefixes.length || v.prefixes.some((p, j) => p !== w.prefixes[j])) return false;
    }
  return true;
}
