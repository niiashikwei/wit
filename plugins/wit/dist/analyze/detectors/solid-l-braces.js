/**
 * The solid-l reader (ARCH-33) for the brace languages, TypeScript, JavaScript, Java, Kotlin and C#: each
 * class or interface a file declares, with its bases and its members' bodies. What differs between the
 * languages is one row of `BRACES`; the walks below read only that row, so a new brace language is a new row.
 * The tokens are walked once to find types, once more at each class body's top level and each method
 * body's top level (nested blocks are jumped by the matched-bracket table), and a header or signature is
 * read at most `HEADER_MAX` tokens.
 */
import { ID, OP } from "../code/tokenize.js";
import {            CONSTRUCTORS, callsSuper, HEADER_MAX, isMember, isName, isOp, KEYWORDS,                           NAME,              refusalAt, set } from "./solid-l-read.js";

/** A method's name, the index of that name, and the index of its parameter list's `(`. */
                                                             

/** What one brace language does differently. */
                         
                                       
                        
                                                                                                        
                        
                                                                            
                     
                                                                                                           
                    
                                                          
                          
                                                                            
                                                                    
                                                                                                         
                                
                                                                                                                          
                        
                                                                              
                             
  

/** A language's row: what it declares types with, and where it differs from Java-like defaults. */
const row = (declares        , differs                    )            => ({
  declares: set(declares),
  extendsBases: false,
  delegates: false,
  lineEnds: false,
  lineStatements: false,
  method: methodAt,
  expressionBody: null,
  typeLiterals: false,
  refusalCall: null,
  ...differs,
});

/** The brace languages, by the code scanner's language name. */
export const BRACES                                                                                = {
  javascript: row("class interface", { extendsBases: true, lineEnds: true }),
  typescript: row("class interface", { extendsBases: true, lineEnds: true, typeLiterals: true }),
  java: row("class interface record", { extendsBases: true }),
  kotlin: row("class interface object", { delegates: true, lineEnds: true, lineStatements: true, method: kotlinMethod, expressionBody: "=", refusalCall: "TODO" }),
  csharp: row("class interface record struct", { expressionBody: "=>" }),
};

/** A token before a declaring word that makes it no declaration: a member access, an annotation, or a Kotlin enum, annotation or companion. */
const NOT_AFTER = set(". ?. :: @ enum annotation companion record");
/** A line's first word that goes on with a header or signature. */
const GOES_ON = set("extends implements where with throws");
/** A line's last token after which the next line goes on with a header or signature. */
const CONTINUES = set(", : extends implements & | < => . ?");
/** Tokens a method's name may follow: a modifier, type, decorator or attribute end, or the body's start. */
const NAME_AFTER_OP = set("{ } ; ) ] > * ?");
const TYPE_BEFORE_BRACE = set(": | & < , =>");
/** Keywords that may stand before a method's name. */
const MODIFIERS = set("static public private protected internal abstract async readonly declare override get set virtual sealed final default");

/** The classes and interfaces a brace-language file declares. */
export function readBraces(r        , s           )          {
  const { toks } = r;
  const out          = [];
  for (let i = 0; i < toks.length; i++) {
    r.work.n++;
    const t = toks[i] ;
    if (t.k !== ID || !s.declares.has(t.t) || NOT_AFTER.has(toks[i - 1]?.t ?? "")) continue;
    let at = i + 1;
    if (t.t === "record" && (toks[at]?.t === "struct" || toks[at]?.t === "class")) at++;
    const nameTok = toks[at];
    if (!isName(nameTok)) continue;
    const kind = t.t === "interface" ? "interface" : "class";
    const { bases, open } = header(r, s, at + 1);
    const members = kind === "class" && open >= 0 ? classBody(r, s, open, nameTok.t) : [];
    out.push({ name: nameTok.t, kind, bases, line: nameTok.line, members });
  }
  return out;
}

