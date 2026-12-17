// The scanner's imports (ARCH-1): each import as written, with its line and kind, read from the token stream
// the tokenizer already made, so imports inside strings and comments are never seen. A literal's text is
// read back from the source by the token's offsets; nothing else of the source is looked at. One reader per
// language family; each walks the tokens once, and every look-ahead either moves the walk on past what it
// read or stops at a bounded distance, so the work stays linear (CODE-4). Pure; never throws.
import type { ImportKind, ImportScan } from "../codebaseTypes.ts";
import { ID, OP, PP, STR, type Tok, type Work } from "./tokenize.ts";

/** What a reader sees: the tokens (T is total: past the end is a blank token), the source and the counter. */
type Ctx = { toks: Tok[]; T: (i: number) => Tok; text: string; work: Work; out: ImportScan[] };
/** Reads an import starting at token i, if there is one; returns where the walk goes on (always past i). */
type Reader = (c: Ctx, i: number) => number;

const READERS: Record<string, Reader> = {
  javascript: jsImport, typescript: jsImport, python: pyImport, go: goImport, java: jvmImport, kotlin: jvmImport,
  csharp: csUsing, rust: rustUse, c: cInclude, cpp: cInclude,
};

/** The imports of one file, in order. */
export function importsOf(language: string, toks: Tok[], T: (i: number) => Tok, text: string, work: Work): ImportScan[] {
  const read = READERS[language]!;
  const c: Ctx = { toks, T, text, work, out: [] };
  for (let i = 0; i < toks.length; ) {
    work.n++;
    i = read(c, i);
  }
  return c.out;
}

const add = (c: Ctx, spec: string, at: Tok, kind: ImportKind, names: string[] = []) => c.out.push({ spec, line: at.line, kind, names });
const is = (t: Tok, s: string) => t.k === OP && t.t === s;
const isWord = (t: Tok, s: string) => t.k === ID && t.t === s;

/** A string literal's text when it is a whole literal ('…', "…" or a `…` with no interpolation); else null. */
function literal(c: Ctx, t: Tok): string | null {
  if (t.k !== STR || t.to - t.at < 2) return null;
  const raw = c.text.slice(t.at, t.to);
  const q = raw[0]!;
  if ((q !== '"' && q !== "'" && q !== "`") || raw[raw.length - 1] !== q) return null;
  const body = raw.slice(1, -1);
  return q === "`" && body.includes("${") ? null : body;
}

// ---------------------------------------------------------------- JavaScript and TypeScript

function jsImport(c: Ctx, i: number): number {
  const t = c.T(i);
  if (t.k !== ID) return i + 1;
  const prev = c.T(i - 1);
  if (is(prev, ".") || is(prev, "?.")) return i + 1;
  if (t.t === "require") return call(c, i, "require", false);
  if (t.t === "import") return jsImportWord(c, i);
  if (t.t === "export") return jsExport(c, i);
  return i + 1;
}

/** `require("x")` / `import("x")`: the call with one literal (import() may take options after it). */
function call(c: Ctx, i: number, kind: ImportKind, options: boolean): number {
  if (!is(c.T(i + 1), "(")) return i + 1;
  const spec = literal(c, c.T(i + 2));
  const close = c.T(i + 3);
  if (spec === null || !(is(close, ")") || (options && is(close, ",")))) return i + 1;
  add(c, spec, c.T(i), kind);
  return i + 4;
}

function jsImportWord(c: Ctx, i: number): number {
  const next = c.T(i + 1);
  if (is(next, "(")) return call(c, i, "dynamic", true);
  if (is(next, ".")) return i + 1; // import.meta
  // TS `import x = require("y")`
  if (next.k === ID && is(c.T(i + 2), "=")) {
    if (!isWord(c.T(i + 3), "require")) return i + 1;
    return call(c, i + 3, "require", false);
  }
  return clause(c, i, "static", true);
}

function jsExport(c: Ctx, i: number): number {
  const next = c.T(i + 1);
  const typed = isWord(next, "type") && (is(c.T(i + 2), "{") || is(c.T(i + 2), "*"));
  if (!is(next, "*") && !is(next, "{") && !typed) return i + 1;
  return clause(c, i, "reexport", false);
}

