// The scanner's declared symbols (ARCH-2): classes, interfaces, structs, enums, type aliases, traits, objects
// and modules, plus exported top-level functions, each with its line and whether it is exported. Read from
// the token stream (so strings and comments are never seen) in one walk per file: brace depth tells top level
// from nested, and the modifiers seen since the last `;`, `{` or `}` (Kotlin: since the line began) tell what
// is exported. Every look-ahead is bounded or moves the walk past what it read, so the work stays linear
// (CODE-4). Pure; never throws.
                                                                  
import { ID, OP, STR,                     } from "./tokenize.js";

                            

const set = (s        ) => new Set(s.split(" "));
/** Rules by keyword, in a Map so a token named like an Object property (`constructor`) finds nothing. */
const rulesOf = (o                      ) => new Map(Object.entries(o));
const is = (t     , s        ) => t.k === OP && t.t === s;

/** A keyword that declares a symbol: the kind; the tokens allowed right after the name (any when absent);
 *  words that may sit between the keyword and the name, with the kind they give (`enum class X`, `record
 *  struct X`); words that are not a name there (`class extends B`); whether a preceding `enum` makes it an
 *  enum (Kotlin's `enum class`); and whether the name is dotted (C# namespaces). */
                                                                                                                                                        
/** How a language declares: its rules, the function keyword and how a top-level function's name is found,
 *  the modifiers it tracks, whether a line end clears them, and what makes a declaration exported. */
             
                           
                                                         
                    
                       
                                                       
  

/** The name right after the keyword (JS also `function* name`); -1 when there is none. */
const nextName = (T   , i        ) => (T(i + 1).k === ID ? i + 1 : is(T(i + 1), "*") && T(i + 2).k === ID ? i + 2 : -1);

/** Kotlin: `fun <T> Recv.name(`: past type parameters and a receiver, the last name before `(` (bounded). */
function kotlinName(T   , i        )         {
  let j = i + 1;
  if (is(T(j), "<")) {
    let angle = 0;
    for (; j < i + 64; j++) {
      if (is(T(j), "<")) angle++;
      else if (is(T(j), ">") && --angle === 0) break;
    }
    j++;
  }
  for (let k = 0; T(j).k === ID && k < 16; k++, j += 2) if (!is(T(j + 1), ".")) return is(T(j + 1), "(") ? j : -1;
  return -1;
}

const TS_RULES = rulesOf({
  class: { kind: "class", notName: set("extends implements") },
  interface: { kind: "interface", after: set("{ extends <") },
  enum: { kind: "enum", after: set("{") },
  type: { kind: "type", after: set("= <") },
  namespace: { kind: "module", after: set("{ .") },
  module: { kind: "module", after: set("{ .") },
});
const C_RULES = rulesOf({
  struct: { kind: "struct", after: set("{ : final") },
  class: { kind: "class", after: set("{ : final") },
  enum: { kind: "enum", after: set("{ :"), through: new Map([["class", "enum"], ["struct", "enum"]]) },
  namespace: { kind: "module", after: set("{ ::") },
});
const cLang = (header         )       => ({ rules: C_RULES, mods: new Set(), exported: () => header });

const LANGS                                         = {
  javascript: () => JS,
  typescript: () => JS,
  java: () => ({
    rules: rulesOf({ class: { kind: "class" }, interface: { kind: "interface" }, enum: { kind: "enum" }, record: { kind: "class", after: set("( <") } }),
    mods: set("public"),
    exported: (m) => m.has("public"),
  }),
  kotlin: () => ({
    rules: rulesOf({ class: { kind: "class", enumPrefix: true }, interface: { kind: "interface" }, object: { kind: "object" }, typealias: { kind: "type" } }),
    fn: { kw: "fun", name: kotlinName },
    mods: set("private internal"),
    lineResets: true,
    exported: (m) => !m.has("private") && !m.has("internal"),
  }),
  csharp: () => ({
    rules: rulesOf({
      class: { kind: "class" }, struct: { kind: "struct" }, interface: { kind: "interface" }, enum: { kind: "enum" },
      record: { kind: "class", after: set("( < { : ;"), through: new Map([["struct", "struct"], ["class", "class"]]) }, namespace: { kind: "module", dotted: true },
    }),
    mods: set("public"),
    exported: (m, kw) => m.has("public") || kw === "namespace",
  }),
  rust: () => ({
    rules: rulesOf({ struct: { kind: "struct" }, enum: { kind: "enum" }, trait: { kind: "trait" }, type: { kind: "type", after: set("= <") }, mod: { kind: "module", after: set("{ ;") } }),
    fn: { kw: "fn", name: nextName },
    mods: set("pub"),
    exported: (m) => m.has("pub"),
  }),
  c: (path) => cLang(isHeader(path)),
  cpp: (path) => cLang(isHeader(path)),
};
const JS       = { rules: TS_RULES, fn: { kw: "function", name: nextName }, mods: set("export"), exported: (m) => m.has("export") };

