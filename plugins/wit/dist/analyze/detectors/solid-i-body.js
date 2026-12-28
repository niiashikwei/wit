/**
 * What a member's body does, for the I proxy (ARCH-34): a **stub** (empty, only comments, `pass`, `...` or
 * a docstring, or a first statement that throws not-implemented or unsupported unconditionally), **trivial**
 * (it only returns a constant, `null`, an empty collection, a constant field or a parameter unchanged) or
 * **real** (anything else). Read from the code scanner's tokens, so comments are never code; a throw's
 * message is read from the source only to test it and is never kept. Each call reads a bounded number of
 * tokens past the body's start, so the work is linear in the members.
 */
import { ID, NUM, OP, STR,                     } from "../code/tokenize.js";

                                               

/** The tokens, the source they came from, which bracket closes which (-1 when none does) and the step counter. */
                                                                                  

const set = (s        ) => new Set(s.split(" "));
/** Exceptions that say not implemented or unsupported by their name alone. */
const NOT_IMPLEMENTED = set("NotImplementedError NotImplementedException NotSupportedException UnsupportedOperationException NotImplemented");
/** Exceptions that say it only by their message. */
const SAYS_IT = set("Error Exception RuntimeException IllegalStateException InvalidOperationException TypeError");
const MESSAGE = /\bnot\s+(?:yet\s+)?(?:implemented|supported)\b|\bunsupported\b|\bunimplemented\b/i;
const MESSAGE_MAX = 300;
/** Words that are constants. */
const LITERAL = set("null true false undefined None True False nil this self default Unit NaN Infinity");
/** Calls that give an empty value. */
const EMPTY = set("of empty Empty emptyList emptySet emptyMap emptyArray emptySequence listOf setOf mapOf arrayOf flowOf resolve FromResult iter list dict set tuple frozenset");
/** A constant field after a dot: `Duration.ZERO`, `NullScope.Instance`, `Task.CompletedTask`, `string.Empty`. */
const CONSTANT = /^(?:[A-Z][A-Z0-9_]+|Empty|Instance|Default|None|Zero|CompletedTask|Unit)$/;
/** Operators a constant expression may hold. */
const CONSTANT_OPS = set(". , - + * ** / % ! < > ? : << |");
const CONSTANT_MAX = 32;

const isOp = (t                 , s        )          => t !== undefined && t.k === OP && t.t === s;

/** Whether the exception thrown or raised from `k` (after `throw` or `raise`) says not implemented or unsupported. */
export function notImplemented(r         , k        )          {
  const { toks } = r;
  if (toks[k]?.t === "new") k++;
  if (toks[k]?.k !== ID) return false;
  while (isOp(toks[k + 1], ".") && toks[k + 2]?.k === ID) k += 2;
  r.work.n += 1;
  const name = toks[k] .t;
  if (NOT_IMPLEMENTED.has(name)) return true;
  const open = k + 1;
  if (!SAYS_IT.has(name) || !isOp(toks[open], "(") || r.match[open]  < 0) return false;
  const from = toks[open] .to;
  const text = r.src.slice(from, Math.min(toks[r.match[open] ] .at, from + MESSAGE_MAX));
  r.work.n += text.length;
  return MESSAGE.test(text);
}

/**
 * Where a constant expression starting at `a` ends (before `end`), or -1 when it isn't one: literals,
 * numbers, strings, constant fields, empty-value calls and brackets of them, or a lone parameter.
 */
