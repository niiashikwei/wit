// Finding functions in the token stream. Brace languages: one pass over the tokens trying each language's
// finders (listed in languages.ts) at every token; a finder recognises one way a function starts (`function`,
// an arrow, a keyword such as `fn`, a body brace after a signature) and records it. Python: `def` and
// indentation. The shared helpers (matching brackets, names before a parameter list, where an expression
// body ends) live here once. Pure; every walk is bounded, so the work stays linear.
import type { Spec } from "./languages.ts";
import { ID, OP, STR, type Tok, type Work } from "./tokenize.ts";

/** A function found in the token stream: where its header starts, its name token, its parameter group
 *  (or single unparenthesised parameter), where its body starts, and its last token. */
export type Fn = { name: string; head: number; nameIdx: number; open: number; close: number; single: number; body: number; end: number };

/** What the finders share for one file. */
export type Ctx = {
  toks: Tok[];
  match: Int32Array;
  n: number;
  T: (i: number) => Tok;
  work: Work;
  spec: Spec;
  fns: Fn[];
  /** Body braces a finder took, so the body-brace finder leaves them alone. */
  claimed: Uint8Array;
  /** TypeScript: end of a `type X = ...` or `interface X {...}` region, where nothing is a function. */
  typeEnd: number;
  /** Column of the first token on the line of each token. */
  lineCol: Int32Array;
  /** exprEnd's answers by start position (-2: none yet), and the column each was for. */
  memo: Int32Array;
  memoCol: Int32Array;
};

/** One way a function starts, tried at token i: true when token i is its trigger (found or not). */
export type Finder = (c: Ctx, i: number) => boolean;

const ANON = "(anonymous)";
const NO_BODY = new Set("; } ) ] =".split(" "));
const ARROW_WALL = new Set("= ; { } , (".split(" "));
const RETURN_TYPE_END = new Set("> ] ?".split(" "));
const STOP = new Set("class interface enum struct union namespace module extends implements new return else do try finally export import package record object impl trait type case default typedef extern".split(" "));
const DECL = new Set("class struct record interface enum new extends implements @ . function".split(" "));
const TRAILER_PUNCT = new Set(": :: < > , . & && * | ? [ ] ->".split(" "));
const TRAILER_KW = new Set("noexcept throw requires __attribute__ decltype alignas".split(" "));
const TS_TYPES = new Set("void never unknown any string number boolean bigint symbol object".split(" "));
const TYPE_FOLLOW = new Set("; , ) | & > ] = [ < {".split(" "));
const TYPE_LEAD = new Set("export declare ; }".split(" "));
const KT_GOES_ON = new Set("{ = : where".split(" "));
const KT_CARRIES = new Set(": , .".split(" "));

/** Brace languages: every function the language's finders recognise, in source order. */
export function findBrace(toks: Tok[], match: Int32Array, spec: Spec, T: (i: number) => Tok, work: Work): Fn[] {
  const c = context(toks, match, spec, T, work);
  for (let i = 0; i < c.n; i++) {
    work.n++;
    if (i <= c.typeEnd) continue;
    for (const find of spec.finders) if (find(c, i)) break;
  }
  return c.fns.sort((a, b) => a.head - b.head);
}

function context(toks: Tok[], match: Int32Array, spec: Spec, T: (i: number) => Tok, work: Work): Ctx {
  const n = toks.length;
  const lineCol = new Int32Array(n);
  for (let i = 0, col = 0; i < n; i++) {
    work.n++;
    if (toks[i]!.bol) col = toks[i]!.col;
    lineCol[i] = col;
  }
  return { toks, match, n, T, work, spec, fns: [], claimed: new Uint8Array(n), typeEnd: -1, lineCol, memo: new Int32Array(n).fill(-2), memoCol: new Int32Array(n) };
}

/** The last token of a group opened at `open` (the end of the file when unmatched). */
const end = (c: Ctx, open: number) => (c.match[open]! >= 0 ? c.match[open]! : c.n - 1);

/** The name token before `(` at o, skipping a generic list `<...>`; -1 when there is none. */
function nameBefore(c: Ctx, o: number): number {
  const T = c.T;
  let p = o - 1;
  if (T(p).t === ">") {
    let depth = 0;
    for (let steps = 0; p >= 0 && steps < 64; p--, steps++) {
      c.work.n++;
      if (T(p).t === ">") depth++;
      else if (T(p).t === "<" && --depth === 0) break;
    }
    p--;
  }
  return T(p).k === ID ? p : -1;
}

