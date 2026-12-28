/**
 * The solid-i reader (ARCH-34) for the brace languages, TypeScript, JavaScript, Java, Kotlin and C#: each
 * interface a file declares with its members and what it extends, and each class with its bases and what each
 * member's body does (`solid-i-body.ts`). What differs between the languages is one row of `BRACES`; the walks
 * below read only that row, so a new brace language is a new row.
 */
import { ID, OP } from "../code/tokenize.js";
import {            blockBody, expressionBody, namesIn,              } from "./solid-i-body.js";
import {            BASES_MAX, HEADER_END, isName, isOp,              NAME, set, skippedName,            } from "./solid-i-read.js";

/** What one brace language does differently. */
                         
                                       
                        
                                                                                                   
                      
                                                                                                                               
                           
                                                                                              
                          
                                                                                                
                       
                                                                              
                         
                                                                                                                               
                       
                                                    
                      
                                                                       
                        
                                                                  
                      
                                                                  
                           
                                                                                                                 
                                
                                                     
                          
  

const NESTED = "class interface struct enum delegate";

/** A language's row: what it declares types with, and where it differs from Java-like defaults. */
const row = (declares        , differs                    )            => ({
  declares: set(declares),
  colonBases: false,
  firstBaseByName: false,
  lineEndsHeader: false,
  lineMembers: false,
  openByDefault: false,
  publicOpens: true,
  attributes: false,
  explicitImpl: false,
  nested: set(NESTED),
  valueProperties: false,
  expressionBody: null,
  sealedAbstract: false,
  ...differs,
});

/** The brace languages, by the code scanner's language name. */
export const BRACES                                                                                = {
  javascript: row("class interface", { lineMembers: true, openByDefault: true }),
  typescript: row("class interface", { lineMembers: true, openByDefault: true }),
  java: row("class interface record", { sealedAbstract: true }),
  kotlin: row("class interface object", {
    colonBases: true,
    lineEndsHeader: true,
    lineMembers: true,
    publicOpens: false,
    nested: set(`${NESTED} object`),
    valueProperties: true,
    expressionBody: "=",
    sealedAbstract: true,
  }),
  csharp: row("class interface struct record", { colonBases: true, firstBaseByName: true, attributes: true, explicitImpl: true, expressionBody: "=>" }),
};

const MODIFIERS = set(
  "public private protected internal static abstract final sealed open override virtual readonly async declare export default partial unsafe extern volatile transient synchronized native strictfp suspend inline operator infix tailrec lateinit const external actual expect inner data value fun val var accessor required file",
);
const HIDDEN = set("private protected internal");
const GENERATED_MARK = set("Generated GeneratedCode CompilerGenerated");
const ACCESSORS = set("get set init add remove");
const NO_PARAMS              = new Set();
const VALUE = set("value");
/** Words that no type argument holds, so an unclosed `<` stops at the next type. */
const NOT_IN_ANGLES = set("class interface struct enum record");

/** The index of the `>` closing the `<` at `k`, or -1 when none does before `end`, a value or the next type comes first. */
function angleClose(r         , k        , end        )         {
  let depth = 0;
  for (; k < end; k++) {
    r.work.n++;
    const t = r.toks[k] ;
    if (t.k !== OP) {
      if (NOT_IN_ANGLES.has(t.t)) return -1;
      continue;
    }
    if (t.t === "<") depth++;
    else if (t.t === ">") depth--;
    else if (t.t === "(" || t.t === "[") k = Math.max(k, r.match[k] );
    else if (t.t === "{" || t.t === ";" || t.t === "=") return -1;
    if (depth === 0) return k;
  }
  return -1;
}

/** The index of the name ending a type reference whose last token is at `k`, walking back over a generic's `<…>`. */
function nameBefore(r         , k        , start        )         {
  if (!isOp(r.toks[k], ">")) return k;
  let depth = 0;
  for (; k >= start; k--) {
    r.work.n++;
    const t = r.toks[k] .t;
    if (t === ">") depth++;
    else if (t === "<") depth--;
    if (depth === 0) break;
  }
  return k - 1;
}

