/**
 * The TypeScript and JavaScript reading of the models-node detector (CODE-22): one file's imports, its
 * top-level classes with their decorators, bases and members, and decorator arguments read as values
 * when asked. Pure, linear in the file and never throwing; it reads the code scanner's tokens (so
 * comments, strings, templates and regexes are never code), with no recursion but the value reader's,
 * which stops at a fixed depth.
 */
import { languageOf, SPECS } from "../code/languages.js";
import { ID, lex, OP, STR,                     } from "../code/tokenize.js";

/** A name kept: a letter, `_` or `$`, then letters, digits, `_` or `$`, at most 128 in all. */
export const NAME = /^[\p{L}_$][\p{L}\p{N}_$]{0,127}$/u;
const OPEN                         = { "(": ")", "[": "]", "{": "}" };
const CLOSE = new Set([")", "]", "}"]);
const MODIFIERS = new Set("public private protected readonly static declare abstract override accessor async get set".split(" "));
/** How deep an argument's objects and arrays are read. */
const MAX_DEPTH = 4;

/** A name as written: `Name`, or `ns.Name` (`ns` the parts before the last dot). */
                                                      
/** A decorator: its name, and its argument list's brackets (open -1: none or unclosed). */
                                                                           
/**
 * An argument read as a value: a string (`s` null when it isn't a plain literal: a template with a
 * substitution or an escape), an arrow function and the name its body is (null: something else), an
 * object's entries, an array's items, a name, `true` or `false`, or anything else.
 */
                 
                                  
                                      
                                           
                              
                         
                             
                   
/** A class member: its name (null when it isn't a name a column can have) and its decorators. */
                                                            
                                                                                                         
/** An import of another module: the name it imports (`default` or `*` for a namespace). */
                                                    
                        
               
              
               
                    
                                                                                    
                               
                                             
                  
                               
                              
                
                                                   
                     
  

/** Reads one JavaScript or TypeScript file, or gives null for any other. */
export function readFile(path        , text        , work      )                  {
  const lang = languageOf(path);
  if (lang !== "typescript" && lang !== "javascript") return null;
  const toks = lex(text, SPECS[lang] .lex, work).toks;
  const F           = { path, toks, text, match: brackets(toks, work), typeorm: new Map(), ns: new Set(), imports: new Map(), classes: new Map(), list: [], dflt: null };
  topLevel(F, work);
  return F;
}

/** Each bracket's partner, -1 when it has none. */
function brackets(toks       , work      )             {
  const match = new Int32Array(toks.length).fill(-1);
  const stack           = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] ;
    if (t.k !== OP) continue;
    work.n++;
    if (OPEN[t.t]) stack.push(i);
    else if (CLOSE.has(t.t) && stack.length && OPEN[toks[stack[stack.length - 1] ] .t] === t.t) {
      const o = stack.pop() ;
      match[o] = i;
      match[i] = o;
    }
  }
  return match;
}

const is = (t                 , s        ) => t !== undefined && t.t === s && t.k !== STR;
const isId = (t                 ) => t !== undefined && t.k === ID;
/** Past the bracket group opening at `i`, or just past `i` when it isn't closed. */
const past = (F          , i        ) => (F.match[i]  > i ? F.match[i]  + 1 : i + 1);

/** Imports and top-level classes, with the decorators written before them. */
function topLevel(F          , work      ) {
  const { toks } = F;
  let decos         = [];
  let dflt = false;
  let i = 0;
  while (i < toks.length) {
    work.n++;
    const t = toks[i] ;
    if (t.k === ID && t.t === "import" && !is(toks[i - 1], ".")) {
      i = importAt(F, i, work);
      decos = [];
    } else if (is(t, "@")) {
      const d = decorator(F, i, work);
      if (d.deco) decos.push(d.deco);
      i = d.next;
    } else if (t.k === ID && (t.t === "export" || t.t === "default" || t.t === "abstract" || t.t === "declare")) {
      if (t.t === "default") dflt = true;
      i++;
    } else if (t.k === ID && t.t === "class") {
      i = classAt(F, i, decos, dflt, work);
      decos = [];
      dflt = false;
    } else {
      i = t.k === OP && OPEN[t.t] ? past(F, i) : i + 1;
      decos = [];
      dflt = false;
    }
  }
}

