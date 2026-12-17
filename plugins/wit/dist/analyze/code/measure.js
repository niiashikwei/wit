// Measuring the functions found: cyclomatic, cognitive, nesting and the Halstead volume per function, in one
// pass over the tokens (each token counts for the innermost function around it). Brace languages read blocks
// from braces; Python from indentation. What a token does is looked up in small handler tables, and what differs by
// language (its loop, switch and arm keywords) is data in languages.ts. Pure; the work stays linear.
                                    
                                           
import { ID, NUM, OP, STR,                     } from "./tokenize.js";

                                                                                                   

/** Halstead counts (ARCH-16): operators are operator tokens and keywords; operands are other names, numbers
 *  and strings (a string is one placeholder, so all strings are one operand). Distinct and total of each. */
                                                                 
const halsteadOf = ()    => ({ ops: new Set(), opnds: new Set(), total: 0 });

function count(h   , t     , keywords             ) {
  if (t.k === OP || (t.k === ID && keywords.has(t.t))) h.ops.add(t.t);
  else if (t.k === ID || t.k === NUM || t.k === STR) h.opnds.add(t.t);
  else return;
  h.total++;
}

/** The volume V = N log2 n, rounded to one decimal (0 when n < 2: log2 of 1 is 0). */
const volume = (h   ) => Math.round(h.total * Math.log2(Math.max(1, h.ops.size + h.opnds.size)) * 10) / 10;

/** The maintainability index, Visual Studio's 0..100 form: (171 - 5.2 ln V - 0.23 CC - 16.2 ln LOC) * 100 / 171,
 *  floored at 0 and rounded to one decimal; V and LOC below 1 count as 1, so ln never sees 0. */
export function maintainability(volume        , cyclomatic        , nloc        )         {
  const mi = (171 - 5.2 * Math.log(Math.max(1, volume)) - 0.23 * cyclomatic - 16.2 * Math.log(Math.max(1, nloc))) * 100 / 171;
  return Math.round(Math.max(0, mi) * 10) / 10;
}

const NONE      = { t: "", k: -1, line: 0, end: 0, col: 0, bol: false, at: 0, to: 0 };
const NOT_TERNARY = new Set(": ) , ] > ; = .".split(" ").concat(""));
const NOT_OPERAND = new Set("return auto mut move const in of yield await case else do typeof not".split(" "));

/** One file's tokens and its language, for the handlers. */
                                                                                   

/** A brace-language function's running counts. `blocks`: one entry per open `{`, flags in the low bits
 *  (1 structural, 2 a do-block, 4 a block of arms) and the paren depth above them; `pend`: the paren depth
 *  of a statement header waiting for its block (-1 none), with `pendFlags` for it; `bool`: the last boolean
 *  operator in the current run; `doClose`: the `}` that closed a do-block; `prev`: the function's last token. */
                                                                                                                                                                                               

const result = (s                                                         , h   )          => ({
  cyclomatic: s.cyc, cognitive: s.cog + (s.rec ? 1 : 0), nesting: s.max, halstead: volume(h),
});

/** Brace languages: every function's counts. */
export function measure(toks       , fns      , owner            , spec      , T                    , work      )            {
  const m    = { toks, T, n: toks.length, spec, work };
  const st      = fns.map(() => ({ cyc: 1, cog: 0, depth: 0, max: 0, paren: 0, blocks: [], pend: -1, pendFlags: 0, bool: "", rec: false, doClose: -1, prev: -1 }));
  const hs = fns.map(halsteadOf);
  for (let i = 0; i < m.n; i++) {
    work.n++;
    const fi = owner[i] ;
    if (fi < 0) continue;
    count(hs[fi] , toks[i] , spec.keywords);
    token(m, fns[fi] , st[fi] , i);
  }
  return st.map((s, fi) => result(s, hs[fi] ));
}