export const isHeader = (path        ) => /\.(h|hh|hpp|hxx)$/i.test(path);

/** The declared symbols of one file, in order. */
export function symbolsOf(language        , path        , toks       , T   , match            , work      , src        )               {
  if (language === "go") return go(toks, T, match, work); // Go's entry points are its main packages
  const found = language === "python" ? python(toks, T, work) : braces(LANGS[language] (path), toks, T, work);
  const main = runsItself(toks, T, language === "python" ? pythonMain(src) : jsMain, work);
  return main ? [...found, { name: "main", kind: "main", line: main, exported: false }] : found;
}

const word = (t     , s        ) => t.k === ID && t.t === s;
/** A string token's text without its quotes, read back from the source by its offsets. */
const unquoted = (src        , t     ) => (t.k === STR ? src.slice(t.at, t.to).replace(/^['"]|['"]$/g, "") : null);
/** JS/TS: `import.meta.main`, or `require.main` (as in `require.main === module`). */
const jsMain = (T   , i        ) =>
  (word(T(i), "import") && is(T(i + 1), ".") && word(T(i + 2), "meta") && is(T(i + 3), ".") && word(T(i + 4), "main")) ||
  (word(T(i), "require") && is(T(i + 1), ".") && word(T(i + 2), "main"));
/** Python: `__name__ == "__main__"`. */
const pythonMain = (src        ) => (T   , i        ) => word(T(i), "__name__") && is(T(i + 1), "==") && unquoted(src, T(i + 2)) === "__main__";

/** The line of the first check that the file is being run itself (not imported), or 0; bounded look-ahead, one walk. */
function runsItself(toks       , T   , at                              , work      )         {
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    if (at(T, i)) return T(i).line;
  }
  return 0;
}

/** A symbol, and (JS) whether it is a function listed only if exported. */
                                           

function braces(lang      , toks       , T   , work      )               {
  const out          = [];
  const mods = new Set        ();
  const exportedNames = new Set        ();
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = T(i);
    if (lang.lineResets && t.bol) mods.clear();
    if (t.k === OP) {
      if (t.t === "{") depth++;
      else if (t.t === "}") depth = Math.max(0, depth - 1);
      if (t.t === "{" || t.t === "}" || t.t === ";") mods.clear();
      continue;
    }
    if (t.k !== ID) continue;
    if (lang.mods.has(t.t)) mods.add(t.t);
    const prev = T(i - 1);
    if (is(prev, ".") || is(prev, "::") || is(prev, "?.")) continue;
    if (t.t === "export" && lang === JS && is(T(i + 1), "{")) {
      i = exportList(toks, T, i + 1, exportedNames, work);
      mods.clear();
      continue;
    }
    if (lang.fn && t.t === lang.fn.kw) {
      const at = depth === 0 ? lang.fn.name(T, i) : -1;
      if (at >= 0) out.push({ name: T(at).t, kind: "function", line: t.line, exported: lang.exported(mods, t.t), fn: true });
      continue;
    }
    const rule = lang.rules.get(t.t);
    if (!rule) continue;
    const found = declared(rule, T, i, mods, lang, work);
    if (!found) continue;
    out.push(found.sym);
    i = found.next;
  }
  for (const s of out) if (exportedNames.has(s.name)) s.exported = true;
  return out.filter((s) => !s.fn || s.exported).map(({ name, kind, line, exported }) => ({ name, kind, line, exported }));
}

/** One declaration at keyword i under its rule, and where the walk goes on; null when it is not one. */
function declared(rule      , T   , i        , mods             , lang      , work      )                                      {
  let kind = rule.kind;
  let at = i + 1;
  const via = rule.through?.get(T(at).t);
  if (via) {
    kind = via;
    at++;
  }
  if (T(at).k !== ID || rule.notName?.has(T(at).t)) return null;
  if (rule.enumPrefix && T(i - 1).t === "enum") kind = "enum";
  let name = T(at).t;
  let next = at;
  if (rule.dotted)
    while (is(T(next + 1), ".") && T(next + 2).k === ID) {
      work.n++;
      next += 2;
      name += "." + T(next).t;
    }
  if (rule.after && !rule.after.has(T(next + 1).t)) return null;
  return { sym: { name, kind, line: T(i).line, exported: lang.exported(mods, T(i).t) }, next };
}

/** JS/TS `export { a, b as c }` (not `… from "x"`, a re-export): the local names it exports; returns its end. */
function exportList(toks       , T   , open        , names             , work      )         {
  const found           = [];
  let expect = true;
  let j = open + 1;
  for (; j < toks.length && !is(T(j), "}"); j++) {
    work.n++;
    if (T(j).k === ID && expect) found.push(T(j).t);
    expect = is(T(j), ",");
  }
  if (!(T(j + 1).k === ID && T(j + 1).t === "from")) for (const n of found) names.add(n);
  return j;
}

// ---------------------------------------------------------------- Python

function python(toks       , T   , work      )               {
  const out               = [];
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = T(i);
    // the name is on the same logical line (`class` alone at the end is no declaration)
    if (t.k !== ID || (t.t !== "class" && t.t !== "def") || T(i + 1).k !== ID || T(i + 1).bol) continue;
    const prev = T(i - 1);
    const head = t.bol ? t : prev.t === "async" && prev.bol ? prev : null;
    if (!head) continue;
    const name = T(i + 1).t;
    const exported = head.col === 0 && !name.startsWith("_");
    if (t.t === "class") out.push({ name, kind: "class", line: t.line, exported });
    else if (exported) out.push({ name, kind: "function", line: t.line, exported });
  }
  return out;
}

