// Each migration tool's order key (CODE-28, plan §5 Detectors › Schema replay › Order): the order a
// tool runs its migrations in, read from their paths and small header extracts alone, never by running
// anything. Flyway by version (numeric parts), repeatables after by description; Alembic and Django
// topologically over their revision and dependency DAG, ties by filename then path; EF Core by migration
// id; Drizzle by its journal's idx; Prisma Migrate by folder; TypeORM by timestamp. What can't be read is
// reported partly read and never throws. It keeps only paths and identifier-like ids. Work is counted
// on the counter passed in (per character, token, edge, heap level and sort comparison), so a test can
// hold it linear. It is no detector: it has no corpus and no gate, and lives outside detectors/.
import { SPECS } from "../code/languages.ts";
import { ID, lex, type Tok as LexTok, OP, STR, type Work } from "../code/tokenize.ts";

export type MigrationTool = "flyway" | "alembic" | "django" | "efcore" | "drizzle" | "prisma-migrate" | "typeorm";
/** A candidate migration file: its project-relative path and, where the tool needs it, its first lines. */
export type OrderFile = { path: string; head?: string };
export type PartlyWhy = "unreadable" | "duplicate" | "missing parent" | "cycle" | "missing file" | "not in journal" | "unreadable journal";
/** Something the order could not read: `ref` is the id it names, when that reads as an identifier. */
export type PartlyRead = { path: string; why: PartlyWhy; ref?: string };
export type MigrationOrder = { tool: MigrationTool; order: string[]; partly: PartlyRead[] };

type Ctx = { work: Work; partly: PartlyRead[] };

/** The order `tool` runs the given files' migrations in; files that aren't its migrations are ignored. */
export function migrationOrder(tool: MigrationTool, files: OrderFile[], opts: { work?: Work } = {}): MigrationOrder {
  const C: Ctx = { work: opts.work ?? { n: 0 }, partly: [] };
  for (const f of files) C.work.n += 1 + f.path.length;
  // An unknown tool (from untyped input) orders nothing; hasOwn keeps `constructor` and the like out.
  const order = Object.hasOwn(ORDERS, tool) ? ORDERS[tool](C, files) : [];
  return { tool, order, partly: C.partly };
}

// ---- Shared ----

const IDENT = /^[\w.-]{1,128}$/;
const DIGIT = /\d/;

function flag(C: Ctx, path: string, why: PartlyWhy, ref?: string): void {
  const p: PartlyRead = { path, why };
  if (ref !== undefined && IDENT.test(ref)) p.ref = ref;
  C.partly.push(p);
}

/** Ordinal (UTF-16 code unit) comparison, as Java's and .NET's ordinal string order. */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const strip0 = (d: string) => d.replace(/^0+/, "");
/** Digit strings without leading zeros, compared as numbers of any length. */
const cmpDigits = (a: string, b: string) => a.length - b.length || cmp(a, b);

function sorted<T>(C: Ctx, xs: T[], by: (a: T, b: T) => number): T[] {
  return xs.sort((a, b) => {
    C.work.n++;
    return by(a, b);
  });
}

/** Push a copy of `xs` onto `out` one at a time (a spread of a long list would overflow the stack). */
function append(out: string[], xs: string[]): void {
  for (const x of xs) out.push(x);
}

// ---- Flyway ----

const FLYWAY_EXT = [".sql", ".java", ".kt"];

function cmpVersion(C: Ctx, a: string[], b: string[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    C.work.n++;
    const d = cmpDigits(a[i] ?? "", b[i] ?? "");
    if (d) return d;
  }
  return 0;
}

