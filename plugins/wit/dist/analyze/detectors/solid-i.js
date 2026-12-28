/**
 * The I proxy (ARCH-34, plan §5 Detectors), "likely": an implementer that stubs part of an interface it
 * declares. Some of the interface's members are empty or throw not-implemented while others do real work, so
 * the interface is wider than this implementer needs. Keyed `<Implementer> : <Interface>`.
 *
 * Each file is read on its own (`readTypes`: its interfaces with their members and what they extend, and its
 * classes with their bases and what each member's body does), from the code scanner's tokens, so comments and
 * strings are never code: the brace languages by `solid-i-braces.ts`, one row each, Python by
 * `solid-i-python.ts`, bodies by `solid-i-body.ts`. The project's files are then joined here by interface
 * name (`solidI`), library interfaces' members coming from `solid-i-library.ts`. Pure, linear in the input,
 * never throws, and it keeps only type and member names.
 */
import { languageOf, SPECS } from "../code/languages.js";
import { inTestCode } from "../code/path-words.js";
import { lex,           } from "../code/tokenize.js";
                                                 
import { BRACES, readBraces } from "./solid-i-braces.js";
import { LIBRARY } from "./solid-i-library.js";
import { readPython } from "./solid-i-python.js";
import {            BASES_MAX, brackets,                                                } from "./solid-i-read.js";

                                                                                       
                                                                                                                                                                  

/** Each language read: the family its interfaces are joined in, and its reader. */
const LANGUAGES                                                                             = {
  typescript: { family: "node", read: (r, out) => readBraces(r, BRACES.typescript, out) },
  javascript: { family: "node", read: (r, out) => readBraces(r, BRACES.javascript, out) },
  python: { family: "python", read: readPython },
  java: { family: "jvm", read: (r, out) => readBraces(r, BRACES.java, out) },
  kotlin: { family: "jvm", read: (r, out) => readBraces(r, BRACES.kotlin, out) },
  csharp: { family: "dotnet", read: (r, out) => readBraces(r, BRACES.csharp, out) },
};
const GENERATED_PATH = /(?:^|[\\/])(?:generated|__generated__|obj)[\\/]|\.(?:generated|g|designer|pb)\.\w+$|_pb2(?:_grpc)?\.py$|_(?:grpc_)?pb\.[jt]s$/i;
const GENERATED_HEAD = /auto-?generated|do not edit|@generated/i;
const HEAD_CHARS = 600;
const RESOLVE_MAX = 32;

/** The language a file is read as, or null when it isn't one of the five. */
function languageIn(path         , text         )                {
  if (typeof path !== "string" || typeof text !== "string") return null;
  const lang = languageOf(path.replace(/\\/g, "/"));
  return lang !== null && Object.hasOwn(LANGUAGES, lang) ? lang : null;
}

/** Whether a file's classes are no implementers by where it sits: test code or a generated path. */
const skippedAt = (path        , work      ) => inTestCode(path, work) || GENERATED_PATH.test(path);

/** One file's interfaces and classes, with only names kept. Classes in test code or generated code are marked skipped. */
export function readTypes(path        , text        , work       = { n: 0 })        {
  const out        = { interfaces: [], classes: [] };
  const lang = languageIn(path, text);
  if (lang === null) return out;
  const { toks } = lex(text, SPECS[lang] .lex, work);
  LANGUAGES[lang] .read({ toks, src: text, match: brackets(toks, work), work }, out);
  work.n += Math.min(text.length, HEAD_CHARS);
  if (skippedAt(path, work) || GENERATED_HEAD.test(text.slice(0, HEAD_CHARS))) for (const c of out.classes) c.skip = true;
  return out;
}

                                                                

/** An interface's members, those of the project interfaces it extends included (at most RESOLVE_MAX interfaces are read). */
function membersOf(known                              , name        , work      )           {
  const out           = { members: new Set(), abstract: new Set() };
  const seen = new Set        ();
  const todo = [name];
  while (todo.length > 0 && seen.size < RESOLVE_MAX) {
    const n = todo.pop() ;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const i of known.get(n) ?? []) {
      work.n += i.members.length + i.abstract.length + i.extends.length;
      for (const m of i.members) out.members.add(m);
      for (const m of i.abstract) out.abstract.add(m);
      todo.push(...i.extends);
    }
  }
  return out;
}

