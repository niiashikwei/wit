// The tokenizer's language steps: each recognises one kind of comment, literal or name at a token's first
// character, consumes it and returns true, or consumes nothing and returns false. languages.ts lists the
// steps each language takes, in order; the shared loop in tokenize.ts tries them and reads an operator when
// none applies. Adding a language is a list of these (and, for a new kind of literal, one more step).
import { ID, interp,              isDigit, isIdPart, isIdStart,             NUM, newline, OP, PP, push, quoted, readOperator, STR,           } from "./tokenize.js";

const REGEX_AFTER = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);
const PY_PREFIX = /^(?:[rRbBuUfF]|[rR][bBfF]|[bBfF][rR])$/;
const CPP_PREFIX = /^(?:u8|u|U|L)$/;
const CPP_RAW = /^(?:u8|u|U|L)?R$/;

const isQuote = (c        ) => c === 34 || c === 39;
const quoteOf = (c        ) => (c === 34 ? '"' : "'");

// ---------------------------------------------------------------- comments and preprocessor lines

/** Skips to the end of the line. */
function toLineEnd(L       ) {
  while (L.i < L.n && L.s.charCodeAt(L.i) !== 10) { L.work.n++; L.i++; }
}

/** `# comment` (Python). */
export const hashComment       = (L, c) => {
  if (c !== 35) return false;
  toLineEnd(L);
  return true;
};

/** `// comment`. */
export const lineComment       = (L, c, d) => {
  if (c !== 47 || d !== 47) return false;
  toLineEnd(L);
  return true;
};

/** `/* comment *\/`; with `nested`, comments nest (Rust, Kotlin). */
export const blockComment = (nested         )       => (L, c, d) => {
  if (c !== 47 || d !== 42) return false;
  L.i += 2;
  let nest = 1;
  while (L.i < L.n) {
    L.work.n++;
    const e = L.s.charCodeAt(L.i);
    if (e === 42 && L.s.charCodeAt(L.i + 1) === 47) {
      L.i += 2;
      if (--nest === 0 || !nested) break;
    } else if (nested && e === 47 && L.s.charCodeAt(L.i + 1) === 42) {
      L.i += 2;
      nest++;
    } else {
      L.i++;
      if (e === 10) newline(L);
    }
  }
  return true;
};

/** `#` starting a line: a preprocessor directive, continued by a backslash at a line end (C, C++, C#). */
export const preprocessor       = (L, c) => {
  if (c !== 35 || !L.firstOnLine) return false;
  const s = L.s;
  while (L.i < L.n) {
    L.work.n++;
    if (s.charCodeAt(L.i) === 10) {
      if (s.charCodeAt(L.i - 1) !== 92 && !(s.charCodeAt(L.i - 1) === 13 && s.charCodeAt(L.i - 2) === 92)) break;
      L.i++;
      newline(L);
    } else L.i++;
  }
  push(L, "#", PP);
  return true;
};

/** Python: a backslash at a line end joins the lines (the next one starts no logical line). */
export const lineJoin       = (L, c, d) => {
  if (c !== 92 || !(d === 10 || (d === 13 && L.s.charCodeAt(L.i + 2) === 10))) return false;
  L.i += d === 13 ? 3 : 2;
  newline(L);
  L.firstOnLine = true;
  return true;
};

// ---------------------------------------------------------------- names, numbers, operators

/** A string literal led by the word just read (`b"..."`, `R"(...)"`); true when it took one. */
                                                                    

/** Where a name starts: a letter, `_`, `$` or beyond ASCII. */
export const nameStart = (c        ) => isIdStart(c);
/** JavaScript: also `#private`. */
export const jsNameStart = (c        , d        ) => isIdStart(c) || (c === 35 && isIdStart(d));
/** C#: `$` starts an interpolated string, not a name. */
export const csNameStart = (c        ) => isIdStart(c) && c !== 36;

/** A name or keyword, or a string literal its prefix leads. */
export const word = (start                                   , prefixes           = [])       => (L, c, d) => {
  if (!start(c, d)) return false;
  L.i++;
  while (L.i < L.n && isIdPart(L.s.charCodeAt(L.i))) { L.work.n++; L.i++; }
  const w = L.s.slice(L.tokStart, L.i);
  const q = L.s.charCodeAt(L.i);
  for (const p of prefixes) if (p(L, w, q)) return true;
  push(L, w, ID);
  return true;
};

