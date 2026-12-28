/**
 * Same-file string constants in Java and Kotlin, for the JVM detectors that read names through them
 * (`endpoints-jvm`'s paths, CODE-18, and `models-jvm`'s tables and columns, CODE-23): `static final
 * String` fields, Java interface fields (which are static final) and Kotlin `const val`s, declared
 * anywhere in the file, whose values are string literals and names joined with `+` or (Kotlin) `$NAME`
 * and `${NAME}` templates. A name declared twice with different values, a cycle, a call, a char or a
 * text block resolves to nothing.
 *
 * - **Linear work**: the tokens are read once, constant chains resolve at most 32 deep and once each,
 *   and the text they build is charged to a budget that is a multiple of the input.
 */
import { ID, OP, STR, type Tok, type Work } from "./tokenize.ts";

/** A file's tokens and text, and what its constants resolve to so far, within a text budget. */
export type Constants = {
  toks: Tok[];
  text: string;
  kotlin: boolean;
  work: Work;
  /** Characters left for resolved constants (and whatever else the reader charges to it). */
  budget: number;
  /** Each constant's value expressions, as many as it is declared. */
  consts: Map<string, Tok[][]>;
  values: Map<string, string | null>;
  busy: Set<string>;
  depth: number;
};

/** Words that may stand before a Java field's type. */
const JAVA_MODIFIERS = new Set("public private protected static final abstract transient volatile synchronized native strictfp default sealed".split(" "));
const MAX_DEPTH = 32;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const NAME_AT = /[\p{L}_][\p{L}\p{N}_]*/uy;

/** A file's constants, collected and not yet resolved, with a text budget of four times the file and 4,096. */
export function readConstants(toks: Tok[], text: string, kotlin: boolean, work: Work): Constants {
  const C: Constants = { toks, text, kotlin, work, budget: 4 * text.length + 4096, consts: new Map(), values: new Map(), busy: new Set(), depth: 0 };
  collectConstants(C);
  return C;
}

/** A declared name, without Kotlin's backticks. */
function nameOf(t: Tok): string {
  return t.t.startsWith("`") ? t.t.slice(1, -1) : t.t;
}

/**
 * Every Java `static final String NAME = …;` or `String NAME = …;` directly in an interface body, and
 * every Kotlin `const val NAME = …`, whose value is strings and names joined with `+`.
 */
function collectConstants(C: Constants) {
  const { toks } = C;
  /** Whether each open brace is an interface's (or annotation type's) body. */
  const interfaces: boolean[] = [];
  let opening = false;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k === OP && t.t === "{") {
      interfaces.push(opening);
      opening = false;
    } else if (t.k === OP && t.t === "}") interfaces.pop();
    else if (t.k === ID && t.t === "interface") opening = true;
    let at = -1;
    let named = i + 1;
    if (!C.kotlin && t.t === "String" && toks[i + 1]?.k === ID && toks[i + 2]?.t === "=") {
      if (interfaces[interfaces.length - 1] === true || staticFinal(C, i)) at = i + 3;
    } else if (C.kotlin && t.t === "const" && toks[i + 1]?.t === "val" && toks[i + 2]?.k === ID) {
      named = i + 2;
      const eq = toks[i + 3]?.t === ":" ? i + 5 : i + 3;
      if (toks[eq]?.t === "=") at = eq + 1;
    }
    if (at < 0) continue;
    const end = expressionEnd(C, at);
    const after = toks[end];
    const ends = C.kotlin ? !after || after.bol || after.t === ";" || after.t === "}" : after?.t === ";";
    if (end < 0 || !ends) continue;
    const name = nameOf(toks[named]!);
    const list = C.consts.get(name) ?? [];
    list.push(toks.slice(at, end));
    C.consts.set(name, list);
  }
}

/** Whether the modifiers just before the Java type at `i` include `static` and `final`. */
function staticFinal(C: Constants, i: number): boolean {
  const { toks } = C;
  const seen = new Set<string>();
  for (let k = i - 1; toks[k]?.k === ID && JAVA_MODIFIERS.has(toks[k]!.t); k--) {
    C.work.n++;
    seen.add(toks[k]!.t);
  }
  return seen.has("static") && seen.has("final");
}

