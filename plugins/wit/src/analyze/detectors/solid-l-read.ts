/**
 * What the solid-l readers (ARCH-33) share: the types a file's read gives, the reader over one file's
 * tokens, the name tests, and what a refusal is. The brace languages' reader is `solid-l-braces.ts`,
 * Python's is `solid-l-python.ts`; `solid-l.ts` picks one for each file and joins their reads.
 */
import { ID, OP, STR, type Tok, type Work } from "../code/tokenize.ts";

export type Body = "implements" | "refuses" | "empty" | "abstract";
export type LMember = { name: string; line: number; body: Body; callsSuper: boolean };
export type LType = { name: string; kind: "class" | "interface"; bases: string[]; line: number; members: LMember[] };

/** One file's tokens, its matched-bracket table, a running count of `super` (or `base`) tokens, its text, and the work counter. */
export type Reader = { toks: Tok[]; m: Int32Array; supers: Int32Array; src: string; work: Work };

export const NAME = /^[\p{L}_$][\p{L}\p{N}_$]{0,127}$/u;
/** The most tokens a header or signature is read for. */
export const HEADER_MAX = 256;
const MESSAGE_MAX = 200;

export const set = (s: string) => new Set(s.split(" "));
export const KEYWORDS = set(
  "extends implements where of in is as from import export default new class interface record struct object type enum fun val var def return const let function async await static public private protected internal abstract sealed open data value inline partial readonly declare namespace module package this super true false null None if for while switch catch using lock foreach fixed typeof sizeof nameof when throw yield do else case try finally",
);
/** Words that are never a member's name: statements and operators a class body's code may hold. */
const NOT_MEMBER = set("if for while switch catch using lock foreach fixed return typeof sizeof nameof when throw yield do else case try finally new super this function await");
export const CONSTRUCTORS = set("constructor __init__ __new__ __post_init__ __init_subclass__");

const REFUSAL = /^(?:NotImplemented(?:Error|Exception)|(?:NotSupported|Unsupported(?:Operation)?)(?:Error|Exception))$/;
/** Errors that refuse only when their message says so. */
const GENERIC_ERRORS = set("Error Exception RuntimeException IllegalStateException InvalidOperationException SystemException ApplicationException");
const SAYS_REFUSED = /not[\s_-]*(?:yet[\s_-]*)?(?:implemented|supported)|unsupported|unimplemented/i;

export const isOp = (t: Tok | undefined, s: string) => t !== undefined && t.k === OP && t.t === s;
/** A type's name: an identifier that is no keyword. */
export const isName = (t: Tok | undefined): t is Tok => t !== undefined && t.k === ID && !KEYWORDS.has(t.t) && NAME.test(t.t);
/** A member's name: an identifier that is no statement word. */
export const isMember = (t: Tok | undefined): t is Tok => t !== undefined && t.k === ID && !NOT_MEMBER.has(t.t) && NAME.test(t.t);
/** Whether tokens `from` to `to` name `super` (C#'s `base`). */
export const callsSuper = (r: Reader, from: number, to: number) => r.supers[Math.min(to, r.toks.length)]! - r.supers[Math.max(from, 0)]! > 0;

/** Whether what follows `throw` or `raise` at `k` is a refusal: a refusal type (or Python's bare `NotImplemented`), or a generic error whose message says so. */
export function refusalAt(r: Reader, k: number, python: boolean): boolean {
  if (r.toks[k]?.t === "new") k++;
  let name = "";
  for (let n = 0; n < 8; n++) {
    r.work.n++;
    const t = r.toks[k];
    if (!t || t.k !== ID) break;
    name = t.t;
    if (!isOp(r.toks[k + 1], ".")) break;
    k += 2;
  }
  if (REFUSAL.test(name) || (python && name === "NotImplemented")) return true;
  if (!GENERIC_ERRORS.has(name) || !isOp(r.toks[k + 1], "(")) return false;
  const msg = r.toks[k + 2];
  if (msg?.k !== STR) return false;
  const text = r.src.slice(msg.at, Math.min(msg.to, msg.at + MESSAGE_MAX));
  r.work.n += text.length;
  return SAYS_REFUSED.test(text);
}
