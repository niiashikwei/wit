/**
 * The YAML-subset reader (CODE-15): YAML text as the same tree the JSON key reader gives (`Map`s, arrays,
 * text and null), for OpenAPI here and for Liquibase changelogs, workflows, compose files and Kubernetes
 * manifests later. Pure, linear in the text and never throwing.
 *
 * What it reads: block mappings and sequences (indentless ones too), plain scalars over several lines,
 * single- and double-quoted scalars with their escapes and folded breaks, literal and folded block
 * scalars with chomping and indentation indicators, flow mappings and sequences over several lines,
 * comments, documents (`---`, `...`, directives), a BOM and CRLF line ends.
 *
 * Where it is a subset: aliases read as null and are never expanded (so no alias bomb), anchors and tags
 * are dropped, `<<` is an ordinary key, a complex key (`? `) is skipped, and a malformed line is skipped
 * rather than failing the document. An unclosed quote or flow collection ends at the next line no more
 * indented than its key. Nesting deeper than `MAX_DEPTH` reads as null.
 */
import type { Work } from "../code/tokenize.ts";
import { MAX_DEPTH, type Value } from "./openapi-json.ts";

export type { Value };

/** A line: `b` where it begins, `s` where its content begins, `e` where it ends (before any `\r`), `ind` its indent. */
type Line = { b: number; s: number; e: number; ind: number };

const SIMPLE: Record<string, string> = { "0": "\0", a: "\x07", b: "\b", t: "\t", "\t": "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", " ": " ", '"': '"', "/": "/", "\\": "\\", N: "\u0085", _: "\u00a0", L: "\u2028", P: "\u2029" };
const HEX: Record<string, number> = { x: 2, u: 4, U: 8 };
const NULLS = new Set(["", "~", "null", "Null", "NULL"]);
const space = (c: string | undefined) => c === " " || c === "\t";

/** The escape at `t[j]` (a backslash, not the last character) in a double-quoted scalar: its text and the offset after it. */
function escape(t: string, j: number): [string, number] {
  const e = t[j + 1]!;
  const n = HEX[e];
  if (!n) return [SIMPLE[e] ?? e, j + 2];
  const hex = t.slice(j + 2, j + 2 + n);
  const code = hex.length === n && /^[0-9a-fA-F]+$/.test(hex) ? parseInt(hex, 16) : -1;
  return code < 0 || code > 0x10ffff ? [`\\${e}`, j + 2] : [String.fromCodePoint(code), j + 2 + n];
}

/** Every document in `text`, in order; a document with no content is left out. */
export function readYamlDocuments(text: string, work: Work = { n: 0 }): Value[] {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const docs: Line[][] = [[]];
  for (let b = 0; b < t.length; ) {
    let e = t.indexOf("\n", b);
    if (e < 0) e = t.length;
    work.n += e - b + 1;
    const end = t[e - 1] === "\r" ? e - 1 : e;
    let s = b;
    while (s < end && space(t[s])) s++;
    const line = { b, s, e: end, ind: s - b };
    b = e + 1;
    const marker = s === line.b && (t.startsWith("---", s) || t.startsWith("...", s)) && (s + 3 === end || space(t[s + 3]));
    if (!marker) {
      docs[docs.length - 1]!.push(line);
      continue;
    }
    docs.push([]);
    if (t[s] === "-") {
      let c = s + 3;
      while (space(t[c])) c++;
      if (c < end && t[c] !== "#") docs[docs.length - 1]!.push({ b: line.b, s: c, e: end, ind: c - line.b });
    }
  }
  const out: Value[] = [];
  for (const lines of docs) {
    const r = new Reader(t, lines, work);
    r.skipBlank();
    if (r.i < lines.length) out.push(r.node(0, 0));
  }
  return out;
}

/** The first document in `text`, or null when it has none. */
export function readYaml(text: string, work: Work = { n: 0 }): Value {
  return readYamlDocuments(text, work)[0] ?? null;
}

class Reader {
  i = 0;
  private t: string;
  private lines: Line[];
  private work: Work;
  constructor(t: string, lines: Line[], work: Work) {
    this.t = t;
    this.lines = lines;
    this.work = work;
  }

  /** Whether a line holds nothing but space, a comment or a directive. */
  private blank(L: Line): boolean {
    return L.s >= L.e || this.t[L.s] === "#" || (L.ind === 0 && this.t[L.s] === "%");
  }

  skipBlank(): void {
    while (this.i < this.lines.length && this.blank(this.lines[this.i]!)) this.i++;
  }

