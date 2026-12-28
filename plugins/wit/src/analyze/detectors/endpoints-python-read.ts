/**
 * The per-file half of the Python endpoints reader (CODE-17): one `.py` file read on its own, over the
 * code scanner's Python tokens, into facts that a project's other files resolve later
 * (`endpoints-python.ts`).
 *
 * - **Imports**, made absolute: `import a.b as c`, `from .x import y as z`, relative ones against the
 *   file's package.
 * - **Path-like constants**: a module-level `NAME = "/…"` (or annotated), for prefixes and templates
 *   named by a constant. Only values that start with `/`, hold no space, `:` or `@`, and have no segment
 *   of 16 or more characters mixing upper case, lower case and digits are kept, so a URL, a DSN, a
 *   webhook's key or a base64 value never is.
 * - **Apps**: `NAME = FastAPI(…)`, `APIRouter(prefix=…)`, `Flask(…)` or `Blueprint(…, url_prefix=…)`,
 *   the constructor named directly, through an import from `fastapi` or `flask`, or dotted.
 * - **Routes**: a decorator `@<receiver>.<verb>("template", methods=…)` (the verb any HTTP method,
 *   `route` or `api_route`), its handler the `def` it decorates; and the calls `add_api_route` and
 *   `add_url_rule`, template and view by position or keyword. Which receivers are apps is decided
 *   across files. A template or prefix that holds `://`, or (outside a Django regex) an `@` before its
 *   first `/`, could carry a credential and reads as unreadable, so it is never kept.
 * - **Mounts**: `<parent>.include_router(child, prefix=…)` and `<parent>.register_blueprint(child, url_prefix=…)`,
 *   the child passed first.
 * - **URLconf lists**: every `NAME = [path(…), re_path(…), url(…), …]` (with `+` and `+=`), each entry's
 *   template, view and `include()` (a module, a name or an inline list, which becomes its own list).
 *
 * Only statements are read: what sits in a string, a comment or an expression (an HTTP or test client's
 * `.get(…)`) is nothing. Values that aren't literal (an f-string with fields, `PREFIX + "/x"`, a call)
 * read as unreadable, `{ ref: "" }`. Pure, linear (one pass over the tokens, which never steps back;
 * nesting deeper than 32 is skipped) and never throwing; an unclosed bracket ends at a `def`, `class`,
 * decorator or import at column 0.
 */
import { SPECS } from "../code/languages.ts";
import { ID, lex, OP, STR, type Tok, type Work } from "../code/tokenize.ts";

/** A string as written, or a name (dotted) it is read from later; `{ ref: "" }` can't be read. */
export type PyStr = string | { ref: string };
export type PyAppKind = "fastapi" | "apirouter" | "flask" | "blueprint";
export type PyImport = { local: string; module: string; name: string | null };
export type PyConst = { name: string; value: string };
export type PyApp = { name: string; kind: PyAppKind; prefix: PyStr | null; line: number };
export type PyRoute = { receiver: string; verb: string; methods: string[] | null; template: PyStr; handler: string; line: number };
export type PyMount = { parent: string; verb: "include_router" | "register_blueprint"; child: string; prefix: PyStr | null; line: number };
export type PyInclude = { module: string } | { ref: string } | { list: string };
export type PyUrl = { list: string; template: PyStr; regex: boolean; view: string | null; include: PyInclude | null; line: number };
export type PyFacts = {
  file: string;
  module: string;
  imports: PyImport[];
  consts: PyConst[];
  apps: PyApp[];
  routes: PyRoute[];
  mounts: PyMount[];
  urls: PyUrl[];
};

const KINDS: Record<string, PyAppKind> = { FastAPI: "fastapi", APIRouter: "apirouter", Flask: "flask", Blueprint: "blueprint" };
const ROUTE_VERBS = new Set(["get", "post", "put", "delete", "patch", "options", "head", "trace", "route", "api_route"]);
const URL_CALLS = new Set(["path", "re_path", "url"]);
const RESTART = new Set(["def", "class", "@", "async", "from", "import"]);
const CLOSERS = new Set([")", "]", "}"]);
const MAX_DEPTH = 32;
const UNREADABLE = { ref: "" };

type Args = { pos: Val[]; kw: Map<string, Val> };
/** A parsed value: string literal(s), a dotted name (called or not), a list or tuple, or anything else. */
type Val = { k: "str"; s: string } | { k: "name"; d: string; call: Args | null } | { k: "list"; items: Val[] } | { k: "bad" };
const BAD: Val = { k: "bad" };

