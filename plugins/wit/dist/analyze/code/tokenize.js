// A Lizard-style tokenizer for the static code scanner: strips comments, string and character literals,
// regex literals and preprocessor lines, and returns the code as a flat list of tokens. This file is the
// shared core: the token loop, the lexer's state and the helpers every language uses. What differs by
// language (which comments, strings, prefixes and literals exist) lives in lexSteps.ts as small steps, and
// languages.ts lists each language's steps in order. Pure and total: any input gives tokens, nothing throws,
// no recursion, and the work is linear in the text (each character is visited a bounded number of times).

export const ID = 0;
export const NUM = 1;
export const STR = 2;
export const OP = 3;
export const PP = 4;

/** One token: text (strings and regex are a placeholder, never their content), kind, first and last line,
 *  indentation column (meaningful for the first token on a line, tabs to multiples of 8), and whether it
 *  starts a line (a logical line for Python, a physical one elsewhere); `at` and `to` are its offsets in the
 *  text (to exclusive), so a literal's text can be read back where an import needs it (ARCH-1). */
                                                                                                                         

/** A step counter: the tests pass one to check the work stays linear; the product passes none. */
                                 

/** The lexer's state, shared by the core loop and the language steps. */
                     
            
            
                                    
            
               
                    
                                            
                       
                                                                                                             
                   
                                                                
                
                   
                  
                 
                                                                   
                        
              
             
  

/** One language rule tried at a token's first character `c` (`d` is the next one): it consumes what it
 *  recognises and returns true, or returns false having consumed nothing. */
                                                               

/** How a language is read: its steps, tried in order at each token; what no step takes is an operator. */
                                         