/** A number (any base, exponent, suffix); with `separators`, C++'s 1'000. */
export const number = (separators         )       => (L, c, d) => {
  if (!isDigit(c) && !(c === 46 && isDigit(d))) return false;
  L.i++;
  while (L.i < L.n && numberGoesOn(L, separators)) { L.work.n++; L.i++; }
  push(L, "0", NUM);
  return true;
};

function numberGoesOn(L       , separators         )          {
  const s = L.s;
  const e = s.charCodeAt(L.i);
  if (isIdPart(e) || e === 46) return true;
  if (separators && e === 39 && isIdPart(s.charCodeAt(L.i + 1))) return true;
  const p = s.charCodeAt(L.i - 1);
  return (e === 43 || e === 45) && (p === 101 || p === 69) && !/^0[xX]/.test(s.slice(L.tokStart, L.tokStart + 2));
}

/** Python: operators, keeping the bracket depth that decides where a logical line ends. */
export const pyOperator       = (L) => {
  const op = readOperator(L);
  if (op === "(" || op === "[" || op === "{") L.depth++;
  else if ((op === ")" || op === "]" || op === "}") && L.depth > 0) L.depth--;
  push(L, op, OP);
  return true;
};

// ---------------------------------------------------------------- strings

/** `"..."` and `'...'` with backslash escapes; `multi`: they may run over lines (Rust). */
export const quote = (multi         )       => (L, c) => {
  if (!isQuote(c)) return false;
  L.i++;
  quoted(L, quoteOf(c), true, multi);
  push(L, '"', STR);
  return true;
};

/** Python strings: `'`, `"` or tripled, at the quote. */
function pyString(L       ) {
  const q = L.s[L.i] ;
  const triple = L.s.startsWith(q + q + q, L.i);
  L.i += triple ? 3 : 1;
  quoted(L, triple ? q + q + q : q, true, triple);
  push(L, '"', STR);
}

/** Python: `'...'`, `"..."` and triple-quoted strings. */
export const pyQuote       = (L, c) => {
  if (!isQuote(c)) return false;
  pyString(L);
  return true;
};

/** Python: `r"..."`, `b'...'`, `f"..."` and the like. */
export const pyPrefix         = (L, w, q) => {
  if (!isQuote(q) || !PY_PREFIX.test(w)) return false;
  pyString(L);
  return true;
};

/** `"""` text blocks (Java, Kotlin, C#): `escapes`, backslash escapes; `longer`, C#'s raw strings of four
 *  or more quotes. */
export const tripleQuote = (escapes         , longer         )       => (L, c, d) => {
  if (c !== 34 || d !== 34 || L.s.charCodeAt(L.i + 2) !== 34) return false;
  let run = 3;
  if (longer) while (L.s.charCodeAt(L.i + run) === 34) run++;
  L.i += run;
  quoted(L, '"'.repeat(run), escapes, true);
  push(L, '"', STR);
  return true;
};

const TEMPLATE         = { q: "`", open: "${", esc: true, multi: true, vd: false, templates: true };
const KOTLIN         = { q: '"', open: "${", esc: true, multi: false, vd: false, templates: false };

/** JavaScript: `template ${literals}`. */
export const template       = (L, c) => {
  if (c !== 96) return false;
  L.i++;
  interp(L, TEMPLATE);
  push(L, '"', STR);
  return true;
};

/** Kotlin: `"...${x}..."`. */
export const kotlinQuote       = (L, c) => {
  if (c !== 34) return false;
  L.i++;
  interp(L, KOTLIN);
  push(L, '"', STR);
  return true;
};

/** Kotlin: a `backtick name` on one line (else the backtick is an operator). */
export const backtickName       = (L, c) => {
  if (c !== 96) return false;
  const { s, i, n } = L;
  let close = i + 1;
  while (close < n && close - i < 256 && s.charCodeAt(close) !== 96 && s.charCodeAt(close) !== 10) close++;
  if (s.charCodeAt(close) !== 96) return false;
  L.i = close + 1;
  push(L, s.slice(L.tokStart, close + 1), ID);
  return true;
};

/** Go: `raw strings` in backticks. */
export const goRaw       = (L, c) => {
  if (c !== 96) return false;
  L.i++;
  quoted(L, "`", false, true);
  push(L, '"', STR);
  return true;
};

const CS_INTERP         = { q: '"', open: "{", esc: true, multi: false, vd: false, templates: false };
const CS_VERBATIM_INTERP         = { q: '"', open: "{", esc: false, multi: true, vd: true, templates: false };