function token(m   , f    , s   , i        ) {
  const t = m.toks[i] ;
  const prev = s.prev >= 0 ? m.toks[s.prev]  : NONE;
  s.prev = i;
  if (m.spec.lineEndsHeader && t.bol && s.pend === s.paren && t.t !== "{") s.pend = -1;
  if (t.k === OP) operator(m, f, s, i, prev);
  else if (t.k === ID) word(m, f, s, i, prev);
}

/** A statement header (if, loop, switch, catch, else) whose block is the next `{` at this paren depth. */
function pending(s   , flags        ) {
  s.pend = s.paren;
  s.pendFlags = flags;
}

// ---------------------------------------------------------------- operators

                                                                   

const endBool            = (_m, _f, s) => {
  s.bool = "";
};
/** `;` `,` `=>` end a header still waiting for its block (except where headers hold them: Go's for). */
const endHeader            = (m, _f, s) => {
  if (s.pend === s.paren && !m.spec.headerSemicolons) s.pend = -1;
  s.bool = "";
};
const OPS = new Map                   ([
  ["(", (_m, _f, s) => { s.paren++; }],
  ["[", (_m, _f, s) => { s.paren++; }],
  [")", (_m, _f, s) => { s.paren--; }],
  ["]", (_m, _f, s) => { s.paren--; }],
  ["{", openBrace],
  ["}", closeBrace],
  [";", endHeader],
  [",", endHeader],
  ["=>", endHeader],
  ["=", endBool],
  ["&&", boolOp],
  ["||", boolOp],
  ["?", ternary],
]);

function operator(m   , f    , s   , i        , prev     ) {
  const t = m.toks[i] .t;
  if (t === m.spec.arm) arm(m, s, prev);
  const h = OPS.get(t);
  if (h) h(m, f, s, i, prev);
  else if (m.spec.coalesce.has(t)) s.cyc++;
}

/** An arm arrow (`->`, `=>`) directly in a block of arms adds a path, unless it is the default arm. */
function arm(m   , s   , prev     ) {
  const top = s.blocks[s.blocks.length - 1];
  if (top !== undefined && top & 4 && top >> 3 === s.paren && prev.t !== m.spec.armDefault) s.cyc++;
}

function openBrace(_m   , f    , s   , i        ) {
  let fl = 0;
  if (i !== f.body && s.pend >= 0 && s.pend === s.paren) {
    fl = 1 | s.pendFlags;
    s.pend = -1;
  }
  s.blocks.push(fl | (s.paren << 3));
  if (fl & 1) s.max = Math.max(s.max, ++s.depth);
  s.bool = "";
}

function closeBrace(_m   , _f    , s   , i        ) {
  const e = s.blocks.pop();
  if (e !== undefined && e & 1) s.depth--;
  if (e !== undefined && e & 2) s.doClose = i;
  s.bool = "";
}

/** `&&` `||` between operands: a path each, and a cognitive point per change of operator in a run (not
 *  C++'s and Rust's `T&&` in a header). */
function boolOp(m   , f    , s   , i        , prev     ) {
  if (!operand(prev) || (m.spec.refAmp && i < f.body)) return;
  const t = m.toks[i] .t;
  s.cyc++;
  if (t !== s.bool) s.cog++;
  s.bool = t;
}

const operand = (p     ) => p.k === NUM || p.k === STR || (p.k === ID && !NOT_OPERAND.has(p.t)) || p.t === ")" || p.t === "]" || p.t === "}" || p.t === "?";

function ternary(m   , _f    , s   , i        ) {
  if (!m.spec.ternary || !isTernary(m, i)) return;
  s.cyc++;
  s.cog += 1 + s.depth;
}