// ---------------------------------------------------------------- Go

const capital = (name        ) => name[0] !== name[0] .toLowerCase();

function go(toks       , T   , match            , work      )               {
  const out               = [];
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    const t = T(i);
    if (is(t, "{")) depth++;
    else if (is(t, "}")) depth = Math.max(0, depth - 1);
    if (t.k !== ID) continue;
    if (t.t === "func" && depth === 0 && T(i + 1).k === ID && capital(T(i + 1).t)) out.push({ name: T(i + 1).t, kind: "function", line: t.line, exported: true });
    if (t.t !== "type") continue;
    if (T(i + 1).k === ID && !T(i + 1).bol) out.push(goType(T, i + 1, match));
    else if (is(T(i + 1), "(")) i = goGroup(toks, T, i + 1, match, out, work);
  }
  return out;
}

/** `Name [type params] struct|interface|= …` at j. */
function goType(T   , j        , match            )             {
  const name = T(j).t;
  let k = j + 1;
  if (is(T(k), "[") && match[k]  > k) k = match[k]  + 1;
  if (is(T(k), "=")) k++;
  const w = T(k).t;
  const kind             = T(k).k === ID && (w === "struct" || w === "interface") ? w : "type";
  return { name, kind, line: T(j).line, exported: capital(name) };
}

/** `type ( A struct{…}; B int )`: one type per item; returns the closing parenthesis. */
function goGroup(toks       , T   , open        , match            , out              , work      )         {
  const close = match[open]  > open ? match[open]  : toks.length;
  let start = true;
  for (let j = open + 1; j < close; j++) {
    work.n++;
    if (T(j).bol || is(T(j), ";")) start = true;
    if (T(j).k === ID && start) {
      out.push(goType(T, j, match));
      start = false;
    }
    const m = match[j] ;
    if (m > j) j = m;
  }
  return close;
}
