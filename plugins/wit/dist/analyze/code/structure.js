// The scanner extension History's blob scans carry (DATA-15): what a function's and a type's identity and
// role are read from, from the tokens the scanner already has, in a bounded number of walks over them.
//
// - A function's **owner** is the named classes (and class-like types: structs, objects, interfaces, enums,
//   traits) and named functions around it, outermost first, joined by "." (`Shop.buy`); none at top level. An
//   anonymous function is no level of anyone's owner, so the functions inside two callbacks of one method
//   share that method as their owner.
// - A function's **fingerprint** is its body's winnowed token hashes (clones.ts) over short windows, names and
//   literals collapsed, sorted and each once: a renamed or moved copy has the same one.
// - A type's **bases** are the names after `extends`, `implements` or a colon (C#, Kotlin, C++; access words
//   such as `public` passed over), or in Python's parentheses (keyword arguments such as `metaclass=` left
//   out), with generic arguments and constructor arguments skipped; dotted and `::` names whole.
// - A type's **members** are its own methods and the fields it assigns through its member word (`this.x =`,
//   `self.x =`), sorted, each once; a nested type's are its own.
// - **Decorators** (and annotations) are the `@name` and `@a.b(args)` written right before a declaration,
//   walking back past the modifiers and return type on its own line, and C#'s attributes: each name in the
//   bracketed lists before a declaration (`[Serializable]`, `[Table("t"), Obsolete]`, `[return: NotNull]`),
//   arguments and a target skipped; brackets with no name in them (an array type) are none.
//
// Pure; never throws; every walk back is bounded, so the work stays linear (CODE-4).
                                                      
import { fingerprints } from "./clones.js";
import { braced, indented } from "./cohesion.js";
                                    
                                           
import { ID, OP,                     } from "./tokenize.js";

                                                                                       
                                                                                           
                                                                           
                                                                                                                                     

/** Symbols that hold methods: an owner level, with bases and members. */
const BOXES = new Set(["class", "struct", "object", "interface", "enum", "trait"]);
/** A function's fingerprint windows: K tokens hashed, the minimum of every W kept. */
const FP_K = 5;
const FP_W = 4;
/** Words before a declaration's name that say how it is declared, not what decorates it. */
const MODIFIERS = new Set(
  "export default public private protected internal static final abstract async override virtual sealed open suspend inline readonly declare const let var def fun func fn function class interface enum struct record object trait".split(" "),
);
/** Punctuation a return type or a generic list puts on a declaration's own line. */
const TYPE_PUNCT = new Set("< > [ ] , . * & ? :: ->".split(" "));
/** Words in a base list that are not a base. */
const NOT_BASE = new Set("public private protected internal virtual extends implements final where".split(" "));
const ANON = "(anonymous)";

const is = (t     , s        ) => t.k === OP && t.t === s;

/** A type found with its body: its symbol, its name token, and its body from `open` up to `end` (exclusive). */
                                                                  

/** Each function's and each symbol's structure, in the scanner's order. */
export function structureOf(spec                                                             , input                )            {
  const { toks, T, match, fns, symbols, work } = input;
  const python = spec.family === "python";
  const nameAt = namesByLine(toks, symbols, work);
  const boxes = boxesOf(toks, symbols, nameAt, match, python, work);
  const { owner, direct } = ownersOf(fns, boxes, symbols, work);
  const members = boxes.map(() => new Set        ());
  fns.forEach((f, i) => {
    if (direct[i] !== undefined) members[direct[i]] .add(f.name);
  });
  if (spec.member) fieldsOf(toks, T, boxes, spec.member, members, work);
  const boxOf = new Map(boxes.map((b, i) => [b.sym, i]));
  return {
    fns: fns.map((f, i) => ({
      owner: owner[i] ,
      decorators: decoratorsBefore(T, match, f.nameIdx >= 0 ? Math.min(f.head, f.nameIdx) : f.head, work, !!spec.attributes),
      fp: [...new Set(fingerprints(toks.slice(f.head, f.end + 1), { keywords: spec.keywords, k: FP_K, w: FP_W, work }).map((p) => p.hash))].sort((a, b) => a - b),
    })),
    symbols: symbols.map((_, s) => {
      const b = boxOf.get(s);
      return {
        bases: b === undefined ? [] : basesOf(T, match, boxes[b] , python, work),
        members: b === undefined ? [] : [...members[b] ].sort(),
        // A symbol with no name token (-1, Python's main) has nothing before it to read.
        decorators: decoratorsBefore(T, match, nameAt[s] , work, !!spec.attributes),
      };
    }),
  };
}