function flyway(C: Ctx, files: OrderFile[]): string[] {
  const versioned: { path: string; parts: string[]; raw: string }[] = [];
  const repeatable: { path: string; desc: string }[] = [];
  for (const f of files) {
    const name = base(f.path);
    const ext = FLYWAY_EXT.find((e) => name.endsWith(e));
    if (ext === undefined || (name[0] !== "V" && name[0] !== "R")) continue;
    const core = name.slice(1, name.length - ext.length);
    const sep = core.indexOf("__");
    if (sep < 0) continue;
    const version = core.slice(0, sep);
    if (name[0] === "R") {
      if (version === "") repeatable.push({ path: f.path, desc: core.slice(sep + 2) });
      else flag(C, f.path, "unreadable");
      continue;
    }
    const parts = version.split(/[._]/);
    C.work.n += parts.length;
    if (parts.some((p) => !/^\d+$/.test(p))) flag(C, f.path, "unreadable");
    else versioned.push({ path: f.path, parts: parts.map(strip0), raw: version });
  }
  sorted(C, versioned, (a, b) => cmpVersion(C, a.parts, b.parts) || cmp(a.path, b.path));
  for (let i = 1; i < versioned.length; i++) {
    const x = versioned[i]!;
    if (cmpVersion(C, versioned[i - 1]!.parts, x.parts) === 0) flag(C, x.path, "duplicate", x.raw);
  }
  sorted(C, repeatable, (a, b) => cmp(a.desc, b.desc) || cmp(a.path, b.path));
  return [...versioned.map((x) => x.path), ...repeatable.map((x) => x.path)];
}

// ---- A Python header reader over the code scanner's Python lexer: statements and literal values ----

type Tok = { k: "name" | "str" | "bad" | "op" | "other"; v: string };
type Stmt = { toks: Tok[]; top: boolean };
type Val = { k: "str"; v: string } | { k: "none" } | { k: "seq"; items: Val[] } | { k: "call"; name: string } | { k: "other" };
const OTHER: Val = { k: "other" };
const PYTHON = SPECS.python!.lex;
const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);
/** Values nest at most this deep; deeper ones are skipped whole and read as unreadable. */
const MAX_DEPTH = 64;

/** A string literal's value from its source (prefix, quotes, escapes): `bad` if unterminated or an f-string. */
function pyLiteral(C: Ctx, raw: string): Tok {
  let q = 0;
  while (raw[q] !== '"' && raw[q] !== "'") q++;
  const quote = raw[q]!;
  const close = raw.startsWith(quote + quote + quote, q) ? quote + quote + quote : quote;
  const prefix = raw.slice(0, q).toLowerCase();
  let v = "";
  for (let i = q + close.length; i < raw.length; ) {
    C.work.n++;
    const c = raw[i]!;
    if (c === "\\") {
      v += prefix.includes("r") ? raw.slice(i, i + 2) : raw.slice(i + 1, i + 2);
      i += 2;
    } else if (raw.startsWith(close, i)) return { k: prefix.includes("f") ? "bad" : "str", v };
    else {
      v += c;
      i++;
    }
  }
  return { k: "bad", v };
}

/** The scanner's token as the reader's: a name, a decoded string, an operator, or other (a number). */
const tokOf = (C: Ctx, text: string, t: LexTok): Tok => (t.k === STR ? pyLiteral(C, text.slice(t.at, t.to)) : { k: t.k === ID ? "name" : t.k === OP ? "op" : "other", v: t.t });

/** Logical lines split at `;`; a statement is top-level when its logical line starts at column 0. */
function statements(C: Ctx, text: string): Stmt[] {
  const out: Stmt[] = [];
  let cur: Tok[] = [];
  let top = false;
  const end = () => {
    if (cur.length) out.push({ toks: cur, top });
    cur = [];
  };
  for (const t of lex(text, PYTHON, C.work).toks) {
    if (t.bol) {
      end();
      top = t.col === 0;
    }
    if (t.k === OP && t.t === ";") end();
    else cur.push(tokOf(C, text, t));
  }
  end();
  return out;
}

/** The index past the bracket that closes the one open before `i` (or the end). */
function skip(C: Ctx, s: Tok[], i: number): number {
  let d = 1;
  for (; i < s.length; i++) {
    C.work.n++;
    const t = s[i]!;
    if (t.k !== "op") continue;
    if (OPEN.has(t.v)) d++;
    else if (CLOSE.has(t.v) && --d === 0) return i + 1;
  }
  return i;
}

function parseSeq(C: Ctx, s: Tok[], i: number, depth: number, close: string): [Val, number] {
  if (depth > MAX_DEPTH) return [OTHER, skip(C, s, i)];
  const items: Val[] = [];
  while (i < s.length) {
    const t = s[i]!;
    if (t.k === "op" && t.v === close) return [{ k: "seq", items }, i + 1];
    const [v, next] = parseVal(C, s, i, depth);
    items.push(v);
    i = next;
    const sep = s[i];
    if (sep?.k === "op" && sep.v === ",") i++;
    else if (!(sep?.k === "op" && sep.v === close)) return [OTHER, skip(C, s, i)];
  }
  return [OTHER, i];
}

