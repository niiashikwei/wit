/**
 * The XML element reader (CODE-27, plan §5 Detectors): XML text as a tree of elements, for Liquibase
 * changelogs. Pure, linear in the text and never throwing.
 *
 * What it reads: elements with their attributes (double-, single- or un-quoted, or bare), text and CDATA,
 * the five named entities and decimal or hex character references. It skips comments, processing
 * instructions and the DOCTYPE with its internal subset, whose own entities are never expanded.
 *
 * Where it is lenient: a close tag closes the nearest open element of its name (those opened inside it
 * too) and one with no open element of its name is ignored; an element, quote, comment, CDATA section or
 * declaration left open runs to the end of the text; a `<` that starts no tag is text. Elements deeper
 * than `MAX_XML_DEPTH` are dropped with what they hold. Attributes are kept in a `Map`, so a name such as
 * `__proto__` is only data.
 */
import type { Work } from "../code/tokenize.ts";

export type XmlElement = { name: string; attrs: Map<string, string>; children: XmlElement[]; text: string };

/** The deepest element kept. */
export const MAX_XML_DEPTH = 100;

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const ENTITY = /&(#x[0-9a-fA-F]{1,8}|#[0-9]{1,10}|lt|gt|amp|quot|apos);/g;
const SPACE = /\s/;
/** A character that can start an element's name after `<`. */
const NAME_START = /[^\s<>/=!?"'&]/;
const NAME = /[^\s/>]+/y;
const ATTR_NAME = /[^\s/>][^\s=/>]*/y;
const UNQUOTED = /[^\s>]*/y;
/** Literal line ends and tabs in an attribute value read as spaces, as XML normalizes them. */
const ATTR_SPACE = /\r\n?|[\t\n]/g;

/** `s` with its entities and character references decoded; an unknown entity or a reference to no character stays as written. */
function decode(s: string, work: Work): string {
  work.n += s.length;
  if (!s.includes("&")) return s;
  return s.replace(ENTITY, (m, e: string) => {
    if (e[0] !== "#") return NAMED[e]!;
    const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : m;
  });
}

/** Match the sticky `re` at `i`: the text it matched (empty when none). */
function at(re: RegExp, text: string, i: number): string {
  re.lastIndex = i;
  return re.exec(text)?.[0] ?? "";
}

type Frame = { name: string; el: XmlElement | null; parts: string[] };

/** The elements of `text` as children of a nameless document element; `work.n` gains the steps taken. */
export function readXml(text: string, work: Work = { n: 0 }): XmlElement {
  const root: XmlElement = { name: "", attrs: new Map(), children: [], text: "" };
  if (typeof text !== "string") return root;
  const n = text.length;
  const stack: Frame[] = [{ name: "", el: root, parts: [] }];
  /** How many elements of each name are open, so a close tag with none is ignored at once. */
  const open = new Map<string, number>();
  const top = () => stack[stack.length - 1]!;
  const finish = (f: Frame) => {
    if (f.el) f.el.text = f.parts.join("");
  };
  const textOf = (s: string) => {
    if (top().el) top().parts.push(s);
  };
  /** The offset after the next `end` from `from`, or the text's end. */
  const past = (end: string, from: number) => {
    const e = text.indexOf(end, from);
    return e < 0 ? n : e + end.length;
  };

  /** A declaration from `j` (after `<!`): the offset after its `>`, past quotes and an internal subset's brackets. */
  const declaration = (j: number): number => {
    let quote = "";
    let depth = 0;
    for (; j < n; j++) {
      const c = text[j]!;
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "[") depth++;
      else if (c === "]") depth--;
      else if (c === ">" && depth <= 0) return j + 1;
    }
    return n;
  };

  /** A close tag from `j` (after `</`): the offset after it. */
  const close = (j: number): number => {
    while (j < n && SPACE.test(text[j]!)) j++;
    const name = at(NAME, text, j);
    const after = past(">", j);
    if ((open.get(name) ?? 0) === 0) return after;
    for (;;) {
      work.n++;
      const f = stack.pop()!;
      finish(f);
      open.set(f.name, open.get(f.name)! - 1);
      if (f.name === name) return after;
    }
  };

  /** A start or empty-element tag from `j` (after `<`): the offset after it. */
  const start = (j: number): number => {
    const name = at(NAME, text, j);
    const el: XmlElement = { name, attrs: new Map(), children: [], text: "" };
    let k = j + name.length;
    let empty = false;
    for (;;) {
      while (k < n && SPACE.test(text[k]!)) k++;
      if (k >= n) break;
      if (text[k] === ">") {
        k++;
        break;
      }
      if (text[k] === "/") {
        if (text[k + 1] === ">") {
          empty = true;
          k += 2;
          break;
        }
        k++;
        continue;
      }
      const key = at(ATTR_NAME, text, k);
      k += key.length;
      let e = k;
      while (e < n && SPACE.test(text[e]!)) e++;
      let value = "";
      if (text[e] === "=") {
        k = e + 1;
        while (k < n && SPACE.test(text[k]!)) k++;
        const q = text[k];
        if (q === '"' || q === "'") {
          const end = text.indexOf(q, k + 1);
          value = text.slice(k + 1, end < 0 ? n : end);
          k = end < 0 ? n : end + 1;
        } else {
          value = at(UNQUOTED, text, k);
          k += value.length;
        }
      }
      el.attrs.set(key, decode(value.replace(ATTR_SPACE, " "), work));
    }
    work.n += k - j;
    const parent = top().el;
    const kept = parent !== null && stack.length <= MAX_XML_DEPTH;
    if (kept) parent.children.push(el);
    if (!empty) {
      stack.push({ name, el: kept ? el : null, parts: [] });
      open.set(name, (open.get(name) ?? 0) + 1);
    }
    return k;
  };

  let i = 0;
  while (i < n) {
    const lt = text.indexOf("<", i);
    const end = lt < 0 ? n : lt;
    if (end > i) textOf(decode(text.slice(i, end), work));
    if (lt < 0) break;
    const from = lt;
    if (text.startsWith("<!--", lt)) i = past("-->", lt + 4);
    else if (text.startsWith("<![CDATA[", lt)) {
      const e = text.indexOf("]]>", lt + 9);
      textOf(text.slice(lt + 9, e < 0 ? n : e));
      i = e < 0 ? n : e + 3;
    } else if (text[lt + 1] === "?") i = past("?>", lt + 2);
    else if (text[lt + 1] === "!") i = declaration(lt + 2);
    else if (text[lt + 1] === "/") i = close(lt + 2);
    else if (lt + 1 < n && NAME_START.test(text[lt + 1]!)) i = start(lt + 1);
    else {
      textOf("<");
      i = lt + 1;
    }
    work.n += i - from;
  }
  for (const f of stack) finish(f);
  return root;
}
