/**
 * The HCL lexer behind the Terraform reader (CODE-34, plan §5 Detectors): a `.tf` file's text as the few
 * tokens a reader of its top-level blocks needs, skipping everything that can hide a block's text.
 *
 * - `#` and `//` comments run to their line's end; a `/* … *\/` comment to its close, or the file's end.
 * - A quoted string runs to its closing quote past `\` escapes and the `${…}` and `%{…}` templates in it,
 *   whose expressions may hold nested strings and braces, comments and heredocs (skipped as below) and
 *   span lines (`$${` and `%%{` are literal); a string left open ends at its line. Its content is kept only when it holds no escape and no template.
 * - A heredoc, `<<` or `<<-` then an identifier then the line's end, runs to the first line holding only
 *   that marker (indented or not, a CR allowed), or the file's end; its body is never read.
 * - Identifiers are HCL's: a Unicode letter or `_`, then letters, digits, `_` and `-`.
 *
 * Every other character is `other`, brackets are `open` and `close`, and each line's end is a `newline`
 * token, so a reader can tell a line's first word and the bracket depth. Pure, linear in its input (each
 * step adds to `work.n`) and never throwing.
 */
                                                

                      
                                                 
                                                            
                                                          
                                                

/** Where the lexer is: the text, the index it reads next, that index's line, and the work counter. */
                                                                    

const BLANKS = new Set([" ", "\t", "\r", "\f", "\v", "\uFEFF"]);
const OPEN = new Set(["{", "[", "("]);
const CLOSE = new Set(["}", "]", ")"]);
const ID_START = /^[\p{ID_Start}_]$/u;
const ID_CONTINUE = /^[\p{ID_Continue}-]$/u;
/** Inside a string, as opposed to inside a template's expression (which counts its open braces). */
const IN_STRING = -1;

/** The code point at `i`, as a string of one or two units. */
const charAt = (text        , i        ) => String.fromCodePoint(text.codePointAt(i) );

/** The index just past the identifier that starts at `i`, or `i` when none does. */
function identEnd(text        , i        , work      )         {
  let j = i;
  while (j < text.length) {
    const ch = charAt(text, j);
    if (!(j === i ? ID_START : ID_CONTINUE).test(ch)) break;
    work.n++;
    j += ch.length;
  }
  return j;
}

/** From a comment's first character to its line's end, which is left to read. */
function skipLine(c        )       {
  while (c.i < c.text.length && c.text[c.i] !== "\n") (c.work.n++, c.i++);
}

/** From a `/*` past its `*\/`, or to the file's end, counting the lines it spans. */
function skipBlockComment(c        )       {
  c.i += 2;
  while (c.i < c.text.length && !(c.text[c.i] === "*" && c.text[c.i + 1] === "/")) {
    c.work.n++;
    if (c.text[c.i++] === "\n") c.line++;
  }
  c.i = Math.min(c.i + 2, c.text.length);
}

/**
 * At `j` inside a template's expression: when a comment or heredoc starts there, moves the cursor past it
 * (any line's end it stops at left to read) and says true; otherwise says false.
 */
function skipExpressionTrivia(c        , j        )          {
  const ch = c.text[j];
  const next = c.text[j + 1];
  c.i = j;
  if (ch === "#" || (ch === "/" && next === "/")) skipLine(c);
  else if (ch === "/" && next === "*") skipBlockComment(c);
  else return ch === "<" && next === "<" && skipHeredoc(c);
  return true;
}

/**
 * From an opening quote past the string: its content when it holds no escape and no template, else null
 * (null too when it is left open, ending at its line's newline, which is left to read).
 */
function readString(c        )                {
  const { text } = c;
  const start = c.i + 1;
  const frames = [IN_STRING];
  let plain = true;
  let j = start;
  while (j < text.length) {
    c.work.n++;
    const ch = text[j] ;
    const top = frames[frames.length - 1] ;
    if (top !== IN_STRING) {
      if (skipExpressionTrivia(c, j)) {
        j = c.i;
        continue;
      }
      if (ch === '"') frames.push(IN_STRING);
      else if (ch === "{") frames[frames.length - 1] = top + 1;
      else if (ch === "}") top === 0 ? frames.pop() : (frames[frames.length - 1] = top - 1);
      else if (ch === "\n") c.line++;
      j++;
    } else if (ch === "\n") break;
    else if (ch === "\\") (plain = false), (j += text[j + 1] === "\n" ? 1 : 2);
    else if ((ch === "$" || ch === "%") && text[j + 1] === ch && text[j + 2] === "{") (plain = false), (j += 3);
    else if ((ch === "$" || ch === "%") && text[j + 1] === "{") (plain = false), frames.push(0), (j += 2);
    else if (ch === '"') {
      frames.pop();
      j++;
      if (!frames.length) {
        c.i = j;
        return plain ? text.slice(start, j - 1) : null;
      }
    } else j++;
  }
  c.i = Math.min(j, text.length);
  return null;
}

/**
 * At `<<`: when a heredoc opens here, moves past its body to its closing marker's line end (that newline
 * left to read) and says true; otherwise says false and leaves the cursor where it was.
 */
function skipHeredoc(c        )          {
  const { text } = c;
  const m = c.i + 2 + Number(text[c.i + 2] === "-");
  const end = identEnd(text, m, c.work);
  const nl = end + Number(text[end] === "\r");
  if (end === m || text[nl] !== "\n") return false;
  const marker = text.slice(m, end);
  let e = nl;
  do {
    c.line++;
    const p = e + 1;
    e = text.indexOf("\n", p);
    if (e < 0) e = text.length;
    c.work.n += e - p + 1;
    let q = p;
    while (q < e && (text[q] === " " || text[q] === "\t")) q++;
    if (e - Number(text[e - 1] === "\r") - q === marker.length && text.startsWith(marker, q)) break;
  } while (e < text.length);
  c.i = e;
  return true;
}

/** The tokens of an HCL file's text. */
export function lexHcl(text        , work      )             {
  const out             = [];
  const c         = { text, i: 0, line: 1, work };
  while (c.i < text.length) {
    work.n++;
    const ch = text[c.i] ;
    const line = c.line;
    if (ch === "\n") {
      out.push({ kind: "newline", line });
      c.line++;
      c.i++;
    } else if (BLANKS.has(ch)) c.i++;
    else if (ch === "#" || (ch === "/" && text[c.i + 1] === "/")) skipLine(c);
    else if (ch === "/" && text[c.i + 1] === "*") skipBlockComment(c);
    else if (ch === '"') out.push({ kind: "string", literal: readString(c), line });
    else if (ch === "<" && text[c.i + 1] === "<" && skipHeredoc(c)) out.push({ kind: "other", line });
    else if (OPEN.has(ch) || CLOSE.has(ch)) {
      out.push({ kind: OPEN.has(ch) ? "open" : "close", char: ch, line });
      c.i++;
    } else {
      const end = identEnd(text, c.i, work);
      if (end > c.i) out.push({ kind: "ident", text: text.slice(c.i, end), line });
      else out.push({ kind: "other", line });
      c.i = end > c.i ? end : c.i + charAt(text, c.i).length;
    }
  }
  return out;
}
