// What owns each function (FnScan.owner, ARCH-9): the class, struct, interface, record, enum, object, trait or
// impl it is a method of; nested owners joined with "." (Outer.Inner); null for a free function. Approximate, from
// the tokens the scanner already has, in one pass over them and one sweep over the functions:
// - an owner is a keyword the language lists, then a name, then a token its rules allow (`{`, `extends`, `:`,
//   `(`...), then its body: the first `{` after the name, past bracket groups and `<...>` (a `{}` in type
//   parameters is a type, not the body), with none when a `;`, `}` or `)` comes first, or a line starting at or
//   left of the keyword's line, or 128 tokens pass. Python: `class` starting a line, its body the lines indented
//   under it;
// - JavaScript's `X = class {` is named X; an unnamed class, Kotlin's unnamed companion and anonymous objects own
//   nothing, so their methods take the owner around them;
// - Rust: `impl [<...>] [Trait for] Type [<...>] [where ...] {` owns by Type's last path part; `impl` only where
//   an item starts (so `-> impl Trait` is not one);
// - Go: a method's receiver type, pointer or not, its type parameters left out;
// - C++: `A::B::f` outside a class is owned by A.B (a namespace qualifier is not told from a class's);
// - a function nested in a method (an arrow, a lambda, a func literal, a def) takes the method's owner, unless an
//   owner opens between them.
// Pure; every walk is bounded, so the work stays linear (CODE-4).
import type { Fn } from "./find.ts";
import { ID, OP, type Tok, type Work } from "./tokenize.ts";

/** How a language declares owners: the keywords, the tokens allowed right after the name, and its own ways:
 *  `inferred` (JS `X = class`), `impl` (Rust), `receiver` (Go), `qualified` (C++ `A::f`), `indent` (Python). */
export type OwnerRules = { kws: Set<string>; after: Set<string>; inferred?: true; impl?: true; receiver?: true; qualified?: true; indent?: true };

/** An owner's body: from `open` up to `end`, so a function is inside it when open < head < end. */
type Region = { name: string; open: number; end: number };

/** What the scanner already has for one file. */
export type OwnerInput = { toks: Tok[]; T: (i: number) => Tok; match: Int32Array; fns: Fn[]; work: Work };

const STEPS = 128;
const ITEM_START = new Set([";", "{", "}", "]"]);
const IMPL_SKIP = new Set(["dyn", "unsafe", "const", "mut"]);

/** Each function's owner, in the order of `fns`; all null for a language with no owners. */
export function ownersOf(rules: OwnerRules | undefined, input: OwnerInput): (string | null)[] {
  if (!rules) return input.fns.map(() => null);
  const regions = rules.indent ? indented(rules, input) : braced(rules, input);
  return sweep(rules, regions, input);
}

/** Every owner's name with the owners around it, then each function's: its own receiver or qualifier when it has one. */
function sweep(rules: OwnerRules, regions: Region[], { toks, T, match, fns, work }: OwnerInput): (string | null)[] {
  const out: (string | null)[] = [];
  const full: string[] = [];
  const topOf: (number | undefined)[] = [];
  const openR: number[] = [];
  const openF: number[] = [];
  let ri = 0;
  for (const [fi, f] of fns.entries()) {
    work.n++;
    while (openF.length && fns[openF.at(-1)!]!.end < f.head) openF.pop();
    while (openR.length && regions[openR.at(-1)!]!.end <= f.head) openR.pop();
    for (; ri < regions.length && regions[ri]!.open < f.head; ri++) {
      work.n++;
      if (regions[ri]!.end <= f.head) continue;
      const up = openR.at(-1);
      full[ri] = up === undefined ? regions[ri]!.name : `${full[up]}.${regions[ri]!.name}`;
      openR.push(ri);
    }
    const top = openR.at(-1);
    const chain = top === undefined ? null : full[top]!;
    const own = rules.receiver ? receiver(toks, T, match, f) : rules.qualified ? qualifier(T, f) : null;
    const parent = openF.at(-1);
    if (own) out[fi] = own;
    else if (parent !== undefined && topOf[parent] === top) out[fi] = out[parent] as string | null;
    else out[fi] = chain;
    topOf[fi] = top;
    openF.push(fi);
  }
  return out;
}

/** Brace languages: one pass, each owner keyword's name and body. */
function braced(rules: OwnerRules, { toks, T, match, work }: OwnerInput): Region[] {
  const out: Region[] = [];
  let col = 0;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.bol) col = t.col;
    if (t.k !== ID) continue;
    const prev = T(i - 1);
    if (prev.k === OP && (prev.t === "." || prev.t === "::" || prev.t === "?.")) continue;
    const r = rules.impl && t.t === "impl" ? impl(toks, T, match, i, work) : rules.kws.has(t.t) ? declared(rules, toks, T, match, i, col, work) : null;
    if (r) out.push(r);
  }
  return out.sort((a, b) => a.open - b.open);
}