  private dash(L: Line): boolean {
    return this.t[L.s] === "-" && (L.s + 1 === L.e || space(this.t[L.s + 1]));
  }

  /** Where a comment starts at or after `p` in the line (or its end), with trailing space trimmed. */
  private valueEnd(L: Line, p: number): number {
    let e = L.e;
    for (let j = p; j < L.e; j++) {
      this.work.n++;
      if (this.t[j] === "#" && space(this.t[j - 1])) {
        e = j;
        break;
      }
    }
    while (e > p && space(this.t[e - 1])) e--;
    return e;
  }

  /** The line's key and where its value starts, when it is `key: …`. */
  private keyAt(L: Line): { key: string; vs: number } | null {
    const t = this.t;
    const c = t[L.s]!;
    if (this.dash(L) || c === "[" || c === "{" || ((c === "?" || c === "|" || c === ">") && (L.s + 1 === L.e || space(t[L.s + 1])))) return null;
    if (c === '"' || c === "'") {
      const q = this.quotedOnLine(L, L.s);
      if (!q) return null;
      let p = q.end;
      while (space(t[p])) p++;
      return t[p] === ":" ? { key: q.text, vs: p + 1 } : null;
    }
    for (let j = L.s; j < L.e; j++) {
      this.work.n++;
      if (t[j] === "#" && space(t[j - 1])) return null;
      if (t[j] === ":" && (j + 1 === L.e || space(t[j + 1]))) return { key: t.slice(L.s, j).trimEnd(), vs: j + 1 };
    }
    return null;
  }

  /** A quoted scalar closed on its own line: its text and the offset after the closing quote. */
  private quotedOnLine(L: Line, p: number): { text: string; end: number } | null {
    const lines = [L];
    const r = new Reader(this.t, lines, this.work);
    const text = r.quoted(L, p, Infinity);
    return r.closedAt < 0 ? null : { text, end: r.closedAt };
  }

  /** The node at the current line, whose indent is at least `min`. */
  node(min: number, depth: number): Value {
    const L = this.lines[this.i]!;
    if (depth > MAX_DEPTH) {
      for (this.i++; this.i < this.lines.length && (this.blank(this.lines[this.i]!) || this.lines[this.i]!.ind >= min); ) this.i++;
      return null;
    }
    if (this.dash(L)) return this.seq(L.ind, depth);
    if (this.keyAt(L)) return this.map(L.ind, depth);
    return this.value(L, L.s, min - 1, depth, false);
  }

  private map(ind: number, depth: number): Map<string, Value> {
    const m = new Map<string, Value>();
    for (this.skipBlank(); this.i < this.lines.length; this.skipBlank()) {
      const L = this.lines[this.i]!;
      if (L.ind < ind) break;
      const k = L.ind === ind ? this.keyAt(L) : null;
      if (!k) {
        this.i++;
        continue;
      }
      m.set(k.key, this.value(L, k.vs, ind, depth + 1, true));
    }
    return m;
  }

  private seq(ind: number, depth: number): Value[] {
    const a: Value[] = [];
    for (this.skipBlank(); this.i < this.lines.length; this.skipBlank()) {
      const L = this.lines[this.i]!;
      if (L.ind < ind || (L.ind === ind && !this.dash(L))) break;
      if (L.ind > ind) {
        this.i++;
        continue;
      }
      let q = L.s + 1;
      while (q < L.e && space(this.t[q])) q++;
      if (q >= L.e || (this.t[q] === "#" && q > L.s + 1)) a.push(this.value(L, q, ind, depth + 1, false));
      else {
        L.s = q;
        L.ind = q - L.b;
        a.push(this.node(L.ind, depth + 1));
      }
    }
    return a;
  }