/** A literal value: strings (implicitly concatenated), None, tuples and lists, or a dotted call. */
function parseVal(C: Ctx, s: Tok[], i: number, depth: number): [Val, number] {
  C.work.n++;
  const t = s[i];
  if (t === undefined) return [OTHER, i];
  if (t.k === "str") {
    let v = t.v;
    let j = i + 1;
    for (; s[j]?.k === "str"; j++) {
      C.work.n++;
      v += s[j]!.v;
    }
    return [{ k: "str", v }, j];
  }
  if (t.k === "op" && (t.v === "(" || t.v === "[")) return parseSeq(C, s, i + 1, depth + 1, t.v === "(" ? ")" : "]");
  if (t.k !== "name") return [OTHER, i + 1];
  if (t.v === "None") return [{ k: "none" }, i + 1];
  let name = t.v;
  let j = i + 1;
  for (; s[j]?.v === "." && s[j + 1]?.k === "name"; j += 2) {
    C.work.n++;
    name += "." + s[j + 1]!.v;
  }
  if (s[j]?.v !== "(") return [OTHER, j];
  return [{ k: "call", name }, parseSeq(C, s, j + 1, depth + 1, ")")[1]];
}

/** The value a statement `name = value` (or `name: annotation = value`) assigns, else undefined. */
function assigned(C: Ctx, s: Tok[]): Val | undefined {
  const t1 = s[1];
  if (t1?.k !== "op" || (t1.v !== "=" && t1.v !== ":")) return undefined;
  let depth = 0;
  let i = 1;
  for (; i < s.length; i++) {
    C.work.n++;
    const t = s[i]!;
    if (t.k !== "op") continue;
    if (OPEN.has(t.v)) depth++;
    else if (CLOSE.has(t.v)) depth--;
    else if (t.v === "=" && depth === 0) break;
  }
  if (i === s.length) return undefined;
  const [v, next] = parseVal(C, s, i + 1, 0);
  return next === s.length ? v : OTHER;
}

const strOf = (v: Val | undefined) => (v?.k === "str" ? v.v : undefined);

/** None, a string, or a tuple or list of strings, as ids; anything else is unreadable. */
function ids(v: Val): string[] | undefined {
  if (v.k === "none") return [];
  if (v.k === "str") return [v.v];
  if (v.k !== "seq") return undefined;
  const out: string[] = [];
  for (const x of v.items) {
    const s = strOf(x);
    if (s === undefined) return undefined;
    out.push(s);
  }
  return out;
}

// ---- Topological order, ties by rank (the nodes' index, already sorted by filename then path) ----

function heapPush(C: Ctx, h: number[], x: number): void {
  let i = h.length;
  h.push(x);
  while (i > 0) {
    C.work.n++;
    const p = (i - 1) >> 1;
    if (h[p]! <= x) break;
    h[i] = h[p]!;
    i = p;
  }
  h[i] = x;
}

function heapPop(C: Ctx, h: number[]): number {
  const top = h[0]!;
  const last = h.pop()!;
  if (h.length === 0) return top;
  let i = 0;
  for (;;) {
    C.work.n++;
    let c = 2 * i + 1;
    if (c >= h.length) break;
    if (c + 1 < h.length && h[c + 1]! < h[c]!) c++;
    if (h[c]! >= last) break;
    h[i] = h[c]!;
    i = c;
  }
  h[i] = last;
  return top;
}

/** Kahn's order, the smallest rank first; what a cycle holds back is partly read and appended by rank. */
function topo(C: Ctx, paths: string[], parents: number[][]): string[] {
  const indeg = paths.map(() => 0);
  const kids: number[][] = paths.map(() => []);
  parents.forEach((ps, child) => {
    for (const p of ps) {
      C.work.n++;
      indeg[child]!++;
      kids[p]!.push(child);
    }
  });
  const heap: number[] = [];
  indeg.forEach((d, i) => {
    if (d === 0) heapPush(C, heap, i);
  });
  const out: string[] = [];
  const done = paths.map(() => false);
  while (heap.length) {
    const i = heapPop(C, heap);
    out.push(paths[i]!);
    done[i] = true;
    for (const k of kids[i]!) {
      C.work.n++;
      if (--indeg[k]! === 0) heapPush(C, heap, k);
    }
  }
  done.forEach((d, i) => {
    if (d) return;
    flag(C, paths[i]!, "cycle");
    out.push(paths[i]!);
  });
  return out;
}