/** The dotted module a path names: `app/routers/items.py` is `app.routers.items`, a package's `__init__.py` the package. */
function moduleOf(path: string): { module: string; pkg: string } {
  const segs = path.replace(/\.py$/, "").split("/").filter((s) => s && s !== ".");
  const init = segs[segs.length - 1] === "__init__";
  if (init) segs.pop();
  const module = segs.join(".");
  return { module, pkg: init ? module : segs.slice(0, -1).join(".") };
}

/** A string token's value, or null when it is an f-string with fields. */
function stringOf(raw: string): string | null {
  let q = 0;
  while (q < raw.length && raw[q] !== '"' && raw[q] !== "'") q++;
  const prefix = raw.slice(0, q).toLowerCase();
  const quote = raw[q]!;
  const open = raw.startsWith(quote.repeat(3), q) ? 3 : 1;
  let body = raw.slice(q + open);
  const close = quote.repeat(open);
  if (body.length >= open && body.endsWith(close)) body = body.slice(0, body.length - open);
  if (!prefix.includes("r")) body = body.replace(/\\([\s\S])/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c === "\n" ? "" : "\\'\"".includes(c) ? c : `\\${c}`));
  if (!prefix.includes("f")) return body;
  const plain = body.replace(/\{\{|\}\}/g, "");
  return plain.includes("{") ? null : body.replace(/\{\{/g, "{").replace(/\}\}/g, "}");
}

/** Whether a literal could carry a credential: a URL, or user info before the path (a regex's `[^@]` is no user info). */
const credential = (s: string, regex: boolean) => s.includes("://") || (!regex && /^[^/]*@/.test(s));

/** A value as a `PyStr`: a literal that carries no credential, a dotted name read later, or unreadable. */
function strOf(v: Val | undefined, regex = false): PyStr {
  if (v?.k === "str") return credential(v.s, regex) ? UNREADABLE : v.s;
  if (v?.k === "name" && !v.call) return { ref: v.d };
  return UNREADABLE;
}

const readable = (s: PyStr) => typeof s === "string" || s.ref !== "";
/** A segment that looks like a key or base64: 16 or more characters mixing upper case, lower case and digits. */
const keyLike = (seg: string) => seg.length >= 16 && /[A-Z]/.test(seg) && /[a-z]/.test(seg) && /[0-9]/.test(seg);
const isPathLike = (s: string) => /^\/[^\s:@]*$/.test(s) && !s.split("/").some(keyLike);

/** One file's facts. Text or a path that isn't a string reads as nothing. */
export function readPythonFile(path: string, text: string, opts: { work?: Work } = {}): PyFacts {
  const work = opts.work ?? { n: 0 };
  const { module, pkg } = typeof path === "string" ? moduleOf(path) : { module: "", pkg: "" };
  const facts: PyFacts = { file: typeof path === "string" ? path : "", module, imports: [], consts: [], apps: [], routes: [], mounts: [], urls: [] };
  if (typeof text !== "string") return facts;
  const toks = lex(text, SPECS.python!.lex, work).toks;
  new Reader(text, toks, work, facts, pkg).run();
  return facts;
}

class Reader {
  private n: number;
  /** Routes whose decorators wait for the `def` that names their handler. */
  private pending: PyRoute[] = [];
  /** `NAME = Ctor(…)` assignments, classified once every import is known. */
  private ctors: { name: string; d: string; call: Args; line: number }[] = [];
  private inline = 0;
  /** Where each name value was written, for the URL entries made from them. */
  private lineOf = new Map<Val, number>();
  /** Each local name's import, the last binding winning, and the constants and apps named so far: one step each to look up. */
  private importOf = new Map<string, PyImport>();
  private constNames = new Set<string>();
  private appNames = new Set<string>();

  private text: string;
  private toks: Tok[];
  private work: Work;
  private facts: PyFacts;
  private pkg: string;

  constructor(text: string, toks: Tok[], work: Work, facts: PyFacts, pkg: string) {
    this.text = text;
    this.toks = toks;
    this.work = work;
    this.facts = facts;
    this.pkg = pkg;
    this.n = toks.length;
  }

  run() {
    let i = 0;
    while (i < this.n) {
      this.work.n++;
      i = this.starts(i) ? this.statement(i) : i + 1;
    }
    this.classify();
  }

  /** Whether token i starts a statement: a logical line's first token, or a `def`, decorator or import at column 0 after an unclosed bracket. */
  private starts(i: number): boolean {
    const t = this.toks[i]!;
    return t.bol || (t.col === 0 && RESTART.has(t.t));
  }

  private stop(i: number) {
    return i >= this.n || this.starts(i);
  }