/** Whether the modifiers, annotations and attributes before the type keyword at `k` make it abstract or generated (a few at most are read). */
function markedBefore(r         , k        , spec           )          {
  const { toks, match } = r;
  for (let j = k - 1, steps = 0; j >= 0 && steps < 16; steps++) {
    r.work.n++;
    const t = toks[j] ;
    if (t.k === ID) {
      if (t.t === "abstract" || (t.t === "sealed" && spec.sealedAbstract) || GENERATED_MARK.has(t.t)) return true;
      if (!MODIFIERS.has(t.t) && !isOp(toks[j - 1], "@") && !isOp(toks[j - 1], ".")) return false;
      j--;
    } else if (t.t === "]" && match[j]  >= 0) {
      for (let i = match[j]  + 1; i < j && i < match[j]  + 8; i++) if (GENERATED_MARK.has(toks[i] .t)) return true;
      j = match[j]  - 1;
    } else if (t.t === ")" && match[j]  >= 0) j = match[j]  - 1;
    else if (t.t === "@" || t.t === ".") j--;
    else return false;
  }
  return false;
}

/** The brace languages' types: TypeScript and JavaScript, Java, Kotlin and C#. */
export function readBraces(r         , spec           , out       )       {
  const { toks, match } = r;
  for (let k = 0; k < toks.length; k++) {
    r.work.n++;
    const kw = toks[k] ;
    if (kw.k !== ID || !spec.declares.has(kw.t)) continue;
    const prev = toks[k - 1];
    if (prev !== undefined && (prev.t === "." || prev.t === "::" || prev.t === "@" || prev.t === "enum" || prev.t === "annotation" || prev.t === "companion")) continue;
    const name = toks[k + 1];
    if (!isName(name)) continue;
    const head = header(r, k + 2, spec);
    if (head.open < 0) continue;
    const iface = kw.t === "interface";
    const members = readMembers(r, head.open + 1, match[head.open] , spec, iface, name.t);
    if (iface) out.interfaces.push({ name: name.t, members: [...new Set(members.map((m) => m.name))], abstract: [], extends: head.bases.map((b) => b.name) });
    else out.classes.push({ name: name.t, line: kw.line, bases: head.bases, members, skip: markedBefore(r, k, spec) || skippedName(name.t) });
  }
}

/**
 * A type's header after its name: the types it names as bases, and where its body opens (-1 when it has none).
 * TypeScript and Java bases after `implements` are interfaces and after `extends` classes; a Kotlin supertype
 * called as a constructor, and a C# first base not named `I…`, are classes.
 */
function header(r         , k        , spec           )                                  {
  const { toks, match } = r;
  const bases         = [];
  let mode = "";
  for (; k < toks.length; k++) {
    r.work.n++;
    const t = toks[k] ;
    const last = bases[bases.length - 1];
    if (t.k === OP) {
      if (t.t === "{") return { bases, open: match[k]  >= 0 ? k : -1 };
      if (t.t === "(" || t.t === "[") {
        if (match[k]  < 0) break;
        if (mode === "super" && last !== undefined) last.iface = false;
        k = match[k] ;
      } else if (t.t === "<") {
        k = angleClose(r, k, toks.length);
        if (k < 0) break;
      } else if (t.t === ":" && mode === "" && spec.colonBases) mode = "super";
      else if (t.t === ";" || t.t === "}") break;
      continue;
    }
    if (t.t === "extends" || t.t === "implements") mode = t.t;
    else if (t.t === "where" || t.t === "by") mode = "where";
    else if (mode === "where" && (t.t === "class" || t.t === "struct")) continue;
    else if (HEADER_END.has(t.t) || (spec.lineEndsHeader && t.bol && !isOp(toks[k - 1], ",") && !isOp(toks[k - 1], ":"))) break;
    else if (mode !== "" && mode !== "where" && isName(t) && !isOp(toks[k + 1], ".") && bases.length < BASES_MAX && !bases.some((b) => b.name === t.t))
      bases.push({ name: t.t, iface: mode === "implements" || (mode === "super" && (!spec.firstBaseByName || bases.length > 0 || /^I[A-Z]/.test(t.t))) });
  }
  return { bases, open: -1 };
}

/** Whether the token at `k`, first on its line, starts a new declaration (TypeScript and Kotlin need no semicolons). */
function startsDeclaration(r         , k        )          {
  const t = r.toks[k] ;
  if (!t.bol || (t.k !== ID && t.t !== "@")) return false;
  const p = r.toks[k - 1] ;
  return p.k !== OP || p.t === ")" || p.t === "]" || p.t === "}" || p.t === ">" || p.t === "?" || p.t === "!";
}