/** Whether the line-starting token at `j` ends a header or signature (in a language that may leave out `;`). */
function newLine(r        , s           , j        )          {
  const u = r.toks[j] ;
  if (!u.bol || u.k !== ID || !s.lineEnds) return false;
  return !GOES_ON.has(u.t) && !CONTINUES.has(r.toks[j - 1] .t);
}

/** A type's bases from its header after the name, and the index of its body's `{` (-1 when it has none). */
function header(r        , s           , from        )                                    {
  const { toks, m } = r;
  const bases           = [];
  let mode                            = "none";
  let cur = "";
  let frozen = false;
  let angle = 0;
  const push = () => {
    if (mode === "bases" && cur && NAME.test(cur)) bases.push(cur);
    cur = "";
    frozen = false;
  };
  let open = -1;
  for (let j = from, n = 0; j < toks.length && n < HEADER_MAX; j++, n++) {
    r.work.n++;
    const u = toks[j] ;
    if (angle === 0 && newLine(r, s, j)) break;
    if (u.k === OP) {
      if (u.t === "<") angle++;
      else if (u.t === ">") angle = Math.max(0, angle - 1);
      else if (angle > 0) continue;
      else if (u.t === "{") {
        open = m[j]  >= 0 ? j : -1;
        break;
      } else if (u.t === ";" || u.t === "}" || u.t === ")" || u.t === "]") break;
      else if (u.t === "(" || u.t === "[") {
        if (m[j]  < 0) break;
        j = m[j] ;
      } else if (u.t === ",") push();
      else if (u.t === ":" && !s.extendsBases && mode === "none") mode = "bases";
      continue;
    }
    if (angle > 0 || u.k !== ID) continue;
    if (s.extendsBases && u.t === "extends") {
      push();
      mode = "bases";
    } else if (u.t === "implements" || u.t === "where") {
      push();
      mode = "skip";
    } else if (u.t === "by" && s.delegates) frozen = true;
    else if (!frozen) cur = u.t;
  }
  push();
  return { bases, open };
}

/** The members declared at the top level of the class body opening at `open`. */
function classBody(r        , s           , open        , className        )            {
  const { toks, m } = r;
  const close = m[open] ;
  const members            = [];
  for (let j = open + 1; j < close; ) {
    r.work.n++;
    const u = toks[j] ;
    if (u.k === OP && (u.t === "{" || u.t === "(" || u.t === "[")) {
      if (m[j]  < 0) break;
      j = m[j]  + 1;
      continue;
    }
    const sig = s.method(r, j, close);
    if (!sig) {
      j++;
      continue;
    }
    const body = bodyAfter(r, s, m[sig.paren]  + 1, close);
    if (!CONSTRUCTORS.has(sig.name) && sig.name !== className) members.push({ name: sig.name, line: toks[sig.at] .line, body: body.body, callsSuper: body.callsSuper });
    j = body.next;
  }
  return members;
}

/** A Kotlin `fun` at `j`: its name (after type parameters and a receiver) and the index of its `(`. */
function kotlinMethod(r        , j        , close        )                   {
  const { toks, m } = r;
  if (toks[j] .t !== "fun" || toks[j] .k !== ID) return null;
  let at = -1;
  let angle = 0;
  for (let k = j + 1, n = 0; k < close && n < HEADER_MAX; k++, n++) {
    r.work.n++;
    const u = toks[k] ;
    if (isOp(u, "<")) angle++;
    else if (isOp(u, ">")) angle--;
    else if (angle > 0 || isOp(u, ".") || isOp(u, "?")) continue;
    else if (isOp(u, "(")) return at >= 0 && m[k]  >= 0 ? { name: toks[at] .t, at, paren: k } : null;
    else if (isMember(u)) at = k;
    else return null;
  }
  return null;
}