/**
 * A class's interfaces with the members each one names: a project interface's own and inherited members, a
 * library interface's from the table, and for the one unknown interface of a class with no base class, the
 * class's public members no other interface claims. Null when the class leaves out a member an abstract base
 * requires (so it is abstract itself).
 */
function interfacesOf(c           , family        , resolve                                     , work      )                                 {
  const library = LIBRARY[family] ;
  const named = new Map                     ();
  const defined = new Set(c.members.map((m) => m.name));
  const unknown         = [];
  for (const b of c.bases) {
    const project = resolve(b.name);
    if (project !== undefined) {
      for (const a of project.abstract) {
        work.n++;
        if (!defined.has(a)) return null;
      }
      named.set(b.name, project.members);
    } else if (b.iface && Object.hasOwn(library, b.name)) named.set(b.name, new Set(library[b.name]));
    else if (b.iface) unknown.push(b);
  }
  if (unknown.length === 1 && family !== "python" && c.bases.every((b) => b.iface || named.has(b.name))) {
    // Each member is looked up in the named interfaces, so a large interface isn't copied for every class.
    const claimed = [...named.values()];
    const own = c.members.filter((m) => m.open && !claimed.some((s) => (work.n++, s.has(m.name))));
    named.set(unknown[0] .name, new Set(own.map((m) => m.name)));
  }
  return c.bases.filter((b) => named.has(b.name)).map((b) => [b.name, named.get(b.name) ]);
}

/**
 * Implementers in a project that stub part of an interface they declare. `files` are the project's source
 * files; each flag names the implementer, the interface, where the implementer is declared, and which of the
 * interface's members it stubs and which it implements. Each file is read on its own (`readTypes`), then joined (`joinI`).
 */
export function solidI(files                                  , work       = { n: 0 })           {
  if (!Array.isArray(files)) return [];
  const reads = files.flatMap((f) => (f !== null && typeof f === "object" && languageIn(f.path, f.text) !== null ? [{ path: f.path, types: readTypes(f.path, f.text, work) }] : []));
  return joinI(reads, work);
}

/** One file's read, as the scan pass stores it (read at a fixed path) or Now's: its path and its types. */
                                                       

/**
 * The join over a project's reads, by interface name within each language family. Each read is taken at its real
 * path, so its family and the test and generated path rules apply here, whatever path it was read at.
 */
export function joinI(files             , work       = { n: 0 })           {
  if (!Array.isArray(files)) return [];
  const read                                                   = [];
  const known                                               = {};
  for (const f of files) {
    const lang = f !== null && typeof f === "object" && f.types !== null && typeof f.types === "object" ? languageIn(f.path, "") : null;
    if (lang === null) continue;
    const family = LANGUAGES[lang] .family;
    const skip = skippedAt(f.path, work);
    const types        = { interfaces: f.types.interfaces, classes: skip ? f.types.classes.map((c) => ({ ...c, skip: true })) : f.types.classes };
    read.push({ path: f.path, family, types });
    const byName = (known[family] ??= new Map());
    for (const i of types.interfaces) byName.set(i.name, [...(byName.get(i.name) ?? []), i].slice(0, BASES_MAX));
  }
  const out           = [];
  const cache = new Map                              ();
  for (const { path, family, types } of read) {
    const byName = known[family] ;
    const resolve = (n        ) => {
      const key = `${family}:${n}`;
      if (!cache.has(key)) cache.set(key, byName.has(n) ? membersOf(byName, n, work) : undefined);
      return cache.get(key);
    };
    for (const c of types.classes) {
      const ifaces = c.skip ? null : interfacesOf(c, family, resolve, work);
      for (const [iface, names] of ifaces ?? []) {
        work.n += c.members.length;
        const stubbed = new Set        ();
        const real = new Set        ();
        for (const m of c.members) {
          if (m.abstract || (m.explicit !== "" ? m.explicit !== iface : !names.has(m.name))) continue;
          if (m.body === "stub") stubbed.add(m.name);
          if (m.body === "real") real.add(m.name);
        }
        if (stubbed.size > 0 && real.size > 0)
          out.push({ implementer: c.name, interface: iface, key: `${c.name} : ${iface}`, path, line: c.line, stubbed: [...stubbed], real: [...real], confidence: "likely" });
      }
    }
  }
  return out;
}