/** C#: verbatim `@"..."`, interpolated `$"..."` and both (`$@"..."`, `@$"..."`, `$$"..."`). */
export const csString       = (L, c) => {
  if (c !== 64 && c !== 36) return false;
  const { s, i } = L;
  let j = i;
  let verbatim = false;
  let dollar = false;
  while (j - i < 3 && (s.charCodeAt(j) === 64 || s.charCodeAt(j) === 36)) {
    if (s.charCodeAt(j) === 64) verbatim = true;
    else dollar = true;
    j++;
  }
  if (s.charCodeAt(j) !== 34 || j - i > 2) return false;
  L.i = j + 1;
  if (dollar) interp(L, verbatim ? CS_VERBATIM_INTERP : CS_INTERP);
  else quoted(L, '"', false, true, true);
  push(L, '"', STR);
  return true;
};

/** Rust: a lifetime (`'a`) unless it closes as a character literal (`'a'`, `'\n'`); skips the quote only. */
export const lifetime       = (L, c, d) => {
  if (c !== 39 || d === 92 || L.s.charCodeAt(L.i + 2) === 39 || !isIdStart(d)) return false;
  L.i++;
  return true;
};

/** Rust: byte and C strings `b"..."`, `c"..."`, `b'x'`, over lines. */
export const rustBytes         = (L, w, q) => {
  if (!isQuote(q) || (w !== "b" && w !== "c")) return false;
  L.i++;
  quoted(L, quoteOf(q), true, true);
  push(L, '"', STR);
  return true;
};

/** Rust: raw strings `r"..."`, `r#"..."#`, `br##"..."##`, `cr"..."`. */
export const rustRaw         = (L, w, q) => {
  if ((w !== "r" && w !== "br" && w !== "cr") || (q !== 34 && q !== 35)) return false;
  let hashes = 0;
  while (L.s.charCodeAt(L.i + hashes) === 35) hashes++;
  if (L.s.charCodeAt(L.i + hashes) !== 34) return false;
  L.i += hashes + 1;
  quoted(L, '"' + "#".repeat(hashes), false, true);
  push(L, '"', STR);
  return true;
};

/** C and C++: encoding prefixes `u8"..."`, `L'x'`. */
export const cppPrefix         = (L, w, q) => {
  if (!isQuote(q) || !CPP_PREFIX.test(w)) return false;
  L.i++;
  quoted(L, quoteOf(q), true, false);
  push(L, '"', STR);
  return true;
};

/** C++: raw strings `R"delim(...)delim"` (a delimiter of at most 16 characters). */
export const cppRaw         = (L, w, q) => {
  if (q !== 34 || !CPP_RAW.test(w)) return false;
  const { s, i, n } = L;
  const open = s.slice(i + 1, i + 18).indexOf("(") + i + 1;
  const delim = s.slice(i + 1, open);
  if (open <= i || /[\s\\)"]/.test(delim)) return false;
  const close = s.indexOf(")" + delim + '"', open);
  const stop = close < 0 ? n : close + delim.length + 2;
  for (let j = i; j < stop; j++) if (s.charCodeAt(j) === 10) { L.i = j + 1; newline(L); }
  L.i = stop;
  push(L, '"', STR);
  return true;
};

// ---------------------------------------------------------------- JavaScript regex literals

/** `/regex/flags` where an operand may start (after an operator other than a closer, or a keyword). */
export const regex       = (L, c) => {
  if (c !== 47 || L.i <= L.noRegexBefore || !regexAllowed(L)) return false;
  const end = regexEnd(L, L.i + 1);
  if (end < 0) {
    const nl = L.s.indexOf("\n", L.i);
    L.noRegexBefore = nl < 0 ? L.n : nl;
    return false;
  }
  L.i = end;
  while (L.i < L.n && isIdPart(L.s.charCodeAt(L.i))) L.i++;
  push(L, '"', STR);
  return true;
};

function regexAllowed(L       ) {
  const p = L.toks[L.toks.length - 1];
  if (!p) return true;
  if (p.k === OP) return p.t !== ")" && p.t !== "]" && p.t !== "}" && p.t !== "++" && p.t !== "--";
  return p.k === ID && REGEX_AFTER.has(p.t);
}

/** Just past the closing `/`, or -1 when the line ends first. */
function regexEnd(L       , j        ) {
  let cls = false;
  while (j < L.n) {
    L.work.n++;
    const e = L.s.charCodeAt(j);
    if (e === 10) return -1;
    if (e === 92) { j += 2; continue; }
    if (e === 91) cls = true;
    else if (e === 93) cls = false;
    else if (e === 47 && !cls) return j + 1;
    j++;
  }
  return -1;
}
