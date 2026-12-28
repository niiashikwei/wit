/**
 * The SQL lexer (CODE-13, plan §5 Detectors): one pass over the text, pure, linear in its length and
 * never throwing, shared by the `sql` detector and Liquibase's formatted SQL. It gives each token its
 * kind, its raw value and its offsets:
 *
 * - `word`: an unquoted name or keyword (Unicode letters, `_`, `@`, and `$` or `#` after the first
 *   character; a T-SQL `#temp` name where a table name goes);
 * - `ident`: a quoted name (`"x"`, `` `x` ``, `[x]`), its doubled quote unescaped; a `[` with no `]` on
 *   its line is punctuation (a postgres array);
 * - `string`: `'...'` with `''` unescaped and `\'` taken as an escape unless the quote ends the string,
 *   and postgres `$$ ... $$` and `$tag$ ... $tag$` bodies;
 * - `number`, `punct` (one character, or `[]`), `comment` (`--`, MySQL `#`, nested `/* *\/`);
 * - `end`: a statement end, which is `;`, the delimiter a MySQL `DELIMITER` line sets (a `;` is then
 *   punctuation), or a T-SQL `GO` line (value `GO` as written).
 *
 * An unterminated string, quoted name, body or comment runs to the end of the text.
 */

                                                                                                
                                                                                         
                                 

const WORD = /[\p{L}\p{M}_@][\p{L}\p{M}\p{N}_$@#]*/uy;
const HASH_NAME = /#{1,2}[\p{L}\p{M}\p{N}_$@#]+/uy;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const DOLLAR_TAG = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y;
const DELIMITER = /delimiter[ \t]+(\S+)[^\n]*/iy;
const GO = /go(?:[ \t]+\d+)?[ \t]*(?=\r?\n|$)/iy;
const SPACE = /\s/;
/** After a backslash and a quote, a character that means the quote ends the string (`'C:\'`). */
const CLOSES = /[\s,);]/;
/** A `#` right after one of these starts a T-SQL temp table's name, not a MySQL comment. */
const HASH_AFTER = new Set(["table", "into", "from", "join", "update", "exists", "references", "on"]);

/** Match `re` (sticky) at `i`, or null. */
function at(re        , text        , i        )                         {
  re.lastIndex = i;
  return re.exec(text);
}

/** Lex `text` into tokens; `opts.work.n` gains one step per character looked at. */
export function lexSql(text        , opts                  = {})             {
  if (typeof text !== "string") return [];
  const out             = [];
  const n = text.length;
  let steps = 0;
  let i = 0;
  let delim = ";";
  let lineStart = true;
  /** A `[` before this offset has no `]` on its line (so the scan for one is done once per line). */
  let noClose = -1;
  let prev                      ;
  const push = (kind              , value        , start        , end        ) => {
    const t = { kind, value, start, end };
    out.push(t);
    if (kind !== "comment") prev = t;
    steps += end - start;
    i = end;
  };
  /** Scan a quoted run from `i` to its closing `q` (doubled to escape), with `\` escapes when asked. */
  const quoted = (q        , backslash         )                   => {
    let j = i + 1;
    let value = "";
    let from = j;
    while (j < n) {
      steps++;
      const c = text[j];
      if (c === q) {
        if (text[j + 1] !== q) return [value + text.slice(from, j), j + 1];
        value += text.slice(from, j + 1);
        j += 2;
        from = j;
      } else if (backslash && c === "\\" && (text[j + 1] === "\\" || (text[j + 1] === q && j + 2 < n && !CLOSES.test(text[j + 2] )))) j += 2;
      else j++;
    }
    return [value + text.slice(from), n];
  };

  while (i < n) {
    steps++;
    const c = text[i] ;
    if (c === "\n") {
      i++;
      lineStart = true;
      continue;
    }
    if (SPACE.test(c)) {
      i++;
      continue;
    }
    if (lineStart) {
      lineStart = false;
      const d = !prev || prev.kind === "end" ? at(DELIMITER, text, i) : null;
      if (d && d[1] .length <= 10) {
        delim = d[1] ;
        steps += d[0].length;
        i += d[0].length;
        continue;
      }
      const go = at(GO, text, i);
      if (go) {
        push("end", text.slice(i, i + 2), i, i + go[0].length);
        continue;
      }
    }
    if (delim !== ";" && text.startsWith(delim, i)) {
      push("end", delim, i, i + delim.length);
      continue;
    }
    const c2 = text[i + 1];
    if (c === ";") push(delim === ";" ? "end" : "punct", ";", i, i + 1);
    else if ((c === "-" && c2 === "-") || (c === "#" && !(prev && ((prev.kind === "word" && HASH_AFTER.has(prev.value.toLowerCase())) || (prev.kind === "punct" && prev.value === "."))))) {
      const e = text.indexOf("\n", i);
      const end = e < 0 ? n : e;
      push("comment", text.slice(i, end), i, end);
    } else if (c === "#") {
      const m = at(HASH_NAME, text, i);
      if (m) push("word", m[0], i, i + m[0].length);
      else push("punct", c, i, i + 1);
    } else if (c === "/" && c2 === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        steps++;
        if (text[j] === "/" && text[j + 1] === "*") (depth++, (j += 2));
        else if (text[j] === "*" && text[j + 1] === "/") (depth--, (j += 2));
        else j++;
      }
      push("comment", text.slice(i, j), i, j);
    } else if (c === "'" || c === '"' || c === "`") {
      const [value, end] = quoted(c, c !== "`");
      push(c === "'" ? "string" : "ident", value, i, end);
    } else if (c === "[") {
      if (c2 === "]") {
        push("punct", "[]", i, i + 2);
        continue;
      }
      let j = i < noClose ? noClose : i + 1;
      let value = "";
      let from = j;
      while (j < n && text[j] !== "\n") {
        steps++;
        if (text[j] === "]") {
          if (text[j + 1] !== "]") break;
          value += text.slice(from, j + 1);
          j += 2;
          from = j;
        } else j++;
      }
      if (j < n && text[j] === "]") push("ident", value + text.slice(from, j), i, j + 1);
      else {
        noClose = j;
        push("punct", c, i, i + 1);
      }
    } else if (c === "$") {
      const tag = at(DOLLAR_TAG, text, i);
      if (!tag) push("punct", c, i, i + 1);
      else {
        const body = i + tag[0].length;
        const close = text.indexOf(tag[0], body);
        const end = close < 0 ? n : close + tag[0].length;
        push("string", text.slice(body, close < 0 ? n : close), i, end);
      }
    } else {
      const m = at(NUMBER, text, i) ?? at(WORD, text, i);
      if (m) push(m[0].charCodeAt(0) <= 57 && m[0].charCodeAt(0) >= 48 ? "number" : "word", m[0], i, i + m[0].length);
      else push("punct", c, i, i + 1);
    }
  }
  if (opts.work) opts.work.n += steps;
  return out;
}