  private is(i: number, t: string, k = OP) {
    return i < this.n && this.toks[i]!.k === k && this.toks[i]!.t === t;
  }

  private statement(i: number): number {
    const t = this.toks[i]!;
    if (t.t === "@" && t.k === OP) return this.decorator(i + 1, t.line);
    if (t.k === ID && (t.t === "def" || t.t === "class")) return this.def(i + 1);
    if (t.k === ID && t.t === "async" && this.is(i + 1, "def", ID)) return this.def(i + 2);
    this.pending = [];
    if (t.k !== ID) return i + 1;
    if (t.t === "import") return this.importNames(i + 1);
    if (t.t === "from") return this.fromImport(i + 1);
    const [d, j] = this.dotted(i);
    if (this.is(j, "(")) return this.callStatement(d, j + 1, t.line);
    if (d.includes(".")) return j;
    if (this.is(j, "=")) return this.assign(d, j + 1, t.line, false);
    if (this.is(j, "+=")) return this.assign(d, j + 1, t.line, true);
    if (this.is(j, ":")) {
      let k = j + 1;
      while (!this.stop(k) && !this.is(k, "=")) (this.work.n++, k++);
      return this.is(k, "=") ? this.assign(d, k + 1, t.line, false) : k;
    }
    return j;
  }

  /** A dotted name at i (i is a name) and the index after it. */
  private dotted(i: number): [string, number] {
    let d = this.toks[i]!.t;
    let j = i + 1;
    while (this.is(j, ".") && j + 1 < this.n && this.toks[j + 1]!.k === ID) {
      this.work.n++;
      d += `.${this.toks[j + 1]!.t}`;
      j += 2;
    }
    return [d, j];
  }

  private def(i: number): number {
    if (i < this.n && this.toks[i]!.k === ID) for (const r of this.pending) r.handler = this.toks[i]!.t;
    this.pending = [];
    return i + 1;
  }

  private decorator(i: number, line: number): number {
    if (i >= this.n || this.toks[i]!.k !== ID) return i;
    const [d, j] = this.dotted(i);
    if (!this.is(j, "(")) return j;
    const [args, k] = this.args(j + 1, 1);
    const dot = d.lastIndexOf(".");
    const verb = d.slice(dot + 1);
    if (!args || dot < 0 || !ROUTE_VERBS.has(verb)) return k;
    const template = strOf(args.pos[0] ?? args.kw.get("path") ?? args.kw.get("rule"));
    if (!readable(template)) return k;
    const route: PyRoute = { receiver: d.slice(0, dot), verb, methods: this.methods(args), template, handler: "", line };
    this.facts.routes.push(route);
    this.pending.push(route);
    return k;
  }

  private methods(args: Args): string[] | null {
    const m = args.kw.get("methods");
    if (!m) return null;
    if (m.k !== "list" || m.items.some((v) => v.k !== "str")) return ["ANY"];
    return m.items.map((v) => (v as { s: string }).s.toUpperCase());
  }

  /** `<parent>.include_router(…)`, `.register_blueprint(…)`, `.add_api_route(…)` or `.add_url_rule(…)` as a statement. */
  private callStatement(d: string, i: number, line: number): number {
    const [args, k] = this.args(i, 1);
    const dot = d.lastIndexOf(".");
    if (!args || dot < 0) return k;
    const receiver = d.slice(0, dot);
    const verb = d.slice(dot + 1);
    if (verb === "include_router" || verb === "register_blueprint") {
      const child = args.pos[0];
      const prefix = args.kw.get(verb === "include_router" ? "prefix" : "url_prefix");
      if (child?.k === "name" && !child.call) this.facts.mounts.push({ parent: receiver, verb, child: child.d, prefix: prefix ? strOf(prefix) : null, line });
    } else if (verb === "add_api_route" || verb === "add_url_rule") {
      const fastapi = verb === "add_api_route";
      const template = strOf(args.pos[0] ?? args.kw.get(fastapi ? "path" : "rule"));
      const fn = fastapi ? (args.pos[1] ?? args.kw.get("endpoint")) : (args.kw.get("view_func") ?? args.pos[2] ?? args.kw.get("endpoint"));
      const handler = fn?.k === "name" ? fn.d : fn?.k === "str" ? fn.s : "";
      if (readable(template)) this.facts.routes.push({ receiver, verb, methods: this.methods(args), template, handler, line });
    }
    return k;
  }