/** By filename, then path: the tie order Alembic and Django share. */
const byRank = <T extends { path: string }>(C: Ctx, xs: T[]) => sorted(C, xs, (a, b) => cmp(base(a.path), base(b.path)) || cmp(a.path, b.path));

// ---- Alembic ----

const ALEMBIC_KEYS = new Set(["revision", "down_revision", "depends_on"]);

function alembic(C: Ctx, files: OrderFile[]): string[] {
  const revs: { path: string; id: string; parents: string[] }[] = [];
  for (const f of files) {
    if (!f.path.endsWith(".py")) continue;
    const vals = new Map<string, Val>();
    for (const s of statements(C, f.head ?? "")) {
      const t = s.toks[0]!;
      if (!s.top || t.k !== "name" || !ALEMBIC_KEYS.has(t.v)) continue;
      const v = assigned(C, s.toks);
      if (v) vals.set(t.v, v);
    }
    const rev = vals.get("revision");
    if (rev === undefined) continue;
    const id = strOf(rev);
    if (id === undefined) {
      flag(C, f.path, "unreadable");
      continue;
    }
    const parents: string[] = [];
    for (const key of ["down_revision", "depends_on"]) {
      const v = vals.get(key);
      if (v === undefined) continue;
      const xs = ids(v);
      if (xs) append(parents, xs);
      else flag(C, f.path, "unreadable");
    }
    revs.push({ path: f.path, id, parents });
  }
  const nodes: typeof revs = [];
  const at = new Map<string, number>();
  for (const r of byRank(C, revs)) {
    if (at.has(r.id)) flag(C, r.path, "duplicate", r.id);
    else at.set(r.id, nodes.push(r) - 1);
  }
  const edges = nodes.map((r) =>
    r.parents.flatMap((p) => {
      const i = at.get(p);
      if (i === undefined) flag(C, r.path, "missing parent", p);
      return i === undefined ? [] : [i];
    }),
  );
  return topo(
    C,
    nodes.map((r) => r.path),
    edges,
  );
}

// ---- Django ----

/** `<app>/migrations/<name>.py`, the app being the folder above; `_` and `~` files are no migrations. */
const DJANGO_PATH = /(?:^|\/)([^/]+)\/migrations\/([^_~/][^/]*)\.py$/;
const SPECIAL = new Set(["__first__", "__latest__"]);

type DjangoMigration = { path: string; app: string; key: string; deps: [string, string][] };
/** Django's migrations by rank, each one's index by `<app>/<name>`, and each app's members by rank. */
type DjangoGraph = { nodes: DjangoMigration[]; at: Map<string, number>; apps: Map<string, number[]> };

/** A file's migration, if it is one: its app, key and `(app, name)` dependencies; unreadable ones flagged. */
function readDjangoFile(C: Ctx, f: OrderFile): DjangoMigration | undefined {
  const m = DJANGO_PATH.exec(f.path);
  if (!m) return undefined;
  const st = statements(C, f.head ?? "");
  if (!st.some((s) => s.top && s.toks[0]!.v === "class" && s.toks[1]?.v === "Migration")) return undefined;
  const deps: [string, string][] = [];
  let bad = false;
  for (const s of st) {
    if (s.toks[0]!.v !== "dependencies") continue;
    const v = assigned(C, s.toks);
    if (v === undefined) continue;
    if (v.k !== "seq") {
      bad = true;
      continue;
    }
    for (const it of v.items) {
      const pair = it.k === "seq" && it.items.length === 2 ? [strOf(it.items[0]), strOf(it.items[1])] : [];
      if (pair[0] !== undefined && pair[1] !== undefined) deps.push([pair[0], pair[1]]);
      else if (!(it.k === "call" && it.name.endsWith("swappable_dependency"))) bad = true;
    }
  }
  if (bad) flag(C, f.path, "unreadable");
  return { path: f.path, app: m[1]!, key: `${m[1]}/${m[2]}`, deps };
}

