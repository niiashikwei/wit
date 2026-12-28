/**
 * C# declarations read from one file's code-scanner tokens (so comments and strings are never code), for
 * the models-dotnet detector (CODE-24): its namespaces and plain usings, and its top-level classes,
 * records, structs, interfaces and enums (nested types are not read), each class with its attributes,
 * bases, properties (type, accessors, modifiers and attributes) and method bodies. Partial classes of one
 * namespace merge, in file order. Every walk is charged to `work`; brackets and generics are matched once
 * a file, and generics are read at most three deep.
 */
import { SPECS } from "../code/languages.ts";
import { ID, lex, OP, PP, STR, type Work } from "../code/tokenize.ts";

const MAX_TYPE_DEPTH = 3;
const MODIFIERS = new Set("public private protected internal static virtual override abstract sealed new readonly required partial unsafe extern volatile const async file fixed ref".split(" "));
const TYPE_WORDS = new Set(["class", "record", "struct", "interface", "enum"]);
/** C#'s one-character escapes; any other escaped character stands for itself. */
const ESCAPES: Record<string, string> = { "0": "\0", a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };

/** A token: its text, kind and offsets; `verb` for a verbatim identifier (`@class`), never a keyword. */
export type T = { t: string; k: number; at: number; to: number; verb: boolean };
/** A file's tokens, bracket and `<` matches and usings, and the caches name resolution fills. */
export type File = { toks: T[]; match: Int32Array; angle: Int32Array; text: string; usings: string[]; prefs: Map<string, Map<string, number>>; memo: Map<string, Decl | null> };
/** A type as written: its last name, the qualifier before it, its generic arguments (null: none, or past
 *  the depth read), array and nullable marks. */
export type TypeRef = { name: string; qual: string; args: (TypeRef | null)[] | null; array: boolean };
/** An attribute: its name without `Attribute`, its positional values and its named ones (null: not a literal). */
export type Attr = { name: string; pos: (string | null)[]; named: Map<string, string | null> };
/** Attributes by name, the first of each. */
export type Attrs = Map<string, Attr>;
export type Member = { name: string; type: TypeRef | null; pub: boolean; stat: boolean; get: boolean; set: boolean; attrs: Attrs; owner: Decl };
export type Method = { name: string; file: File; from: number; to: number };
export type Kind = "class" | "struct" | "interface" | "enum";
/** A top-level type; partial classes of one namespace share one. */
export type Decl = { name: string; ns: string; kind: Kind; file: File; attrs: Attrs; bases: TypeRef[]; members: Member[]; methods: Method[] };
/** What reading fills: the declarations in order, by simple name, and by simple name and namespace. */
export type Reader = { work: Work; decls: Decl[]; byName: Map<string, Decl[]>; byNs: Map<string, Map<string, Decl>> };

export function readFile(C: Reader, text: string, partials: Map<string, Decl>) {
  const raw = lex(text, SPECS.csharp!.lex, C.work).toks;
  const toks: T[] = [];
  for (const r of raw) {
    if (r.k === PP) continue;
    const prev = toks[toks.length - 1];
    if (r.k === ID && prev && prev.t === "@" && prev.k === OP && prev.to === r.at) toks[toks.length - 1] = { t: r.t, k: ID, at: prev.at, to: r.to, verb: true };
    else toks.push({ t: r.t, k: r.k, at: r.at, to: r.to, verb: false });
  }
  const F: File = { toks, ...brackets(C, toks), text, usings: [], prefs: new Map(), memo: new Map() };
  // Namespace frames: each block namespace's end and name.
  const frames: { end: number; ns: string }[] = [];
  let ns = "";
  let attrs: Attr[] = [];
  let i = 0;
  while (i < toks.length) {
    C.work.n++;
    while (frames.length && i >= frames[frames.length - 1]!.end) ns = frames.pop()!.ns;
    const t = toks[i]!;
    const word = t.k === ID && !t.verb ? t.t : "";
    if (t.t === "[" && t.k === OP) {
      const end = F.match[i]!;
      if (end < 0) return;
      for (const a of attributes(C, F, i + 1, end)) attrs.push(a);
      i = end + 1;
    } else if (word === "using") {
      const d = dotted(F, i + 1);
      if (d && toks[d.end]?.t === ";") F.usings.push(d.name);
      i = d ? d.end : i + 1;
    } else if (word === "namespace") {
      const d = dotted(F, i + 1);
      if (!d) return;
      const name = ns ? `${ns}.${d.name}` : d.name;
      if (toks[d.end]?.t === "{") frames.push({ end: F.match[d.end]! < 0 ? toks.length : F.match[d.end]!, ns });
      i = d.end + 1;
      ns = name;
      attrs = [];
    } else if (TYPE_WORDS.has(word)) {
      i = declaration(C, F, i, ns, attrs, partials);
      attrs = [];
    } else {
      if (!MODIFIERS.has(word)) attrs = [];
      i++;
    }
  }
}

