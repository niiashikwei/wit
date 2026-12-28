/**
 * JPA models (CODE-23), one file's read: its package, imports and classes, each with its JPA role
 * (entity, mapped superclass, embeddable or plain), names, supertypes and attributes, for the resolver in
 * `models-jvm.ts` to join across a project's files. Pure, linear and never throwing; it reads the code
 * scanner's tokens (so comments, strings and text blocks are never code) and keeps only names.
 *
 * - **JPA's annotations**: qualified `javax.persistence.X` or `jakarta.persistence.X`, or a name imported
 *   from there (by name, Kotlin alias or star) and not by name from anywhere else. Kotlin's use-site
 *   targets (`@field:`) are read through, and in Kotlin any `@Transient` is transient.
 * - **Classes**: Java and Kotlin `class`es (a Kotlin `data`, `open`, `abstract` or `value` class too),
 *   nested ones included; interface, enum, record, annotation and object bodies, and method bodies with
 *   any class in them, are skipped whole.
 * - **Attributes**: Java fields (not `static`; `transient` ones are dropped), each declarator of
 *   `int a, b;`; Java getters (`getX()`, `isX()` returning a boolean, no parameters, not static); Kotlin
 *   `val`/`var` primary-constructor parameters and body properties with a backing field (not `const`,
 *   `abstract`, delegated, extension or getter-only). Each keeps its type, its last type argument and
 *   what its annotations say. Names are string literals or same-file constants (`code/jvm-constants.ts`).
 * - **Linear work**: every token is visited a bounded number of times, constant chains resolve at most 32
 *   deep and once each, and the text constants build is capped at a multiple of the input.
 */
import { languageOf, SPECS } from "../code/languages.ts";
import { ID, lex, OP, type Tok, type Work } from "../code/tokenize.ts";
import { type Constants, concat, readConstants } from "../code/jvm-constants.ts";

/** How an attribute maps: a column, a join column, a join column on its element type's table, or nothing. */
export type AttrMap = "basic" | "one" | "many";
/** A persistent attribute. `column` is its `@Column` or `@JoinColumn` name: undefined for the default, null when it doesn't resolve. */
export type Attr = {
  name: string;
  type: string | null;
  elem: string | null;
  map: AttrMap;
  column: string | null | undefined;
  target: string | null;
  id: boolean;
  embedded: boolean;
  composite: boolean;
  /** `@AttributeOverride`s, by attribute path: the column name, or null when it doesn't resolve. */
  overrides: Map<string, string | null>;
};
export type ClassKind = "entity" | "mapped" | "embeddable" | "plain";
/** A class of the file. Names are undefined for the default and null when they don't resolve to an identifier. */
export type JvmClass = {
  name: string;
  /** The enclosing class's index in the file's classes, or -1 at the top level. */
  outer: number;
  kind: ClassKind;
  entityName: string | null | undefined;
  table: string | null | undefined;
  supers: string[];
  inheritance: string | null;
  /** `@DiscriminatorColumn`: undefined when not declared, else its name ("DTYPE" when it names none) or null. */
  discriminator: string | null | undefined;
  pkJoin: string | null | undefined;
  fields: Attr[];
  getters: Attr[];
  /** Where its own `@Id` or `@EmbeddedId` is, if anywhere. */
  idOn: "field" | "property" | null;
};
export type JvmModelsRead = { path: string; pkg: string; imports: Map<string, string>; stars: Set<string>; classes: JvmClass[]; size: number };

/** One annotation: its simple name, its qualified name as written and its arguments, split at top-level commas. */
type Ann = { name: string; qual: string; args: Tok[][] };
/** What the main walk is in: a class body (its index) or anything else at the top (-1). */
type Frame = { klass: number };
/** A type as written: its dotted base name, its last top-level type argument's, and the index after it. */
type TypeRef = { base: string | null; elem: string | null; next: number };

type Ctx = Constants & {
  read: JvmModelsRead;
  /** Whether the file star-imports `javax.persistence` or `jakarta.persistence`. */
  jpaStar: boolean;
};