/** The end of a run `atom (+ atom)*` from `j`, an atom a string or a dotted name; -1 when there is none. */
function expressionEnd(C: Constants, j: number): number {
  const { toks } = C;
  let k = j - 1;
  do {
    k++;
    C.work.n++;
    const t = toks[k];
    if (t?.k === STR) k++;
    else if (t?.k === ID) for (k++; toks[k]?.t === "." && toks[k + 1]?.k === ID; k += 2) C.work.n++;
    else return -1;
  } while (toks[k]?.t === "+");
  return k;
}

/** The text of `atom (+ atom)*`, or null when any part doesn't resolve or the text budget is spent. */
export function concat(C: Constants, item: Tok[]): string | null {
  let out = "";
  let k = -1;
  do {
    k++;
    C.work.n++;
    const t = item[k];
    let part: string | null;
    if (t?.k === STR) {
      part = literal(C, t);
      k++;
    } else if (t?.k === ID) {
      let name = t.t;
      for (k++; item[k]?.t === "." && item[k + 1]?.k === ID; k += 2) name = item[k + 1]!.t;
      part = constant(C, name);
    } else return null;
    if (part === null) return null;
    out += part;
    C.budget -= part.length;
    if (C.budget < 0) return null;
  } while (item[k]?.t === "+");
  return k === item.length ? out : null;
}

/** A constant's value: null when it is unknown, declared with different values, circular, too deep or a call. */
function constant(C: Constants, name: string): string | null {
  if (C.values.has(name)) return C.values.get(name)!;
  const exprs = C.consts.get(name);
  if (!exprs || C.busy.has(name) || C.depth >= MAX_DEPTH) return null;
  C.busy.add(name);
  C.depth++;
  let value: string | null = null;
  for (const [n, expr] of exprs.entries()) {
    const v = concat(C, expr);
    if (v === null || (n > 0 && v !== value)) {
      value = null;
      break;
    }
    value = v;
  }
  C.depth--;
  C.busy.delete(name);
  C.values.set(name, value);
  return value;
}

/** A string literal's value: escapes decoded and Kotlin templates resolved; null for a text block, a char or an unclosed string. */
function literal(C: Constants, t: Tok): string | null {
  const raw = C.text.slice(t.at, t.to);
  C.work.n += raw.length;
  if (raw.length < 2 || raw[0] !== '"' || raw[raw.length - 1] !== '"' || raw.startsWith('"""')) return null;
  const body = raw.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; ) {
    const c = body[i]!;
    if (c === "\\" && i + 1 < body.length) {
      const [s, next] = escape(body, i + 1);
      out += s;
      i = next;
    } else if (c === "$" && C.kotlin && (body[i + 1] === "{" || NAME.test(body[i + 1] ?? ""))) {
      const [s, next] = template(C, body, i);
      if (s === null) return null;
      out += s;
      i = next;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const ESCAPES = new Map([["b", "\b"], ["t", "\t"], ["n", "\n"], ["f", "\f"], ["r", "\r"], ["s", " "]]);

/** The escape whose letter is at `j` (after the backslash): its text and the index after it. */
function escape(body: string, j: number): [string, number] {
  const c = body[j]!;
  if (c === "u") {
    let k = j;
    while (body[k] === "u") k++;
    const hex = body.slice(k, k + 4);
    return /^[0-9a-fA-F]{4}$/.test(hex) ? [String.fromCharCode(parseInt(hex, 16)), k + 4] : [c, j + 1];
  }
  if (c >= "0" && c <= "7") {
    let k = j;
    const most = j + (c <= "3" ? 3 : 2);
    while (k < most && body[k]! >= "0" && body[k]! <= "7") k++;
    return [String.fromCharCode(parseInt(body.slice(j, k), 8)), k];
  }
  return [ESCAPES.get(c) ?? c, j + 1];
}

/** A Kotlin `$NAME` or `${NAME}` at `i`: the constant's value (null when it isn't one) and the index after it. */
function template(C: Constants, body: string, i: number): [string | null, number] {
  if (body[i + 1] === "{") {
    const close = body.indexOf("}", i + 2);
    const name = body.slice(i + 2, close < 0 ? i + 2 : close);
    return [NAME.test(name) ? constant(C, name) : null, close + 1];
  }
  NAME_AT.lastIndex = i + 1;
  const name = NAME_AT.exec(body)![0];
  return [constant(C, name), i + 1 + name.length];
}