/** Each symbol's name token (the first token on its line with its name), -1 when there is none. */
function namesByLine(toks       , symbols              , work      )           {
  const wanted = new Map                               ();
  symbols.forEach((s, i) => {
    // A dotted name (a C# namespace) is found by its first part.
    const first = s.name.split(".")[0] ;
    const byName = wanted.get(s.line) ?? new Map                  ();
    byName.set(first, [...(byName.get(first) ?? []), i]);
    wanted.set(s.line, byName);
  });
  const at = symbols.map(() => -1);
  for (const [i, t] of toks.entries()) {
    work.n++;
    const list = wanted.get(t.line)?.get(t.t);
    const s = list?.shift();
    if (s !== undefined) at[s] = i;
  }
  return at;
}

/** The class-like symbols with a body, in token order. */
function boxesOf(toks       , symbols              , nameAt          , match            , python         , work      )        {
  const out        = [];
  symbols.forEach((s, sym) => {
    const at = nameAt[sym] ;
    if (!BOXES.has(s.kind) || at < 0) return;
    const body = python ? indented(toks, at, work) : braced(toks, at, match, work);
    if (body) out.push({ sym, at, ...body });
  });
  return out.sort((a, b) => a.open - b.open);
}

/**
 * Each function's owner path, and the type each is a method of directly (undefined: none). One sweep in
 * source order over the containers (types' bodies and named functions), a stack of those open.
 */
function ownersOf(fns      , boxes       , symbols              , work      )                                                               {
                                                                         
  const containers         = [
    ...boxes.map((b, i) => ({ start: b.open, end: b.end < 0 ? b.open : b.end, name: symbols[b.sym] .name, box: i })),
    ...fns.filter((f) => f.name !== ANON).map((f) => ({ start: f.head, end: f.end + 1, name: f.name })),
  ].sort((a, b) => a.start - b.start);
  const stack         = [];
  const owner                    = [];
  const direct                         = [];
  let c = 0;
  for (const f of fns) {
    work.n++;
    for (; c < containers.length && containers[c] .start < f.head; c++) stack.push(containers[c] );
    while (stack.length && stack.at(-1) .end <= f.head) stack.pop();
    const open = stack.filter((o) => o.end > f.head);
    owner.push(open.length ? open.map((o) => o.name).join(".") : null);
    direct.push(open.at(-1)?.box);
  }
  return { owner, direct };
}

/** The fields each type assigns through its member word (`this.x =`, not `this.x ==`), to its innermost open type. */
function fieldsOf(toks       , T                    , boxes       , self        , members               , work      )       {
  const stack           = [];
  let b = 0;
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    for (; b < boxes.length && boxes[b] .open < i; b++) stack.push(b);
    while (stack.length && boxes[stack.at(-1) ] .end <= i) stack.pop();
    const t = toks[i] ;
    if (t.k !== ID || t.t !== self || !stack.length) continue;
    if ((is(T(i + 1), ".") || is(T(i + 1), "->")) && T(i + 2).k === ID && T(i + 3).k === OP && /^[-+*/%&|^]?=$/.test(T(i + 3).t)) members[stack.at(-1) ] .add(T(i + 2).t);
  }
}

/** A name from token i on: `a.b.c` or `a::b`; its text and the token after it. */
function dotted(T                    , i        , work      )                                 {
  let name = T(i).t;
  let j = i + 1;
  while ((is(T(j), ".") || is(T(j), "::")) && T(j + 1).k === ID) {
    work.n++;
    name += T(j).t + T(j + 1).t;
    j += 2;
  }
  return { name, next: j };
}