/** An import or export clause up to `from "x"` (or a bare `import "x"`): the names it binds, then the spec.
 *  Stops, reading nothing, at `;`, at the next import or export keyword, or at a literal not after `from`. */
function clause(c: Ctx, i: number, kind: ImportKind, defaults: boolean): number {
  const names: string[] = [];
  let inBrace = false;
  let expect = true;
  for (let j = i + 1; j < c.toks.length; j++) {
    c.work.n++;
    const t = c.T(j);
    if (t.k === STR) {
      const spec = j === i + 1 ? literal(c, t) : null; // only a bare `import "x"` has its literal first
      if (spec !== null) add(c, spec, c.T(i), kind);
      return j + 1;
    }
    if (t.k === ID && (t.t === "import" || t.t === "export")) return j;
    if (t.k !== ID) {
      if (t.t === ";") return j + 1;
      if (t.t === "{") inBrace = expect = true;
      else if (t.t === "}") inBrace = expect = false;
      else expect = t.t === ",";
      continue;
    }
    const after = c.T(j + 1);
    if (t.t === "from" && after.k === STR) {
      const spec = literal(c, after);
      if (spec !== null) add(c, spec, c.T(i), kind, names);
      return j + 2;
    }
    if (!expect) continue;
    if (t.t === "type" && (is(after, "{") || is(after, "*") || (after.k === ID && after.t !== "from"))) continue;
    if (inBrace) names.push(t.t);
    else if (defaults) names.push("default");
    expect = false;
  }
  return c.toks.length;
}

// ---------------------------------------------------------------- Python

/** A dotted name from token j (`a.b.c`), not crossing a logical line; [name, next token]. */
function dotted(c: Ctx, j: number): [string, number] {
  let name = "";
  while (c.T(j).k === ID) {
    c.work.n++;
    name += (name ? "." : "") + c.T(j).t;
    j++;
    if (!is(c.T(j), ".")) break;
    j++; // a dot left dangling at a line end (`import a.`) is stepped over
    if (c.T(j).bol) break;
  }
  return [name, j];
}

/** Ends at the next logical line: the first token that starts one, from j. */
const inLine = (c: Ctx, j: number) => j < c.toks.length && !c.T(j).bol;

function pyImport(c: Ctx, i: number): number {
  const t = c.T(i);
  if (!t.bol || t.k !== ID) return i + 1;
  if (t.t === "import") return pyPlain(c, i);
  if (t.t === "from") return pyFrom(c, i);
  return i + 1;
}

/** `import a.b as c, d`: one import per name. */
function pyPlain(c: Ctx, i: number): number {
  let j = i + 1;
  while (inLine(c, j)) {
    c.work.n++;
    const [name, next] = dotted(c, j);
    if (!name) return j;
    add(c, name, c.T(i), "static");
    j = next;
    if (isWord(c.T(j), "as") && inLine(c, j)) j += 2;
    if (!is(c.T(j), ",") || !inLine(c, j)) break;
    j++;
  }
  return j;
}

/** `from .a import b, c` (also parenthesised, and `from x import *`). */
function pyFrom(c: Ctx, i: number): number {
  let j = i + 1;
  let dots = "";
  while (inLine(c, j) && (is(c.T(j), ".") || is(c.T(j), "..."))) {
    c.work.n++;
    dots += c.T(j).t;
    j++;
  }
  const [name, next] = inLine(c, j) && !isWord(c.T(j), "import") ? dotted(c, j) : ["", j];
  j = next;
  if (!(dots || name) || !inLine(c, j) || !isWord(c.T(j), "import")) return j;
  const names: string[] = [];
  let expect = true;
  for (j++; inLine(c, j); j++) {
    c.work.n++;
    const t = c.T(j);
    if (t.k === ID && expect) names.push(t.t);
    expect = t.t === "," || t.t === "(";
  }
  add(c, dots + name, c.T(i), "static", names);
  return j;
}

// ---------------------------------------------------------------- Go

function goImport(c: Ctx, i: number): number {
  if (!isWord(c.T(i), "import")) return i + 1;
  if (!is(c.T(i + 1), "(")) return goSpec(c, i + 1) ?? i + 1;
  let j = i + 2;
  for (; j < c.toks.length && !is(c.T(j), ")"); j++) {
    c.work.n++;
    const s = literal(c, c.T(j));
    if (s !== null) add(c, s, c.T(j), "static");
  }
  return j + 1;
}

