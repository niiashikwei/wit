/**
 * Small helpers that keep the hooks' files and messages byte-for-byte what the Python hooks wrote
 * before them (Wit 0.5 and earlier), so existing metrics, tuning and state keep working: Python's
 * JSON spacing and ASCII escaping, its rounding, `dict.get` on the wrong type, `str()` and `repr()`.
 */

/** Python's type name for a JSON value, as its error messages give it. */
export function pyType(v: unknown): string {
  if (v === null || v === undefined) return "NoneType";
  if (Array.isArray(v)) return "list";
  if (typeof v === "string") return "str";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
  return "dict";
}

export const isDict = (v: unknown): v is Record<string, any> => pyType(v) === "dict";

/** `obj.get(key, fallback)`: throws, as Python does, when `obj` isn't a dict. */
export function get(obj: unknown, key: string, fallback: any = null): any {
  if (!isDict(obj)) throw new TypeError(`'${pyType(obj)}' object has no attribute 'get'`);
  return Object.hasOwn(obj, key) ? obj[key] : fallback;
}

/** Python truthiness for a JSON value. */
export function truthy(v: unknown): boolean {
  if (Array.isArray(v)) return v.length > 0;
  if (isDict(v)) return Object.keys(v).length > 0;
  return !!v;
}

/** A number as Python arithmetic takes it (booleans count as 0 and 1); anything else throws. */
export function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  throw new TypeError(`unsupported operand type: '${pyType(v)}'`);
}

/** `int(value)`: whole-number strings and numbers (truncated); anything else throws. */
export function pyInt(v: unknown): number {
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return Number(v);
  return Math.trunc(num(v));
}

/** `str(value)` for a JSON value. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return pyDumps(v);
}

/** `repr()` of a string, or of a list of strings (how tuning history and audit messages print them). */
export function pyRepr(v: string | string[]): string {
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(", ")}]`;
  const q = v.includes("'") && !v.includes('"') ? '"' : "'";
  const body = v.replace(/[\\\n\r\t]/g, (c) => ({ "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t" })[c]!);
  return q + (q === "'" ? body.replace(/'/g, "\\'") : body) + q;
}

/** Python's `len()` of a string: code points, not UTF-16 units. */
export const pyLen = (s: string) => s.length - (s.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);

/** Escapes every non-ASCII character in JSON text, like Python's `ensure_ascii`. */
export const ascii = (json: string) =>
  json.replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** `json.dumps(value)`: ", " and ": " separators and ASCII-only output. */
export function pyDumps(v: unknown): string {
  if (v === undefined || v === null) return "null";
  if (Array.isArray(v)) return `[${v.map(pyDumps).join(", ")}]`;
  if (typeof v === "object")
    return `{${Object.entries(v as object)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${ascii(JSON.stringify(k))}: ${pyDumps(x)}`)
      .join(", ")}}`;
  return ascii(JSON.stringify(v));
}

/** `json.dumps(value, indent=2)`. */
export const pyIndent = (v: unknown) => ascii(JSON.stringify(v, null, 2));

/** `json.dumps(value, separators=(",", ":"))`: one metrics line. */
export const pyCompact = (v: unknown) => ascii(JSON.stringify(v));

/**
 * `f"{x:.{d}f}"`: like toFixed, except an exact tie rounds to even, as Python does
 * (2.25 → "2.2", where toFixed gives "2.3").
 */
export function pyFixed(x: number, d: number): string {
  const exact = Math.abs(x).toFixed(100);
  const [int, frac] = exact.split(".") as [string, string];
  const rest = frac.slice(d);
  const tie = rest[0] === "5" && /^0*$/.test(rest.slice(1));
  if (!tie) return x.toFixed(d);
  const last = d ? frac[d - 1]! : int.at(-1)!;
  if (Number(last) % 2) return x.toFixed(d);
  return (x < 0 ? "-" : "") + int + (d ? `.${frac.slice(0, d)}` : "");
}

/** `f"{rate:.0%}"`. */
export const pyPct = (rate: number) => `${pyFixed(rate * 100, 0)}%`;

/** `round(x, d)`. */
export const pyRound = (x: number, d: number) => Number(pyFixed(x, d));

/** Python's `//` on numbers. */
export const floorDiv = (a: number, b: number) => Math.floor(a / b);

/** A file's text as Python's text mode reads it: universal newlines; `strict` throws on bad UTF-8. */
export function pyText(buf: Uint8Array, strict = true): string {
  const text = new TextDecoder("utf-8", { fatal: strict }).decode(buf);
  return text.replace(/\r\n?/g, "\n");
}

/** `str.splitlines(keepends=True)` over "\n" only, as iterating a text file yields lines. */
export const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