const MODIFIERS = new Set(
  "public private protected internal static final abstract open sealed data inner enum annotation companion value inline suspend override lateinit const synchronized default strictfp native transient volatile operator infix tailrec external actual expect vararg noinline crossinline non-sealed"
    .split(" "),
);
const JPA = /^(?:javax|jakarta)\.persistence\.([^.]+)$/;
const NAME = /^[\p{L}_][\p{L}\p{N}_$]{0,127}$/u;
const OPENS = new Set(["(", "[", "{"]);
const CLOSES = new Set([")", "]", "}"]);
/** Kotlin words that continue the expression on the line before. */
const CONTINUES = new Set(["else", "catch", "finally", "as", "is", "in"]);
/** The longest package or import name kept: a longer one names nothing. */
const MAX_DOTTED = 512;
/** Where a Kotlin header's delegation (`I by d`) and `where` clause end, besides a new statement. */
const BY_STOPS = new Set(["{", ",", "where"]);
const WHERE_STOPS = new Set(["{"]);
const NO_STOPS = new Set<string>();

/** The JPA classes, attributes and names one Java or Kotlin file declares; an empty read for any other file. */
export function readJvmModels(path: string, text: string, work: Work = { n: 0 }): JvmModelsRead {
  const src = typeof text === "string" ? text : "";
  const read: JvmModelsRead = { path, pkg: "", imports: new Map(), stars: new Set(), classes: [], size: path.length + src.length };
  const language = languageOf(path);
  if (language !== "java" && language !== "kotlin") return read;
  const toks = lex(src, SPECS[language]!.lex, work).toks;
  const C: Ctx = { ...readConstants(toks, src, language === "kotlin", work), read, jpaStar: false };
  walk(C);
  return read;
}

// ---- the structure pass ---------------------------------------------------------------------------

/** Walks the file once: package and imports, class headers and bodies, and the members in class bodies. */
function walk(C: Ctx) {
  const { toks } = C;
  const stack: Frame[] = [{ klass: -1 }];
  let i = 0;
  while (i < toks.length) {
    C.work.n++;
    const t = toks[i]!;
    if (t.k === OP && t.t === "}") {
      if (stack.length > 1) stack.pop();
      i++;
    } else if (t.k === OP && t.t === ";") i++;
    else if (stack.length === 1 && t.k === ID && (t.t === "package" || t.t === "import")) i = readImport(C, i);
    else {
      const m = member(C, i, stack[stack.length - 1]!);
      if (m.open) stack.push(m.open);
      i = Math.max(m.next, i + 1);
    }
  }
}

/** A `package` or `import` line at `i`, and the index after it. */
function readImport(C: Ctx, i: number): number {
  const { toks, read } = C;
  const kw = toks[i]!.t;
  let j = i + 1;
  if (toks[j]?.t === "static") {
    for (j++; toks[j] && toks[j]!.t !== ";" && !toks[j]!.bol; j++) C.work.n++;
    return j;
  }
  const parts: string[] = [];
  let star = false;
  for (; toks[j]?.k === ID; j += 2) {
    C.work.n++;
    parts.push(nameOf(toks[j]!));
    if (toks[j + 1]?.t !== ".") {
      j++;
      break;
    }
    if (toks[j + 2]?.t === "*") {
      star = true;
      j += 3;
      break;
    }
  }
  // A name too long to be real names nothing, so no later lookup pays for its length.
  const dotted = parts.join(".");
  const kept = dotted.length > MAX_DOTTED ? "" : dotted;
  if (kw === "package") read.pkg = kept;
  else if (star) {
    if (kept) read.stars.add(kept);
    if (kept === "javax.persistence" || kept === "jakarta.persistence") C.jpaStar = true;
  } else if (parts.length) {
    const alias = toks[j]?.t === "as" && toks[j + 1]?.k === ID ? nameOf(toks[j + 1]!) : parts[parts.length - 1]!;
    if (toks[j]?.t === "as") j += 2;
    read.imports.set(alias, kept);
  }
  return j;
}

/** One member of a class body (or one declaration at the top level) at `i`: the index after it, and the body it opens. */
function member(C: Ctx, i: number, frame: Frame): { next: number; open?: Frame } {
  const { toks } = C;
  const anns: Ann[] = [];
  const mods = new Set<string>();
  let j = i;
  for (;;) {
    C.work.n++;
    const t = toks[j];
    if (!t) return { next: j };
    if (t.k === OP && t.t === "@") {
      const r = readAnnotation(C, j);
      if (r.ann) anns.push(r.ann);
      j = r.next;
    } else if (t.k === ID && MODIFIERS.has(t.t) && !(t.t === "enum" && !C.kotlin)) {
      mods.add(t.t);
      j++;
    } else break;
  }
  const kw = classKeyword(C, j);
  if (kw) return classDecl(C, j, kw, anns, mods, frame);
  const t = toks[j]!;
  if (t.k === OP && (t.t === "}" || t.t === ";")) return { next: j };
  return C.kotlin ? kotlinMember(C, j, anns, mods, frame) : javaMember(C, j, anns, mods, frame);
}