/** Each opening bracket's matching closer (and the reverse), or -1; and each `<`'s matching `>`, or -1
 *  when a brace or `;` comes first. */
function brackets(C: Reader, toks: T[]): { match: Int32Array; angle: Int32Array } {
  const match = new Int32Array(toks.length).fill(-1);
  const angle = new Int32Array(toks.length).fill(-1);
  const stack: number[] = [];
  const angles: number[] = [];
  const pair: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    C.work.n++;
    if (t.k !== OP) continue;
    if (t.t === "<") angles.push(i);
    else if (t.t === ">" && angles.length) angle[angles.pop()!] = i;
    else if (t.t === "{" || t.t === ";" || t.t === "}") angles.length = 0;
    if (t.t === "(" || t.t === "[" || t.t === "{") stack.push(i);
    else if (pair[t.t] && stack.length && toks[stack[stack.length - 1]!]!.t === pair[t.t]) {
      const o = stack.pop()!;
      match[o] = i;
      match[i] = o;
    }
  }
  return { match, angle };
}

/** A dotted name at `i` (`global::` dropped): its text and the index after it. */
function dotted(F: File, i: number): { name: string; end: number } | null {
  const { toks } = F;
  if (toks[i]?.t === "global" && toks[i + 1]?.t === "::") i += 2;
  const parts: string[] = [];
  while (toks[i]?.k === ID) {
    parts.push(toks[i]!.t);
    if (toks[i + 1]?.t !== ".") return { name: parts.join("."), end: i + 1 };
    i += 2;
  }
  return null;
}

/** A type declaration at its keyword `i`; returns the index after it. */
function declaration(C: Reader, F: File, i: number, ns: string, attrs: Attr[], partials: Map<string, Decl>): number {
  const { toks, match } = F;
  let word = toks[i]!.t;
  let j = i + 1;
  if (word === "record") {
    word = toks[j]?.t === "struct" ? "struct" : "class";
    if (toks[j]?.t === "struct" || toks[j]?.t === "class") j++;
  }
  const name = toks[j];
  if (!name || name.k !== ID) return j;
  j++;
  if (toks[j]?.t === "<") j = closeAngle(C, F, j, toks.length);
  if (toks[j]?.t === "(") j = match[j]! < 0 ? toks.length : match[j]! + 1;
  const bases: TypeRef[] = [];
  if (toks[j]?.t === ":") {
    j++;
    let from = j;
    for (; j < toks.length; j++) {
      C.work.n++;
      const t = toks[j]!;
      if (t.t === "<") j = closeAngle(C, F, j, toks.length) - 1;
      else if (t.t === "(") j = match[j]! < 0 ? toks.length : match[j]!;
      else if (t.t === "," || t.t === "{" || t.t === ";" || (t.t === "where" && !t.verb)) {
        const end = toks[j - 1]?.t === ")" ? match[j - 1]! : j;
        bases.push(typeRef(C, F, from, end, 0) ?? { name: "", qual: "", args: null, array: false });
        from = j + 1;
        if (t.t !== ",") break;
      }
    }
  }
  while (j < toks.length && toks[j]!.t !== "{" && toks[j]!.t !== ";") (C.work.n++, j++);
  const kind = word as Kind;
  const key = `${ns}\0${name.t}\0${kind}`;
  let d = partials.get(key);
  if (!d) {
    d = { name: name.t, ns, kind, file: F, attrs: new Map(), bases: [], members: [], methods: [] };
    partials.set(key, d);
    C.decls.push(d);
    (C.byName.get(d.name) ?? C.byName.set(d.name, []).get(d.name)!).push(d);
    const inNs = C.byNs.get(d.name) ?? C.byNs.set(d.name, new Map()).get(d.name)!;
    if (!inNs.has(ns)) inNs.set(ns, d);
  }
  for (const a of attrs) if (!d.attrs.has(a.name)) d.attrs.set(a.name, a);
  if (!d.bases.length) d.bases = bases;
  if (toks[j]?.t !== "{") return j + 1;
  const end = match[j]! < 0 ? toks.length : match[j]!;
  if (kind === "class") members(C, F, d, j + 1, end);
  return end + 1;
}

