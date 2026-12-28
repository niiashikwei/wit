/**
 * The L (Liskov) proxy (ARCH-33), shown as "likely": a class that overrides, by name, a member a base class
 * implements with a body that only refuses or is empty. Keyed `<Subtype>.<member>`. Pure, linear and never
 * throwing; it reads the code scanner's tokens (so comments and strings are never code) and keeps only type
 * and member names.
 *
 * - **Files.** TypeScript and JavaScript, Python, Java and Kotlin, and C#, read one at a time by `readTypes`
 *   (each class or interface with its bases and members: what the scan pass stores; the brace languages by
 *   `solid-l-braces.ts`, one row each, and Python by `solid-l-python.ts`) and joined by name here by
 *   `solidL`. Test code (by the rule shared with the role detectors, `isTestPath`) gives none.
 * - **Types.** Classes, Java and C# records, C# structs and Kotlin objects; interfaces, and Python classes
 *   whose bases name `Protocol` or `Interface`, are interfaces and never a base. Bases: what `extends`
 *   names in TypeScript, JavaScript and Java (never `implements`), Kotlin's and C#'s base lists (before a
 *   C# `where`, without Kotlin's `by` delegates), Python's bases without keywords; each by its last dotted
 *   name, generic arguments dropped.
 * - **Members.** Methods: Kotlin's and Python's `fun` and `def`, and elsewhere a name (any but a statement
 *   word such as `if` or `return`) before a parameter list at the class body's top level, after a
 *   modifier, type, decorator or attribute and not after `=`, `.` or `new`. Constructors (`constructor`, the class's own name, `__init__`, `__new__`,
 *   `__post_init__`), fields, properties and initializers are not members. Each has a body:
 *   - **abstract**: none (a `;`, the next member, the class's end, or a `{` a bracket pair holds unmatched), or
 *     Python's `@abstractmethod` or `@abstractproperty`;
 *   - **refuses**: at its top level, not under a condition and before any `return`, a `throw` or `raise` of
 *     `NotImplementedError` or `NotImplementedException`, `NotSupportedError` or `NotSupportedException`,
 *     `UnsupportedOperationException` (or `UnsupportedOperationError`, `UnsupportedError`,
 *     `UnsupportedException`), Python's bare `NotImplemented`, or a plain error or exception (`Error`,
 *     `Exception`, `RuntimeException`, `IllegalStateException`, `InvalidOperationException`, …) whose message
 *     says not implemented or not supported; or Kotlin's `TODO()`; as a block or an expression body
 *     (`=> throw …`, `= TODO()`);
 *   - **empty**: no statement (comments are none), or Python's `pass`, `...` or a docstring alone;
 *   - **implements**: anything else.
 *   A body that names `super` (C#'s `base`) calls super.
 * - **Findings.** A class that isn't a test double (`Fake`, `Mock`, `Stub`, `Spy` or `Dummy` before a
 *   capital or at the end of its name, or `Double` at its end) with a member whose body refuses or is empty, without calling
 *   super, where the nearest base declaring that member (bases in order, breadth first, at most 32 classes and 64 bases
 *   up) implements it. A base resolves to a class of that name in the same file first, then in the earliest
 *   file; an unresolved base counts only as a concrete standard collection that implements every member
 *   (JavaScript's `Array`, `Map` and `Set`, Python's `dict`, `list` and `set`, Java's and Kotlin's
 *   `ArrayList`, `LinkedList`, `HashMap`, `LinkedHashMap`, `TreeMap` and `HashSet`, C#'s `Collection`,
 *   `List`, `Dictionary` and `HashSet`). Each key once, the first declaration's line.
 * - **Linear work**: the tokens are walked once to find types, once more at each class body's top level
 *   and each method body's top level (nested blocks are jumped by the matched-bracket table), a header or
 *   signature is read at most 256 tokens, a refusal's message at most 200 characters, and a member's base
 *   at most 32 classes up.
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { isTestPath, pathWords } from "../code/path-words.ts";
import { brackets } from "../code/scan.ts";
import { ID, lex, type Work } from "../code/tokenize.ts";
import { BRACES, readBraces } from "./solid-l-braces.ts";
import { readPython } from "./solid-l-python.ts";
import { type LType, type Reader, set } from "./solid-l-read.ts";

export type { Body, LMember, LType } from "./solid-l-read.ts";
export type SourceFile = { path: string; text: string };
export type LFinding = {
  subtype: string;
  member: string;
  base: string;
  body: "refuses" | "empty";
  path: string;
  line: number;
  confidence: "likely";
  key: string;
};

const UP_MAX = 32;
const DOUBLE = /^(?:Fake|Mock|Stub|Spy|Dummy)(?=\p{Lu})|(?:Fake|Mock|Stub|Spy|Dummy|Double)$/u;

/** A language the detector reads: its reader, the word that calls super, and its concrete standard collections that implement their members. */
type Language = { read: (r: Reader) => LType[]; superWord: string; standard: Set<string> };
const braces = (language: keyof typeof BRACES) => (r: Reader) => readBraces(r, BRACES[language]);
const LANGUAGES = new Map<string, Language>([
  ["javascript", { read: braces("javascript"), superWord: "super", standard: set("Array Map Set") }],
  ["typescript", { read: braces("typescript"), superWord: "super", standard: set("Array Map Set") }],
  ["python", { read: readPython, superWord: "super", standard: set("dict list set") }],
  ["java", { read: braces("java"), superWord: "super", standard: set("ArrayList LinkedList HashMap LinkedHashMap TreeMap HashSet") }],
  ["kotlin", { read: braces("kotlin"), superWord: "super", standard: set("ArrayList LinkedList HashMap LinkedHashMap TreeMap HashSet") }],
  ["csharp", { read: braces("csharp"), superWord: "base", standard: set("Collection List Dictionary HashSet") }],
]);