  /** `NAME = …` or `NAME += …`: a path-like constant, an app's constructor, or URLconf lists joined by `+`. */
  private assign(name: string, i: number, line: number, append: boolean): number {
    const vals: Val[] = [];
    let j = i;
    do {
      const [v, k] = this.value(j, 0, true);
      vals.push(v);
      j = k;
    } while (this.is(j, "+") && ++j);
    const end = this.stop(j);
    const only = vals.length === 1 && end ? vals[0]! : null;
    if (!append && only?.k === "str" && isPathLike(only.s) && !this.constNames.has(name)) (this.constNames.add(name), this.facts.consts.push({ name, value: only.s }));
    if (!append && only?.k === "name" && only.call) this.ctors.push({ name, d: only.d, call: only.call, line });
    if (end) for (const v of vals) if (v.k === "list") this.urlList(name, v.items);
    return j;
  }

  /** A list's `path(…)`, `re_path(…)` and `url(…)` entries, in order. */
  private urlList(list: string, items: Val[]) {
    for (const v of items) {
      if (v.k !== "name" || !v.call || !URL_CALLS.has(this.original(v.d))) continue;
      const { pos, kw } = v.call;
      const fn = this.original(v.d);
      const view = pos[1] ?? kw.get("view");
      const line = this.lineOf.get(v)!;
      const entry: PyUrl = { list, template: strOf(pos[0] ?? kw.get("route") ?? kw.get("regex"), fn !== "path"), regex: fn !== "path", view: null, include: null, line };
      if (view?.k === "name" && view.call && this.original(view.d) === "include") entry.include = this.include(view.call.pos[0]);
      else if (view?.k === "name" && !view.call && view.d.endsWith(".urls")) entry.include = { ref: view.d };
      else if (view?.k === "name") entry.view = view.call ? view.d.replace(/\.as_view$/, "") : view.d;
      this.facts.urls.push(entry);
    }
  }

  private include(v: Val | undefined): PyInclude | null {
    if (v?.k === "str") return { module: v.s };
    if (v?.k === "name" && !v.call) return { ref: v.d };
    if (v?.k !== "list") return null;
    if (v.items[0]?.k === "str") return { module: v.items[0].s };
    const list = `[${this.inline++}]`;
    this.urlList(list, v.items);
    return { list };
  }

  /** The name a single-segment `d` was imported as (`url_path` for `path as url_path`), else `d`. */
  private original(d: string): string {
    this.work.n++;
    return this.importOf.get(d)?.name ?? d;
  }

  private addImport(imp: PyImport) {
    this.facts.imports.push(imp);
    this.importOf.set(imp.local, imp);
  }

  /** Apps, once every import is known: the constructor's name directly or as imported from `fastapi` or `flask`. */
  private classify() {
    for (const { name, d, call, line } of this.ctors) {
      this.work.n++;
      let ctor = d.slice(d.lastIndexOf(".") + 1);
      if (!d.includes(".")) {
        const imp = this.importOf.get(d);
        if (imp && !/^(fastapi|flask)(\.|$)/.test(imp.module)) continue;
        ctor = imp?.name ?? d;
      }
      const kind = Object.hasOwn(KINDS, ctor) ? KINDS[ctor]! : null;
      if (!kind || this.appNames.has(name)) continue;
      this.appNames.add(name);
      const prefix = kind === "apirouter" ? call.kw.get("prefix") : kind === "blueprint" ? call.kw.get("url_prefix") : undefined;
      this.facts.apps.push({ name, kind, prefix: prefix ? strOf(prefix) : null, line });
    }
  }

  private importNames(i: number): number {
    let j = i;
    while (j < this.n && this.toks[j]!.k === ID && !this.stop(j)) {
      const [d, k] = this.dotted(j);
      j = k;
      if (this.is(j, "as", ID) && j + 1 < this.n && this.toks[j + 1]!.k === ID) {
        this.addImport({ local: this.toks[j + 1]!.t, module: d, name: null });
        j += 2;
      } else this.addImport({ local: d.split(".")[0]!, module: d.split(".")[0]!, name: null });
      if (!this.is(j, ",")) break;
      j++;
    }
    return j;
  }

