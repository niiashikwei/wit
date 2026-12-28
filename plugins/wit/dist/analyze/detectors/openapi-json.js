/**
 * The JSON key reader (CODE-15): JSON text as a tree of `Map`s, arrays and text, for the format detectors
 * (OpenAPI, and Drizzle's `_journal.json`). Pure, linear in the text and never throwing.
 *
 * - Numbers, `true` and `false` stay as the text written; `null` is null. A later duplicate key wins, and
 *   keys are `Map` keys, so `__proto__` is only text.
 * - Malformed text gives what was read before the fault: an unterminated string is the text so far, a key
 *   without a value is null, and reading stops there. A trailing comma is allowed.
 * - Containers nested deeper than `MAX_DEPTH` read as null and are skipped, so recursion stays shallow.
 */
                                                

/** A reader's tree: a mapping (keys as text), a sequence, a scalar's text, or null. */
                                                                 

export const MAX_DEPTH = 100;

const SIMPLE                         = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
const HEX4 = /^[0-9a-fA-F]{4}$/;

/** The JSON value at the start of `text` (after a BOM and whitespace), or null when there is none. */
export function readJson(text        , work       = { n: 0 })        {
  let k = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let fault = false;
  const ws = () => {
    while (k < text.length && (text[k] === " " || text[k] === "\n" || text[k] === "\r" || text[k] === "\t")) (k++, work.n++);
  };
  const str = ()         => {
    let out = "";
    k++;
    while (k < text.length) {
      work.n++;
      const c = text[k] ;
      if (c === '"') return (k++, out);
      if (c !== "\\") {
        out += c;
        k++;
        continue;
      }
      const e = text[k + 1];
      if (e === "u" && HEX4.test(text.slice(k + 2, k + 6))) {
        out += String.fromCharCode(parseInt(text.slice(k + 2, k + 6), 16));
        k += 6;
      } else if (e === "u") {
        out += "\\u";
        k += 2;
      } else {
        out += e === undefined ? "" : (SIMPLE[e] ?? e);
        k += 2;
      }
    }
    fault = true;
    return out;
  };
  /** Past a value too deep to keep: balanced brackets, strings respected. */
  const skip = () => {
    let depth = 0;
    while (k < text.length) {
      work.n++;
      const c = text[k] ;
      if (c === '"') {
        str();
        continue;
      }
      k++;
      if (c === "[" || c === "{") depth++;
      else if ((c === "]" || c === "}") && --depth === 0) return;
    }
  };
  const value = (depth        )                    => {
    ws();
    const c = text[k];
    if (c === "{" || c === "[") {
      if (depth >= MAX_DEPTH) return (skip(), null);
      return c === "{" ? object(depth) : array(depth);
    }
    if (c === '"') return str();
    const start = k;
    while (k < text.length && /[\w.+-]/.test(text[k] )) (k++, work.n++);
    if (k === start) return ((fault = true), undefined);
    const word = text.slice(start, k);
    return word === "null" ? null : word;
  };
  const object = (depth        )                     => {
    const m = new Map               ();
    k++;
    while (!fault) {
      ws();
      if (text[k] === "}") return (k++, m);
      if (text[k] !== '"') return ((fault = true), m);
      const key = str();
      ws();
      if (text[k] !== ":") {
        m.set(key, null);
        return ((fault = true), m);
      }
      k++;
      m.set(key, value(depth + 1) ?? null);
      ws();
      if (text[k] === ",") k++;
      else if (text[k] !== "}") fault = true;
    }
    return m;
  };
  const array = (depth        )          => {
    const a          = [];
    k++;
    while (!fault) {
      ws();
      if (text[k] === "]") return (k++, a);
      const v = value(depth + 1);
      if (v !== undefined) a.push(v);
      ws();
      if (text[k] === ",") k++;
      else if (text[k] !== "]") fault = true;
    }
    return a;
  };
  return value(0) ?? null;
}