export function constantEnd(r         , a        , end        , params             )         {
  const { toks } = r;
  let depth = 0;
  let k = a;
  for (; k < end && k - a < CONSTANT_MAX; k++) {
    r.work.n++;
    const t = toks[k] ;
    if (t.k === NUM) continue;
    if (t.k === STR) {
      if (interpolated(r, t)) return -1;
      continue;
    }
    if (t.k === OP) {
      if (t.t === ";" && depth === 0) break;
      if (t.t === "(" || t.t === "[" || t.t === "{") depth++;
      else if (t.t === ")" || t.t === "]" || t.t === "}") {
        if (depth === 0) break;
        depth--;
      } else if (!CONSTANT_OPS.has(t.t)) return -1;
      continue;
    }
    const next = toks[k + 1];
    if (LITERAL.has(t.t) || isOp(next, ".") || (isOp(toks[k - 1], ".") && CONSTANT.test(t.t))) continue;
    if (EMPTY.has(t.t) && (isOp(next, "(") || isOp(next, "<"))) {
      if (isOp(next, "<")) k = angleEnd(r, k + 1, end);
      continue;
    }
    if (k === a && params.has(t.t)) continue;
    return -1;
  }
  return k - a >= CONSTANT_MAX ? -1 : k;
}

/** Whether a string token interpolates values (`${x}`, Kotlin's `$x`, Python's f-strings, C#'s `$"…"`), so it isn't a constant. */
function interpolated(r         , t     )          {
  const raw = r.src.slice(t.at, Math.min(t.to, t.at + MESSAGE_MAX));
  r.work.n += raw.length;
  return /^(?:[rRbBuU]?[fF]|@?\$)|\$\{|\$[A-Za-z_]/.test(raw);
}

/** The index just past the `>` closing the `<` at `k` (or `end`), type arguments read as a whole. */
function angleEnd(r         , k        , end        )         {
  let depth = 0;
  for (; k < end; k++) {
    r.work.n++;
    const t = r.toks[k] .t;
    if (t === "<") depth++;
    else if (t === ">") depth--;
    if (depth === 0) break;
  }
  return k;
}

/** A block body's kind: the tokens strictly between its braces, `a` to `b`. */
export function blockBody(r         , a        , b        , params             )       {
  const { toks } = r;
  while (a < b && isOp(toks[a], ";")) (a++, r.work.n++);
  if (a >= b) return "stub";
  const t = toks[a] ;
  if (t.t === "throw") return notImplemented(r, a + 1) ? "stub" : "real";
  if (t.t === "TODO" && isOp(toks[a + 1], "(")) return "stub";
  if (t.t !== "return") return "real";
  const e = constantEnd(r, a + 1, b, params);
  if (e === b || (e >= 0 && isOp(toks[e], ";") && e + 1 === b)) return "trivial";
  return "real";
}

/** An expression body's kind (C# `=>`, Kotlin `=`, an arrow function's): the tokens `a` to `b`. */
export function expressionBody(r         , a        , b        , params             )       {
  const { toks } = r;
  if (a >= b) return "real";
  const t = toks[a] ;
  if (t.t === "throw") return notImplemented(r, a + 1) ? "stub" : "real";
  if (t.t === "TODO" && isOp(toks[a + 1], "(")) return "stub";
  return constantEnd(r, a, b, params) === b ? "trivial" : "real";
}

/** A Python body's kind, the tokens `a` to `b`; `raises` is set when it is a stub that raises NotImplementedError. */
export function pythonBody(r         , a        , b        , params             )                                  {
  const { toks } = r;
  let k = a;
  // A docstring: the string and what continues its statement.
  if (toks[k]?.k === STR) k++;
  while (k < b && (toks[k] .t === "pass" || toks[k] .t === "...")) (k++, r.work.n++);
  if (k >= b) return { body: "stub", raises: false };
  const t = toks[k] ;
  if (t.t === "raise") return notImplemented(r, k + 1) ? { body: "stub", raises: true } : { body: "real", raises: false };
  if (t.t !== "return") return { body: "real", raises: false };
  return { body: constantEnd(r, k + 1, b, params) === b ? "trivial" : "real", raises: false };
}

/** The names among the tokens `a` to `b` (a parameter list), for a body that returns one unchanged. */
export function namesIn(r         , a        , b        )              {
  const out = new Set        ();
  for (let k = a; k < b; k++) {
    r.work.n++;
    if (r.toks[k] .k === ID) out.add(r.toks[k] .t);
  }
  return out;
}