/** Last token of an expression body starting at s: stops before a closer, `;` or `,` outside brackets,
 *  or a new line starting at or left of column col. Bracket groups are jumped over, and every position a
 *  scan passed remembers the answer, so chains of arrows (`a => b => c`) stay linear. */
function exprEnd(c: Ctx, s: number, col: number): number {
  const seen: number[] = [];
  let r = c.n - 1;
  for (let j = s; j < c.n; j++) {
    c.work.n++;
    const t = c.toks[j]!;
    if (j > s && t.bol && t.col <= col) { r = j - 1; break; }
    if (c.memo[j] !== -2 && c.memoCol[j] === col) { r = c.memo[j]!; break; }
    seen.push(j);
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[" || t.t === "{") {
      if (c.match[j]! < 0) break;
      j = c.match[j]!;
    } else if (t.t === ")" || t.t === "]" || t.t === "}" || t.t === ";" || t.t === ",") { r = j - 1; break; }
  }
  for (const p of seen) { c.memo[p] = r; c.memoCol[p] = col; }
  return r;
}

/** The name an anonymous function takes from `name =` or `key:` before position k; `typed`: TypeScript's
 *  `name: Type =` names it too. */
function inferName(c: Ctx, k: number, typed: boolean): string {
  const T = c.T;
  let p = k - 1;
  if (T(p).t === "async") p--;
  const eq = T(p).t;
  if (eq !== "=" && eq !== ":") return ANON;
  const annotated = eq === "=" && typed ? annotatedName(c, p) : null;
  if (annotated) return annotated;
  return T(p - 1).k === ID ? T(p - 1).t : ANON;
}

/** TypeScript: the `name` of `name: Type =` with the `=` at p; null when there is none. */
function annotatedName(c: Ctx, p: number): string | null {
  const T = c.T;
  let depth = 0;
  for (let q = p - 1, steps = 0; q > 0 && steps < 32; q--, steps++) {
    c.work.n++;
    const t = T(q).t;
    if (t === ">" || t === ")" || t === "]") depth++;
    else if (t === "<" || t === "(" || t === "[") depth--;
    else if (depth === 0 && (t === ";" || t === "{" || t === "}" || t === "=" || t === ",")) break;
    else if (depth === 0 && t === ":" && T(q - 1).k === ID) return T(q - 1).t;
  }
  return null;
}

// ---------------------------------------------------------------- JavaScript and TypeScript

/** TypeScript: `type X = ...` and `interface X {...}` regions hold types, never functions. */
export const tsTypeRegion: Finder = (c, i) => {
  const { T } = c;
  const t = c.toks[i]!;
  if (t.k !== ID || (t.t !== "type" && t.t !== "interface") || T(i + 1).k !== ID || !(TYPE_LEAD.has(T(i - 1).t) || t.bol)) return false;
  if (t.t === "interface") {
    let j = i + 1;
    while (j < c.n && c.toks[j]!.t !== "{") { c.work.n++; j++; }
    c.typeEnd = j < c.n ? end(c, j) : c.n - 1;
  } else c.typeEnd = exprEnd(c, i + 1, t.col);
  return true;
};

/** `function name(...) {` and `function (...) {` (named from `x =` or `key:`). */
export const jsFunction = (typed: boolean): Finder => (c, i) => {
  const { T, match } = c;
  const t = c.toks[i]!;
  if (t.k !== ID || t.t !== "function") return false;
  let j = i + 1;
  if (T(j).t === "*") j++;
  const nameIdx = T(j).k === ID ? j++ : -1;
  const name = nameIdx >= 0 ? T(nameIdx).t : inferName(c, i, typed);
  while (j < c.n && j < i + 64 && T(j).t !== "(") j++;
  if (T(j).t !== "(" || match[j]! < 0) return true;
  const close = match[j]!;
  const body = bodyAfter(c, close);
  if (body < 0) return true;
  c.claimed[body] = 1;
  c.fns.push({ name, head: i, nameIdx, open: j, close, single: -1, body, end: end(c, body) });
  return true;
};

/** The `{` opening a body after a parameter list closing at `close`; -1 when a declaration ends first. */
function bodyAfter(c: Ctx, close: number): number {
  for (let b = close + 1; b < c.n && b < close + 200; b++) {
    c.work.n++;
    const u = c.T(b).t;
    if (u === "{") return b;
    if (NO_BODY.has(u)) break;
  }
  return -1;
}

/** Arrow functions `(a) => ...`, `a => ...`; `typed`: TypeScript return types `(a): T =>`, and the arrows of
 *  function types (`=> void`) left out. */
export const jsArrow = (typed: boolean): Finder => (c, i) => {
  if (c.toks[i]!.t !== "=>") return false;
  const g = arrowParams(c, i, typed);
  if ((g.open < 0 && g.single < 0) || (typed && typeArrow(c, i))) return true;
  const start = g.open >= 0 ? g.open : g.single;
  const name = inferName(c, start, typed);
  const f = { name, head: start, nameIdx: -1, open: g.open, close: g.close, single: g.single, body: i + 1 };
  if (c.T(i + 1).t === "{") {
    c.claimed[i + 1] = 1;
    c.fns.push({ ...f, end: end(c, i + 1) });
  } else c.fns.push({ ...f, end: Math.max(i, exprEnd(c, i + 1, c.lineCol[start]!)) });
  return true;
};

/** The parameters of the arrow at i: a group (open, close) or a single name (open and single -1: none). */
function arrowParams(c: Ctx, i: number, typed: boolean): { open: number; close: number; single: number } {
  const p = i - 1;
  if (c.T(p).t === ")") return { open: c.match[p]!, close: p, single: -1 };
  const close = typed ? returnTypeParams(c, p) : -1;
  const open = close >= 0 ? c.match[close]! : -1;
  if (open >= 0) return { open, close, single: -1 };
  return { open: -1, close: -1, single: c.T(p).k === ID ? p : -1 };
}

/** TypeScript return type `(a): T | null =>`: walks back from p to the `)` followed by `:`; -1 when none. */
function returnTypeParams(c: Ctx, p: number): number {
  const T = c.T;
  let depth = 0;
  for (let q = p, steps = 0; q > 0 && steps < 40 && !(depth === 0 && ARROW_WALL.has(T(q).t)); q--, steps++) {
    c.work.n++;
    const u = T(q).t;
    if (depth === 0 && u === ")" && T(q + 1).t === ":") return q;
    if (u === ">" || u === "]") depth++;
    else if (u === "<" || u === "[") depth--;
  }
  return -1;
}

/** TS: `=> void`, `=> Promise<T>`: the arrow of a function type, not a function. */
function typeArrow(c: Ctx, i: number): boolean {
  const u = c.T(i + 1);
  const v = c.T(i + 2);
  if (u.k !== ID) return false;
  if (TS_TYPES.has(u.t)) return v.t !== "(" && v.t !== ".";
  return /^[A-Z]/.test(u.t) && v.line === u.line && TYPE_FOLLOW.has(v.t);
}

// ---------------------------------------------------------------- languages with a function keyword

/** How a language with a function keyword reads a function: the keyword; its header (the name token and
 *  the parameter group's `(`, or null for none); whether a line break between the parameters and the
 *  body ends the declaration there; and whether `= expression` is a body (Kotlin). */
export type KeywordRules = {
  kw: string;
  header: (c: Ctx, i: number) => { nameIdx: number; open: number } | null;
  lineBreakEnds: (u: Tok, p: Tok) => boolean;
  exprBody: boolean;
};

/** Go: `func (r T) Name[T any](...)`: the receiver and type parameters skipped. */
export function goHeader(c: Ctx, i: number): { nameIdx: number; open: number } | null {
  const { T, match } = c;
  let j = i + 1;
  if (T(j).t === "(" && match[j]! > 0 && T(match[j]! + 1).k === ID && (T(match[j]! + 2).t === "(" || T(match[j]! + 2).t === "[")) j = match[j]! + 1;
  const nameIdx = T(j).k === ID ? j++ : -1;
  if (T(j).t === "[" && match[j]! > 0) j = match[j]! + 1;
  return T(j).t === "(" ? { nameIdx, open: j } : null;
}

/** Rust and Kotlin: the last name before the first `(` outside `<...>`; null for `fun interface` and when a
 *  `{ ; = }` comes first; `named`: a `(` straight after the keyword is a function type (Rust's `fn(i32)`). */
export const angleHeader = (named: boolean) => (c: Ctx, i: number): { nameIdx: number; open: number } | null => {
  const T = c.T;
  if (T(i + 1).t === "interface") return null;
  let nameIdx = -1;
  let angle = 0;
  for (let j = i + 1, steps = 0; j < c.n && steps < 64; j++, steps++) {
    c.work.n++;
    const u = T(j);
    if (u.t === "<") angle++;
    else if (u.t === ">") angle--;
    else if (angle === 0 && u.t === "(") return named && j === i + 1 ? null : { nameIdx, open: j };
    else if (u.t === "{" || u.t === ";" || u.t === "=" || u.t === "}") break;
    else if (angle === 0 && u.k === ID) nameIdx = j;
  }
  return null;
};

/** Kotlin: a line break ends a declaration unless the next line goes on with `{ = : where` or the line
 *  ended with `: , .`. */
export const kotlinLineBreak = (u: Tok, p: Tok) => !KT_GOES_ON.has(u.t) && !KT_CARRIES.has(p.t);

/** `func`, `fn`, `fun`: name, the parameter list, then a body `{` (or Kotlin's `= expression`). */
export const keywordFunction = (rules: KeywordRules): Finder => (c, i) => {
  const t = c.toks[i]!;
  if (t.k !== ID || t.t !== rules.kw) return false;
  const f = keywordFn(c, i, rules);
  if (f) {
    if (c.T(f.body - 1).t !== "=") c.claimed[f.body] = 1;
    c.fns.push(f);
  }
  return true;
};

/** The function a keyword at i starts; null for declarations and function types. */
function keywordFn(c: Ctx, i: number, rules: KeywordRules): Fn | null {
  const h = rules.header(c, i);
  if (!h || c.match[h.open]! < 0) return null;
  const close = c.match[h.open]!;
  const head = { name: h.nameIdx >= 0 ? c.T(h.nameIdx).t : ANON, head: i, nameIdx: h.nameIdx, open: h.open, close, single: -1 };
  const body = keywordBody(c, i, close, rules);
  return body ? { ...head, ...body } : null;
}

/** Where the body after the parameter list (closing at `close`) starts and ends; null when there is none. */
function keywordBody(c: Ctx, i: number, close: number, rules: KeywordRules): { body: number; end: number } | null {
  const { T, match } = c;
  for (let b = close + 1, steps = 0; b < c.n && steps < 200; b++, steps++) {
    c.work.n++;
    const u = T(b);
    const p = T(b - 1);
    if (u.line > p.end && rules.lineBreakEnds(u, p)) return null;
    const group = u.t === "(" || u.t === "[" || (u.t === "{" && (p.t === "interface" || p.t === "struct"));
    if (group) {
      if (match[b]! < 0) return null;
      b = match[b]!;
    } else if (u.t === "{") return { body: b, end: end(c, b) };
    else if (u.t === "=" && rules.exprBody) return { body: b + 1, end: Math.max(b, exprEnd(c, b + 1, c.lineCol[i]!)) };
    else if (NO_BODY.has(u.t)) return null;
  }
  return null;
}

// ---------------------------------------------------------------- C-family bodies

/** C#: expression-bodied members `int F(int x) => x * 2;`. */
export const exprBodied: Finder = (c, i) => {
  const T = c.T;
  if (c.toks[i]!.t !== "=>" || T(i - 1).t !== ")") return false;
  const o = c.match[i - 1]!;
  const nm = o < 0 ? -1 : nameBefore(c, o);
  const pv = T(nm - 1);
  if (nm >= 0 && !c.spec.control.has(T(nm).t) && (pv.k === ID || RETURN_TYPE_END.has(pv.t))) {
    c.fns.push({ name: T(nm).t, head: nm, nameIdx: nm, open: o, close: i - 1, single: -1, body: i + 1, end: Math.max(i, exprEnd(c, i + 1, -1)) });
  }
  return true;
};

/** How a body brace is told from other braces: `initLists`, C++ and C# constructor initializer lists
 *  `) : a(x), b{y} {` (and `a{x}` after `,` or `:` is brace initialisation, not a body); `stringTrailers`,
 *  TypeScript's literal return types (`(): "a" | "b" {`). */
export type BodyRules = { initLists: boolean; stringTrailers: boolean };

/** A `{` after a signature: walks back over a trailer (return type, qualifiers) to `name(...)`. */
export const bodyBrace = (rules: BodyRules): Finder => (c, i) => {
  const T = c.T;
  const t = c.toks[i]!;
  if (t.t !== "{" || t.k !== OP || c.claimed[i]) return false;
  if (rules.initLists && T(i - 1).k === ID && (T(i - 2).t === "," || T(i - 2).t === ":")) return true;
  let j = i - 1;
  for (let steps = 0; j >= 0 && steps < 64; steps++) {
    c.work.n++;
    const u = c.toks[j]!;
    if (u.t === ")" && u.k === OP) {
      j = signature(c, i, j, rules);
      if (j < 0) break;
      continue;
    }
    if (u.k === ID ? STOP.has(u.t) : !(TRAILER_PUNCT.has(u.t) || (u.k === STR && rules.stringTrailers))) break;
    j--;
  }
  return true;
};

/** The parameter list closing at j before the body at i: records the function and returns -1, or returns
 *  where to walk on from (before a trailer keyword such as `noexcept(...)`), or -1 having found none. */
function signature(c: Ctx, i: number, j: number, rules: BodyRules): number {
  const T = c.T;
  const o = c.match[j]!;
  const nm = o < 0 ? -1 : nameBefore(c, o);
  if (nm < 0) return -1;
  const w = T(nm).t;
  if (TRAILER_KW.has(w)) return nm - 1;
  if (c.spec.control.has(w) || DECL.has(T(nm - 1).t)) return -1;
  const real = rules.initLists ? initList(c, nm) : null;
  if (real) c.fns.push({ name: T(real[0]).t, head: real[0], nameIdx: real[0], open: real[1], close: real[2], single: -1, body: i, end: end(c, i) });
  else c.fns.push({ name: w, head: nm, nameIdx: nm, open: o, close: j, single: -1, body: i, end: end(c, i) });
  return -1;
}

/** `) : a(x), b{y} {`: walks back from member name nm over an initializer list to the real signature;
 *  [name, open, close] or null when nm is not inside one. */
function initList(c: Ctx, nm: number): [number, number, number] | null {
  const { T, match } = c;
  let p = nm - 1;
  for (let steps = 0; steps < 64 && (T(p).t === "," || T(p).t === ":"); steps++) {
    c.work.n++;
    const q = p - 1;
    if (T(p).t === ":" && T(q).t === ")" && match[q]! >= 0) {
      const nm2 = nameBefore(c, match[q]!);
      return nm2 < 0 ? null : [nm2, match[q]!, q];
    }
    if ((T(q).t !== ")" && T(q).t !== "}") || match[q]! < 0) return null;
    p = match[q]! - 2;
  }
  return null;
}

// ---------------------------------------------------------------- Python

/** Python functions: `def` (or `async def`) starting a logical line; the body runs until the next logical
 *  line indented at or left of the def. One pass with a stack of open defs. */
export function findPython(toks: Tok[], match: Int32Array, _spec: Spec, T: (i: number) => Tok, work: Work): Fn[] {
  const fns: Fn[] = [];
  const open: { f: Fn; indent: number }[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (!t.bol) continue;
    while (open.length && open[open.length - 1]!.indent >= t.col) open.pop()!.f.end = i - 1;
    const f = pythonDef(toks, match, T, i);
    if (!f) continue;
    fns.push(f);
    open.push({ f, indent: t.col });
  }
  return fns;
}

/** The function a `def` or `async def` at i starts; null when it is not one. */
function pythonDef(toks: Tok[], match: Int32Array, T: (i: number) => Tok, i: number): Fn | null {
  const d = T(i).t === "async" && T(i + 1).t === "def" ? i + 1 : i;
  if (T(d).t !== "def" || T(d).k !== ID || T(d + 1).k !== ID) return null;
  let o = d + 2;
  if (T(o).t === "[" && match[o]! > 0) o = match[o]! + 1;
  if (T(o).t !== "(" || match[o]! < 0) return null;
  return { name: T(d + 1).t, head: d, nameIdx: d + 1, open: o, close: match[o]!, single: -1, body: match[o]! + 1, end: toks.length - 1 };
}