/** The project's Django migrations, ranked by filename then path; a repeated app and name is a duplicate. */
function readDjango(C: Ctx, files: OrderFile[]): DjangoGraph {
  const migs: DjangoMigration[] = [];
  for (const f of files) {
    const x = readDjangoFile(C, f);
    if (x) migs.push(x);
  }
  const g: DjangoGraph = { nodes: [], at: new Map(), apps: new Map() };
  for (const x of byRank(C, migs)) {
    if (g.at.has(x.key)) {
      flag(C, x.path, "duplicate", x.key.replace("/", "."));
      continue;
    }
    const i = g.nodes.push(x) - 1;
    g.at.set(x.key, i);
    const members = g.apps.get(x.app);
    if (members) members.push(i);
    else g.apps.set(x.app, [i]);
  }
  return g;
}

/** Each migration's parents: its dependencies on the project's apps, `__first__` and `__latest__` being an
 *  app's first root and first leaf by rank; one that names a migration not in the project is partly read. */
function djangoEdges(C: Ctx, { nodes, at, apps }: DjangoGraph): number[][] {
  const edges: number[][] = nodes.map(() => []);
  const inAppParent = nodes.map(() => false);
  const inAppChild = nodes.map(() => false);
  nodes.forEach((x, c) => {
    for (const [app, name] of x.deps) {
      C.work.n++;
      if (SPECIAL.has(name) || !apps.has(app)) continue;
      const p = at.get(`${app}/${name}`);
      if (p === undefined) {
        flag(C, x.path, "missing parent", `${app}.${name}`);
        continue;
      }
      edges[c]!.push(p);
      if (nodes[p]!.app === x.app) inAppParent[c] = inAppChild[p] = true;
    }
  });
  // An app's __first__ and __latest__ are found once per app.
  const ends = new Map<string, number | undefined>();
  const endOf = (app: string, name: string, members: number[]) => {
    const key = `${app}/${name}`;
    if (!ends.has(key)) {
      const end = name === "__first__" ? inAppParent : inAppChild;
      ends.set(
        key,
        members.find((i) => {
          C.work.n++;
          return !end[i];
        }),
      );
    }
    return ends.get(key);
  };
  nodes.forEach((x, c) => {
    for (const [app, name] of x.deps) {
      const members = apps.get(app);
      if (!SPECIAL.has(name) || members === undefined) continue;
      const p = endOf(app, name, members);
      if (p === undefined) flag(C, x.path, "missing parent", `${app}.${name}`);
      else edges[c]!.push(p);
    }
  });
  return edges;
}

function django(C: Ctx, files: OrderFile[]): string[] {
  const g = readDjango(C, files);
  return topo(
    C,
    g.nodes.map((x) => x.path),
    djangoEdges(C, g),
  );
}

// ---- EF Core ----

const EF_ATTR = /\[\s*Migration\s*\(\s*"([^"]*)"\s*\)\s*\]/;
const EF_NAME = /^(\d{14}_[^.]+)\.cs$/;

function efcore(C: Ctx, files: OrderFile[]): string[] {
  const ms: { path: string; id: string }[] = [];
  for (const f of files) {
    const name = base(f.path);
    if (!name.endsWith(".cs") || name.endsWith(".Designer.cs")) continue;
    const head = f.head ?? "";
    C.work.n += head.length;
    const id = EF_ATTR.exec(head)?.[1] ?? EF_NAME.exec(name)?.[1];
    if (id !== undefined) ms.push({ path: f.path, id });
  }
  sorted(C, ms, (a, b) => cmp(a.id, b.id) || cmp(a.path, b.path));
  for (let i = 1; i < ms.length; i++) if (ms[i - 1]!.id === ms[i]!.id) flag(C, ms[i]!.path, "duplicate", ms[i]!.id);
  return ms.map((x) => x.path);
}

// ---- Drizzle ----

const JOURNAL = "meta/_journal.json";

/** The journal's well-formed entries by idx (ties in journal order), or undefined if it can't be read. */
function journalEntries(C: Ctx, j: OrderFile): { idx: number; tag: string }[] | undefined {
  const text = j.head ?? "";
  C.work.n += text.length;
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return undefined;
  }
  const entries = (doc as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries)) return undefined;
  const ok: { idx: number; tag: string }[] = [];
  for (const e of entries as unknown[]) {
    C.work.n++;
    const { idx, tag } = (e ?? {}) as { idx?: unknown; tag?: unknown };
    if (typeof idx === "number" && Number.isSafeInteger(idx) && idx >= 0 && typeof tag === "string" && tag !== "") ok.push({ idx, tag });
    else flag(C, j.path, "unreadable");
  }
  return sorted(C, ok, (a, b) => a.idx - b.idx);
}