/** Past a generic list `<…>` starting at token i (the tokenizer reads `>>` as two `>`); i when there is none there. */
function pastAngles(T                    , i        , limit        , work      )         {
  if (!is(T(i), "<")) return i;
  let depth = 0;
  for (let j = i; j < limit; j++) {
    work.n++;
    const t = T(j);
    if (is(t, "<")) depth++;
    else if (is(t, ">")) depth--;
    if (depth <= 0) return j + 1;
  }
  return limit;
}

/** A type's base list, read from its name to its body. */
function basesOf(T                    , match            , box     , python         , work      )           {
  const out           = [];
  if (python) {
    const open = box.at + 1;
    if (!is(T(open), "(") || match[open]  < 0) return out;
    // Each top-level item in the parentheses: a base unless it is a keyword argument.
    for (let j = open + 1; j < match[open] ; ) {
      work.n++;
      if (T(j).k !== ID) {
        j++;
        continue;
      }
      const d = dotted(T, j, work);
      if (!is(T(d.next), "=")) out.push(d.name);
      j = d.next;
      while (j < match[open]  && !is(T(j), ",")) j = Math.max(j, match[j] ) + 1;
    }
    return out;
  }
  let listing = false;
  for (let j = pastAngles(T, box.at + 1, box.open, work); j < box.open; ) {
    work.n++;
    const t = T(j);
    if (t.k === ID && t.t === "where") break;
    if ((t.k === ID && (t.t === "extends" || t.t === "implements")) || is(t, ":") || (listing && is(t, ","))) {
      listing = true;
      j++;
      continue;
    }
    if (match[j]  > j) {
      j = match[j]  + 1;
      continue;
    }
    if (listing && t.k === ID && !NOT_BASE.has(t.t)) {
      const d = dotted(T, j, work);
      out.push(d.name);
      j = pastAngles(T, d.next, box.open, work);
      continue;
    }
    j++;
  }
  return out;
}

/** `@ a . b` ending at token k: the decorator's name and its `@`; null when the name there isn't one. */
function decoratorEnding(T                    , k        , work      )                                      {
  const parts           = [];
  for (let i = k, steps = 0; T(i).k === ID && steps < 16; i -= 2, steps++) {
    work.n++;
    parts.unshift(T(i).t);
    if (is(T(i - 1), "@")) return { name: parts.join("."), at: i - 1 };
    if (!is(T(i - 1), ".")) return null;
  }
  return null;
}

/** The names in the attribute list from `[` at `open` to `]` at `close`: each `a.b`, its arguments and a `target:` skipped. */
function attributesIn(T                    , match            , open        , close        , work      )           {
  const out           = [];
  let parts           = [];
  for (let i = open + 1; i < close; i++) {
    work.n++;
    const t = T(i);
    if (t.k === ID && is(T(i + 1), ":")) i++;
    else if (t.k === ID) parts.push(t.t);
    else if (is(t, "(") && match[i]  >= 0) i = match[i] ;
    else if (is(t, ",")) {
      if (parts.length) out.push(parts.join("."));
      parts = [];
    }
  }
  if (parts.length) out.push(parts.join("."));
  return out;
}

/** The decorators written right before the declaration whose first token is j, in order (bounded walk back); with `attributes`, C#'s bracketed ones too. */
function decoratorsBefore(T                    , match            , j        , work      , attributes = false)           {
  const line = T(j).line;
  const out           = [];
  for (let k = j - 1, steps = 0; k >= 0 && steps < 64; steps++) {
    work.n++;
    const t = T(k);
    const names = attributes && is(t, "]") && match[k]  >= 0 ? attributesIn(T, match, match[k] , k, work) : [];
    if (names.length) {
      out.unshift(...names);
      k = match[k]  - 1;
    } else if (is(t, ")") && match[k]  >= 0) {
      const d = decoratorEnding(T, match[k]  - 1, work);
      if (!d) break;
      out.unshift(d.name);
      k = d.at - 1;
    } else if (t.k === ID) {
      const d = decoratorEnding(T, k, work);
      if (d) {
        out.unshift(d.name);
        k = d.at - 1;
      } else if (t.line === line || MODIFIERS.has(t.t)) k--;
      else break;
    } else if (t.line === line && t.k === OP && TYPE_PUNCT.has(t.t)) k--;
    else break;
  }
  return out;
}