/** The members declared between `a` and `b` (a type's body, braces excluded), split at semicolons, bodies and, where the row says, new lines. */
function readMembers(r         , a        , b        , spec           , iface         , typeName        )           {
  const { toks, match } = r;
  const members           = [];
  let s = a;
  let valued = false;
  for (let k = a; k <= b; k++) {
    r.work.n++;
    const t = toks[k] ;
    let end = k;
    let next = k + 1;
    if (k > s && k < b && spec.lineMembers && startsDeclaration(r, k)) next = k;
    else if (k < b && t.k === OP && (t.t === "(" || t.t === "[" || t.t === "{")) {
      const c = match[k] ;
      if (c < 0 || c > b) break;
      k = c;
      if (t.t !== "{" || valued) continue;
      end = next = c + 1;
    } else if (k < b && t.t !== ";") {
      valued ||= t.t === "=" || t.t === "=>";
      continue;
    }
    if (end > s) {
      const m = member(r, s, end, spec, iface, typeName);
      if (m !== null) members.push(m);
    }
    s = next;
    k = next - 1;
    valued = false;
  }
  return members;
}

/** One declaration, tokens `s` to `e`: a member with its name and body, or null for a nested type, a constructor, a static or a field. */
function member(r         , s        , e        , spec           , iface         , typeName        )                {
  const { toks, match } = r;
  let k = s;
  let open = spec.openByDefault;
  let hidden = false;
  let abstract = false;
  // Annotations and attributes.
  for (;;) {
    r.work.n++;
    if (isOp(toks[k], "@") && toks[k + 1]?.k === ID) {
      if (toks[k + 1] .t === "Override") open = true;
      k += 2;
      while (isOp(toks[k], ".") && toks[k + 1]?.k === ID) k += 2;
      if (isOp(toks[k], "(")) k = Math.max(k, match[k]  + 1);
    } else if (isOp(toks[k], "[") && spec.attributes) k = Math.max(k + 1, match[k]  + 1);
    else break;
  }
  let stop = e;
  let paren = -1;
  // Once a `<` closes nowhere, no later one is read as type arguments, so a member is read once.
  let angles = true;
  for (let j = k; j < e && stop === e; j++) {
    r.work.n++;
    const t = toks[j] ;
    if (t.k === ID) {
      if (spec.nested.has(t.t) || (t.t === "record" && toks[j + 1]?.k === ID) || t.t === "static" || t.t === "companion") return null;
      if (t.t === "override" || (t.t === "public" && spec.publicOpens)) open = true;
      if (HIDDEN.has(t.t) || t.t.startsWith("#")) hidden = true;
      if (t.t === "abstract") abstract = true;
    } else if (t.t === "(" || (t.t === "[" && toks[j - 1] .t === "this")) paren = stop = j;
    else if (t.t === "[") j = Math.max(j, match[j] );
    else if (t.t === "=" || t.t === "=>" || t.t === "{" || t.t === ":") stop = j;
    else if (t.t === "<" && angles) {
      const c = angleClose(r, j, e);
      if (c < 0) angles = false;
      else j = c;
    }
  }
  const at = paren >= 0 && toks[paren] .t === "(" ? nameBefore(r, isOp(toks[stop - 1], "?") ? stop - 2 : stop - 1, k) : isOp(toks[stop - 1], "?") || isOp(toks[stop - 1], "!") ? stop - 2 : stop - 1;
  const n = toks[at];
  if (n === undefined || at < k || n.k !== ID || !NAME.test(n.t) || n.t === "constructor" || n.t === "init" || n.t === typeName || isOp(toks[at - 1], "~")) return null;
  const explicit = spec.explicitImpl && isOp(toks[at - 1], ".") ? (toks[Math.max(s, nameBefore(r, at - 2, k))] .t) : "";
  const body = paren >= 0 ? afterSignature(r, Math.max(paren, match[paren] ) + 1, e, namesIn(r, paren + 1, Math.max(paren, match[paren] )), spec) : property(r, stop, e, spec, open);
  if (body === null && !iface) return null;
  return { name: n.t, body: body ?? "stub", explicit, open: (open || explicit !== "") && !hidden, abstract: body === null || abstract };
}

