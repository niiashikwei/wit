// The static code scanner's pure core (CODE-1..CODE-4). Token-based in the style of Lizard: no parser, so
// every figure is approximate (`approximate: true`) and the known misses are listed in the tests.
//
// Per function: cyclomatic = 1 + decisions (if, else if/elif, loops, case/when/match arms, catch/except,
// && || and Python and/or, the ternary, ?? and Kotlin's ?:, comprehension clauses; never ?. or Rust's ?).
// Cognitive follows the Sonar whitepaper rules approximately: +1 per structural break plus its nesting
// for if, loops, switch-like statements, catch and the ternary; +1 flat for else and else if; +1 per change
// of boolean operator in a run; +1 for direct recursion; +1 for goto and labelled break/continue.
// Nesting = the deepest structural block. Params = declared parameters (self, cls and this excluded; a
// destructured parameter is one). nloc = lines in the function holding code (not blank, not only comment).
// Nested functions (and JS arrows, Go func literals) are reported on their own and their decisions are NOT
// added to the enclosing function's; Python lambdas, Java/C#/C++ lambdas, Kotlin lambdas and Rust closures
// are not functions here, so their decisions count in the enclosing function.
//
// Halstead volume (ARCH-16) per function: operators are operator tokens and keywords, operands the other
// names, numbers and strings; V = N log2 n.
//
// Per file it also lists the imports as written (imports.ts, ARCH-1), the declared symbols (symbols.ts,
// ARCH-2), the clone fingerprints (clones.ts, ARCH-15), each class's cohesion (cohesion.ts, ARCH-18) and
// counts its assertion calls (measure.ts, ARCH-19), from the same tokens.
//
// Pure: no file, git or network access; deterministic; never throws; returns names, never source text.
import type { Fn } from "./find.ts";
import type { ImportScan, SymbolScan } from "../codebaseTypes.ts";
import { type Fingerprint, fingerprints } from "./clones.ts";
import { type ClassCohesion, cohesionOf } from "./cohesion.ts";
import { importsOf } from "./imports.ts";
import { languageOf, SPECS, type Spec } from "./languages.ts";
import { assertions } from "./measure.ts";
import { type FnStructure, structureOf, type SymbolStructure } from "./structure.ts";
import { symbolsOf } from "./symbols.ts";
import { ownersOf } from "./owners.ts";
import { lex, OP, type Tok, type Work } from "./tokenize.ts";

export { languageOf } from "./languages.ts";

/** `owner`: the class, struct, interface, impl or object it is a method of, nested ones joined with "." (owners.ts,
 *  ARCH-9), null for a free function; `halstead`: the Halstead volume (ARCH-16). */
export type FnScan = { name: string; owner: string | null; startLine: number; endLine: number; nloc: number; params: number; cyclomatic: number; cognitive: number; nesting: number; halstead: number };
/** `fingerprints`: the file's winnowed token hashes, for duplicated code (clones.ts, ARCH-15); `classes`: each
 *  class's cohesion (cohesion.ts, ARCH-18); `asserts`: the assertion calls in the file (ARCH-19). */
export type FileScan = {
  language: string; nloc: number; functions: FnScan[]; imports: ImportScan[]; symbols: SymbolScan[]; fingerprints: Fingerprint[];
  classes: ClassCohesion[]; asserts: number; approximate: true;
};

/** What History's blob scans carry (DATA-15): the file's scan with each function's owner, decorators and
 *  fingerprint, and each symbol's base types, members and decorators (structure.ts). A function's `owner` is
 *  structure.ts's (every enclosing named type and function); `type` keeps scanSource's, ARCH-9's (the type it
 *  is a method of, as the Map names it). */
export type BlobScan = Omit<FileScan, "functions" | "symbols"> & { functions: (FnScan & FnStructure & { type: string | null })[]; symbols: (SymbolScan & SymbolStructure)[] };

const NONE: Tok = { t: "", k: -1, line: 0, end: 0, col: 0, bol: false, at: 0, to: 0 };

/** Scans one file. `work` counts the steps taken (the tests' linear-work guard); leave it out otherwise. */
export function scanSource(path: string, text: string, opts: { work?: Work } = {}): FileScan | null {
  return read(path, text, opts.work ?? { n: 0 })?.scan ?? null;
}

/** Scans one blob as History reads it: scanSource's scan plus its structure, from the same tokens. */
export function scanBlob(path: string, text: string, opts: { work?: Work } = {}): BlobScan | null {
  const r = read(path, text, opts.work ?? { n: 0 });
  if (!r) return null;
  const s = structureOf(r.spec, r.parts);
  return {
    ...r.scan,
    functions: r.scan.functions.map((f, i) => ({ ...f, type: f.owner, ...s.fns[i]! })),
    symbols: r.scan.symbols.map((y, i) => ({ ...y, ...s.symbols[i]! })),
  };
}

