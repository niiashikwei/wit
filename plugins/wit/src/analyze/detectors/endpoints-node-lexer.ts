/**
 * The JavaScript and TypeScript lexer of the endpoints-node detector (CODE-16, plan §5 Detectors): one
 * pass over the text, pure, linear in its length and never throwing. Comments are dropped; every other
 * token has its kind, its value and its offsets:
 *
 * - `ident`: a name (ASCII letters, `_`, `$`, any non-ASCII character, and a leading `#` for a private
 *   name), keywords included;
 * - `string`: a `'` or `"` string, or a template literal with no `${}`, its `\` escapes taken as the
 *   character escaped; one with no end runs to the end of its line;
 * - `template`: each text chunk of a template literal with `${}` substitutions, whose tokens come between
 *   the chunks (nesting included); an unterminated template runs to the end of the text;
 * - `regex`: a regex literal, where a `/` cannot be a division (at the start, after punctuation other
 *   than `)`, `]` and `}`, or after a keyword such as `return`); one with no end runs to the end of its line;
 * - `number`, and `punct`: `=>`, `?.`, `...`, `===`, `!==`, `==`, `!=`, `<=`, `>=`, `&&`, `||`, `??`, or
 *   one character.
 */

export type JsTokenKind = "ident" | "string" | "template" | "number" | "regex" | "punct";
export type JsToken = { kind: JsTokenKind; value: string; start: number; end: number };
export type Work = { n: number };

const MULTI = ["===", "!==", "...", "=>", "?.", "==", "!=", "<=", ">=", "&&", "||", "??"];
/** Keywords after which a `/` starts a regex rather than dividing. */
const BEFORE_REGEX = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

const isIdentStart = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 || (c >= 128 && !isSpace(c));
const isIdentPart = (c: number) => isIdentStart(c) || (c >= 48 && c <= 57);
const isDigit = (c: number) => c >= 48 && c <= 57;
function isSpace(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12 || c === 0xa0 || c === 0xfeff || c === 0x2028 || c === 0x2029;
}

/** Lex `text` into tokens; `opts.work.n` gains one step per character looked at. */
export function lexJs(text: string, opts: { work?: Work } = {}): JsToken[] {
  if (typeof text !== "string") return [];
  const out: JsToken[] = [];
  const n = text.length;
  let i = 0;
  /** One entry per open `${`: how many `{` are open inside that substitution. */
  const subs: number[] = [];
  const push = (kind: JsTokenKind, value: string, start: number, end: number) => {
    out.push({ kind, value, start, end });
    i = end;
  };

  /**
   * Scan a template's text from `from` (just past `` ` `` or `}`) to its end or to a `${`. A first chunk
   * that the closing `` ` `` ends is a whole template with no substitution, so a `string`.
   */
  const templateText = (from: number, first: boolean) => {
    let j = from;
    let value = "";
    while (j < n) {
      const c = text.charCodeAt(j);
      if (c === 92) {
        value += text.charAt(j + 1);
        j += 2;
      } else if (c === 96) {
        push(first ? "string" : "template", value, from - 1, j + 1);
        return;
      } else if (c === 36 && text.charCodeAt(j + 1) === 123) {
        push("template", value, from - 1, j + 2);
        subs.push(0);
        return;
      } else {
        value += text.charAt(j);
        j++;
      }
    }
    push(first ? "string" : "template", value, from - 1, n);
  };

  /** Whether a `/` here starts a regex, from the token before it. */
  const regexHere = () => {
    const prev = out[out.length - 1];
    if (!prev) return true;
    if (prev.kind === "ident") return BEFORE_REGEX.has(prev.value);
    if (prev.kind === "punct") return prev.value !== ")" && prev.value !== "]" && prev.value !== "}";
    return false;
  };

  while (i < n) {
    const c = text.charCodeAt(i);
    if (isSpace(c)) {
      i++;
      continue;
    }
    const d = text.charCodeAt(i + 1);
    if (c === 47 && d === 47) {
      const e = text.indexOf("\n", i);
      i = e < 0 ? n : e;
      continue;
    }
    if (c === 47 && d === 42) {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (c === 39 || c === 34) {
      let j = i + 1;
      let value = "";
      while (j < n) {
        const k = text.charCodeAt(j);
        if (k === c || k === 10) break;
        if (k === 92) {
          value += text.charAt(j + 1);
          j += 2;
        } else {
          value += text.charAt(j);
          j++;
        }
      }
      push("string", value, i, j < n && text.charCodeAt(j) === c ? j + 1 : Math.min(j, n));
      continue;
    }
    if (c === 96) {
      templateText(i + 1, true);
      continue;
    }
    if (c === 125 && subs.length && subs[subs.length - 1] === 0) {
      subs.pop();
      templateText(i + 1, false);
      continue;
    }
    if (isIdentStart(c) || (c === 35 && isIdentStart(d))) {
      let j = i + 1;
      while (j < n && isIdentPart(text.charCodeAt(j))) j++;
      push("ident", text.slice(i, j), i, j);
      continue;
    }
    if (isDigit(c) || (c === 46 && isDigit(d))) {
      let j = i + 1;
      while (j < n && (isIdentPart(text.charCodeAt(j)) || text.charCodeAt(j) === 46)) j++;
      push("number", text.slice(i, j), i, j);
      continue;
    }
    if (c === 47 && regexHere()) {
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        const k = text.charCodeAt(j);
        if (k === 10) break;
        if (k === 92) j += 2;
        else {
          if (k === 91) inClass = true;
          else if (k === 93) inClass = false;
          else if (k === 47 && !inClass) {
            j++;
            while (j < n && isIdentPart(text.charCodeAt(j))) j++;
            break;
          }
          j++;
        }
      }
      push("regex", text.slice(i, Math.min(j, n)), i, Math.min(j, n));
      continue;
    }
    const multi = MULTI.find((m) => text.startsWith(m, i) && !(m === "?." && isDigit(text.charCodeAt(i + 2))));
    if (multi) {
      push("punct", multi, i, i + multi.length);
      continue;
    }
    if (subs.length) {
      if (c === 123) subs[subs.length - 1]!++;
      else if (c === 125) subs[subs.length - 1]!--;
    }
    push("punct", text.charAt(i), i, i + 1);
  }
  if (opts.work) opts.work.n += n + out.length;
  return out;
}