/** The declaration keyword at `j` (`class`, `interface`, `enum`, `record` or `object`), or null. */
function classKeyword(C: Ctx, j: number): string | null {
  const { toks } = C;
  const t = toks[j];
  if (t?.k !== ID || toks[j - 1]?.t === "." || toks[j - 1]?.t === "::") return null;
  const next = toks[j + 1];
  switch (t.t) {
    case "class":
    case "interface":
      return t.t;
    case "object":
      return C.kotlin ? t.t : null;
    case "enum": // Kotlin's is a modifier, read before this
      return t.t;
    case "record":
      return next?.k === ID && (toks[j + 2]?.t === "(" || toks[j + 2]?.t === "<") ? t.t : null;
    default:
      return null;
  }
}

/** A class, interface, enum, record or object declaration at its keyword `j`. Only a class is kept and has its body read. */
function classDecl(C: Ctx, j: number, kw: string, anns: Ann[], mods: Set<string>, frame: Frame): { next: number; open?: Frame } {
  const { toks, read } = C;
  const named = toks[j + 1]?.k === ID;
  const isClass = kw === "class" && named && !mods.has("enum") && !mods.has("annotation");
  let klass: JvmClass | null = null;
  let k = named ? j + 2 : j + 1;
  if (isClass) {
    klass = classOf(C, nameOf(toks[j + 1]!), frame.klass, anns);
    read.classes.push(klass);
  }
  k = C.kotlin ? kotlinHeader(C, k, klass) : javaHeader(C, k, klass);
  if (toks[k]?.t !== "{") return { next: k };
  if (klass) return { next: k + 1, open: { klass: read.classes.length - 1 } };
  return { next: skipBalanced(C, k) };
}

/** A class from its annotations: its JPA role and the names and strategy they give. */
function classOf(C: Ctx, name: string, outer: number, anns: Ann[]): JvmClass {
  const klass: JvmClass = { name, outer, kind: "plain", entityName: undefined, table: undefined, supers: [], inheritance: null, discriminator: undefined, pkJoin: undefined, fields: [], getters: [], idOn: null };
  for (const a of anns) {
    switch (jpaName(C, a)) {
      case "Entity":
        klass.kind = "entity";
        klass.entityName = nameArg(C, a, "name");
        break;
      case "MappedSuperclass":
        if (klass.kind === "plain") klass.kind = "mapped";
        break;
      case "Embeddable":
        if (klass.kind === "plain") klass.kind = "embeddable";
        break;
      case "Table":
        klass.table = nameArg(C, a, "name");
        break;
      case "Inheritance": {
        const value = valueOf(a, "strategy");
        klass.inheritance = value ? lastName(value) : "SINGLE_TABLE";
        break;
      }
      case "DiscriminatorColumn": {
        const n = nameArg(C, a, "name");
        klass.discriminator = n === undefined ? "DTYPE" : n;
        break;
      }
      case "PrimaryKeyJoinColumn":
        klass.pkJoin = nameArg(C, a, "name");
        break;
    }
  }
  return klass;
}

/** A Java class header from after its name: its `extends` type, and the index of its body's `{` (or where it stops). */
function javaHeader(C: Ctx, k: number, klass: JvmClass | null): number {
  const { toks } = C;
  if (toks[k]?.t === "<") k = skipAngles(C, k);
  while (k < toks.length) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && (t.t === "{" || t.t === ";" || t.t === "}")) return k;
    if (t.k === OP && t.t === "(") k = skipBalanced(C, k);
    else if (t.k === ID && t.t === "extends" && klass) {
      const ref = readType(C, k + 1);
      if (ref.base) klass.supers.push(ref.base);
      k = Math.max(ref.next, k + 1);
    } else if (t.k === OP && t.t === "<") k = skipAngles(C, k);
    else k++;
  }
  return k;
}

/** A Kotlin class header from after its name: its primary constructor's properties, its supertypes, and where it stops. */
function kotlinHeader(C: Ctx, k: number, klass: JvmClass | null): number {
  const { toks } = C;
  if (toks[k]?.t === "<") k = skipAngles(C, k);
  for (;;) {
    C.work.n++;
    const t = toks[k];
    if (t?.k === OP && t.t === "@" && !t.bol) k = readAnnotation(C, k).next;
    else if (t?.k === ID && (MODIFIERS.has(t.t) || t.t === "constructor") && !t.bol) k++;
    else break;
  }
  if (toks[k]?.t === "(") k = klass ? constructorParams(C, k, klass) : skipBalanced(C, k);
  if (toks[k]?.t === ":") {
    k++;
    for (;;) {
      C.work.n++;
      const ref = readType(C, k);
      if (!ref.base) break;
      klass?.supers.push(ref.base);
      k = ref.next;
      if (toks[k]?.t === "(") k = skipBalanced(C, k);
      if (toks[k]?.t === "by") k = kotlinEnd(C, k + 1, BY_STOPS);
      if (toks[k]?.t !== ",") break;
      k++;
    }
  }
  if (toks[k]?.t === "where") k = kotlinEnd(C, k + 1, WHERE_STOPS);
  return k;
}