  /**
   * The value starting at `p` in line `L`, owned by a key or dash at indent `owner`: it consumes the
   * line and any lines the value continues onto.
   */
  private value(L: Line, p: number, owner: number, depth: number, indentless: boolean): Value {
    const t = this.t;
    while (space(t[p])) p++;
    while ((t[p] === "&" || t[p] === "!") && p < L.e) {
      while (p < L.e && !space(t[p])) p++;
      while (space(t[p])) p++;
    }
    const e = this.valueEnd(L, p);
    const c = t[p];
    if (p >= e) {
      this.i++;
      this.skipBlank();
      const N = this.lines[this.i];
      if (N && N.ind > owner) return this.node(owner + 1, depth);
      if (N && indentless && N.ind === owner && this.dash(N)) return this.seq(owner, depth);
      return null;
    }
    if (c === "|" || c === ">") return this.block(L, p, owner);
    if (c === "[" || c === "{") return this.flow(L, p, owner, depth);
    if (c === '"' || c === "'") return this.quoted(L, p, owner);
    this.i++;
    if (c === "*") return null;
    let text = t.slice(p, e);
    for (; this.i < this.lines.length; this.i++) {
      const N = this.lines[this.i]!;
      if (N.s >= N.e) continue;
      if (N.ind <= owner || t[N.s] === "#") break;
      text += ` ${t.slice(N.s, this.valueEnd(N, N.s))}`;
    }
    return NULLS.has(text) ? null : text;
  }

  /** A literal (`|`) or folded (`>`) block scalar whose header is at `p`. */
  private block(L: Line, p: number, owner: number): string {
    const t = this.t;
    let chomp = "";
    let explicit = 0;
    for (let j = p + 1; j < L.e && !space(t[j]); j++) {
      if (t[j] === "-" || t[j] === "+") chomp = t[j]!;
      else if (t[j]! >= "1" && t[j]! <= "9") explicit = Number(t[j]);
    }
    this.i++;
    const body: string[] = [];
    let at = explicit ? Math.max(owner, 0) + explicit : -1;
    for (; this.i < this.lines.length; this.i++) {
      const N = this.lines[this.i]!;
      this.work.n++;
      if (N.s >= N.e) {
        body.push("");
        continue;
      }
      if (at < 0) at = N.ind > owner ? N.ind : Infinity;
      if (N.ind < at) break;
      body.push(t.slice(N.b + at, N.e));
    }
    let blanks = 0;
    while (body.length && body[body.length - 1] === "") (body.pop(), blanks++);
    let text = body[0] ?? "";
    for (let k = 1; k < body.length; k++) {
      const line = body[k]!;
      const prev = body[k - 1]!;
      if (t[p] === "|" || line === "" || line.startsWith(" ") || prev.startsWith(" ")) text += `\n${line}`;
      else text += prev === "" ? line : ` ${line}`;
    }
    if (chomp === "+") return body.length ? `${text}\n${"\n".repeat(blanks)}` : "\n".repeat(blanks);
    return chomp === "-" || !body.length ? text : `${text}\n`;
  }

  /** Where the last quoted scalar closed (the offset after its quote), or -1 when it never did. */
  closedAt = -1;

  /** A single- or double-quoted scalar opening at `p`, folded over the lines it continues onto. */
  quoted(L: Line, p: number, owner: number): string {
    const t = this.t;
    const q = t[p]!;
    // Each line's text is gathered on its own and the lines joined once, so folding never copies
    // what came before (linear in the scalar's length).
    const parts: string[] = [];
    let out = "";
    let pos = p + 1;
    let line = L;
    this.closedAt = -1;
    for (;;) {
      let joined = false;
      for (let j = pos; j < line.e; j++) {
        this.work.n++;
        const c = t[j]!;
        if (c === q && q === "'" && t[j + 1] === "'" && j + 1 < line.e) {
          out += "'";
          j++;
        } else if (c === q) {
          this.closedAt = j + 1;
          this.i++;
          parts.push(out);
          return parts.join("");
        } else if (c === "\\" && q === '"') {
          if (j + 1 >= line.e) joined = true;
          else {
            const [text, next] = escape(t, j);
            out += text;
            j = next - 1;
          }
        } else out += c;
      }
      this.i++;
      let breaks = 0;
      while (this.i < this.lines.length && this.lines[this.i]!.s >= this.lines[this.i]!.e) (this.i++, breaks++);
      const N = this.lines[this.i];
      if (!N || N.ind <= owner) {
        parts.push(out);
        return parts.join("");
      }
      if (!joined) {
        let e = out.length;
        while (space(out[e - 1])) e--;
        out = out.slice(0, e) + (breaks ? "\n".repeat(breaks) : " ");
      }
      parts.push(out);
      out = "";
      line = N;
      pos = N.s;
    }
  }

