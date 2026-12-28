/**
 * The structure pass of the endpoints-dotnet detector (CODE-19): one walk over the C# tokens that reads
 * namespaces, type headers and bodies, attribute sections and member headers. It gives every method a
 * type declares (with the type's header, and the method's attributes and modifiers) for the controller
 * pass, every method declared with a body and its parameters for the minimal-API pass, and where every
 * declaration's parameters open, so neither pass takes a declaration for a call. It knows C#, not
 * ASP.NET. Pure, linear and never throwing.
 */
import { ID, OP, PP, type Tok } from "../code/tokenize.ts";
import type { Ctx } from "./endpoints-dotnet-strings.ts";

export type Endpoint = { method: string; path: string; key: string; handler: string };
/** An endpoint and the token it was read at, so the two passes' endpoints merge in the order written. */
export type Found = { at: number; e: Endpoint };
/** A parameter of a declared method: its name, and whether it is an extension method's `this`. */
export type Param = { name: string; self: boolean };
/** A method declared with a body: its name, `Class.Method`, its parameter list's parentheses and where its body starts (`{` or `=>`). */
export type Method = { name: string; fn: string; open: number; close: number; body: number; params: Param[] };
/** An attribute's argument: its property name (`Name = …`; null when positional) and its value's tokens [from, to). */
export type Arg = { name: string | null; from: number; to: number };
/** An attribute: its simple name without the `Attribute` suffix, and its arguments. */
export type Attr = { name: string; args: Arg[] };
/** A declared type: its keyword, name, whether it is generic or nested in another type, its attributes, modifiers and the names in its base list. */
export type TypeDecl = { kind: string; name: string; generic: boolean; nested: boolean; attrs: Attr[]; mods: Set<string>; bases: string[] };
/** A method a type declares: where its parameters open, its name, whether it is generic, and its attributes and modifiers. */
export type Declared = { type: TypeDecl; open: number; name: string; generic: boolean; attrs: Attr[]; mods: Set<string> };
export type Structure = { declared: Declared[]; methods: Method[]; decls: Set<number> };

/** A type, namespace or file body (a container of members), or any other block. */
type Frame = { container: boolean; type: TypeDecl | null; paren: number; endsMember: boolean };
/** The member being read in a container: its attributes and modifiers so far, and what it has turned out to be. */
type Member = { attrs: Attr[]; mods: Set<string>; fresh: boolean; eq: boolean; arrow: boolean; method: Method | null };
/** A type or namespace header read but not yet opened. */
type Header = { kind: string; name: string; generic: boolean; attrs: Attr[]; mods: Set<string>; paren: number; inBases: boolean; done: boolean; bases: string[]; angle: number };

const TYPES = new Set(["class", "struct", "interface", "enum", "record"]);
const MODIFIERS = new Set(
  "public private protected internal file static abstract sealed partial virtual override new async readonly extern unsafe required volatile const event delegate operator implicit explicit fixed".split(" "),
);
/** Words that can't name a declared method or stand as its return type. */
const NOT_NAMES = new Set(
  "if while for foreach switch catch using lock fixed return new throw typeof sizeof nameof default checked unchecked when base this await yield else in is as case goto".split(" "),
);
const GENERIC_REACH = 32;

export const isDot = (t: Tok | undefined) => t?.t === "." || t?.t === "?.";