/** A Kotlin primary constructor's parameters from its `(` at `k`: the `val` and `var` ones are attributes. Returns the index after `)`. */
function constructorParams(C: Ctx, k: number, klass: JvmClass): number {
  const { toks } = C;
  let j = k + 1;
  while (j < toks.length) {
    C.work.n++;
    const anns: Ann[] = [];
    const mods = new Set<string>();
    for (;;) {
      C.work.n++;
      const t = toks[j];
      if (t?.k === OP && t.t === "@") {
        const r = readAnnotation(C, j);
        if (r.ann) anns.push(r.ann);
        j = r.next;
      } else if (t?.k === ID && MODIFIERS.has(t.t)) {
        mods.add(t.t);
        j++;
      } else break;
    }
    const property = toks[j]?.t === "val" || toks[j]?.t === "var";
    if (property) j++;
    const nameTok = toks[j];
    if (nameTok?.k === ID && toks[j + 1]?.t === ":") {
      const ref = readType(C, j + 2);
      if (property) addAttr(klass, "field", nameOf(nameTok), ref, attrSays(C, anns, false));
      j = ref.next;
    }
    // On to the next top-level comma or the closing parenthesis.
    let depth = 0;
    for (; j < toks.length; j++) {
      C.work.n++;
      const t = toks[j]!;
      if (t.k !== OP) continue;
      if (OPENS.has(t.t)) depth++;
      else if (CLOSES.has(t.t)) {
        if (depth === 0) return t.t === ")" ? j + 1 : j;
        depth--;
      } else if (t.t === "," && depth === 0) break;
    }
    j++;
  }
  return j;
}

// ---- members --------------------------------------------------------------------------------------

/** A Java member at `j` (after its annotations and modifiers): a field's declarators, a method (a getter is kept), or a block. */
function javaMember(C: Ctx, j: number, anns: Ann[], mods: Set<string>, frame: Frame): { next: number } {
  const { toks } = C;
  const klass = frame.klass >= 0 ? C.read.classes[frame.klass]! : null;
  if (toks[j]!.t === "{") return { next: skipBalanced(C, j) };
  if (toks[j]!.t === "<") j = skipAngles(C, j);
  const type = readType(C, j);
  let k = type.next;
  if (!type.base) return { next: javaEnd(C, j) };
  if (toks[k]?.t === "(") return { next: javaEnd(C, k) }; // a constructor
  if (toks[k]?.k !== ID) return { next: javaEnd(C, k) };
  if (toks[k + 1]?.t === "(") {
    const close = skipBalanced(C, k + 1);
    if (klass && isId(C, anns)) klass.idOn ??= "property";
    if (klass && !mods.has("static") && close === k + 3 && type.base !== "void") {
      const prop = beanName(toks[k]!.t, type.base);
      if (prop) addAttr(klass, "property", prop, type, attrSays(C, anns, false));
    }
    return { next: javaEnd(C, close) };
  }
  // Field declarators: name ([])* (= expression)? (, …)* ; what the annotations say is read once for them all.
  const owner = mods.has("static") ? null : klass;
  const says = owner && attrSays(C, anns, mods.has("transient"));
  const id = owner !== null && isId(C, anns);
  for (;;) {
    C.work.n++;
    const name = toks[k]!; // a name: the first was checked above, and each next one below
    k++;
    while (toks[k]?.t === "[" && toks[k + 1]?.t === "]") k += 2;
    if (owner) {
      if (id) owner.idOn ??= "field";
      addAttr(owner, "field", nameOf(name), type, says);
    }
    // To the declarator's end: a top-level comma that starts another declarator, or the `;`.
    for (;;) {
      if (toks[k]?.t === "=" || toks[k]?.t === "[") k = javaExpressionEnd(C, k + 1);
      const t = toks[k];
      if (t?.t !== ",") return { next: t?.t === ";" ? k + 1 : k };
      const n = toks[k + 1];
      const after = toks[k + 2]?.t;
      k++;
      if (n?.k === ID && (after === "=" || after === "," || after === ";" || after === "[")) break;
      k = javaExpressionEnd(C, k);
    }
  }
}

