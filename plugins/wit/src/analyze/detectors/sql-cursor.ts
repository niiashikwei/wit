/**
 * The token cursor the `sql` detector (CODE-13) reads with: `lexSql`'s tokens of one text, comments
 * dropped, each with its lowercased value, and the small readers over them (keywords, punctuation,
 * dotted names, parenthesised groups, compact rendering). Pure; every loop adds to `steps`.
 */
import { lexSql, type SqlToken, type Work } from "./sql-lexer.ts";

/** The longest name or type kept. */
export const MAX_NAME = 128;

export const cap = (s: string) => s.slice(0, MAX_NAME);

/** A cursor over `text`'s tokens; its readers add their work to `steps`. */
export function sqlCursor(text: string, steps: Work) {
  const toks: SqlToken[] = lexSql(text, { work: steps }).filter((t) => t.kind !== "comment");
  const N = toks.length;
  const low = toks.map((t) => cap(t.value.toLowerCase()));

  const kw = (k: number) => (k >= 0 && k < N && toks[k]!.kind === "word" ? low[k]! : "");
  const punct = (k: number, c: string) => k < N && toks[k]!.kind === "punct" && toks[k]!.value === c;
  const isEnd = (k: number) => k >= N || toks[k]!.kind === "end";
  const isName = (k: number) => k < N && (toks[k]!.kind === "word" || toks[k]!.kind === "ident") && toks[k]!.value !== "";

  const ifExists = (j: number) => (kw(j) === "if" && kw(j + 1) === "exists" ? j + 2 : j);
  const ifNotExists = (j: number) => (kw(j) === "if" && kw(j + 1) === "not" && kw(j + 2) === "exists" ? j + 3 : j);

  /** A dotted name at `k`: [name, the index after it], or null. */
  const qname = (k: number): [string, number] | null => {
    if (!isName(k)) return null;
    let name = low[k]!;
    k++;
    while (punct(k, ".") && isName(k + 1)) {
      steps.n++;
      name += `.${low[k + 1]}`;
      k += 2;
    }
    return [cap(name), k];
  };

  /** Whether token `j` may be a literal where `expr` (an index expression) or `nested` (inside a type's parentheses) says so. */
  const literal = (j: number, expr: boolean, nested: boolean): boolean => {
    const t = toks[j]!;
    if (t.kind === "string") return true;
    if (t.kind === "number") return expr;
    return t.kind === "ident" && text[t.start] === '"' && (expr || nested);
  };

  /**
   * Tokens [a, b) written compactly: a space only between two word-like tokens, and a literal as `?`
   * (a string anywhere; in an index expression, `expr`, also a number or a `"..."` token, which MySQL
   * reads as a string; in a type, a `"..."` token inside its parentheses).
   */
  const render = (a: number, b: number, expr: boolean): string => {
    let s = "";
    let wordish = false;
    let depth = 0;
    for (let j = a; j < b; j++) {
      steps.n++;
      const t = toks[j]!;
      const w = t.kind !== "punct";
      if (w && wordish) s += " ";
      if (punct(j, "(")) depth++;
      else if (punct(j, ")")) depth--;
      s += literal(j, expr, depth > 0) ? "?" : t.kind === "punct" || t.kind === "number" ? t.value : low[j];
      wordish = w;
    }
    return cap(s);
  };

  /** The comma-separated parts of the parenthesised group opening at `p`, up to `limit`: [ranges, the index after it]. */
  const group = (p: number, limit: number): [[number, number][], number] => {
    const out: [number, number][] = [];
    let depth = 0;
    let start = p + 1;
    let j = p + 1;
    for (; j < limit && !isEnd(j); j++) {
      steps.n++;
      if (punct(j, "(")) depth++;
      else if (punct(j, ")")) {
        if (depth === 0) return (out.push([start, j]), [out, j + 1]);
        depth--;
      } else if (depth === 0 && punct(j, ",")) (out.push([start, j]), (start = j + 1));
    }
    out.push([start, j]);
    return [out, j];
  };

  /** The names leading each part of the group at `p`: [names, the index after it]. */
  const names = (p: number, limit: number): [string[], number] => {
    const [parts, after] = group(p, limit);
    return [parts.filter(([a, b]) => a < b && isName(a)).map(([a]) => low[a]!), after];
  };

  return { toks, N, low, kw, punct, isEnd, isName, ifExists, ifNotExists, qname, render, group, names };
}