/** The owner a keyword at i declares: its name (or, in JavaScript, the variable it is assigned to) and body. */
function declared(rules: OwnerRules, toks: Tok[], T: (i: number) => Tok, match: Int32Array, i: number, col: number, work: Work): Region | null {
  const n = T(i + 1);
  const named = n.k === ID && !rules.kws.has(n.t) && n.t !== "extends" && n.t !== "implements";
  if (named && !rules.after.has(T(i + 2).t)) return null;
  const name = named ? n.t : rules.inferred && T(i - 1).t === "=" && T(i - 2).k === ID ? T(i - 2).t : null;
  if (!name) return null;
  const open = bodyOf(toks, match, named ? i + 2 : i + 1, col, work);
  return open < 0 ? null : { name, open, end: end(toks, match, open) };
}

/** The `{` opening an owner's body from j on, past `<...>` and bracket groups; -1 when the declaration ends first (see the header). */
function bodyOf(toks: Tok[], match: Int32Array, from: number, col: number, work: Work): number {
  let angle = 0;
  for (let j = from, steps = 0; j < toks.length && steps < STEPS; j++, steps++) {
    work.n++;
    const u = toks[j]!;
    if (u.k === OP && u.t === "{" && angle <= 0) return j;
    if ((u.k === OP && (u.t === ";" || u.t === "}" || u.t === ")")) || (u.bol && u.col <= col)) return -1;
    if (u.k !== OP) continue;
    if (u.t === "<") angle++;
    else if (u.t === ">") angle--;
    else if ((u.t === "(" || u.t === "[" || u.t === "{") && match[j]! > j) j = match[j]!;
  }
  return -1;
}

/** A body's end: its closing `}`, or the end of the file when it is never closed. */
const end = (toks: Tok[], match: Int32Array, open: number) => (match[open]! > open ? match[open]! : toks.length);

/** Rust: `impl [<...>] [Trait for] Type [<...>] [where ...] {` where an item starts, owned by Type's last path part. */
function impl(toks: Tok[], T: (i: number) => Tok, match: Int32Array, i: number, work: Work): Region | null {
  const p = T(i - 1);
  if (!toks[i]!.bol && !ITEM_START.has(p.t) && p.t !== "unsafe" && p.t !== "default") return null;
  let depth = 0;
  let name: string | null = null;
  let frozen = false;
  for (let j = i + 1, steps = 0; j < toks.length && steps < STEPS; j++, steps++) {
    work.n++;
    const u = toks[j]!;
    if (u.k === OP) {
      if (u.t === "<") depth++;
      else if (u.t === ">") depth--;
      else if (u.t === "{" && depth <= 0) return name ? { name, open: j, end: end(toks, match, j) } : null;
      else if (u.t === ";" || u.t === "}") return null;
      else if ((u.t === "(" || u.t === "[") && match[j]! > j) j = match[j]!;
    } else if (u.k === ID && u.t === "fn") return null;
    else if (u.k === ID && depth === 0 && !frozen) {
      if (u.t === "for") name = null;
      else if (u.t === "where") frozen = true;
      else if (!IMPL_SKIP.has(u.t)) name = u.t;
    }
  }
  return null;
}

/** Python: `class Name` starting a line; its body runs to the next line at or left of it. One pass, a stack. */
function indented(rules: OwnerRules, { toks, T, work }: OwnerInput): Region[] {
  const out: Region[] = [];
  const open: { r: Region; col: number }[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (!t.bol) continue;
    while (open.length && open.at(-1)!.col >= t.col) open.pop()!.r.end = i;
    if (t.k !== ID || !rules.kws.has(t.t) || T(i + 1).k !== ID || T(i + 1).bol) continue;
    const r = { name: T(i + 1).t, open: i, end: toks.length };
    out.push(r);
    open.push({ r, col: t.col });
  }
  return out;
}

/** Go: the receiver's type name, `(r *T[K])` → T; null for a function without one. */
function receiver(toks: Tok[], T: (i: number) => Tok, match: Int32Array, f: Fn): string | null {
  const o = f.head + 1;
  if (T(f.head).t !== "func" || T(o).t !== "(" || o === f.open) return null;
  let name: string | null = null;
  for (let j = o + 1; j < match[o]!; j++) {
    const u = toks[j]!;
    if (u.k === OP && u.t === "[" && match[j]! > j) j = match[j]!;
    else if (u.k === ID) name = u.t;
  }
  return name;
}

/** C++: the qualifier before a function's name, `ns::A::f` → ns.A (`A::~A` → A); null when there is none. */
function qualifier(T: (i: number) => Tok, f: Fn): string | null {
  let p = f.nameIdx - 1;
  if (T(p).t === "~") p--;
  const parts: string[] = [];
  for (let steps = 0; steps < 16 && T(p).t === "::" && T(p - 1).k === ID; steps++, p -= 2) parts.unshift(T(p - 1).t);
  return parts.length ? parts.join(".") : null;
}