/** A Kotlin member at `j` (after its annotations and modifiers): a property is kept when it has a backing field; anything else is skipped. */
function kotlinMember(C: Ctx, j: number, anns: Ann[], mods: Set<string>, frame: Frame): { next: number } {
  const { toks } = C;
  const t = toks[j]!;
  if (t.t !== "val" && t.t !== "var") return { next: kotlinEnd(C, j) };
  let k = j + 1;
  if (toks[k]?.t === "<") k = skipAngles(C, k);
  const name = toks[k];
  if (name?.k !== ID) return { next: kotlinEnd(C, k) };
  let extension = false;
  let ref: TypeRef = { base: null, elem: null, next: k + 1 };
  if (toks[k + 1]?.t === "." || toks[k + 1]?.t === "<") {
    // A receiver type (read with the name when it has no type arguments): an extension property, which has no field.
    extension = true;
    k = readType(C, k).next;
    if (toks[k]?.t === "." && toks[k + 1]?.k === ID) k += 2;
  } else k++;
  if (toks[k]?.t === ":") {
    ref = readType(C, k + 1);
    k = ref.next;
  }
  let init = false;
  let delegated = false;
  if (toks[k]?.t === "=") {
    init = true;
    k = kotlinEnd(C, k + 1);
  } else if (toks[k]?.t === "by") {
    delegated = true;
    k = kotlinEnd(C, k + 1);
  }
  // Accessors: get() and set(…), each perhaps after modifiers.
  let getter = false;
  for (;;) {
    C.work.n++;
    let a = k;
    while (toks[a]?.k === ID && MODIFIERS.has(toks[a]!.t)) a++;
    const w = toks[a]?.t;
    if ((w !== "get" && w !== "set") || toks[a]!.k !== ID) break;
    if (toks[a + 1]?.t === "(") {
      if (w === "get") getter = true;
      k = kotlinEnd(C, a + 1);
    } else if (w === "set") k = a + 1;
    else break;
  }
  const klass = frame.klass >= 0 ? C.read.classes[frame.klass]! : null;
  if (klass && !extension && !delegated && !mods.has("const") && !mods.has("abstract") && !(getter && !init)) {
    if (isId(C, anns)) klass.idOn ??= "field";
    addAttr(klass, "field", nameOf(name), ref, attrSays(C, anns, false));
  }
  return { next: k };
}

/** What an attribute's annotations say about it, read once for all of a field's declarators. */
type AttrSays = Omit<Attr, "name" | "type" | "elem">;

/** Adds an attribute, unless what its annotations say is nothing. */
function addAttr(klass: JvmClass, where: "field" | "property", name: string, type: TypeRef, says: AttrSays | null) {
  if (says) (where === "field" ? klass.fields : klass.getters).push({ name, type: type.base, elem: type.elem, ...says });
}

/** What an attribute's annotations say, or null when they (or `transient`) say it maps no column of its own. */
function attrSays(C: Ctx, anns: Ann[], transient: boolean): AttrSays | null {
  if (transient) return null;
  let map: AttrMap = "basic";
  let column: string | null | undefined;
  let join: string | null | undefined;
  let joined = false;
  let target: string | null = null;
  let id = false;
  let embedded = false;
  let composite = false;
  const overrides = new Map<string, string | null>();
  for (const a of anns) {
    C.work.n++;
    if (a.name === "Formula" || (C.kotlin && a.name === "Transient")) return null;
    switch (jpaName(C, a)) {
      case "Transient":
      case "ManyToMany":
      case "ElementCollection":
        return null;
      case "OneToMany":
        if (valueOf(a, "mappedBy")) return null;
        map = "many";
        target = classRef(valueOf(a, "targetEntity"));
        break;
      case "ManyToOne":
      case "OneToOne":
        if (valueOf(a, "mappedBy")) return null;
        map = "one";
        target = classRef(valueOf(a, "targetEntity"));
        break;
      case "Column":
        column = nameArg(C, a, "name");
        break;
      case "JoinColumn":
        joined = true;
        join = nameArg(C, a, "name");
        break;
      case "Id":
        id = true;
        break;
      case "EmbeddedId":
        id = embedded = composite = true;
        break;
      case "Embedded":
        embedded = true;
        break;
      case "AttributeOverride":
        override(C, a, overrides);
        break;
      case "AttributeOverrides":
        for (const arg of a.args) {
          const [key, value] = argument(arg);
          if (key !== null && key !== "value") continue;
          for (const item of itemsOf(value)) {
            const inner = annotationIn(item);
            if (inner?.name === "AttributeOverride") override(C, inner, overrides);
          }
        }
        break;
    }
  }
  if (map === "many" && (!joined || !join)) return null;
  return { map, column: map === "basic" ? column : join, target, id, embedded, composite, overrides };
}

