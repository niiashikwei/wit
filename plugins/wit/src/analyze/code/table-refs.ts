/**
 * The tables a file names (ARCH-39, plan §5 "Entities are graphs too"): the last hop of an endpoint's graph, endpoint →
 * handler module → … → table, the import graph giving the middle hops. A file names a table in SQL inside a string
 * literal: the name after `from`, `join`, `into`, `update` or `table` (`if [not] exists` passed over), unquoted
 * (`"x"`, `` `x` ``, `[x]`), lower-cased and without its schema (`public.users` is `users`). It reads the code scanner's
 * tokens, so a comment or code is never read; what it names is matched against the tables there are where it is used,
 * so a word that is no table's name (`hello from Paris`) joins nothing.
 *
 * Not read: an ORM model's table (a model file and its users reach it through the import graph only when the model's
 * file names it in SQL), Prisma's client and query builders' calls. Names only (PRIV-9): at most `TABLE_REFS_MAX` per
 * file, each at most 128 characters. Pure, linear in the text and never throwing.
 */
import { languageOf, SPECS } from "./languages.ts";
import { lex, STR, type Work } from "./tokenize.ts";

/** The most tables a file names that are kept. */
export const TABLE_REFS_MAX = 64;
/** A name: unquoted, then its schema's dots and the last part kept. */
const NAME = "[`\"\\[]?([A-Za-z_][\\w$]*)[`\"\\]]?";
const SQL = new RegExp(`\\b(?:from|join|into|update|table)\\s+(?:if\\s+(?:not\\s+)?exists\\s+)?${NAME}(?:\\s*\\.\\s*${NAME})?`, "gi");
/** Words after one of those that never name a table. */
const NOT_A_NAME = new Set(["select", "lateral", "only", "where", "values", "set", "unnest"]);

/** The tables `text` (at `path`, which names its language) names in SQL in its string literals: sorted, each once. */
export function tableRefs(path: string, text: string, work: Work = { n: 0 }): string[] {
  const lang = languageOf(path);
  if (!lang) return [];
  const out = new Set<string>();
  for (const t of lex(text, SPECS[lang]!.lex, work).toks) {
    if (t.k !== STR) continue;
    const s = text.slice(t.at, t.to);
    work.n += s.length;
    for (const m of s.matchAll(SQL)) {
      const name = (m[2] ?? m[1]!).toLowerCase();
      if (name.length <= 128 && !NOT_A_NAME.has(name)) out.add(name);
    }
  }
  return [...out].sort().slice(0, TABLE_REFS_MAX);
}