function drizzle(C: Ctx, files: OrderFile[]): string[] {
  const journals: OrderFile[] = [];
  const sqlByDir = new Map<string, string[]>();
  for (const f of files) {
    if (f.path === JOURNAL || f.path.endsWith("/" + JOURNAL)) journals.push(f);
    else if (f.path.endsWith(".sql")) {
      const d = dirOf(f.path);
      const xs = sqlByDir.get(d);
      if (xs) xs.push(f.path);
      else sqlByDir.set(d, [f.path]);
    }
  }
  const order: string[] = [];
  for (const j of sorted(C, journals, (a, b) => cmp(a.path, b.path))) {
    const out = j.path.slice(0, j.path.length - JOURNAL.length);
    const sqls = sorted(C, sqlByDir.get(out.slice(0, -1)) ?? [], cmp);
    const entries = journalEntries(C, j);
    if (entries === undefined) {
      flag(C, j.path, "unreadable journal");
      append(order, sqls);
      continue;
    }
    const have = new Set(sqls);
    const used = new Set<string>();
    for (const e of entries) {
      // A tag is partly read at its journal and kept only as an identifier-like ref, never in a path.
      const p = `${out}${e.tag}.sql`;
      if (used.has(p)) flag(C, j.path, "duplicate", e.tag);
      else if (have.has(p)) {
        used.add(p);
        order.push(p);
      } else flag(C, j.path, "missing file", e.tag);
    }
    for (const p of sqls) if (!used.has(p)) flag(C, p, "not in journal");
  }
  return order;
}

// ---- Prisma Migrate ----

const PRISMA = /(?:^|\/)migrations\/([^/]+)\/migration\.sql$/;

function prismaMigrate(C: Ctx, files: OrderFile[]): string[] {
  const ms: { path: string; folder: string }[] = [];
  for (const f of files) {
    const m = PRISMA.exec(f.path);
    if (m) ms.push({ path: f.path, folder: m[1]! });
  }
  return sorted(C, ms, (a, b) => cmp(a.folder, b.folder) || cmp(a.path, b.path)).map((x) => x.path);
}

// ---- TypeORM ----

const TS_FILE = /\.[cm]?[jt]s$/;
/** A class implementing MigrationInterface, after an optional base class and any other interfaces. */
const TS_CLASS = /\bclass\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+[\w$.]+)?\s+implements\s+(?:[\w$.]+\s*,\s*)*MigrationInterface\b/;

function typeorm(C: Ctx, files: OrderFile[]): string[] {
  const ms: { path: string; ts: string }[] = [];
  for (const f of files) {
    const name = base(f.path);
    if (!TS_FILE.test(name) || name.endsWith(".d.ts")) continue;
    const head = f.head ?? "";
    C.work.n += head.length;
    const cls = TS_CLASS.exec(head)?.[1];
    let ts: string;
    if (cls !== undefined) {
      let i = cls.length;
      while (DIGIT.test(cls.charAt(i - 1))) {
        C.work.n++;
        i--;
      }
      ts = cls.slice(i);
      if (ts === "") {
        flag(C, f.path, "unreadable");
        continue;
      }
    } else {
      let i = 0;
      while (DIGIT.test(name.charAt(i))) {
        C.work.n++;
        i++;
      }
      if (i === 0 || name.charAt(i) !== "-") continue;
      ts = name.slice(0, i);
    }
    ms.push({ path: f.path, ts: strip0(ts) });
  }
  return sorted(C, ms, (a, b) => cmpDigits(a.ts, b.ts) || cmp(a.path, b.path)).map((x) => x.path);
}

/** Every tool's order: a Record, so a new MigrationTool without one doesn't compile. */
const ORDERS: Record<MigrationTool, (C: Ctx, files: OrderFile[]) => string[]> = {
  flyway,
  alembic,
  django,
  efcore,
  drizzle,
  "prisma-migrate": prismaMigrate,
  typeorm,
};