/** `"x"`, `name "x"`, `. "x"` or `_ "x"` at j: adds it and returns where the walk goes on, or null. */
function goSpec(c: Ctx, j: number): number | null {
  const at = c.T(j).k === STR ? j : c.T(j).k === ID || is(c.T(j), ".") ? j + 1 : -1;
  const s = at < 0 ? null : literal(c, c.T(at));
  if (s === null) return null;
  add(c, s, c.T(at), "static");
  return at + 1;
}

// ---------------------------------------------------------------- Java and Kotlin, C#, Rust

/** `a.b.C` or `a.b.*` from token j: [name, next token]. */
function qualified(c: Ctx, j: number, sep: string): [string, number] {
  let name = "";
  while (c.T(j).k === ID) {
    c.work.n++;
    name += (name ? sep : "") + c.T(j).t;
    j++;
    // a name ends at its line's end (Kotlin has no `;`), so a dangling `import a.` does not swallow the next line
    if (!is(c.T(j), sep) || c.T(j + 1).bol) break;
    if (sep === "." && is(c.T(j + 1), "*")) return [name + ".*", j + 2];
    j++;
  }
  return [name, j];
}

/** `import a.b.C;`, `import static a.b.C.d;`, `import a.b.*` and Kotlin's `import a.b.C as D`. */
function jvmImport(c: Ctx, i: number): number {
  if (!isWord(c.T(i), "import")) return i + 1;
  const j = isWord(c.T(i + 1), "static") && c.T(i + 2).k === ID ? i + 2 : i + 1;
  const [name, next] = qualified(c, j, ".");
  if (name) add(c, name, c.T(i), "static");
  return Math.max(next, i + 1);
}

/** C#: `using A.B;`, `using static A.B;`, `using X = A.B;` (a `using (…)` or `using var` statement is none). */
function csUsing(c: Ctx, i: number): number {
  if (!isWord(c.T(i), "using")) return i + 1;
  let j = isWord(c.T(i + 1), "static") ? i + 2 : i + 1;
  if (c.T(j).k === ID && is(c.T(j + 1), "=")) j += 2;
  const [name, next] = qualified(c, j, ".");
  if (name && is(c.T(next), ";")) add(c, name, c.T(i), "use");
  return Math.max(next, i + 1);
}

/** Rust: `use a::b::{c, d as e};`, `use a::*;`, `use ::a::b;` and `mod x;`. */
function rustUse(c: Ctx, i: number): number {
  const t = c.T(i);
  if (isWord(t, "mod")) {
    if (c.T(i + 1).k === ID && is(c.T(i + 2), ";")) add(c, c.T(i + 1).t, t, "include");
    return i + 1;
  }
  if (!isWord(t, "use")) return i + 1;
  const start = is(c.T(i + 1), "::") ? i + 2 : i + 1;
  const [spec, next] = qualified(c, start, "::");
  if (!spec) return i + 1;
  const names: string[] = [];
  let j = next;
  if (is(c.T(j - 1), "::") && is(c.T(j), "{")) j = rustGroup(c, j + 1, names);
  add(c, spec, t, "use", names);
  return j;
}

/** The items of a `{…}` group: each top-level item's path up to `as`, `,` or a nested group. */
function rustGroup(c: Ctx, j: number, names: string[]): number {
  let depth = 1;
  let expect = true;
  for (; j < c.toks.length && depth > 0; j++) {
    c.work.n++;
    const t = c.T(j);
    if (t.t === "{") depth++;
    else if (t.t === "}") depth--;
    else if (depth === 1 && t.t === ",") expect = true;
    else if (depth === 1 && expect && t.k === ID) {
      const [item, next] = qualified(c, j, "::");
      names.push(item);
      expect = false;
      j = next - 1;
    }
  }
  return j;
}

// ---------------------------------------------------------------- C and C++

const INCLUDE = /^#\s*include\s*"([^"\n]+)"/;

/** A quoted `#include "x"` directive (the tokenizer keeps a directive as one token). */
function cInclude(c: Ctx, i: number): number {
  const t = c.T(i);
  if (t.k === PP) {
    const m = INCLUDE.exec(c.text.slice(t.at, t.to));
    if (m) add(c, m[1]!, t, "include");
  }
  return i + 1;
}
