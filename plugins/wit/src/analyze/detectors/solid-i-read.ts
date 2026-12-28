/**
 * What the solid-i readers (ARCH-34) share: the shape of one file's types, the name rules, the names that
 * are never implementers, and the matched-bracket table. The brace languages are read by `solid-i-braces.ts`,
 * Python by `solid-i-python.ts`, and `solid-i.ts` joins the files.
 */
import { ID, OP, type Tok, type Work } from "../code/tokenize.ts";
import type { Body } from "./solid-i-body.ts";

/** A member a class defines: its name, what its body does, the interface it names explicitly (C#), whether it is public and whether it has no body. */
export type Member = { name: string; body: Body; explicit: string; open: boolean; abstract: boolean };
/** A type a class names as a base, and whether it is written as an interface. */
export type Base = { name: string; iface: boolean };
export type ClassType = { name: string; line: number; bases: Base[]; members: Member[]; skip: boolean };
/** An interface's own members, those an implementer must define (Python's abstract methods), and what it extends. */
export type InterfaceType = { name: string; members: string[]; abstract: string[]; extends: string[] };
export type Types = { interfaces: InterfaceType[]; classes: ClassType[] };

export const set = (s: string) => new Set(s.split(" "));
/** An identifier of at most 128 letters, digits and joiners. */
export const NAME = /^[\p{L}\p{Nl}_$][\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}$]{0,127}$/u;
/** Words that end a type's header. */
export const HEADER_END = set("class interface struct record enum object");
/** At most this many bases are kept per class, and declarations per interface name. */
export const BASES_MAX = 64;
const TEST_DOUBLE = /^(?:Fake|Mock|Stub|Spy|Dummy)(?![a-z])|(?:Fake|Mock|Stub|Spy|Dummy)$/;
const NULL_OBJECT = /^(?:Null|NoOp|Noop|Nop|Nil|Empty)(?![a-z])/;

export const isOp = (t: Tok | undefined, s: string): boolean => t !== undefined && t.k === OP && t.t === s;
/** A type's name: an identifier of at most 128 letters, digits and joiners that isn't a type keyword. */
export const isName = (t: Tok | undefined): t is Tok => t !== undefined && t.k === ID && !HEADER_END.has(t.t) && NAME.test(t.t);
/** A test double's or a null object's name, which is never an implementer. */
export const skippedName = (name: string): boolean => TEST_DOUBLE.test(name) || NULL_OBJECT.test(name);

/** Which bracket closes which, both ways (-1 when none does); a closer with no opener of its kind is skipped. */
export function brackets(toks: Tok[], work: Work): Int32Array {
  const match = new Int32Array(toks.length).fill(-1);
  const stack: number[] = [];
  const open: Record<string, number> = { "(": 0, "[": 0, "{": 0 };
  const opener: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (let k = 0; k < toks.length; k++) {
    work.n++;
    const t = toks[k]!;
    if (t.k !== OP) continue;
    if (t.t in open) {
      stack.push(k);
      open[t.t]!++;
      continue;
    }
    const want = opener[t.t];
    if (want === undefined || open[want] === 0) continue;
    for (let o = stack.pop()!; ; o = stack.pop()!) {
      work.n++;
      open[toks[o]!.t]!--;
      if (toks[o]!.t === want) {
        match[o] = k;
        match[k] = o;
        break;
      }
    }
  }
  return match;
}