/** A file's language, or none when the detector doesn't read it or the file is test code. */
function languageIn(path: unknown, work: Work): Language | null {
  if (typeof path !== "string") return null;
  const language = LANGUAGES.get(languageOf(path.replaceAll("\\", "/")) ?? "");
  return language && !isTestPath(pathWords(path, work)) ? language : null;
}

/** The classes and interfaces a file declares, with their bases and members. `work` counts steps for the linear-work tests. */
export function readTypes(path: string, text: string, work: Work = { n: 0 }): LType[] {
  const language = languageIn(path, work);
  if (!language || typeof text !== "string") return [];
  const name = languageOf(path.replaceAll("\\", "/"))!;
  const toks = lex(text, SPECS[name]!.lex, work).toks;
  const m = brackets(toks, work);
  const supers = new Int32Array(toks.length + 1);
  for (let i = 0; i < toks.length; i++) {
    work.n++;
    supers[i + 1] = supers[i]! + (toks[i]!.k === ID && toks[i]!.t === language.superWord ? 1 : 0);
  }
  return language.read({ toks, m, supers, src: text, work });
}

// ---- the join ---------------------------------------------------------------------------------------

/** One file read: its language's standard collections, and the classes and interfaces it declares. */
type Read = { standard: Set<string>; types: LType[] };

/** A member as a class declares it, for its subtypes to find by name: whether any of its declarations implements it. */
type Declared = { implements: boolean };

/** The L proxy over a project's files: each file read on its own (`readTypes`), then joined (`joinL`). `work` counts steps for the linear-work tests. */
export function solidL(files: SourceFile[], work: Work = { n: 0 }): LFinding[] {
  const reads = (Array.isArray(files) ? files : []).map((f) => (f && typeof f === "object" ? { path: f.path, types: readTypes(f.path, f.text, work) } : null));
  return joinL(reads as FileTypes[], work);
}

/** One file's read, as the scan pass stores it (read at a fixed path) or Now's: its path and its types. */
export type FileTypes = { path: string; types: LType[] };

/**
 * The join over a project's reads: each class's member that refuses or is empty where the nearest base declaring it
 * implements it. Each read is taken at its real path, so the path's test rule and its language's standard collections
 * apply here, whatever path it was read at. `work` counts steps for the linear-work tests.
 */
export function joinL(files: FileTypes[], work: Work = { n: 0 }): LFinding[] {
  const reads: { path: string; read: Read }[] = [];
  for (const f of Array.isArray(files) ? files : []) {
    const language = f && typeof f === "object" && Array.isArray(f.types) ? languageIn(f.path, work) : null;
    if (language) reads.push({ path: f.path, read: { standard: language.standard, types: f.types } });
  }
  /** The first class of each name, project-wide and in each file. */
  const firstByName = new Map<string, LType>();
  const firstInFile = new Map<string, Map<string, LType>>();
  const declared = new Map<LType, Map<string, Declared>>();
  for (const { path, read } of reads)
    for (const type of read.types) {
      if (type.kind !== "class") continue;
      if (!firstByName.has(type.name)) firstByName.set(type.name, type);
      const inFile = firstInFile.get(path) ?? firstInFile.set(path, new Map()).get(path)!;
      if (!inFile.has(type.name)) inFile.set(type.name, type);
      const mine = new Map<string, Declared>();
      for (const mem of type.members) {
        work.n++;
        const d = mine.get(mem.name) ?? mine.set(mem.name, { implements: false }).get(mem.name)!;
        if (mem.body === "implements") d.implements = true;
      }
      declared.set(type, mine);
    }
  const resolve = (name: string, path: string): LType | undefined => firstInFile.get(path)!.get(name) ?? firstByName.get(name);
  /** The nearest base of `type` declaring `member`: its name, and whether it implements it; null when none does. */
  const nearest = (type: LType, member: string, path: string, standard: Set<string>): { base: string; implements: boolean } | null => {
    const seen = new Set<LType>([type]);
    const todo: LType[] = [type];
    let checks = 0;
    for (let up = 0; up < todo.length && up < UP_MAX; up++) {
      for (const b of todo[up]!.bases) {
        work.n++;
        if (++checks > 2 * UP_MAX) return null;
        const base = resolve(b, path);
        if (!base) {
          if (standard.has(b)) return { base: b, implements: true };
          continue;
        }
        if (seen.has(base)) continue;
        seen.add(base);
        const d = declared.get(base)!.get(member);
        if (d) return { base: base.name, implements: d.implements };
        todo.push(base);
      }
    }
    return null;
  };
  const out: LFinding[] = [];
  const keys = new Set<string>();
  for (const { path, read } of reads)
    for (const type of read.types) {
      if (type.kind !== "class" || DOUBLE.test(type.name)) continue;
      for (const mem of type.members) {
        work.n++;
        if ((mem.body !== "refuses" && mem.body !== "empty") || mem.callsSuper) continue;
        const key = `${type.name}.${mem.name}`;
        if (keys.has(key)) continue;
        const hit = nearest(type, mem.name, path, read.standard);
        if (!hit?.implements) continue;
        keys.add(key);
        out.push({ subtype: type.name, member: mem.name, base: hit.base, body: mem.body, path, line: mem.line, confidence: "likely", key });
      }
    }
  return out;
}