/** A `?` with its `:` ahead at the same depth before the statement ends (not `a?.b`, `x?: T`, `T?`). */
function isTernary(m   , i        )          {
  if (NOT_TERNARY.has(m.T(i + 1).t)) return false;
  let depth = 0;
  let q = 1;
  for (let j = i + 1; j < m.n && j < i + 400; j++) {
    m.work.n++;
    const t = m.toks[j] ;
    if (t.k !== OP) continue;
    if (t.t === "(" || t.t === "[" || t.t === "{") depth++;
    else if (t.t === ")" || t.t === "]" || t.t === "}") {
      if (depth === 0) return false;
      depth--;
    } else if (depth === 0 && (t.t === ";" || t.t === ",")) return false;
    else if (depth === 0 && t.t === "?") q++;
    else if (depth === 0 && t.t === ":" && --q === 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------- keywords

                                                              

const WORDS = new Map                     ([
  ["if", ifWord],
  ["else", elseWord],
  ["case", caseWord],
  ["catch", caseWord],
  ["goto", (_m, s) => { s.cog++; }],
  ["break", jumpWord],
  ["continue", jumpWord],
  ["return", (_m, s) => { s.bool = ""; }],
  ["throw", (_m, s) => { s.bool = ""; }],
  ["yield", (_m, s) => { s.bool = ""; }],
]);

function word(m   , f    , s   , i        , prev     ) {
  const w = m.toks[i] .t;
  if (w === f.name && m.T(i + 1).t === "(" && i > f.nameIdx && i >= f.body) s.rec = true;
  const h = m.spec.loops.has(w) ? loopWord : m.spec.switches.has(w) ? switchWord : WORDS.get(w);
  if (h) h(m, s, i, prev);
}

function ifWord(_m   , s   , _i        , prev     ) {
  s.cyc++;
  s.cog += prev.t === "else" ? 1 : 1 + s.depth;
  pending(s, 0);
  s.bool = "";
}

/** `else` adds a flat point and opens a block, unless `else if` (counted at the if) or Kotlin's `else ->`. */
function elseWord(m   , s   , i        ) {
  const nx = m.T(i + 1).t;
  if (nx === "if" || nx === m.spec.arm) return;
  s.cog++;
  pending(s, 0);
}

/** A loop: a path, a break plus nesting, a block (a do-block's closing `while` adds the path only). */
function loopWord(m   , s   , i        ) {
  const w = m.toks[i] .t;
  if (w === "while" && i - 1 === s.doClose) s.cyc++;
  else {
    if (m.spec.cyc.has(w)) s.cyc++;
    s.cog += 1 + s.depth;
    pending(s, w === "do" ? 2 : 0);
  }
  s.bool = "";
}

/** A switch-like statement: one break plus nesting for the whole; its arms count where they are. */
function switchWord(m   , s   , i        ) {
  s.cog += 1 + s.depth;
  pending(s, m.toks[i] .t === m.spec.armKw ? 4 : 0);
}

function caseWord(m   , s   , i        ) {
  const w = m.toks[i] .t;
  if (m.spec.cyc.has(w)) s.cyc++;
  if (w !== "catch") return;
  s.cog += 1 + s.depth;
  pending(s, 0);
}

/** A labelled `break label` or `continue@label`: a cognitive point. */
function jumpWord(m   , s   , i        ) {
  const nx = m.T(i + 1);
  if ((nx.k === ID && nx.line === m.toks[i] .line) || nx.t === "@") s.cog++;
}

// ---------------------------------------------------------------- Python

/** A Python function's running counts: `blocks`, the open blocks by indentation and whether each is structural. */
                                                                                                                                        

/** Python: nesting from indentation (a stack of open blocks), statements by the keyword starting a logical line. */
export function measurePython(toks       , fns      , owner            , spec      , T                    , work      )            {
  const n = toks.length;
  // last token of each logical line, to tell `match x:` from a call to a function named match
  const lastOf = new Int32Array(n);
  for (let i = n - 1, last = n - 1; i >= 0; i--) {
    work.n++;
    lastOf[i] = last;
    if (toks[i] .bol) last = i - 1;
  }
  const st      = fns.map(() => ({ cyc: 1, cog: 0, depth: 0, max: 0, blocks: [], bool: "", rec: false }));
  const hs = fns.map(halsteadOf);
  for (let i = 0; i < n; i++) {
    work.n++;
    const fi = owner[i] ;
    if (fi < 0) continue;
    count(hs[fi] , toks[i] , spec.keywords);
    pyToken(toks, T, lastOf, fns[fi] , st[fi] , i);
  }
  return st.map((s, fi) => result(s, hs[fi] ));
}

function pyToken(toks       , T                    , lastOf            , f    , s   , i        ) {
  const t = toks[i] ;
  if (t.bol) {
    while (s.blocks.length && s.blocks[s.blocks.length - 1] .indent >= t.col) if (s.blocks.pop() .s) s.depth--;
    s.bool = "";
  }
  if (t.k === OP) {
    if (t.t === "," || t.t === "=") s.bool = "";
    return;
  }
  if (t.k !== ID || i === f.head) return;
  const w = t.t;
  if (w === f.name && T(i + 1).t === "(" && i > f.nameIdx) s.rec = true;
  if (w === "and" || w === "or") {
    s.cyc++;
    if (w !== s.bool) s.cog++;
    s.bool = w;
  } else if (t.bol || (T(i - 1).bol && T(i - 1).t === "async")) pyStatement(T, lastOf, s, i, t.bol ? t.col : T(i - 1).col);
  else if (w === "if") {
    s.cyc++;
    s.cog += 1 + s.depth;
  } else if (w === "for") s.cyc++;
}

/** A keyword starting a logical line at column col: a decision, a block, or both. */
function pyStatement(T                    , lastOf            , s   , i        , col        ) {
  const w = T(i).t;
  const block = (structural         ) => {
    s.blocks.push({ indent: col, s: structural });
    if (structural) s.max = Math.max(s.max, ++s.depth);
  };
  if (w === "if" || w === "for" || w === "while" || w === "except") {
    s.cyc++;
    s.cog += 1 + s.depth;
    block(true);
  } else if (w === "elif" || w === "else") {
    if (w === "elif") s.cyc++;
    s.cog++;
    block(true);
  } else if (w === "match" && T(lastOf[i] ).t === ":") {
    s.cog += 1 + s.depth;
    block(true);
  } else if (w === "case" && T(lastOf[i] ).t === ":") {
    if (!(T(i + 1).t === "_" && T(i + 2).t === ":")) s.cyc++;
    block(false);
  } else if (w === "try" || w === "with" || w === "finally" || w === "class") block(false);
}

// ---------------------------------------------------------------- assertions

/** Words before a name that make it a definition or a construction, not an assertion. */
const NOT_ASSERT = new Set("function def fun fn func new throw raise".split(" "));
/** Tokens that carry a member chain on: `Assertions.assertTrue(…)` is one assertion. */
const CHAIN = new Set(". ?. :: ->".split(" "));

/** The assertion calls in a file (ARCH-19), by the language's table (languages.ts), in one pass over every
 *  token, inside functions or not; a member chain counts once. */
export function assertions(toks       , spec      , T                    , match            , work      )         {
  let n = 0;
  let chain = false;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = toks[i] ;
    if (t.k !== ID) {
      if (t.k !== OP || !CHAIN.has(t.t)) chain = false;
      continue;
    }
    if (!isAssert(spec, T, match, i)) continue;
    if (!chain) n++;
    chain = true;
  }
  return n;
}

function isAssert(spec      , T                    , match            , i        )          {
  const a = spec.asserts;
  const w = T(i).t;
  if (w === a.statement) return true;
  if (!a.names.has(w) && !a.prefixes.some((p) => w.startsWith(p))) return false;
  if (!a.follow.has(T(i + 1).t) || NOT_ASSERT.has(T(i - 1).t)) return false;
  if (a.receivers && !(T(i - 1).t === "." && a.receivers.has(T(i - 2).t))) return false;
  return !(T(i + 1).t === "(" && a.defFollow.has(T(match[i + 1]  + 1).t));
}