/** The structure pass: every method a type declares, with its attributes and modifiers, the methods declared with a body, and where every declaration's parameters open. */
export function readStructure(C: Ctx): Structure {
  const { toks } = C;
  const declared: Declared[] = [];
  const methods: Method[] = [];
  const decls = new Set<number>();
  const stack: Frame[] = [{ container: true, type: null, paren: 0, endsMember: false }];
  let paren = 0;
  let m = member();
  let header = null as Header | null;
  /** A method whose parameter list is open, and the depth it closes at. */
  let params = null as { method: Method; paren: number } | null;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k === PP) continue;
    const top = stack[stack.length - 1]!;
    const atMember = top.container && paren === top.paren;
    if (atMember && t.t === "[" && t.k === OP && m.fresh && !header) {
      const read = readAttributes(C, i);
      for (const a of read.attrs) m.attrs.push(a);
      i = read.next - 1;
      continue;
    }
    if (atMember && header) readHeader(header, t);
    else if (atMember && t.k === ID) {
      if (TYPES.has(t.t) || t.t === "namespace") {
        const h = headerAt(C, i, m, paren);
        if (h) {
          header = h;
          m.fresh = false;
          continue;
        }
      }
      if (MODIFIERS.has(t.t)) m.mods.add(t.t);
    }
    if (t.k !== OP) {
      m.fresh = false;
      continue;
    }
    if (t.t === "(") {
      if (atMember && !header && !m.method && !m.eq && !m.arrow) {
        const decl = declaredName(C, i);
        if (decl) {
          const name = toks[decl.at]!.t;
          m.method = { name, fn: top.type ? `${top.type.name}.${name}` : name, open: i, close: -1, body: -1, params: [] };
          params = { method: m.method, paren };
          decls.add(i);
          if (top.type) declared.push({ type: top.type, open: i, name, generic: decl.generic, attrs: m.attrs, mods: new Set(m.mods) });
        }
      }
      paren++;
    } else if (t.t === "[") paren++;
    else if ((t.t === ")" || t.t === "]") && paren > top.paren) {
      paren--;
      if (t.t === ")" && params?.paren === paren) {
        params.method.close = i;
        params = null;
      }
    } else if (t.t === "{") {
      if (atMember && header?.paren === paren) {
        stack.push({ container: true, type: typeOf(header, top), paren, endsMember: true });
        header = null;
        m = member();
        continue;
      }
      const body = atMember && m.method !== null && m.method.body < 0 && !m.arrow;
      if (body) {
        m.method!.body = i;
        methods.push(m.method!);
      }
      stack.push({ container: false, type: null, paren, endsMember: atMember && !m.eq && !m.arrow });
    } else if (t.t === "}") {
      if (stack.length > 1) {
        const f = stack.pop()!;
        paren = f.paren;
        if (f.endsMember) m = member();
        if (header && header.paren >= paren) header = null;
      }
      continue;
    } else if (atMember && t.t === ";") {
      header = null;
      m = member();
      continue;
    } else if (atMember && t.t === "=") m.eq = true;
    else if (atMember && t.t === "=>") {
      if (m.method && m.method.body < 0) {
        m.method.body = i;
        methods.push(m.method);
      }
      m.arrow = true;
    }
    m.fresh = false;
  }
  for (const method of methods) method.params = paramsOf(C, method);
  return { declared, methods, decls };
}

const member = (): Member => ({ attrs: [], mods: new Set(), fresh: true, eq: false, arrow: false, method: null });

// ---- types and namespaces -------------------------------------------------------------------------

/** A type or namespace header starting at the keyword `i`, or null when the word declares nothing here (`where T : class`). */
function headerAt(C: Ctx, i: number, m: Member, paren: number): Header | null {
  const { toks } = C;
  const kind = toks[i]!.t;
  let n = i + 1;
  if (kind === "record" && (toks[n]?.t === "class" || toks[n]?.t === "struct")) n++;
  if (kind !== "namespace" && toks[n]?.k !== ID) return null;
  const name = kind === "namespace" ? "" : toks[n]!.t;
  return { kind, name, generic: toks[n + 1]?.t === "<", attrs: m.attrs, mods: m.mods, paren, inBases: false, done: false, bases: [], angle: 0 };
}

/** Reads one token of a pending type header at its own depth: the names in its base list, up to `where`, outside generic arguments. */
function readHeader(h: Header, t: Tok) {
  if (t.k === OP) {
    if (t.t === ":" && h.angle === 0 && !h.done) h.inBases = true;
    else if (t.t === "<") h.angle++;
    else if (t.t === ">" && h.angle > 0) h.angle--;
  } else if (t.k === ID && t.t === "where") {
    h.inBases = false;
    h.done = true;
  }
  else if (t.k === ID && h.inBases && h.angle === 0) h.bases.push(t.t);
}

/** The type a header opens (null for a namespace), nested when the block it opens in is a type's. */
function typeOf(h: Header, outer: Frame): TypeDecl | null {
  if (h.kind === "namespace") return null;
  return { kind: h.kind, name: h.name, generic: h.generic, nested: outer.type !== null, attrs: h.attrs, mods: h.mods, bases: h.bases };
}

// ---- attributes -----------------------------------------------------------------------------------

/**
 * The attribute section opening at `i` and the index after it. A section with a target other than a
 * type or method (`[assembly: …]`, `[return: …]`) gives no attributes; one that never closes, or that
 * a stray closing bracket ends, gives none and stops there.
 */