/** A property's body from its first `=`, `=>`, `{` or `:` at `stop`: C# accessors and `=>`, a function value, a Kotlin override's value or getter; null for a plain field. */
function property(r         , stop        , e        , spec           , open         )              {
  const t = r.toks[stop];
  if (t === undefined || stop >= e) return null;
  if (t.t === "=>") return expression(r, stop + 1, e, NO_PARAMS);
  if (t.t === "{") return accessors(r, stop);
  if (t.t === "=") return arrowBody(r, stop + 1, e) ?? (spec.valueProperties && open ? expression(r, stop + 1, e, NO_PARAMS) : null);
  return spec.valueProperties && open ? getter(r, stop, e, spec) : null;
}

/** What follows a method's parameters up to `e`: its block, its expression body (C#'s `=>`, Kotlin's `=`), or null when it has no body. */
function afterSignature(r         , k        , e        , params             , spec           )              {
  const { toks, match } = r;
  for (; k < e; k++) {
    r.work.n++;
    const t = toks[k] ;
    if (t.k !== OP) continue;
    if (t.t === "{") return blockBody(r, k + 1, match[k] , params);
    if (t.t === spec.expressionBody) return expression(r, k + 1, e, params);
    if (t.t === "(" || t.t === "[") k = Math.max(k, match[k] );
  }
  return null;
}

/** An expression body from `a` to `e`; a block (after `=>`) is read as a block. */
function expression(r         , a        , e        , params             )       {
  if (isOp(r.toks[a], "{") && r.match[a] === e - 1) return blockBody(r, a + 1, e - 1, params);
  return expressionBody(r, a, e, params);
}

/** A property initialized with a function (`a = async (x) => { … }`, `a = function () { … }`): the function's body, or null when it isn't one. */
function arrowBody(r         , a        , e        )              {
  const { toks, match } = r;
  let k = a;
  if (toks[k]?.t === "async") k++;
  if (toks[k]?.t === "function") k += toks[k + 1]?.k === ID ? 2 : 1;
  let params = NO_PARAMS;
  if (isOp(toks[k], "(") && match[k]  > k && match[k]  < e) {
    params = namesIn(r, k + 1, match[k] );
    k = match[k]  + 1;
  } else if (toks[k]?.k === ID && isOp(toks[k + 1], "=>")) params = new Set([toks[k++] .t]);
  else return null;
  while (k < e && !isOp(toks[k], "=>") && !isOp(toks[k], "{")) (k++, r.work.n++);
  if (isOp(toks[k], "=>")) return expression(r, k + 1, e, params);
  return k < e ? blockBody(r, k + 1, match[k] , params) : null;
}

/** A C# property's or event's accessors in the braces at `o`: real when any is (or is automatic), a stub when every one with a body is. */
function accessors(r         , o        )              {
  const { toks, match } = r;
  const c = match[o] ;
  const kinds         = [];
  for (let k = o + 1; k < c; k++) {
    r.work.n++;
    const t = toks[k] ;
    const n = toks[k + 1] ;
    if (t.k !== ID || !ACCESSORS.has(t.t)) k = t.t === "[" || t.t === "(" ? Math.max(k, match[k] ) : k;
    else if (n.t === ";") return "real";
    else if (n.t === "{") {
      kinds.push(blockBody(r, k + 2, match[k + 1] , VALUE));
      k = match[k + 1] ;
    } else if (n.t === "=>") {
      let j = k + 2;
      while (j < c && toks[j] .t !== ";") (j++, r.work.n++);
      kinds.push(expression(r, k + 2, j, VALUE));
      k = j;
    }
  }
  if (kinds.length === 0) return null;
  if (kinds.includes("real")) return "real";
  return kinds.every((x) => x === "stub") ? "stub" : "trivial";
}

/** A Kotlin property's getter (`val x: T get() = …`) or its value, from the `:` at `k`. */
function getter(r         , k        , e        , spec           )              {
  const { toks } = r;
  for (; k < e; k++) {
    r.work.n++;
    if (toks[k] .t === "get" && isOp(toks[k + 1], "(")) return afterSignature(r, k + 2, e, NO_PARAMS, spec);
    if (isOp(toks[k], "=")) return expression(r, k + 1, e, NO_PARAMS);
  }
  return null;
}