/** Adds one `@AttributeOverride(name = "a.b", column = @Column(name = "c"))`. */
function override(C: Ctx, a: Ann, overrides: Map<string, string | null>) {
  const path = nameArg(C, a, "name", true);
  const column = annotationIn(valueOf(a, "column") ?? []);
  if (!path || column?.name !== "Column") return;
  const name = nameArg(C, column, "name");
  if (name !== undefined) overrides.set(path, name);
}

/** Whether an annotation list holds JPA's `@Id` or `@EmbeddedId`. */
function isId(C: Ctx, anns: Ann[]): boolean {
  return anns.some((a) => {
    const n = jpaName(C, a);
    return n === "Id" || n === "EmbeddedId";
  });
}

/** The property a getter's name gives, as `java.beans.Introspector` decapitalizes it; null for no getter. */
function beanName(method: string, type: string): string | null {
  let rest: string;
  if (method.startsWith("get")) rest = method.slice(3);
  else if (method.startsWith("is") && (type === "boolean" || type === "Boolean")) rest = method.slice(2);
  else return null;
  const c = rest[0];
  if (!c || c.toLowerCase() === c) return null;
  if (rest.length > 1 && rest[1]!.toUpperCase() === rest[1] && rest[1]!.toLowerCase() !== rest[1]) return rest;
  return c.toLowerCase() + rest.slice(1);
}

// ---- annotations ----------------------------------------------------------------------------------

/** The JPA annotation an annotation is, by its simple name, or null when it is another package's. */
function jpaName(C: Ctx, a: Ann): string | null {
  if (a.qual !== a.name) return JPA.exec(a.qual)?.[1] ?? null;
  const imported = C.read.imports.get(a.name);
  if (imported !== undefined) return JPA.exec(imported)?.[1] ?? null;
  return C.jpaStar ? a.name : null;
}

/**
 * The annotation at `i` (an `@`) and the index after it: its name (after a Kotlin use-site target such
 * as `field:`) and its arguments. No annotation for `@interface`, Kotlin's `@[…]`, or arguments that never close.
 */
function readAnnotation(C: Ctx, i: number): { ann: Ann | null; next: number } {
  const { toks } = C;
  let j = i + 1;
  if (toks[j]?.k === ID && toks[j + 1]?.t === ":" && toks[j + 2]?.k === ID) j += 2;
  if (toks[j]?.k !== ID || toks[j]!.t === "interface") return { ann: null, next: i + 1 };
  let name = toks[j]!.t;
  let qual = name;
  for (j++; toks[j]?.t === "." && toks[j + 1]?.k === ID; j += 2) {
    C.work.n++;
    name = toks[j + 1]!.t;
    qual += `.${name}`;
  }
  if (toks[j]?.t !== "(") return { ann: { name, qual, args: [] }, next: j };
  const close = closeOf(C, j);
  if (close < 0) return { ann: null, next: toks.length };
  return { ann: { name, qual, args: splitArgs(C, toks, j + 1, close) }, next: close + 1 };
}

/** The tokens from `from` to `to` (exclusive) split at top-level commas, empty pieces dropped. */
function splitArgs(C: Ctx, toks: Tok[], from: number, to: number): Tok[][] {
  const args: Tok[][] = [];
  let arg: Tok[] = [];
  let depth = 0;
  for (let k = from; k < to; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && OPENS.has(t.t)) depth++;
    else if (t.k === OP && CLOSES.has(t.t)) depth--;
    if (depth === 0 && t.t === ",") {
      if (arg.length) args.push(arg);
      arg = [];
    } else arg.push(t);
  }
  if (arg.length) args.push(arg);
  return args;
}

