/**
 * The Dockerfile line reader (CODE-32, plan §5 Detectors): a Dockerfile's text read into its instructions
 * as BuildKit's parser reads it, without running anything.
 *
 * - **Parser directives** head the file: `# syntax=`, `# check=` and `# escape=`, of any case and with
 *   spaces or tabs around the `=`, after a byte-order mark or leading whitespace, each read once. The first
 *   line that is not one of them (a blank line, an instruction, a comment, an unknown directive) ends the
 *   head; a later `# escape=` is a comment. `escape` sets the continuation character to `\` or a backtick.
 * - **Lines** end at `\n`, a trailing `\r` dropped. A line whose first non-blank character is `#` is a
 *   comment, and a blank line is nothing.
 * - **Continuations**: an instruction whose line ends in the escape character (spaces or tabs after it
 *   allowed) runs on into the next line, comment and blank lines in between skipped.
 * - **Heredocs**: a `RUN`, `COPY` or `ADD` (or an `ONBUILD` one) opens one for each unquoted word
 *   `<<NAME`, `<<-NAME` or `<fd><<NAME`, the name quoted or not; its body is the lines after the
 *   instruction up to the line that is the name (with `<<-`, after its leading tabs), and is never read
 *   as instructions. One that never closes takes the rest of the file.
 *
 * Pure, linear in the input (each character is looked at a fixed number of times) and never throwing. An
 * instruction's text is handed to the stage reader (`dockerfile.ts`), which keeps none of it but names.
 */
                                                

/** One instruction: its keyword uppercased, the rest of its logical line, and the line it starts on (from 1). */
                                                                                

const DIRECTIVES = new Set(["syntax", "escape", "check"]);
const HEREDOC_INSTRUCTIONS = new Set(["RUN", "COPY", "ADD"]);

/** The blanks BuildKit splits words on and trims: space, tab, vertical tab, form feed and carriage return. */
export const isBlank = (c        ) => c === 32 || c === 9 || c === 11 || c === 12 || c === 13;
const isDigit = (c        ) => c >= 48 && c <= 57;
const isLetter = (c        ) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

/** The index of the first non-blank character of `s` at or after `i`. */
function skipBlanks(s        , i        , work      )         {
  while (i < s.length && isBlank(s.charCodeAt(i))) (work.n++, i++);
  return i;
}

/** A parser directive's key (lowercased) and value, or null when the line is not one. */
function directive(line        , work      )                                        {
  let i = skipBlanks(line, 0, work);
  if (line[i] !== "#") return null;
  i = skipBlanks(line, i + 1, work);
  const start = i;
  if (!isLetter(line.charCodeAt(i))) return null;
  while (i < line.length && (isLetter(line.charCodeAt(i)) || isDigit(line.charCodeAt(i)))) (work.n++, i++);
  const key = line.slice(start, i).toLowerCase();
  i = skipBlanks(line, i, work);
  if (line[i] !== "=") return null;
  i = skipBlanks(line, i + 1, work);
  let end = line.length;
  while (end > i && isBlank(line.charCodeAt(end - 1))) (work.n++, end--);
  return end > i ? { key, value: line.slice(i, end) } : null;
}

/** The escape character the directives at the head of `lines` set: `\` unless an `# escape=` there says a backtick. */
function escapeOf(lines          , work      )         {
  const seen = new Set        ();
  let escape = "\\";
  for (const line of lines) {
    const d = directive(line, work);
    if (!d || !DIRECTIVES.has(d.key)) break;
    if (seen.has(d.key)) continue;
    seen.add(d.key);
    if (d.key === "escape" && (d.value === "\\" || d.value === "`")) escape = d.value;
  }
  return escape;
}

/** The line without a trailing escape character (and the blanks after it), and whether it had one. */
function continued(line        , escape        , work      )                    {
  let end = line.length;
  while (end > 0 && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) (work.n++, end--);
  return end > 0 && line[end - 1] === escape ? [line.slice(0, end - 1), true] : [line, false];
}