/** Reads `import … from "spec"`; gives where reading stops. */
function importAt(F          , i        , work      )         {
  const { toks } = F;
  let j = i + 1;
  let typeOnly = false;
  if (is(toks[j], "type") && (isId(toks[j + 1]) || is(toks[j + 1], "{") || is(toks[j + 1], "*")) && !is(toks[j + 1], "from")) (typeOnly = true), j++;
  const named                              = [];
  let dflt                = null;
  let space                = null;
  if (isId(toks[j]) && toks[j] .t !== "from") {
    dflt = toks[j] .t;
    j++;
    if (is(toks[j], ",")) j++;
  }
  if (is(toks[j], "*") && is(toks[j + 1], "as") && isId(toks[j + 2])) {
    space = toks[j + 2] .t;
    j += 3;
  } else if (is(toks[j], "{")) {
    const end = F.match[j]  > j ? F.match[j]  : j;
    let k = j + 1;
    while (k < end) {
      work.n++;
      let type = false;
      if (is(toks[k], "type") && isId(toks[k + 1]) && !is(toks[k + 1], "as")) (type = true), k++;
      const a = toks[k] ;
      if (a.k !== ID && a.k !== STR) break;
      const imported = a.k === ID ? a.t : (stringAt(F, k, work) ?? "");
      let local = imported;
      k++;
      if (is(toks[k], "as") && isId(toks[k + 1])) (local = toks[k + 1] .t), (k += 2);
      named.push([local, imported, type]);
      if (!is(toks[k], ",")) break;
      k++;
    }
    j = end + 1;
  }
  if (!is(toks[j], "from") || toks[j + 1]?.k !== STR) return Math.max(j, i + 1);
  const spec = stringAt(F, j + 1, work);
  if (spec === null) return j + 2;
  if (spec === "typeorm") {
    if (!typeOnly) {
      for (const [local, imported, type] of named) if (!type) F.typeorm.set(local, imported);
      if (space !== null) F.ns.add(space);
    }
  } else {
    for (const [local, imported] of named) F.imports.set(local, { spec, name: imported });
    if (dflt !== null) F.imports.set(dflt, { spec, name: "default" });
    if (space !== null) F.imports.set(space, { spec, name: "*" });
  }
  return j + 2;
}

/** A name written `a`, `a.b` or `a.b.c` from `i`, and the token after it. */
function dotted(F          , i        , work      )                                   {
  const { toks } = F;
  if (!isId(toks[i])) return null;
  const parts = [toks[i] .t];
  let j = i + 1;
  while (is(toks[j], ".") && isId(toks[j + 1])) {
    work.n++;
    parts.push(toks[j + 1] .t);
    j += 2;
  }
  const name = parts.pop() ;
  return { ref: { ns: parts.length ? parts.join(".") : null, name }, end: j };
}

/** Reads `@name` or `@name(…)` at `i`. */
function decorator(F          , i        , work      )                                      {
  const d = dotted(F, i + 1, work);
  if (!d) return { deco: null, next: i + 1 };
  let j = d.end;
  if (is(F.toks[j], "(")) {
    const close = F.match[j] ;
    if (close > j) return { deco: { ref: d.ref, open: j, close }, next: close + 1 };
    return { deco: { ref: d.ref, open: -1, close: -1 }, next: j + 1 };
  }
  return { deco: { ref: d.ref, open: -1, close: -1 }, next: j };
}

/** Reads a class at `i` (the `class` keyword): its name, base, body and members; gives where it ends. */
function classAt(F          , i        , decos        , dflt         , work      )         {
  const { toks } = F;
  let j = i + 1;
  const name = isId(toks[j]) && toks[j] .t !== "extends" && toks[j] .t !== "implements" ? toks[j++] .t : null;
  let base             = null;
  let angle = 0;
  let open = -1;
  while (j < toks.length) {
    work.n++;
    const t = toks[j] ;
    if (t.k === OP && t.t === "{" && angle === 0) {
      open = j;
      break;
    }
    if (t.k === OP && t.t === "<") (angle++, j++);
    else if (t.k === OP && t.t === ">") (angle = Math.max(0, angle - 1), j++);
    else if (t.k === OP && OPEN[t.t]) {
      if (F.match[j]  < j) return j + 1;
      j = F.match[j]  + 1;
    } else if (angle > 0) j++;
    else if (t.k === ID && t.t === "extends") {
      const d = dotted(F, j + 1, work);
      if (!d) return j + 1;
      base = is(toks[d.end], "(") ? null : d.ref;
      j = d.end;
    } else if (t.k === ID || is(t, ",") || is(t, ".")) j++;
    else return j;
  }
  if (open < 0) return j;
  const close = F.match[open]  > open ? F.match[open]  : toks.length;
  const members = body(F, open + 1, close, work);
  if (name !== null) {
    const k        = { file: F, name, decos, base, members };
    F.list.push(k);
    if (!F.classes.has(name)) F.classes.set(name, k);
    if (dflt && !F.dflt) F.dflt = k;
  }
  return close + 1;
}

/** The members of a class body between tokens `a` and `b`. */
function body(F          , a        , b        , work      )           {
  const { toks } = F;
  const out           = [];
  let decos         = [];
  let i = a;
  while (i < b) {
    work.n++;
    const t = toks[i] ;
    const next = toks[i + 1];
    if (is(t, "@")) {
      const d = decorator(F, i, work);
      if (d.deco) decos.push(d.deco);
      i = d.next;
    } else if (t.k === OP && OPEN[t.t]) {
      // A computed name, an index signature or a stray block: no column, and the rest of it is skipped.
      i = rest(F, past(F, i), b, work);
      decos = [];
    } else if (is(t, "*") || (t.k === ID && MODIFIERS.has(t.t) && next !== undefined && (next.k === ID || next.k === STR || is(next, "[") || is(next, "*")) && i + 1 < b)) {
      i++;
    } else if (t.k === ID || t.k === STR) {
      const name = t.k === ID ? t.t : stringAt(F, i, work);
      let j = i + 1;
      if (j < b && (is(toks[j], "?") || is(toks[j], "!"))) j++;
      if (j < b && (is(toks[j], "(") || is(toks[j], "<"))) i = method(F, j, b, work);
      else if (j < b && is(toks[j], "{")) i = past(F, j);
      else {
        out.push({ name: name !== null && NAME.test(name) ? name : null, decos });
        i = rest(F, j, b, work);
      }
      decos = [];
    } else {
      i++;
      decos = [];
    }
  }
  return out;
}