  /** A flow mapping or sequence opening at `p`, gathered over the lines it continues onto. */
  private flow(L: Line, p: number, owner: number, depth: number): Value {
    const t = this.t;
    let g = "";
    let open = 0;
    let quote = "";
    let line = L;
    let pos = p;
    gather: for (;;) {
      let j = pos;
      for (; j < line.e; j++) {
        this.work.n++;
        const c = t[j]!;
        if (quote) {
          if (c === "\\" && quote === '"' && j + 1 < line.e) {
            g += c + t[++j];
            continue;
          }
          if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === "#" && space(t[j - 1])) break;
        else if (c === "[" || c === "{") open++;
        else if ((c === "]" || c === "}") && --open <= 0) {
          g += c;
          break gather;
        }
        g += c;
      }
      this.i++;
      for (; this.i < this.lines.length; this.i++) {
        const N = this.lines[this.i]!;
        if (N.s >= N.e) continue;
        if (N.ind <= owner && t[N.s] !== "}" && t[N.s] !== "]") return new FlowText(g, this.work).value(depth);
        break;
      }
      if (this.i >= this.lines.length) return new FlowText(g, this.work).value(depth);
      g += " ";
      line = this.lines[this.i]!;
      pos = line.s;
    }
    this.i++;
    return new FlowText(g, this.work).value(depth);
  }
}

/** A flow collection's text, gathered onto one line with its comments dropped. */
class FlowText {
  k = 0;
  private g: string;
  private work: Work;
  constructor(g: string, work: Work) {
    this.g = g;
    this.work = work;
  }

  private ws(): void {
    while (this.g[this.k] === " " || this.g[this.k] === "\t") (this.k++, this.work.n++);
  }

  /** Whether a plain scalar ends at `k`: a flow indicator, or `:` before space, an indicator or the end. */
  private stops(k: number): boolean {
    const c = this.g[k];
    if (c === "," || c === "]" || c === "}") return true;
    if (c !== ":") return false;
    const n = this.g[k + 1];
    return n === undefined || n === " " || n === "," || n === "]" || n === "}";
  }

  private plain(): string {
    const start = this.k;
    while (this.k < this.g.length && !this.stops(this.k)) (this.k++, this.work.n++);
    return this.g.slice(start, this.k).trim();
  }

  private quoted(): string {
    const q = this.g[this.k]!;
    let out = "";
    for (this.k++; this.k < this.g.length; this.k++) {
      this.work.n++;
      const c = this.g[this.k]!;
      if (c === q && q === "'" && this.g[this.k + 1] === "'") (out += "'", this.k++);
      else if (c === q) return (this.k++, out);
      else if (c === "\\" && q === '"' && this.k + 1 < this.g.length) {
        const [text, next] = escape(this.g, this.k);
        out += text;
        this.k = next - 1;
      }
      else out += c;
    }
    return out;
  }

  /** Past a collection too deep to keep: balanced brackets, quotes respected. */
  private skip(): void {
    let open = 0;
    while (this.k < this.g.length) {
      const c = this.g[this.k]!;
      if (c === '"' || c === "'") {
        this.quoted();
        continue;
      }
      this.k++;
      this.work.n++;
      if (c === "[" || c === "{") open++;
      else if ((c === "]" || c === "}") && --open === 0) return;
    }
  }

  value(depth: number): Value {
    this.ws();
    const c = this.g[this.k];
    if (c === "[" || c === "{") {
      if (depth > MAX_DEPTH) return (this.skip(), null);
      return c === "{" ? this.map(depth) : this.seq(depth);
    }
    if (c === '"' || c === "'") return this.quoted();
    if (c === "*") return (this.plain(), null);
    const text = this.plain();
    return NULLS.has(text) ? null : text;
  }

  private map(depth: number): Map<string, Value> {
    const m = new Map<string, Value>();
    for (this.k++; this.k < this.g.length; ) {
      this.ws();
      const c = this.g[this.k];
      if (c === "}") return (this.k++, m);
      if (c === ",") {
        this.k++;
        continue;
      }
      const at = this.k;
      const key = c === '"' || c === "'" ? this.quoted() : this.plain();
      if (this.k === at && c !== ":") {
        this.k++;
        continue;
      }
      this.ws();
      if (this.g[this.k] === ":") {
        this.k++;
        m.set(key, this.value(depth + 1));
      } else m.set(key, null);
    }
    return m;
  }

  private seq(depth: number): Value[] {
    const a: Value[] = [];
    for (this.k++; this.k < this.g.length; ) {
      this.ws();
      const c = this.g[this.k];
      if (c === "]") return (this.k++, a);
      if (c === ",") {
        this.k++;
        continue;
      }
      const at = this.k;
      const v = this.value(depth + 1);
      if (this.k === at) this.k++;
      else a.push(v);
    }
    return a;
  }
}
