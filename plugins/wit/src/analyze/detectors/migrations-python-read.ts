/**
 * The reading of the migrations-python detector (CODE-25): one Python file's tokens with each bracket's
 * partner and its top-level statements, its imports, string constants, defs and classes, and the values,
 * argument lists and names its operations are read from, plus the operation and partly-read records both
 * frameworks emit. Pure, linear in the file and never throwing; it reads the code scanner's Python tokens
 * (so comments, docstrings and strings are never code).
 */
import { SPECS } from "../code/languages.ts";
import { ID, lex, STR, type Tok, type Work } from "../code/tokenize.ts";

export type MigrationFile = { path: string; text: string };
export type MigrationFramework = "alembic" | "django";
export type MigrationOpKind = "create_table" | "column" | "add_column" | "drop_column" | "alter_column" | "rename_column" | "rename_table" | "create_index" | "fk" | "drop_table";
export type MigrationOp = {
  op: MigrationOpKind;
  framework: MigrationFramework;
  table: string;
  /** The column of a column operation. */
  column?: string;
  /** An index's or a foreign key's columns. */
  columns?: string[];
  /** A rename's new name (a column's, or a table's without its schema for Alembic). */
  to?: string;
  /** A foreign key's referenced table. */
  target?: string;
  destructive: boolean;
  file: string;
  line: number;
  key: string;
};
/** An operation that may change the schema but can't be read: never an operation, never a drop. */
export type PartlyRead = { file: string; line: number; framework: MigrationFramework; what: string };
export type PythonMigrations = { ops: MigrationOp[]; partly: PartlyRead[] };

/** A name kept: a letter or `_`, then letters, digits, `_` or `$`, at most 128 in all. */
export const NAME = /^[\p{L}_][\p{L}\p{N}_$]{0,127}$/u;
/** Each opening bracket's partner; a Map, so an identifier named like a prototype member is never one. */
const OPEN = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const CLOSE = new Set([")", "]", "}"]);

/** A call's or a list's argument: keyword (or null) and its token range. */
export type Arg = { kw: string | null; from: number; to: number };
/** A parsed value: string literal(s) (`s` null when one can't be read), a dotted name, a call, a list or tuple, a dict, or anything else. */
export type Val =
  | { k: "str"; s: string | null }
  | { k: "name"; d: string }
  | { k: "call"; callee: string[]; open: number }
  | { k: "list"; open: number; end: number }
  | { k: "dict"; open: number; end: number }
  | { k: "bad" };
const BAD: Val = { k: "bad" };

/** One file's tokens, each opening bracket's partner (or -1), the starts of its top-level statements, and memoised argument lists. */
export type Src = { file: string; text: string; toks: Tok[]; match: Int32Array; tops: number[]; work: Work; memo: Map<number, Arg[]> };

export type Out = { ops: MigrationOp[]; partly: PartlyRead[]; work: Work };

// ---- reading --------------------------------------------------------------------------------------

/** Lexes a file, pairing brackets and finding its top-level statements in one pass. */
export function source(file: string, text: string, work: Work): Src {
  const toks = lex(text, SPECS.python!.lex, work).toks;
  const match = new Int32Array(toks.length).fill(-1);
  const tops: number[] = [];
  const stack: number[] = [];
  const base = toks[0]?.col ?? 0;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i]!;
    if (t.bol && t.col <= base) tops.push(i);
    if (OPEN.has(t.t)) stack.push(i);
    else if (CLOSE.has(t.t) && stack.length && OPEN.get(toks[stack[stack.length - 1]!]!.t) === t.t) {
      const o = stack.pop()!;
      match[o] = i;
      match[i] = o;
    }
  }
  return { file, text, toks, match, tops, work, memo: new Map() };
}

export type Def = { name: string; body: number; end: number };
export type Top = { alembic: Set<string>; migrations: string | null; consts: Map<string, string>; defs: Def[]; classes: Def[] };