/** A nested annotation written as a value (`@Column(…)`, or Kotlin's `Column(…)`), or null. */
function annotationIn(item: Tok[]): Ann | null {
  let k = item[0]?.t === "@" ? 1 : 0;
  if (item[k]?.k !== ID) return null;
  let name = item[k]!.t;
  let qual = name;
  for (k++; item[k]?.t === "." && item[k + 1]?.k === ID; k += 2) {
    name = item[k + 1]!.t;
    qual += `.${name}`;
  }
  if (item[k]?.t !== "(" || item[item.length - 1]?.t !== ")") return item.length === k ? { name, qual, args: [] } : null;
  const args: Tok[][] = [];
  let arg: Tok[] = [];
  let depth = 0;
  for (let j = k + 1; j < item.length - 1; j++) {
    const t = item[j]!;
    if (t.k === OP && OPENS.has(t.t)) depth++;
    else if (t.k === OP && CLOSES.has(t.t)) depth--;
    if (depth === 0 && t.t === ",") {
      if (arg.length) args.push(arg);
      arg = [];
    } else arg.push(t);
  }
  if (arg.length) args.push(arg);
  return { name, qual, args };
}

/** The value of an annotation's named argument, or null when it has none. */
function valueOf(a: Ann, name: string): Tok[] | null {
  for (const arg of a.args) {
    const [key, value] = argument(arg);
    if (key === name) return value;
  }
  return null;
}

/** An argument's name and value: `name = value`, or a positional value (null name). */
function argument(arg: Tok[]): [string | null, Tok[]] {
  if (arg.length >= 2 && arg[0]!.k === ID && arg[1]!.t === "=") return [arg[0]!.t, arg.slice(2)];
  return [null, arg];
}

/** The items of an array value (`{…}`, `[…]` or `arrayOf(…)`), or the value as its only item; empty items are dropped. */
function itemsOf(value: Tok[]): Tok[][] {
  const first = value[0]?.t;
  const last = value[value.length - 1]?.t;
  let inner: Tok[];
  if ((first === "{" && last === "}") || (first === "[" && last === "]")) inner = value.slice(1, -1);
  else if (first === "arrayOf" && value[1]?.t === "(" && last === ")") inner = value.slice(2, -1);
  else return [value];
  const items: Tok[][] = [];
  let item: Tok[] = [];
  let depth = 0;
  for (const t of inner) {
    if (t.k === OP && OPENS.has(t.t)) depth++;
    else if (t.k === OP && CLOSES.has(t.t)) depth--;
    if (depth === 0 && t.t === ",") {
      if (item.length) items.push(item);
      item = [];
    } else item.push(t);
  }
  if (item.length) items.push(item);
  return items;
}

/** A dotted name's parts (`InheritanceType.JOINED`), or null when the tokens are anything else. */
function dottedName(item: Tok[]): string[] | null {
  if (item.length % 2 === 0) return null;
  const parts: string[] = [];
  for (let k = 0; k < item.length; k++) {
    if (k % 2 ? item[k]!.t !== "." : item[k]!.k !== ID) return null;
    if (k % 2 === 0) parts.push(nameOf(item[k]!));
  }
  return parts;
}

/** The last name of a dotted name (`InheritanceType.JOINED` is `JOINED`), or null. */
function lastName(item: Tok[]): string | null {
  return dottedName(item)?.pop() ?? null;
}

/** A class literal's dotted name (`Customer.class`, `Customer::class`), or null. */
function classRef(value: Tok[] | null): string | null {
  if (!value || value[value.length - 1]?.t !== "class") return null;
  const sep = value[value.length - 2]?.t;
  return sep === "." || sep === "::" ? (dottedName(value.slice(0, -2))?.join(".") ?? null) : null;
}

/**
 * A name argument: undefined when absent or empty (the default), else the resolved string, read inside
 * backticks or quotes, when it is an identifier, and null otherwise. `raw` keeps a dotted path as it is.
 */
function nameArg(C: Ctx, a: Ann, name: string, raw = false): string | null | undefined {
  const value = valueOf(a, name);
  if (!value) return undefined;
  const s = concat(C, value);
  if (s === null) return null;
  if (s === "") return undefined;
  if (raw) return s.split(".").every((p) => NAME.test(p)) ? s : null;
  const inner = s.length > 2 && ((s[0] === "`" && s[s.length - 1] === "`") || (s[0] === '"' && s[s.length - 1] === '"')) ? s.slice(1, -1) : s;
  return NAME.test(inner) ? inner : null;
}

// ---- types and skipping ---------------------------------------------------------------------------