  private fromImport(i: number): number {
    let j = i;
    let level = 0;
    while (this.is(j, ".") || this.is(j, "...")) (level += this.toks[j]!.t.length, j++);
    let name = "";
    if (j < this.n && this.toks[j]!.k === ID && this.toks[j]!.t !== "import") [name, j] = this.dotted(j);
    if (!this.is(j, "import", ID)) return j;
    let base = name;
    if (level > 0) {
      const up = this.pkg.split(".").filter(Boolean);
      up.length = Math.max(0, up.length - (level - 1));
      base = [...up, ...(name ? [name] : [])].join(".");
    }
    j++;
    if (this.is(j, "(")) j++;
    while (j < this.n && this.toks[j]!.k === ID && this.toks[j]!.t !== "import") {
      this.work.n++;
      const orig = this.toks[j]!.t;
      j++;
      let local = orig;
      if (this.is(j, "as", ID) && j + 1 < this.n && this.toks[j + 1]!.k === ID) (local = this.toks[j + 1]!.t, (j += 2));
      this.addImport({ local, module: base, name: orig });
      if (!this.is(j, ",")) break;
      j++;
    }
    return j;
  }

  /**
   * One value at i and the index after it. A value followed by anything but `,`, a closer or the
   * statement's end (or `+` when `sum`) is part of a larger expression: unreadable.
   */
  private value(i: number, depth: number, sum = false): [Val, number] {
    if (this.stop(i)) return [BAD, i];
    if (depth > MAX_DEPTH) return [BAD, this.skip(i)];
    const t = this.toks[i]!;
    let v: Val = BAD;
    let j = i + 1;
    if (t.k === STR) {
      let s: string | null = "";
      for (j = i; j < this.n && this.toks[j]!.k === STR && !this.stop(j); j++) {
        this.work.n++;
        const part = stringOf(this.text.slice(this.toks[j]!.at, this.toks[j]!.to));
        s = s === null || part === null ? null : s + part;
      }
      v = s === null ? BAD : { k: "str", s };
    } else if (t.k === ID) {
      const [d, k] = this.dotted(i);
      j = k;
      let call: Args | null = null;
      if (this.is(j, "(")) {
        const [args, m] = this.args(j + 1, depth + 1);
        j = m;
        if (!args) return [BAD, j];
        call = args;
      }
      v = { k: "name", d, call };
      this.lineOf.set(v, t.line);
    } else if (this.is(i, "[") || this.is(i, "(")) {
      const [items, k] = this.list(i + 1, this.toks[i]!.t === "[" ? "]" : ")", depth + 1);
      j = k;
      v = items ? { k: "list", items } : BAD;
    } else if (this.is(i, "{")) return [BAD, this.skip(i)];
    else if (CLOSERS.has(t.t) || this.is(i, ",")) return [BAD, i];
    if (this.stop(j) || this.is(j, ",") || (j < this.n && CLOSERS.has(this.toks[j]!.t)) || (sum && this.is(j, "+"))) return [v, j];
    return [BAD, this.skip(j)];
  }

  /** Call arguments after `(`: null when the call never closes or a wrong bracket closes it (that bracket left for the caller). */
  private args(i: number, depth: number): [Args | null, number] {
    const out: Args = { pos: [], kw: new Map() };
    let j = i;
    while (!this.stop(j)) {
      this.work.n++;
      const t = this.toks[j]!;
      if (this.is(j, ")")) return [out, j + 1];
      if (CLOSERS.has(t.t)) return [null, j];
      if (this.is(j, ",")) j++;
      else if (t.k === ID && this.is(j + 1, "=")) {
        const [v, k] = this.value(j + 2, depth);
        if (!out.kw.has(t.t)) out.kw.set(t.t, v);
        j = k;
      } else {
        const [v, k] = this.value(j, depth);
        out.pos.push(v);
        j = Math.max(k, j + 1);
      }
    }
    return [null, j];
  }

  /** A list or tuple's items after its opener; null when it never closes. */
  private list(i: number, closer: string, depth: number): [Val[] | null, number] {
    const items: Val[] = [];
    let j = i;
    while (!this.stop(j)) {
      this.work.n++;
      const t = this.toks[j]!;
      if (this.is(j, closer)) return [items, j + 1];
      if (CLOSERS.has(t.t)) return [null, j];
      if (this.is(j, ",")) j++;
      else {
        const [v, k] = this.value(j, depth);
        items.push(v);
        j = Math.max(k, j + 1);
      }
    }
    return [null, j];
  }

  /** Past one expression: to the `,` or closer at its own depth, or the statement's end. */
  private skip(i: number): number {
    let depth = 0;
    let j = i;
    while (!this.stop(j)) {
      this.work.n++;
      const t = this.toks[j]!.t;
      if (this.toks[j]!.k === OP && (t === "(" || t === "[" || t === "{")) depth++;
      else if (this.toks[j]!.k === OP && CLOSERS.has(t)) {
        if (depth === 0) return j;
        depth--;
      } else if (depth === 0 && t === "," && this.toks[j]!.k === OP) return j;
      j++;
    }
    return j;
  }
}
