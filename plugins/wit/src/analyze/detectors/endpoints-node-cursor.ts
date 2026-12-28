/**
 * The endpoints-node detector's token cursor (CODE-16): bracket matching over the lexer's tokens and the
 * small readers the detector builds on (call arguments, object literals, string and name arguments,
 * TypeScript type arguments). Every reader looks only at the top level of the range it is given, jumping
 * over nested brackets, and counts its steps, so the detector stays linear.
 */
import type { JsToken } from "./endpoints-node-lexer.ts";

/** A run of tokens, `s` inclusive to `e` exclusive. */
export type Range = { s: number; e: number };

const OPEN = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const NONE: JsToken = { kind: "punct", value: "", start: 0, end: 0 };
/** The most tokens a TypeScript type argument list may span. */
const TYPE_ARGS = 64;

export class Cursor {
  readonly toks: JsToken[];
  readonly n: number;
  /** For each bracket, the index of its partner, else -1. */
  readonly match: Int32Array;
  steps = 0;

  constructor(toks: JsToken[]) {
    this.toks = toks;
    this.n = toks.length;
    this.match = new Int32Array(this.n).fill(-1);
    const open: number[] = [];
    for (let i = 0; i < this.n; i++) {
      const t = toks[i]!;
      if (t.kind !== "punct") continue;
      if (OPEN.has(t.value)) open.push(i);
      else if (open.length && OPEN.get(toks[open[open.length - 1]!]!.value) === t.value) {
        const o = open.pop()!;
        this.match[o] = i;
        this.match[i] = o;
      }
    }
    this.steps += this.n;
  }

  tok(i: number): JsToken {
    return this.toks[i] ?? NONE;
  }
  /** Whether token `i` is the punctuation `v`. */
  p(i: number, v: string): boolean {
    const t = this.tok(i);
    return t.kind === "punct" && t.value === v;
  }
  /** Token `i`'s name, if it is one. */
  id(i: number): string | null {
    const t = this.tok(i);
    return t.kind === "ident" ? t.value : null;
  }
  /** Token `i`'s value, if it is a string. */
  str(i: number): string | null {
    const t = this.tok(i);
    return t.kind === "string" ? t.value : null;
  }
  /** Whether token `i` follows a `.` or `?.` (so it is a member, not a bare name). */
  dotBefore(i: number): boolean {
    return this.p(i - 1, ".") || this.p(i - 1, "?.");
  }
  /** The partner of the bracket at `i`, or -1. */
  close(i: number): number {
    return i >= 0 && i < this.n ? this.match[i]! : -1;
  }

  /** The comma-separated parts at the top level of `s`..`e` (exclusive both ends), empty parts dropped. */
  split(s: number, e: number): Range[] {
    const out: Range[] = [];
    let from = s + 1;
    for (let j = s + 1; j < e; j++) {
      this.steps++;
      const m = this.match[j]!;
      if (m > j && OPEN.has(this.toks[j]!.value)) j = m;
      else if (this.p(j, ",")) {
        if (j > from) out.push({ s: from, e: j });
        from = j + 1;
      }
    }
    if (e > from) out.push({ s: from, e });
    return out;
  }

  /** The string a range is, alone. */
  strOf(r: Range | undefined): string | null {
    return r && r.e - r.s === 1 ? this.str(r.s) : null;
  }
  /** Whether a range is exactly one bracketed group opening with `v`. */
  group(r: Range | undefined, v: string): boolean {
    return !!r && this.p(r.s, v) && this.match[r.s] === r.e - 1;
  }
  /** The strings a range is: one string, or an array of nothing but strings. */
  stringsOf(r: Range | undefined): string[] | null {
    const one = this.strOf(r);
    if (one !== null) return [one];
    if (!this.group(r, "[")) return null;
    const items = this.split(r!.s, r!.e - 1).map((x) => this.strOf(x));
    return items.length && items.every((x) => x !== null) ? (items as string[]) : null;
  }
  /** A range that is a name or a dotted chain of names (`list`, `ctrl.list`), as written. */
  dotted(r: Range | undefined): string | null {
    if (!r || (r.e - r.s) % 2 === 0) return null;
    const parts: string[] = [];
    for (let j = r.s; j < r.e; j += 2) {
      this.steps++;
      const name = this.id(j);
      if (name === null || (j + 1 < r.e && !this.p(j + 1, "."))) return null;
      parts.push(name);
    }
    return parts.join(".");
  }
  /** An object literal's top-level properties (`a: …`, shorthand `a`, `'a': …`) by key, or null if `r` is no object literal. */
  props(r: Range | undefined): Map<string, Range> | null {
    if (!this.group(r, "{")) return null;
    const out = new Map<string, Range>();
    for (const part of this.split(r!.s, r!.e - 1)) {
      const key = this.id(part.s) ?? this.str(part.s);
      if (key === null) continue;
      if (part.e - part.s === 1) out.set(key, part);
      else if (this.p(part.s + 1, ":")) out.set(key, { s: part.s + 2, e: part.e });
    }
    return out;
  }

  /** Past a TypeScript type argument list opening at `k` (`<…>`), or -1 if none closes within reach. */
  skipTypeArgs(k: number): number {
    let depth = 0;
    for (let j = k; j < this.n && j < k + TYPE_ARGS; j++) {
      this.steps++;
      if (this.p(j, "<")) depth++;
      else if (this.p(j, ">")) {
        if (--depth === 0) return j + 1;
      } else if (this.p(j, ";")) return -1;
      else if (this.match[j]! > j) j = this.match[j]!;
    }
    return -1;
  }
}
