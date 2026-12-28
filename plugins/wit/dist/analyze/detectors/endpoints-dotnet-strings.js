/**
 * The strings of the endpoints-dotnet detector (CODE-19): C# string literals (regular, verbatim and
 * interpolated), same-file `const string` fields joined with `+` and `nameof(…)`, and route templates
 * written in one canonical form. Pure, linear and never throwing; every character built is charged to
 * the shared text budget and step count.
 */
import { ID, OP, STR,                     } from "../code/tokenize.js";

/** What the detector's passes share: the tokens, the text, the constants and the step and text budgets. */
                   
              
               
             
                                                              
                 
                                                                                           
                                          
                                     
                    
                
  

const MAX_DEPTH = 32;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*(\s*\.\s*[\p{L}_][\p{L}\p{N}_]*)*$/u;

/** Charges `n` characters to the text budget and the step count: false when the budget is spent. */
export function charge(C     , n        )          {
  C.work.n += n;
  C.budget -= n;
  return C.budget >= 0;
}

// ---- constants ------------------------------------------------------------------------------------

/** Every `const string NAME = …;` in the file whose value is atoms joined with `+`. */
export function collectConstants(C     ) {
  const { toks } = C;
  for (let i = 0; i < toks.length; i++) {
    C.work.n++;
    if (toks[i] .t !== "const" || toks[i + 1]?.t !== "string" || toks[i + 2]?.k !== ID || toks[i + 3]?.t !== "=") continue;
    const end = expressionEnd(C, i + 4);
    if (end < 0 || toks[end]?.t !== ";") continue;
    const name = toks[i + 2] .t;
    const list = C.consts.get(name) ?? [];
    list.push([i + 4, end]);
    C.consts.set(name, list);
  }
}

/**
 * The end (exclusive) of a run `atom (+ atom)*` from `j`, an atom a string, a dotted name or
 * `nameof(dotted name)`; -1 when there is none.
 */
export function expressionEnd(C     , j        )         {
  const { toks } = C;
  let k = j - 1;
  do {
    k++;
    C.work.n++;
    const t = toks[k];
    if (t?.k === STR) k++;
    else if (t?.k === ID && t.t === "nameof" && toks[k + 1]?.t === "(") {
      const end = dottedEnd(C, k + 2);
      if (end < 0 || toks[end]?.t !== ")") return -1;
      k = end + 1;
    } else if (t?.k === ID) k = dottedEnd(C, k);
    else return -1;
  } while (toks[k]?.t === "+");
  return k;
}

/** The end (exclusive) of a dotted name starting at `j`, or -1 when no name starts there. */
function dottedEnd(C     , j        )         {
  const { toks } = C;
  if (toks[j]?.k !== ID) return -1;
  let k = j + 1;
  for (; toks[k]?.t === "." && toks[k + 1]?.k === ID; k += 2) C.work.n++;
  return k;
}

/** The text of `atom (+ atom)*` over tokens [from, to), or null when any part doesn't resolve or the budget is spent. */
export function concatAt(C     , from        , to        )                {
  const { toks } = C;
  if (from >= to || expressionEnd(C, from) !== to) return null;
  let out = "";
  for (let k = from; k < to; k++) {
    C.work.n++;
    const t = toks[k] ;
    if (t.k === OP) continue;
    let part               ;
    if (t.k === STR) part = literal(C, t);
    else if (t.t === "nameof" && toks[k + 1]?.t === "(") {
      k = dottedEnd(C, k + 2);
      part = toks[k - 1] .t;
    } else {
      k = dottedEnd(C, k) - 1;
      part = constant(C, toks[k] .t);
    }
    if (part === null || !charge(C, part.length)) return null;
    out += part;
  }
  return out;
}