/** The index after the `>` closing the `<` at `i` (or `limit` when none does before a brace, `;` or `limit`). */
export function closeAngle(C: Reader, F: File, i: number, limit: number): number {
  C.work.n++;
  const close = F.angle[i]!;
  return close >= 0 && close < limit ? close + 1 : limit;
}

/** The attributes in `[from, to)` (one bracketed list), split at top-level commas. */
function attributes(C: Reader, F: File, from: number, to: number): Attr[] {
  const { toks, match } = F;
  const out: Attr[] = [];
  let i = from;
  if (toks[i]?.k === ID && toks[i + 1]?.t === ":") i += 2;
  while (i < to) {
    C.work.n++;
    const d = dotted(F, i);
    if (!d || d.end > to) break;
    const last = d.name.slice(d.name.lastIndexOf(".") + 1);
    const a: Attr = { name: last.endsWith("Attribute") ? last.slice(0, -9) : last, pos: [], named: new Map() };
    out.push(a);
    i = d.end;
    if (toks[i]?.t === "(" && match[i]! > 0 && match[i]! < to) {
      for (const arg of args(C, F, i)) {
        if (arg.name === null) a.pos.push(value(C, F, arg.from, arg.to));
        else a.named.set(arg.name, value(C, F, arg.from, arg.to));
      }
      i = match[i]! + 1;
    }
    if (toks[i]?.t !== ",") break;
    i++;
  }
  return out;
}

/** The arguments of the call whose `(` is at `open`: each named (`n =` or `n:`) or positional. */
export function args(C: Reader, F: File, open: number): { name: string | null; from: number; to: number }[] {
  const { toks, match } = F;
  const close = match[open]!;
  const out: { name: string | null; from: number; to: number }[] = [];
  let from = open + 1;
  for (let j = from; j <= close; j++) {
    C.work.n++;
    const t = toks[j]!;
    if (t.k === OP && (t.t === "(" || t.t === "[" || t.t === "{")) j = match[j]!;
    else if (j === close || t.t === ",") {
      if (j > from) {
        const named = toks[from]!.k === ID && (toks[from + 1]!.t === "=" || toks[from + 1]!.t === ":") && from + 2 < j;
        out.push(named ? { name: toks[from]!.t, from: from + 2, to: j } : { name: null, from, to: j });
      }
      from = j + 1;
    }
  }
  return out;
}

/** A name written as one string literal or `nameof(…)`, or null. */
export function value(C: Reader, F: File, from: number, to: number): string | null {
  const t = F.toks[from]!;
  if (to === from + 1 && t.k === STR) return literal(C, F.text.slice(t.at, t.to));
  if (t.t === "nameof" && F.toks[from + 1]?.t === "(" && F.match[from + 1] === to - 1) {
    const last = F.toks[to - 2]!;
    return last.k === ID ? last.t : null;
  }
  return null;
}

/** An argument's value as `value` reads it; null for none. */
export const argValue = (C: Reader, F: File, a: { from: number; to: number } | undefined) => (a ? value(C, F, a.from, a.to) : null);

/** A regular (`"…"`) or verbatim (`@"…"`) string's value; null for an interpolated, raw or broken one. */
function literal(C: Reader, raw: string): string | null {
  C.work.n += raw.length;
  const verbatim = raw.startsWith('@"');
  const body = raw.slice(verbatim ? 2 : 1, -1);
  if (raw.length < (verbatim ? 3 : 2) || !raw.endsWith('"') || (!verbatim && raw[0] !== '"') || raw.startsWith('"""')) return null;
  if (verbatim) return body.replaceAll('""', '"');
  return body.replace(/\\(u[0-9a-fA-F]{4}|.)/gs, (_, e: string) => (e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : (ESCAPES[e] ?? e)));
}

/** The type written in `[from, to)`, read `depth` levels into generics; null when it isn't one. */
export function typeRef(C: Reader, F: File, from: number, to: number, depth: number): TypeRef | null {
  const { toks } = F;
  const d = dotted(F, from);
  if (!d || d.end > to) return null;
  const dot = d.name.lastIndexOf(".");
  const ref: TypeRef = { name: d.name.slice(dot + 1), qual: dot < 0 ? "" : d.name.slice(0, dot), args: null, array: false };
  let i = d.end;
  if (toks[i]?.t === "<") {
    const close = closeAngle(C, F, i, to) - 1;
    if (close >= to || toks[close]?.t !== ">") return null;
    ref.args = [];
    let a = i + 1;
    let level = 0;
    for (let j = a; j <= close; j++) {
      C.work.n++;
      const t = toks[j]!.t;
      if (t === "<") level++;
      else if (t === ">" && j < close) level--;
      else if (level === 0 && (t === "," || j === close)) {
        ref.args.push(depth < MAX_TYPE_DEPTH ? typeRef(C, F, a, j, depth + 1) : null);
        a = j + 1;
      }
    }
    i = close + 1;
  }
  for (; i < to; i++) {
    const t = toks[i]!.t;
    if (t === "[" || t === "]" || t === ",") ref.array ||= t === "[";
    else if (t !== "?") return null;
  }
  return ref;
}