/** One file's scan, with the parts its structure is read from. */
function read(path: string, text: string, work: Work) {
  const language = languageOf(path);
  const spec = language ? SPECS[language] : undefined;
  if (!language || !spec) return null;
  const src = typeof text === "string" ? text : "";
  const { toks, code, lines } = lex(src, spec.lex, work);
  const prefix = new Int32Array(lines + 2);
  for (let l = 1; l <= lines + 1; l++) prefix[l] = prefix[l - 1]! + code[l]!;
  const match = brackets(toks, work);
  const T = (i: number) => toks[i] ?? NONE;
  const fns = spec.find(toks, match, spec, T, work);
  const owner = owners(fns, toks.length, work);
  const ownerNames = ownersOf(spec.owners, { toks, T, match, fns, work });
  const functions = spec.measure(toks, fns, owner, spec, T, work).map((m, idx) => {
    const f = fns[idx]!;
    const startLine = T(f.head).line;
    const endLine = Math.max(startLine, T(f.end).end);
    return { name: f.name, owner: ownerNames[idx]!, startLine, endLine, nloc: prefix[endLine]! - prefix[startLine - 1]!, params: params(toks, match, f, spec, work), ...m };
  });
  const imports = importsOf(language, toks, T, src, work);
  const symbols = symbolsOf(language, path, toks, T, match, work, src);
  const scan: FileScan = {
    language, nloc: prefix[lines]!, functions, imports, symbols,
    fingerprints: fingerprints(toks, { keywords: spec.keywords, work }),
    classes: cohesionOf(spec, { toks, T, match, fns, owner, symbols, work }),
    asserts: assertions(toks, spec, T, match, work),
    approximate: true,
  };
  return { scan, spec, parts: { toks, T, match, fns, symbols, work } };
}

/** Matching bracket for every ( [ {, both ways; -1 when unmatched. One pass with a stack (bounded look-down). */
export function brackets(toks: Tok[], work: Work): Int32Array {
  const m = new Int32Array(toks.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[" || t.t === "{") stack.push(i);
    else if (t.t === ")" || t.t === "]" || t.t === "}") {
      // a stray opener a few levels down is left unmatched rather than losing this pair
      const want = t.t === ")" ? "(" : t.t === "]" ? "[" : "{";
      for (let d = stack.length - 1; d >= 0 && d >= stack.length - 8; d--) {
        const o = stack[d]!;
        if (toks[o]!.t !== want) continue;
        stack.length = d;
        m[o] = i;
        m[i] = o;
        break;
      }
    }
  }
  return m;
}

/** Declared parameters: top-level commas in the group, minus self/cls/this, Python's bare * and /, and C's (void). */
function params(toks: Tok[], match: Int32Array, f: Fn, spec: Spec, work: Work): number {
  if (f.open < 0) return 1; // a lone arrow parameter
  let count = 0;
  let depth = 0;
  let angle = 0;
  let start = f.open + 1;
  let first = true;
  const segment = (a: number, b: number) => {
    let x = a;
    while (x < b && (toks[x]!.t === "&" || toks[x]!.t === "&&" || toks[x]!.t === "mut" || toks[x]!.t.startsWith("'"))) x++;
    if (x >= b) return;
    const w = toks[x]!.t;
    const isFirst = first;
    first = false;
    if (isFirst && spec.self.has(w)) return;
    if (x === b - 1 && spec.markers?.has(w)) return;
    if (x === b - 1 && isFirst && b === f.close && spec.voidParams && w === "void") return;
    count++;
  };
  for (let j = f.open + 1; j < f.close; j++) {
    work.n++;
    const t = toks[j]!;
    if (t.k !== OP) continue;
    if ((t.t === "(" || t.t === "[" || t.t === "{") && match[j]! > j && match[j]! < f.close) j = match[j]!;
    else if (t.t === "(" || t.t === "[" || t.t === "{") depth++;
    else if (t.t === "<" && !spec.squareGenerics) angle++;
    else if (t.t === ">" && angle > 0) angle--;
    else if (t.t === "," && depth === 0 && angle === 0) {
      segment(start, j);
      start = j + 1;
    }
  }
  segment(start, f.close);
  return count;
}

/** Counts every function's own tokens in one pass: each token belongs to the innermost function around it. */
function owners(fns: Fn[], n: number, work: Work): Int32Array {
  const owner = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  for (let i = 0, fi = 0; i < n; i++) {
    work.n++;
    while (stack.length && fns[stack[stack.length - 1]!]!.end < i) stack.pop();
    while (fi < fns.length && fns[fi]!.head <= i) {
      if (fns[fi]!.end >= i) stack.push(fi);
      fi++;
    }
    if (stack.length) owner[i] = stack[stack.length - 1]!;
  }
  return owner;
}