/** A constant's value: null when it is unknown, declared with different values, circular or too deep. */
export function constant(C     , name        )                {
  if (C.values.has(name)) return C.values.get(name) ;
  const exprs = C.consts.get(name);
  if (!exprs || C.busy.has(name) || C.depth >= MAX_DEPTH) return null;
  C.busy.add(name);
  C.depth++;
  let value                = null;
  for (const [n, [from, to]] of exprs.entries()) {
    const v = concatAt(C, from, to);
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

// ---- literals -------------------------------------------------------------------------------------

/**
 * A string literal's value: escapes decoded, `""` in a verbatim string, and an interpolated string's
 * holes resolved as constants; null for a raw string, a char, an unclosed string or a hole that is
 * anything but a constant's name.
 */
export function literal(C     , t     )                {
  const raw = C.text.slice(t.at, t.to);
  C.work.n += raw.length;
  let p = 0;
  let verbatim = false;
  let interpolated = false;
  for (; raw[p] === "@" || raw[p] === "$"; p++) {
    if (raw[p] === "@") verbatim = true;
    else if (interpolated) return null;
    else interpolated = true;
  }
  const body = raw.slice(p);
  if (body.length < 2 || body[0] !== '"' || body[body.length - 1] !== '"' || body.startsWith('"""')) return null;
  const s = body.slice(1, -1);
  let out = "";
  for (let i = 0; i < s.length; ) {
    const c = s[i] ;
    if (verbatim && c === '"') {
      out += '"';
      i += 2;
    } else if (!verbatim && c === "\\" && i + 1 < s.length) {
      const [text, next] = escape(s, i + 1);
      out += text;
      i = next;
    } else if (interpolated && (c === "{" || c === "}")) {
      if (s[i + 1] === c) {
        out += c;
        i += 2;
        continue;
      }
      if (c === "}") return null;
      const close = s.indexOf("}", i + 1);
      const hole = close < 0 ? "" : s.slice(i + 1, close);
      if (!NAME.test(hole.trim())) return null;
      const parts = hole.split(".");
      const value = constant(C, parts[parts.length - 1] .trim());
      if (value === null) return null;
      out += value;
      i = close + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const ESCAPES = new Map([["0", "\0"], ["a", "\x07"], ["b", "\b"], ["e", "\x1b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"], ["v", "\v"]]);
const HEX = /^[0-9a-fA-F]+$/;

/** The escape whose letter is at `j` (after the backslash): its text and the index after it. */
function escape(s        , j        )                   {
  const c = s[j] ;
  if (c === "u" || c === "U") {
    const hex = s.slice(j + 1, j + 1 + (c === "u" ? 4 : 8));
    const code = hex.length === (c === "u" ? 4 : 8) && HEX.test(hex) ? parseInt(hex, 16) : -1;
    return code >= 0 && code <= 0x10ffff ? [String.fromCodePoint(code), j + 1 + hex.length] : [c, j + 1];
  }
  if (c === "x") {
    let k = j + 1;
    while (k < j + 5 && /[0-9a-fA-F]/.test(s.charAt(k))) k++;
    return k > j + 1 ? [String.fromCharCode(parseInt(s.slice(j + 1, k), 16)), k] : [c, j + 1];
  }
  return [ESCAPES.get(c) ?? c, j + 1];
}

// ---- route templates ------------------------------------------------------------------------------

/**
 * A route template in canonical form: one leading `/`, no empty segment, and each route parameter
 * (`{id:int}`, `{id?}`, `{*rest}`, `{**rest}`, `{id=1}`) written `{id}`; `{{` and `}}` are literal braces.
 * Null when it can't be a route: an unclosed or empty parameter, a stray `}`, or `?`, `#` or `://`
 * outside a parameter.
 */
export function canonical(C     , template        )                {
  if (!charge(C, template.length)) return null;
  let out = "";
  for (let i = 0; i < template.length; ) {
    const c = template[i] ;
    if ((c === "{" || c === "}") && template[i + 1] === c) {
      out += c;
      i += 2;
    } else if (c === "{") {
      const end = paramEnd(template, i + 1);
      if (end < 0) return null;
      const name = /^\**([^:=?}]*)/.exec(template.slice(i + 1, end)) [1] ;
      if (!name || name.includes("/") || name.includes("{")) return null;
      out += `{${name}}`;
      i = end + 1;
    } else if (c === "}" || c === "?" || c === "#") return null;
    else {
      out += c;
      i++;
    }
  }
  if (out.includes("://")) return null;
  return `/${out.split("/").filter(Boolean).join("/")}`;
}

/** The index of the `}` that closes a parameter whose name starts at `j`, `{{` and `}}` inside skipped; -1 when none does. */
function paramEnd(template        , j        )         {
  for (let k = j; k < template.length; k++) {
    const c = template[k];
    if ((c === "{" || c === "}") && template[k + 1] === c) k++;
    else if (c === "}") return k;
  }
  return -1;
}