/** `s` split on blanks outside quotes, quotes and backslash escapes kept as written. */
function shellWords(s        , work      )           {
  const words           = [];
  let word = "";
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    work.n++;
    const c = s[i] ;
    if (!quote && isBlank(c.charCodeAt(0))) {
      if (word) words.push(word);
      word = "";
      continue;
    }
    if (c === "\\" && quote !== "'" && i + 1 < s.length) {
      word += c + s[++i];
      continue;
    }
    if (c === quote) quote = "";
    else if (!quote && (c === "'" || c === '"')) quote = c;
    word += c;
  }
  if (word) words.push(word);
  return words;
}

/** The word without its quotes and backslash escapes, as a heredoc's name is read. */
function unquote(word        , work      )         {
  let out = "";
  let quote = "";
  for (let i = 0; i < word.length; i++) {
    work.n++;
    const c = word[i] ;
    if (c === "\\" && quote !== "'" && i + 1 < word.length) out += word[++i];
    else if (c === quote) quote = "";
    else if (!quote && (c === "'" || c === '"')) quote = c;
    else out += c;
  }
  return out;
}

/** The heredocs an instruction's words open, in order: each one's name and whether `<<-` strips its body's tabs. */
function heredocs(args        , work      )                                     {
  const out                                     = [];
  for (const word of shellWords(args, work)) {
    let i = 0;
    while (isDigit(word.charCodeAt(i))) i++;
    if (!word.startsWith("<<", i)) continue;
    const chomp = word[i + 2] === "-";
    const rest = word.slice(i + (chomp ? 3 : 2));
    const name = rest.includes("<") ? "" : unquote(rest, work);
    if (name) out.push({ name, chomp });
  }
  return out;
}

/** Whether an instruction may open heredocs: a `RUN`, `COPY` or `ADD`, alone or after `ONBUILD`. */
function takesHeredocs(keyword        , args        , work      )          {
  if (HEREDOC_INSTRUCTIONS.has(keyword)) return true;
  if (keyword !== "ONBUILD") return false;
  const start = skipBlanks(args, 0, work);
  let end = start;
  while (end < args.length && !isBlank(args.charCodeAt(end))) (work.n++, end++);
  return HEREDOC_INSTRUCTIONS.has(args.slice(start, end).toUpperCase());
}

/** The instructions of a Dockerfile's text, in order. */
export function readInstructions(text        , work      )                      {
  const lines = text.replace(/^\uFEFF/, "").split("\n");
  for (let k = 0; k < lines.length; k++) {
    work.n += lines[k] .length + 1;
    if (lines[k] .endsWith("\r")) lines[k] = lines[k] .slice(0, -1);
  }
  const escape = escapeOf(lines, work);
  const out                      = [];
  const skipped = (line        ) => {
    const i = skipBlanks(line, 0, work);
    return i === line.length || line[i] === "#";
  };
  let at = 0;
  while (at < lines.length) {
    const start = at;
    const first = lines[at++] ;
    if (skipped(first)) continue;
    let [text, more] = continued(first.slice(skipBlanks(first, 0, work)), escape, work);
    while (more && at < lines.length) {
      const next = lines[at++] ;
      if (skipped(next)) continue;
      const [part, again] = continued(next, escape, work);
      text += part;
      more = again;
    }
    const from = skipBlanks(text, 0, work);
    let cut = from;
    while (cut < text.length && !isBlank(text.charCodeAt(cut))) (work.n++, cut++);
    if (cut === from) continue;
    const keyword = text.slice(from, cut).toUpperCase();
    const args = text.slice(cut);
    out.push({ keyword, args, line: start + 1 });
    if (!takesHeredocs(keyword, args, work)) continue;
    for (const h of heredocs(args, work)) {
      while (at < lines.length) {
        const body = lines[at++] ;
        let i = 0;
        if (h.chomp) while (body.charCodeAt(i) === 9) (work.n++, i++);
        if (body.slice(i) === h.name) break;
      }
    }
  }
  return out;
}