/** Past a property's type and initializer: to its `;`, or the next line's first token. */
function rest(F          , j        , b        , work      )         {
  const { toks } = F;
  while (j < b) {
    work.n++;
    const t = toks[j] ;
    if (t.bol) return j;
    if (is(t, ";")) return j + 1;
    j = t.k === OP && OPEN[t.t] ? Math.min(past(F, j), b) : j + 1;
  }
  return b;
}

/** Past a method from its parameters (or type parameters) at `j`: past its body, its `;` or its line. */
function method(F          , j        , b        , work      )         {
  const { toks } = F;
  let first = true;
  while (j < b) {
    work.n++;
    const t = toks[j] ;
    if (t.bol && !first) return j;
    first = false;
    if (is(t, ";")) return j + 1;
    if (is(t, "{")) return Math.min(past(F, j), b);
    j = t.k === OP && OPEN[t.t] ? Math.min(past(F, j), b) : j + 1;
  }
  return b;
}

/** A string literal's text at token `i`: null for a regex, a template with a substitution or an escape. */
export function stringAt(F          , i        , work      )                {
  const t = F.toks[i] ;
  work.n += t.to - t.at;
  const s = F.text.slice(t.at, t.to);
  const q = s[0];
  if ((q !== '"' && q !== "'" && q !== "`") || s.length < 2 || s[s.length - 1] !== q) return null;
  const inner = s.slice(1, -1);
  return inner.includes("\\") || (q === "`" && inner.includes("${")) ? null : inner;
}

/** A decorator's arguments, read once. */
export function argsOf(F          , d      , work      )        {
  if (d.args) return d.args;
  d.args = d.open < 0 ? [] : list(F, d.open + 1, d.close, 0, work);
  return d.args;
}

/** The comma-separated values between tokens `a` and `b`. */
function list(F          , a        , b        , depth        , work      )        {
  const out        = [];
  let from = a;
  let i = a;
  while (i <= b) {
    work.n++;
    if (i === b || is(F.toks[i], ",")) {
      if (i > from) out.push(value(F, from, i, depth, work));
      from = i + 1;
      i++;
    } else i = F.toks[i] .k === OP && OPEN[F.toks[i] .t] ? Math.min(past(F, i), b) : i + 1;
  }
  return out;
}

/** The value written between tokens `a` and `b`. */
function value(F          , a        , b        , depth        , work      )      {
  const { toks } = F;
  const t = toks[a] ;
  if (b === a + 1 && t.k === STR) return { k: "str", s: stringAt(F, a, work) };
  if (b === a + 1 && t.k === ID && (t.t === "true" || t.t === "false")) return { k: "bool", b: t.t === "true" };
  if (t.k === OP && (t.t === "{" || t.t === "[") && F.match[a] === b - 1) {
    if (depth >= MAX_DEPTH) return { k: "other" };
    if (t.t === "[") return { k: "arr", items: list(F, a + 1, b - 1, depth + 1, work) };
    return { k: "obj", entries: entries(F, a + 1, b - 1, depth + 1, work) };
  }
  // An arrow function: its body, when that is a name.
  for (let i = a; i < b; ) {
    work.n++;
    if (is(toks[i], "=>")) {
      const d = dotted(F, i + 1, work);
      return { k: "arrow", target: d && d.end === b ? d.ref : null };
    }
    i = toks[i] .k === OP && OPEN[toks[i] .t] ? Math.min(past(F, i), b) : i + 1;
  }
  const d = dotted(F, a, work);
  if (d && d.end === b) return { k: "id", ref: d.ref };
  return { k: "other" };
}

/** An object literal's `key: value` entries (a shorthand `key` is a name), the first of each key kept. */
function entries(F          , a        , b        , depth        , work      )                   {
  const out = new Map             ();
  let from = a;
  let i = a;
  const take = (x        , y        ) => {
    const t = F.toks[x] ;
    if (t.k !== ID && t.k !== STR) return;
    const key = t.k === ID ? t.t : stringAt(F, x, work);
    if (key === null || out.has(key)) return;
    if (y === x + 1) out.set(key, { k: "id", ref: { ns: null, name: key } });
    else if (is(F.toks[x + 1], ":") && y > x + 2) out.set(key, value(F, x + 2, y, depth, work));
  };
  while (i <= b) {
    work.n++;
    if (i === b || is(F.toks[i], ",")) {
      if (i > from) take(from, i);
      from = i + 1;
      i++;
    } else i = F.toks[i] .k === OP && OPEN[F.toks[i] .t] ? Math.min(past(F, i), b) : i + 1;
  }
  return out;
}