function readAttributes(C: Ctx, i: number): { attrs: Attr[]; next: number } {
  const { toks } = C;
  let depth = 0;
  let close = -1;
  for (let k = i + 1; k < toks.length && close < 0; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[" || t.t === "{") depth++;
    else if (t.t === ")" || t.t === "]" || t.t === "}") {
      if (depth === 0 && t.t !== "]") return { attrs: [], next: k };
      if (depth === 0) close = k;
      depth--;
    }
  }
  if (close < 0) return { attrs: [], next: toks.length };
  let j = i + 1;
  if (toks[j]?.k === ID && toks[j + 1]?.t === ":") {
    if (toks[j]!.t !== "type" && toks[j]!.t !== "method") return { attrs: [], next: close + 1 };
    j += 2;
  }
  const attrs: Attr[] = [];
  for (const [from, to] of split(C, j, close)) {
    if (toks[from]?.k !== ID) continue;
    let k = from;
    let name = toks[k]!.t;
    for (k++; toks[k]?.t === "." && toks[k + 1]?.k === ID && k + 1 < to; k += 2) name = toks[k + 1]!.t;
    if (name.length > 9 && name.endsWith("Attribute")) name = name.slice(0, -9);
    for (; k < to && toks[k]!.t !== "("; k++) C.work.n++;
    const args: Arg[] = [];
    if (k < to && toks[to - 1]!.t === ")") {
      for (const [a, b] of split(C, k + 1, to - 1)) {
        const named = toks[a]?.k === ID && toks[a + 1]?.t === "=";
        const label = toks[a]?.k === ID && toks[a + 1]?.t === ":";
        args.push({ name: named ? toks[a]!.t : null, from: named || label ? a + 2 : a, to: b });
      }
    }
    attrs.push({ name, args });
  }
  return { attrs, next: close + 1 };
}

/** The ranges between the top-level commas of tokens [from, to); empty ranges are dropped. */
function split(C: Ctx, from: number, to: number): [number, number][] {
  const { toks } = C;
  const out: [number, number][] = [];
  let depth = 0;
  let start = from;
  for (let k = from; k <= to; k++) {
    C.work.n++;
    const t = toks[k];
    if (k === to || (depth === 0 && t?.t === ",")) {
      if (k > start) out.push([start, k]);
      start = k + 1;
    } else if (t?.t === "(" || t?.t === "[" || t?.t === "{") depth++;
    else if (t?.t === ")" || t?.t === "]" || t?.t === "}") depth--;
  }
  return out;
}

// ---- methods --------------------------------------------------------------------------------------

/**
 * The method a member declares when the `(` at `i` opens its parameter list: the name's index and
 * whether it is generic; null when the `(` is a call, a tuple type or anything else.
 */
function declaredName(C: Ctx, i: number): { at: number; generic: boolean } | null {
  const { toks } = C;
  let at = i - 1;
  let generic = false;
  if (toks[at]?.t === ">") {
    at = genericStart(C, at);
    generic = true;
  }
  const name = toks[at];
  const before = toks[at - 1];
  if (name?.k !== ID || NOT_NAMES.has(name.t) || !before) return null;
  const typed = before.k === ID ? !NOT_NAMES.has(before.t) : [">", "]", "?", ")", "*"].includes(before.t);
  return typed ? { at, generic } : null;
}

/** The index of the name before the generic arguments that close at `at` (a `>`), or -1 when they aren't generic arguments. */
export function genericStart(C: Ctx, at: number): number {
  const { toks } = C;
  let depth = 0;
  for (let k = at; k >= 0 && at - k < GENERIC_REACH; k--) {
    C.work.n++;
    const t = toks[k]!;
    if (t.t === ">") depth++;
    else if (t.t === "<" && --depth === 0) return k - 1;
    else if (t.k !== ID && t.t !== "." && t.t !== "," && t.t !== "?" && t.t !== "[" && t.t !== "]") return -1;
  }
  return -1;
}

/** A declared method's parameters: each one's name, and whether it is an extension method's `this`. */
function paramsOf(C: Ctx, method: Method): Param[] {
  const { toks } = C;
  const out: Param[] = [];
  let depth = 0;
  let name = "";
  let self = false;
  let first = true;
  let defaulted = false;
  for (let k = method.open + 1; k <= method.close; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (k === method.close || (depth === 0 && t.t === ",")) {
      if (name) out.push({ name, self });
      name = "";
      self = false;
      first = true;
      defaulted = false;
      continue;
    }
    if (t.t === "(" || t.t === "[" || t.t === "{" || (t.t === "<" && !defaulted)) depth++;
    else if (t.t === ")" || t.t === "]" || t.t === "}" || (t.t === ">" && !defaulted)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && t.t === "=") defaulted = true;
    else if (depth === 0 && t.k === ID && !defaulted) {
      if (first && t.t === "this") self = true;
      else name = t.t;
    }
    if (depth === 0 && t.t !== "[") first = false;
  }
  return out;
}