/** A method declared at `j` in a TypeScript, JavaScript, Java or C# class body: its name and the index of its `(`. */
function methodAt(r        , j        , close        )                   {
  const { toks, m } = r;
  const u = toks[j] ;
  if (!isMember(u)) return null;
  const prev = toks[j - 1] ;
  if (prev.k === OP ? !NAME_AFTER_OP.has(prev.t) : KEYWORDS.has(prev.t) && !MODIFIERS.has(prev.t)) return null;
  let k = j + 1;
  if (isOp(toks[k], "<")) {
    let angle = 0;
    for (let n = 0; k < close && n < HEADER_MAX; k++, n++) {
      r.work.n++;
      const v = toks[k] ;
      if (isOp(v, "<")) angle++;
      else if (isOp(v, ">") && --angle === 0) break;
      else if ((isOp(v, "(") || isOp(v, "[")) && m[k]  > k) k = m[k] ;
    }
    k++;
  }
  return isOp(toks[k], "(") && m[k]  >= 0 && k < close ? { name: u.t, at: j, paren: k } : null;
}

/** What the body after a signature's `)` at `from` is, whether it calls super, and where the class-body walk goes on. */
function bodyAfter(r        , s           , from        , close        )                                                    {
  const { toks, m } = r;
  for (let k = from, n = 0; k < close && n < HEADER_MAX; k++, n++) {
    r.work.n++;
    const u = toks[k] ;
    if (newLine(r, s, k)) return { body: "abstract", callsSuper: false, next: k };
    if (u.k !== OP) continue;
    if (u.t === "{") {
      // A `{` inside a matched class body is unmatched when a matched `( … )` holds it: no body, and the walk goes on after it.
      const end = m[k] ;
      if (end < 0) return { body: "abstract", callsSuper: false, next: k + 1 };
      if (s.typeLiterals && TYPE_BEFORE_BRACE.has(toks[k - 1] .t)) {
        k = end;
        continue;
      }
      return { body: block(r, s, k, end), callsSuper: callsSuper(r, k, end), next: end + 1 };
    }
    if (u.t === s.expressionBody) return { body: expression(r, s, k + 1), callsSuper: false, next: k + 1 };
    if (u.t === ";" || u.t === "=") return { body: "abstract", callsSuper: false, next: k + 1 };
    if ((u.t === "(" || u.t === "[") && m[k]  > k) k = m[k] ;
  }
  return { body: "abstract", callsSuper: false, next: Math.min(from + HEADER_MAX, close) };
}

/** Whether token `k` calls the language's refusing function (Kotlin's `TODO(…)`). */
const refusalCall = (r        , s           , k        ) => r.toks[k]?.t === s.refusalCall && isOp(r.toks[k + 1], "(");

/** An expression body: it refuses when it is a refusal's `throw` or the language's refusing call. */
function expression(r        , s           , k        )       {
  if (r.toks[k]?.t === "throw" && refusalAt(r, k + 1, false)) return "refuses";
  return refusalCall(r, s, k) ? "refuses" : "implements";
}

/** A block body from `open` to its `}` at `close`: empty, refusing at its top level before any return, or implementing. */
function block(r        , s           , open        , close        )       {
  const { toks, m } = r;
  if (close === open + 1) return "empty";
  let start = true;
  for (let j = open + 1; j < close; ) {
    r.work.n++;
    const u = toks[j] ;
    if (s.lineStatements && u.bol) start = true;
    if (start && u.k === ID) {
      if (u.t === "return") return "implements";
      if (u.t === "throw" && refusalAt(r, j + 1, false)) return "refuses";
      if (refusalCall(r, s, j)) return "refuses";
    }
    if (u.k === OP && (u.t === "{" || u.t === "(" || u.t === "[")) {
      if (m[j]  < 0 || m[j]  > close) break;
      start = u.t === "{";
      j = m[j]  + 1;
      continue;
    }
    start = isOp(u, ";");
    j++;
  }
  return "implements";
}