/** The top-level statements: imports, string constants, defs and classes with their bodies. */
export function topLevel(S: Src): Top {
  const { toks, tops } = S;
  const top: Top = { alembic: new Set(), migrations: null, consts: new Map(), defs: [], classes: [] };
  for (let n = 0; n < tops.length; n++) {
    const a = tops[n]!;
    const end = n + 1 < tops.length ? tops[n + 1]! : toks.length;
    const t = toks[a]!;
    if (t.k !== ID) continue;
    if (t.t === "from") imports(S, a, end, top);
    else if (t.t === "def" || t.t === "class") {
      const d = header(S, a, end);
      if (d) (t.t === "def" ? top.defs : top.classes).push(d);
    } else constant(S, a, end, top);
  }
  return top;
}

/** `from alembic import op [as x]` and `from django.db import migrations [as m]`, bracketed or not. */
function imports(S: Src, a: number, end: number, top: Top) {
  const { toks } = S;
  const mod = dotted(S, a + 1, end);
  if (!mod || toks[mod.end]?.t !== "import") return;
  const from = mod.parts.join(".");
  const want = from === "alembic" ? "op" : from === "django.db" ? "migrations" : null;
  if (!want) return;
  for (let j = mod.end + 1; j < end && toks[j]!.t !== ";"; j++) {
    S.work.n++;
    const t = toks[j]!;
    if (t.k !== ID || t.t !== want || toks[j - 1]!.t === "as") continue;
    const alias = toks[j + 1]?.t === "as" && toks[j + 2]?.k === ID ? toks[j + 2]!.t : t.t;
    if (want === "op") top.alembic.add(alias);
    else top.migrations = alias;
  }
}

/** A module-level `NAME = "literal"` (or annotated) whose value reads as an identifier. */
function constant(S: Src, a: number, end: number, top: Top) {
  const { toks } = S;
  let eq = a + 1;
  if (toks[eq]?.t === ":") while (eq < end && toks[eq]!.t !== "=") eq++;
  if (toks[eq]?.t !== "=" || eq >= end) return;
  let b = eq + 1;
  while (b < end && toks[b]!.t !== ";") b++;
  const v = val(S, eq + 1, b);
  if (v.k === "str" && v.s !== null && NAME.test(v.s)) top.consts.set(toks[a]!.t, v.s);
}

/** `def name(…) [-> …]:` or `class Name[(…)]:` at `a`: its name and body, which runs to the next top-level statement. */
function header(S: Src, a: number, end: number): Def | null {
  const { toks, match } = S;
  const name = toks[a + 1];
  if (name?.k !== ID) return null;
  let i = a + 2;
  while (i < end && toks[i]!.t !== ":") {
    S.work.n++;
    i = match[i]! > i ? match[i]! + 1 : i + 1;
  }
  return i < end ? { name: name.t, body: i + 1, end } : null;
}

/** A dotted name `a.b.c` at `i`, and the index after it. */
function dotted(S: Src, i: number, b: number): { parts: string[]; end: number } | null {
  const { toks } = S;
  if (i >= b || toks[i]!.k !== ID) return null;
  const parts = [toks[i]!.t];
  let j = i + 1;
  while (j + 1 < b && toks[j]!.t === "." && toks[j + 1]!.k === ID) {
    parts.push(toks[j + 1]!.t);
    j += 2;
  }
  S.work.n += j - i;
  return { parts, end: j };
}

/** The value filling `[a, b)`. */
export function val(S: Src, a: number, b: number): Val {
  const { toks, match } = S;
  if (a >= b) return BAD;
  const t = toks[a]!;
  if (t.k === STR) {
    let s: string | null = "";
    for (let i = a; i < b; i++) {
      if (toks[i]!.k !== STR) return BAD;
      const part = literal(S, toks[i]!);
      s = s === null || part === null ? null : s + part;
    }
    return { k: "str", s };
  }
  if (t.k === ID) {
    const d = dotted(S, a, b)!;
    if (d.end === b) return { k: "name", d: d.parts.join(".") };
    return toks[d.end]!.t === "(" && match[d.end] === b - 1 ? { k: "call", callee: d.parts, open: d.end } : BAD;
  }
  if (match[a] !== b - 1) return BAD;
  return t.t === "{" ? { k: "dict", open: a, end: b - 1 } : { k: "list", open: a, end: b - 1 };
}