/** A class body `[from, to)`: its properties and methods; nested types, fields and events are skipped. */
function members(C: Reader, F: File, d: Decl, from: number, to: number) {
  const { toks, match } = F;
  let attrs: Attr[] = [];
  let i = from;
  while (i < to) {
    C.work.n++;
    const t = toks[i]!;
    if (t.t === "[" && t.k === OP) {
      const end = match[i]!;
      if (end < 0 || end >= to) return;
      for (const a of attributes(C, F, i + 1, end)) attrs.push(a);
      i = end + 1;
      continue;
    }
    if (t.k === OP && t.t !== "(") {
      i++;
      attrs = [];
      continue;
    }
    const mods = new Set<string>();
    let j = i;
    while (j < to && toks[j]!.k === ID && !toks[j]!.verb && MODIFIERS.has(toks[j]!.t)) mods.add(toks[j++]!.t);
    const first = j;
    let end = to;
    let skip = false;
    for (; j < to; j++) {
      C.work.n++;
      const u = toks[j]!;
      if (u.k === ID && !u.verb && (TYPE_WORDS.has(u.t) || u.t === "delegate" || u.t === "event")) skip = true;
      if (u.t === "(" && (j === first || skip)) j = match[j]! < 0 ? to : match[j]!;
      else if (u.t === "[") j = match[j]! < 0 ? to : match[j]!;
      else if (u.t === "(" || u.t === "{" || u.t === "=>" || u.t === "=" || u.t === ";" || u.t === ")" || u.t === "]" || u.t === "}") break;
    }
    const stop = toks[j]?.t;
    const named = toks[j - 1]?.k === ID && j - 1 > first ? toks[j - 1]!.t : null;
    const prop = (get: boolean, set: boolean) => {
      const byName: Attrs = new Map();
      for (const a of attrs) if (!byName.has(a.name)) byName.set(a.name, a);
      if (named) d.members.push({ name: named, type: typeRef(C, F, first, j - 1, 0), pub: mods.has("public"), stat: mods.has("static") || mods.has("const"), get, set, attrs: byName, owner: d });
    };
    if (j >= to) end = to;
    else if (stop === "(") {
      const close = match[j]!;
      const body = close < 0 ? null : statementEnd(C, F, close + 1, to);
      if (body && !skip) d.methods.push({ name: toks[j - 1]!.t, file: F, from: close + 1, to: body.end });
      end = body ? body.end : to;
    } else if (stop === "{") {
      const close = match[j]!;
      if (close < 0) return;
      if (!skip) {
        let get = false;
        let set = false;
        for (let k = j + 1; k < close; k++) {
          C.work.n++;
          const w = toks[k]!;
          if (w.t === "{" || w.t === "(" || w.t === "[") k = match[k]!;
          else if (w.t === "get") get = true;
          else if (w.t === "set" || w.t === "init") set = true;
        }
        prop(get, set);
      }
      end = toks[close + 1]?.t === "=" ? statementEnd(C, F, close + 1, to).end : close;
    } else if (stop === "=>") {
      if (!skip) prop(true, false);
      end = statementEnd(C, F, j, to).end;
    } else if (stop === "=" || stop === ";") end = stop === ";" ? j : statementEnd(C, F, j, to).end;
    else end = j;
    attrs = [];
    i = end + 1;
  }
}

/** From `i`: the end of a statement or member (its `;`, or a block's `}` unless an `=>` came first). */
function statementEnd(C: Reader, F: File, i: number, to: number): { end: number } {
  const { toks, match } = F;
  let arrow = false;
  for (let j = i; j < to; j++) {
    C.work.n++;
    const t = toks[j]!.t;
    if (t === "=>") arrow = true;
    else if (t === ";") return { end: j };
    else if (t === "{" && !arrow) return { end: match[j]! < 0 ? to : match[j]! };
    else if ((t === "(" || t === "[" || t === "{") && match[j]! >= 0) j = match[j]!;
  }
  return { end: to };
}