/** A type at `k`: a dotted name, its type arguments (the last top-level one's name kept), Java array brackets and Kotlin's `?`. */
function readType(C: Ctx, k: number): TypeRef {
  const { toks } = C;
  const dotted = (j: number): [string | null, number] => {
    if (toks[j]?.k !== ID) return [null, j];
    let s = nameOf(toks[j]!);
    for (j++; toks[j]?.t === "." && toks[j + 1]?.k === ID; j += 2) {
      C.work.n++;
      s += `.${nameOf(toks[j + 1]!)}`;
    }
    return [s, j];
  };
  const [base, after] = dotted(k);
  if (!base) return { base: null, elem: null, next: k };
  let j = after;
  let elem: string | null = null;
  if (toks[j]?.t === "<") {
    let depth = 0;
    let expect = false;
    for (; j < toks.length; j++) {
      C.work.n++;
      const t = toks[j]!;
      if (t.k === OP && /^[<>]+$/.test(t.t)) {
        for (const c of t.t) depth += c === "<" ? 1 : -1;
        expect = depth === 1 && t.t === "<";
        if (depth <= 0) {
          j++;
          break;
        }
      } else if (t.k === OP && (t.t === ";" || t.t === "{" || t.t === "}" || t.t === "=" || t.t === ")")) break;
      else if (depth === 1 && t.t === ",") expect = true;
      else if (expect && t.k === ID && !["out", "in", "extends", "super"].includes(t.t)) {
        const [name, end] = dotted(j);
        elem = name;
        expect = false;
        j = end - 1;
      } else if (!(t.k === OP && (t.t === "?" || t.t === "*" || t.t === "@"))) expect = false;
    }
  }
  while (toks[j]?.t === "[" && toks[j + 1]?.t === "]") j += 2;
  if (C.kotlin && toks[j]?.t === "?") j++;
  return { base, elem, next: j };
}

/** The index after the angle brackets that open at `k`. */
function skipAngles(C: Ctx, k: number): number {
  const { toks } = C;
  let depth = 0;
  for (; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k === OP && /^[<>]+$/.test(t.t)) {
      for (const c of t.t) depth += c === "<" ? 1 : -1;
      if (depth <= 0) return k + 1;
    } else if (t.k === OP && (t.t === ";" || t.t === "{" || t.t === "}" || t.t === "=")) return k;
  }
  return k;
}

/** The index after the bracket group that opens at `k` (the end of the file when it never closes). */
function skipBalanced(C: Ctx, k: number): number {
  const close = closeOf(C, k);
  return close < 0 ? C.toks.length : close + 1;
}

/** The index of the bracket that closes the group opening at `k`, or -1 when none does. */
function closeOf(C: Ctx, k: number): number {
  const { toks } = C;
  let depth = 0;
  for (; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k !== OP) continue;
    if (OPENS.has(t.t)) depth++;
    else if (CLOSES.has(t.t) && --depth <= 0) return k;
  }
  return -1;
}

/** The end of a Java member from `k`: after its `;` or its body's `}`, or at a `}` that closes the class. */
function javaEnd(C: Ctx, k: number): number {
  const { toks } = C;
  for (; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k !== OP) continue;
    if (t.t === ";") return k + 1;
    if (t.t === "{") return skipBalanced(C, k);
    if (t.t === "(" || t.t === "[") k = skipBalanced(C, k) - 1;
    else if (t.t === "}") return k;
  }
  return k;
}

/** The end of a Java expression from `k`: a top-level `,` or `;`, or a bracket it didn't open. */
function javaExpressionEnd(C: Ctx, k: number): number {
  const { toks } = C;
  for (; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (t.k !== OP) continue;
    if (t.t === "," || t.t === ";" || CLOSES.has(t.t)) return k;
    if (OPENS.has(t.t)) k = skipBalanced(C, k) - 1;
  }
  return k;
}

/**
 * The end of a Kotlin statement or expression from `k`: the first token outside brackets that starts a
 * line and a new statement (a name or an annotation after a complete one), or a `;` or a bracket it
 * didn't open, or at one of `stops` (a class header's next part).
 */
function kotlinEnd(C: Ctx, k: number, stops: Set<string> = NO_STOPS): number {
  const { toks } = C;
  const first = k;
  for (; k < toks.length; k++) {
    C.work.n++;
    const t = toks[k]!;
    if (k > first && t.bol) {
      const prev = toks[k - 1]!;
      const complete = prev.k !== OP || CLOSES.has(prev.t) || prev.t === "?" || prev.t === "!!";
      if (complete && ((t.k === ID && !CONTINUES.has(t.t)) || (t.k === OP && t.t === "@"))) return k;
    }
    if (stops.has(t.t)) return k;
    if (t.k !== OP) continue;
    if (t.t === ";" || CLOSES.has(t.t)) return k;
    if (OPENS.has(t.t)) k = skipBalanced(C, k) - 1;
  }
  return k;
}

/** A declared name, without Kotlin's backticks. */
function nameOf(t: Tok): string {
  return t.t.startsWith("`") ? t.t.slice(1, -1) : t.t;
}