/** A plain string literal's text (no f-, b- or unterminated strings), as written. */
function literal(S: Src, t: Tok): string | null {
  S.work.n += t.to - t.at;
  const s = S.text.slice(t.at, t.to);
  let p = 0;
  while (p < s.length && /[rRuU]/.test(s[p]!)) p++;
  const q = s[p];
  if (q !== '"' && q !== "'") return null;
  const quote = s.startsWith(q.repeat(3), p) ? q.repeat(3) : q;
  if (s.length < p + 2 * quote.length || !s.endsWith(quote)) return null;
  return s.slice(p + quote.length, s.length - quote.length);
}

/** The items between `open` and its partner (or `end` when it has none), split at top-level commas; memoised. */
export function items(S: Src, open: number, end = S.match[open]!): Arg[] {
  const memo = S.memo.get(open);
  if (memo) return memo;
  const { toks, match } = S;
  const b = match[open]! > open ? match[open]! : end;
  const out: Arg[] = [];
  let s = open + 1;
  for (let i = open + 1; i <= b; i++) {
    S.work.n++;
    if (i < b && toks[i]!.t !== ",") {
      if (match[i]! > i && match[i]! < b) i = match[i]!;
      continue;
    }
    if (i > s) {
      const kw = toks[s]!.k === ID && toks[s + 1]?.t === "=" && s + 2 < i ? toks[s]!.t : null;
      out.push({ kw, from: kw === null ? s : s + 2, to: i });
    }
    s = i + 1;
  }
  S.memo.set(open, out);
  return out;
}

/** A call's argument: the keyword `kw`, else the `pos`th positional. */
export function arg(S: Src, args: Arg[], pos: number, kw: string): Arg | undefined {
  S.work.n += args.length;
  let n = 0;
  let found: Arg | undefined;
  for (const x of args) {
    if (x.kw === kw) return x;
    if (x.kw === null && n++ === pos) found = x;
  }
  return found;
}

export const argVal = (S: Src, x: Arg | undefined): Val => (x ? val(S, x.from, x.to) : BAD);
export const named = (s: string | null) => (s !== null && NAME.test(s) ? s : null);

/** A name: a string literal, or a constant, that reads as an identifier. */
export function nameOf(S: Src, x: Arg | undefined, consts: Map<string, string> | null): string | null {
  const v = argVal(S, x);
  if (v.k === "str") return named(v.s);
  return v.k === "name" && consts ? (consts.get(v.d) ?? null) : null;
}

/** A list's (or tuple's) items, or null. */
export function listOf(S: Src, x: Arg | undefined): Arg[] | null {
  const v = argVal(S, x);
  return v.k === "list" ? items(S, v.open) : null;
}

/** A list of names, or null when it isn't one or any of them can't be read. */
export function names(S: Src, x: Arg | undefined, consts: Map<string, string> | null): string[] | null {
  const l = listOf(S, x);
  if (!l || !l.length) return null;
  const out: string[] = [];
  for (const i of l) {
    const n = nameOf(S, i, consts);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

export const isTrue = (S: Src, x: Arg | undefined, word: string) => !!x && x.to === x.from + 1 && S.toks[x.from]!.t === word;

// ---- output ---------------------------------------------------------------------------------------

export type Emit = Omit<MigrationOp, "framework" | "file" | "line" | "key" | "destructive">;

function keyOf(o: Emit): string {
  switch (o.op) {
    case "create_table":
    case "drop_table":
      return `${o.op} ${o.table}`;
    case "rename_column":
      return `rename_column ${o.table}.${o.column} -> ${o.to}`;
    case "rename_table":
      return `rename_table ${o.table} -> ${o.to}`;
    case "create_index":
      return `create_index ${o.table}(${o.columns!.join(",")})`;
    case "fk":
      return `fk ${o.table}.${o.columns!.join(",")} -> ${o.target}`;
    default:
      return `${o.op} ${o.table}.${o.column}`;
  }
}

export function emit(out: Out, S: Src, framework: MigrationFramework, line: number, o: Emit) {
  const key = keyOf(o);
  out.work.n += 1 + key.length;
  out.ops.push({ ...o, framework, destructive: o.op === "drop_table" || o.op === "drop_column", file: S.file, line, key });
}

export function partly(out: Out, S: Src, framework: MigrationFramework, line: number, what: string) {
  out.work.n++;
  out.partly.push({ file: S.file, line, framework, what });
}