const OPS3 = [">>>=", "...", "===", "!==", "**=", "<<=", "&&=", "||=", "??="];
const OPS2 = new Set(["?.", "??", "?:", "=>", "->", "::", "==", "!=", "<=", ">=", "&&", "||", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**", "<<", ":="]);

export const isIdStart = (c        ) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 || c > 127;
export const isIdPart = (c        ) => isIdStart(c) || (c >= 48 && c <= 57);
export const isDigit = (c        ) => c >= 48 && c <= 57;

                                                                     

/** While `sharingLex` runs: the last text lexed under each language's rules, and its tokens. */
let shared                                                  = null;

/**
 * Runs `fn` with lexing shared: a text lexed again under the same rules gives the tokens it gave first,
 * its work counted once. The scan pass reads a blob with the scanner and then its detectors, each of
 * which lexes the text as the scanner does (DATA-16's budget); the tokens are never changed by a reader.
 */
export function sharingLex   (fn         )    {
  const was = shared;
  shared = new Map();
  try {
    return fn();
  } finally {
    shared = was;
  }
}

export function lex(s        , rules          , work      )        {
  const hit = shared?.get(rules);
  if (hit?.s === s) return hit.out;
  const out = lexText(s, rules, work);
  shared?.set(rules, { s, out });
  return out;
}

function lexText(s        , rules          , work      )        {
  const L        = { s, n: s.length, i: 0, line: 1, lineStart: 0, firstOnLine: true, logical: true, depth: 0, tokStart: 0, tokLine: 1, tokCol: 0, noRegexBefore: -1, toks: [], work };
  while (L.i < L.n) {
    work.n++;
    next(L, rules.steps);
  }
  return { toks: L.toks, code: codeLines(L), lines: L.line };
}

/** Reads one line break, one blank, or one token. */
function next(L       , steps        ) {
  const c = L.s.charCodeAt(L.i);
  if (c === 10) {
    L.i++;
    newline(L);
    L.firstOnLine = true;
    if (L.depth === 0) L.logical = true;
    return;
  }
  if (c <= 32 || c === 0xfeff) {
    L.i++;
    return;
  }
  L.tokStart = L.i;
  L.tokLine = L.line;
  L.tokCol = L.firstOnLine ? colAt(L.s, L.lineStart, L.i) : L.i - L.lineStart;
  const d = L.s.charCodeAt(L.i + 1);
  for (const step of steps) if (step(L, c, d)) return;
  push(L, readOperator(L), OP);
}

/** Which lines hold code: a token's lines, first to last. */
function codeLines(L       )             {
  const code = new Uint8Array(L.line + 2);
  for (const t of L.toks) for (let l = t.line; l <= t.end; l++) { L.work.n++; code[l] = 1; }
  return code;
}

function colAt(s        , from        , to        ) {
  let col = 0;
  for (let j = from; j < to; j++) col = s.charCodeAt(j) === 9 ? (Math.floor(col / 8) + 1) * 8 : col + 1;
  return col;
}

/** Adds the token that started at tokStart and ends here. */
export function push(L       , t        , k        ) {
  L.toks.push({ t, k, line: L.tokLine, end: L.line, col: L.tokCol, bol: L.logical, at: L.tokStart, to: L.i });
  L.firstOnLine = false;
  L.logical = false;
}

/** A newline just stepped over (i is past it). */
export function newline(L       ) {
  L.line++;
  L.lineStart = L.i;
}

/** A newline at i, about to be stepped over. */
function newline1(L       ) {
  L.line++;
  L.lineStart = L.i + 1;
}

/** The longest operator at i (three, then two characters, else one); returns it, consumed. */
export function readOperator(L       )         {
  const { s, i } = L;
  let op = "";
  for (const m of OPS3) if (s.startsWith(m, i)) { op = m; break; }
  if (!op) op = OPS2.has(s.slice(i, i + 2)) ? s.slice(i, i + 2) : s[i] ;
  L.i += op.length;
  return op;
}

/** Skips a quoted run that ends at `q` (escapes with backslash when `esc`); stops before an unescaped
 *  newline unless `multi`. `vd`: a doubled quote is an escaped quote (C# verbatim). */
export function quoted(L       , q        , esc         , multi         , vd = false) {
  const { s, n } = L;
  while (L.i < n) {
    L.work.n++;
    const c = s.charCodeAt(L.i);
    if (esc && c === 92) {
      L.i++;
      if (L.i < n && s.charCodeAt(L.i) === 10) { L.i++; newline(L); } else L.i++;
      continue;
    }
    if (vd && s.startsWith(q + q, L.i)) { L.i += 2 * q.length; continue; }
    if (s.startsWith(q, L.i)) { L.i += q.length; return; }
    if (c === 10) {
      if (!multi) return;
      L.i++;
      newline(L);
      continue;
    }
    L.i++;
  }
}

/** A string with interpolations: its closing quote, the interpolation opener (`${` or C#'s `{`), whether
 *  backslash escapes, whether it runs over lines, whether a doubled quote is a quote (C# verbatim), and
 *  whether a backtick inside an interpolation opens a nested template (JavaScript). */
                                                                                                                    

/** Skips a string with interpolations. Iterative, so deep nesting cannot overflow the stack; code inside
 *  interpolations is skipped, never analysed. */
export function interp(L       , k        ) {
  const stack           = [-1]; // -1: in string text; >= 0: in code at that brace depth
  while (L.i < L.n && stack.length) {
    L.work.n++;
    const c = L.s.charCodeAt(L.i);
    const top = stack[stack.length - 1] ;
    if (top >= 0) interpCode(L, k, stack, top, c);
    else if (!interpText(L, k, stack, c)) return;
  }
}

/** One step in an interpolated string's text; false at a line end that ends a one-line string. */
function interpText(L       , k        , stack          , c        )          {
  const s = L.s;
  if (k.esc && c === 92) {
    L.i++;
    if (s.charCodeAt(L.i) === 10) newline1(L);
    L.i++;
  } else if (k.vd && s.startsWith(k.q + k.q, L.i)) L.i += 2 * k.q.length;
  else if (s.startsWith(k.q, L.i)) {
    L.i += k.q.length;
    stack.pop();
  } else if (k.open === "${" && c === 36 && s.charCodeAt(L.i + 1) === 123) {
    L.i += 2;
    stack.push(0);
  } else if (k.open === "{" && c === 123) interpBrace(L, stack);
  else if (c === 10) {
    if (!k.multi) return false;
    L.i++;
    newline(L);
  } else L.i++;
  return true;
}

/** C#: `{{` is a brace in the text; `{` opens an interpolation. */
function interpBrace(L       , stack          ) {
  if (L.s.charCodeAt(L.i + 1) === 123) {
    L.i += 2;
    return;
  }
  L.i++;
  stack.push(0);
}

/** One step in the code of an interpolation, at brace depth `top`. */
function interpCode(L       , k        , stack          , top        , c        ) {
  if (c === 123) stack[stack.length - 1] = top + 1;
  else if (c === 125) {
    if (top === 0) stack.pop();
    else stack[stack.length - 1] = top - 1;
  } else if (c === 96 && k.templates) stack.push(-1);
  else if (c === 34 || c === 39) {
    L.i++;
    quoted(L, c === 34 ? '"' : "'", true, false);
    return;
  } else if (c === 10) {
    L.i++;
    newline(L);
    return;
  }
  L.i++;
}
