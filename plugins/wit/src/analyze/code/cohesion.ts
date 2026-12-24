// Class cohesion (ARCH-18), an LCOM-style measure: per class, the pairs of its methods that are connected over
// the pairs possible (methods × (methods - 1) / 2). Two methods are connected when they touch a member of the
// same name through `this.` / `this->` (`self.` in Python) or one calls the other (`this.m(`): each method
// counts its own name as touched, so a call and a shared member are one test.
//
// Approximate, from the tokens the scanner already has, in one pass over them:
// - classes are symbols.ts's classes, structs and objects; a body is the first `{` after the name (Python: the
//   lines indented under it); a method is a function found directly in a body, of the innermost class around it;
// - a nested function's tokens count for the method around it;
// - constructors (`constructor`, `__init__`, a method named like its class, C++'s destructor too) are left out,
//   as they touch every field;
// - members reached without `this.` (Java's, C#'s, Kotlin's and C++'s bare field names), C++ methods defined
//   outside the class, and inherited members of the same name are not told apart;
// - Go, Rust and C have no classes here: none is listed.
// Every class found is listed, those with fewer than two methods with pairs 0. Pure; the work stays linear.
import type { SymbolScan } from "../codebaseTypes.ts";
import type { Fn } from "./find.ts";
import type { Spec } from "./languages.ts";
import { ID, OP, type Tok, type Work } from "./tokenize.ts";

export type ClassCohesion = { name: string; line: number; methods: number; pairs: number; connected: number };

const KINDS = new Set(["class", "struct", "object"]);
const CTORS = new Set(["constructor", "__init__"]);
const MEMBER = new Set([".", "->"]);

/** A class found: its name and line, and its body: from `open` up to `end` (its closing `}`, or in Python the
 *  first token after it), so a function belongs to it when open < head < end. */
type Cls = { name: string; line: number; open: number; end: number };

/** What the scanner already has for one file: its tokens (and T, which reads past the end safely), the brackets'
 *  matches, its functions and the function owning each token, and its symbols. */
export type ClassScanInput = { toks: Tok[]; T: (i: number) => Tok; match: Int32Array; fns: Fn[]; owner: Int32Array; symbols: SymbolScan[]; work: Work };

/** Every class's cohesion, in source order; none for a language whose spec names no member word. */
export function cohesionOf(spec: Pick<Spec, "member" | "family">, { toks, T, match, fns, owner, symbols, work }: ClassScanInput): ClassCohesion[] {
  const self = spec.member;
  if (!self) return [];
  const cls = classes(toks, symbols, match, spec.family === "python", work);
  const { methodOf, methods } = methodsOf(fns, cls, work);
  const touched = methods.map((m) => new Set([fns[m.fn]!.name]));
  for (const [i, t] of toks.entries()) {
    work.n++;
    const m = methodOf[owner[i]!];
    if (m === undefined || t.k !== ID || t.t !== self) continue;
    if (T(i + 1).k === OP && MEMBER.has(T(i + 1).t) && T(i + 2).k === ID) touched[m]!.add(T(i + 2).t);
  }
  return cls.map((c, ci) => {
    const own = methods.flatMap((m, mi) => (m.cls === ci ? [touched[mi]!] : []));
    let connected = 0;
    own.forEach((x, a) => {
      for (const y of own.slice(a + 1)) {
        work.n++;
        if (shares(x, y)) connected++;
      }
    });
    return { name: c.name, line: c.line, methods: own.length, pairs: own.length < 2 ? 0 : (own.length * (own.length - 1)) / 2, connected };
  });
}

function shares(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) if (b.has(x)) return true;
  return false;
}

/** The classes with a body, in token order: each symbol's name token on its line, then its body. */
function classes(toks: Tok[], symbols: SymbolScan[], match: Int32Array, python: boolean, work: Work): Cls[] {
  const byLine = new Map<number, Map<string, SymbolScan>>();
  for (const s of symbols) if (KINDS.has(s.kind)) byLine.set(s.line, (byLine.get(s.line) ?? new Map<string, SymbolScan>()).set(s.name, s));
  const out: Cls[] = [];
  for (const [i, t] of toks.entries()) {
    work.n++;
    const names = byLine.get(t.line);
    const s = names?.get(t.t);
    if (!s) continue;
    names!.delete(t.t);
    const body = python ? indented(toks, i, work) : braced(toks, i, match, work);
    if (body) out.push({ name: s.name, line: s.line, ...body });
  }
  return out;
}

/** Python: from the name to the first token back at or left of the `class` keyword's column. */
export function indented(toks: Tok[], at: number, work: Work): { open: number; end: number } {
  const col = toks[at - 1]!.col;
  let j = at;
  while (++j < toks.length && !(toks[j]!.bol && toks[j]!.col <= col)) work.n++;
  return { open: at, end: j };
}

/** Brace languages: the first `{` after the name, past bracket groups (a primary constructor, generics in
 *  `[...]`); none when a `;` or `}` comes first, or a line starting left of or at the class's own line's
 *  start (a Kotlin class without a body), or the file ends. An Allman `{` on its own line is the body. A body
 *  never closed holds nothing (its end is -1). */
export function braced(toks: Tok[], at: number, match: Int32Array, work: Work): { open: number; end: number } | null {
  let b = at;
  while (!toks[b]!.bol) b--; // the first token starts a line
  const col = toks[b]!.col;
  for (let j = at + 1; j < toks.length; j++) {
    work.n++;
    const t = toks[j]!;
    if (t.t === "{") return { open: j, end: match[j]! };
    if (t.t === ";" || t.t === "}" || (t.bol && t.col <= col)) return null;
    j = Math.max(j, match[j]!);
  }
  return null;
}

/** Which method each function's tokens count for (undefined: none), and the methods, each with its class.
 *  One sweep in source order: the innermost open class and the innermost open function around each
 *  function's start. */
function methodsOf(fns: Fn[], cls: Cls[], work: Work): { methodOf: (number | undefined)[]; methods: { fn: number; cls: number }[] } {
  const methodOf: (number | undefined)[] = [];
  const methods: { fn: number; cls: number }[] = [];
  const openCls: number[] = [];
  const openFns: number[] = [];
  let ci = 0;
  for (const [fi, f] of fns.entries()) {
    work.n++;
    while (openFns.length && fns[openFns.at(-1)!]!.end < f.head) openFns.pop();
    while (openCls.length && cls[openCls.at(-1)!]!.end <= f.head) openCls.pop();
    for (; ci < cls.length && cls[ci]!.open < f.head; ci++) if (cls[ci]!.end > f.head) openCls.push(ci);
    const parent = openFns.at(-1);
    const c = openCls.at(-1);
    openFns.push(fi);
    if (c !== undefined && (parent === undefined || fns[parent]!.head < cls[c]!.open)) {
      if (CTORS.has(f.name) || f.name === cls[c]!.name) continue;
      methodOf[fi] = methods.length;
      methods.push({ fn: fi, cls: c });
    } else if (parent !== undefined) methodOf[fi] = methodOf[parent];
  }
  return { methodOf, methods };
}
