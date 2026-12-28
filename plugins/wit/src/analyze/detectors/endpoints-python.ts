/**
 * Python endpoints (CODE-17, plan §5 Detectors): FastAPI, Flask and Django routes, with the prefixes
 * their routers, blueprints and URLconfs are mounted at, as endpoints keyed `<METHOD> <resolved path>`.
 *
 * Each file is read on its own into facts (`endpoints-python-read.ts`); a project's facts then resolve,
 * names first (`Names`), then the apps' mount graph (`appEndpoints`, one `AppFramework` row per
 * framework) and Django's URLconfs (`djangoEndpoints`), the last two over the same `dag` walk:
 *
 * - **Names** go through imports (re-exports, `import a.b as c`, a submodule imported from its package)
 *   to an app, a path-like constant or a module, in at most 8 hops.
 * - **FastAPI and Flask.** Apps and routers are nodes and `include_router` and `register_blueprint`
 *   edges (FastAPI: the parent's prefix, the mount's, then the router's own; Flask: the parent's, then
 *   the mount's `url_prefix` or else the blueprint's own). An app is always a root, as is a router or
 *   blueprint no app mounts (at its own prefix). A depth-first walk from the roots drops back edges, so
 *   a cycle is cut, and each node keeps at most 32 prefixes. A route's receiver must be an app whose
 *   framework has the verb (`route` is Flask's, `api_route` and `trace` FastAPI's).
 * - **Django.** Each URLconf list is a node and each `include()` an edge carrying its template; the
 *   roots are the `urlpatterns` of files no other file includes. Lists are reached depth first, and
 *   their endpoints are given in that order, each method `ANY`.
 *
 * Paths join with one slash, lead with `/`, and write every parameter `{name}` (Flask's and Django's
 * `<conv:name>`, FastAPI's `{name:conv}`, a Django regex's named groups). What can't be read (an
 * f-string with fields, a computed prefix, a name that resolves to nothing) gives nothing rather than a
 * guess. Pure, linear in the input and never throwing; it keeps only names, methods, templates and lines.
 */
import type { Work } from "../code/tokenize.ts";
import { type PyApp, type PyAppKind, type PyFacts, type PyMount, type PyStr, type PyUrl, readPythonFile } from "./endpoints-python-read.ts";

export { type PyFacts, readPythonFile } from "./endpoints-python-read.ts";

export type PyFramework = "fastapi" | "flask" | "django";
export type PyEndpoint = { framework: PyFramework; method: string; path: string; template: string; handler: string; file: string; line: number };

const DEFAULT_GET = new Set(["route", "api_route", "add_api_route", "add_url_rule"]);
const MAX_PREFIXES = 32;
const MAX_HOPS = 8;

/** `a` and `b` joined with one slash between them. */
function join(a: string, b: string): string {
  if (!b) return a;
  if (!a) return b;
  const as = a.endsWith("/");
  const bs = b.startsWith("/");
  return as && bs ? a + b.slice(1) : as || bs ? a + b : `${a}/${b}`;
}

/** Route parts joined with one slash between each, leading with `/`. */
export function routePath(parts: string[]): string {
  const p = parts.reduce(join, "");
  return p.startsWith("/") ? p : `/${p}`;
}

/** Past a regex group's body from `k` (just inside its `(`) to after its `)`, or `end`. */
function skipGroup(s: string, k: number, end: number): number {
  let depth = 1;
  let inClass = false;
  while (k < end) {
    const c = s[k]!;
    if (c === "\\") k++;
    else if (inClass) inClass = c !== "]";
    else if (c === "[") inClass = true;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return k + 1;
    k++;
  }
  return end;
}

/** A Django regex as its literal text: anchors dropped, escapes undone, named groups as `{name}`. */
function fromRegex(s: string): string {
  let i = s.startsWith("^") ? 1 : 0;
  let end = s.length;
  if (end > i && s[end - 1] === "$" && s[end - 2] !== "\\") end--;
  let out = "";
  while (i < end) {
    const c = s[i]!;
    if (c === "\\" && i + 1 < end) {
      const d = s[i + 1]!;
      out += /[A-Za-z0-9]/.test(d) ? c + d : d;
      i += 2;
    } else if (s.startsWith("(?P<", i)) {
      const gt = s.indexOf(">", i + 4);
      if (gt < 0) return out + s.slice(i, end);
      out += `{${s.slice(i + 4, gt)}}`;
      i = skipGroup(s, gt + 1, end);
    } else (out += c), i++;
  }
  return out;
}

/** A template with every parameter written `{name}`; a Django regex first read as its literal text. */
export function normalizeTemplate(raw: string, regex: boolean): string {
  const s = regex ? fromRegex(raw) : raw;
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    const close = c === "<" ? ">" : c === "{" ? "}" : "";
    const j = close ? s.indexOf(close, i + 1) : -1;
    if (close && j < 0) return out + s.slice(i);
    if (!close) (out += c), i++;
    else {
      const inner = s.slice(i + 1, j);
      out += `{${c === "<" ? inner.slice(inner.lastIndexOf(":") + 1) : inner.split(":")[0]}}`;
      i = j + 1;
    }
  }
  return out;
}

/** Each endpoint's `<METHOD> <resolved path>`, once each, in order. */
export function pythonEndpointKeys(endpoints: PyEndpoint[]): string[] {
  return [...new Set(endpoints.map((e) => `${e.method} ${e.path}`))];
}

/** A project's endpoints from its files' text. Anything that isn't a list of `{ path, text }` strings reads as nothing. */
export function readPythonEndpoints(files: { path: string; text: string }[], opts: { work?: Work } = {}): PyEndpoint[] {
  if (!Array.isArray(files)) return [];
  const work = opts.work ?? { n: 0 };
  const facts = files.filter((f) => typeof f?.path === "string" && typeof f.text === "string").map((f) => readPythonFile(f.path, f.text, { work }));
  return resolvePythonEndpoints(facts, { work });
}

type Index = { at: number; f: PyFacts; apps: Map<string, PyApp>; consts: Map<string, string>; imports: Map<string, { module: string; name: string | null }>; lists: Map<string, PyUrl[]> };
type Target = { app: PyApp; ix: Index } | { value: string } | { module: Index } | null;

const fill = <V>(m: Map<string, V>, k: string, v: V) => (m.has(k) ? m : m.set(k, v));

/** Resolves a project's facts (from `readPythonFile`) into endpoints: FastAPI's and Flask's, then Django's. */
export function resolvePythonEndpoints(facts: PyFacts[], opts: { work?: Work } = {}): PyEndpoint[] {
  const names = new Names(facts, opts.work ?? { n: 0 });
  return [...appEndpoints(names), ...djangoEndpoints(names)];
}

/** A project's files by module, and what a name in one of them is. */
class Names {
  readonly ix: Index[];
  readonly work: Work;
  private byModule = new Map<string, Index>();
  private bySuffix = new Map<string, Index>();

  constructor(facts: PyFacts[], work: Work) {
    this.work = work;
    this.ix = facts.map((f, at) => {
      const ix: Index = { at, f, apps: new Map(), consts: new Map(), imports: new Map(), lists: new Map() };
      for (const a of f.apps) fill(ix.apps, a.name, a);
      for (const c of f.consts) fill(ix.consts, c.name, c.value);
      for (const m of f.imports) ix.imports.set(m.local, m);
      for (const u of f.urls) (ix.lists.get(u.list) ?? ix.lists.set(u.list, []).get(u.list)!).push(u);
      work.n += 1 + f.apps.length + f.consts.length + f.imports.length + f.urls.length;
      return ix;
    });
    for (const ix of this.ix) {
      const segs = ix.f.module.split(".");
      fill(this.byModule, ix.f.module, ix);
      for (let k = 1; k < segs.length; k++) fill(this.bySuffix, segs.slice(k).join("."), ix);
    }
  }

  fileOf(module: string): Index | undefined {
    return this.byModule.get(module) ?? this.bySuffix.get(module);
  }

  /** What a dotted name in `ix` is: an app, a constant's value or a module, through imports. */
  resolve(ix: Index, dotted: string, hops = 0): Target {
    this.work.n++;
    if (hops > MAX_HOPS) return null;
    const [head, ...rest] = dotted.split(".");
    const app = ix.apps.get(head!);
    const value = ix.consts.get(head!);
    if (app || value !== undefined) return rest.length ? null : app ? { app, ix } : { value: value! };
    const imp = ix.imports.get(head!);
    if (!imp) return null;
    if (imp.name === null) return this.walk(imp.module, rest, hops);
    const from = this.fileOf(imp.module);
    if (from && from !== ix && (from.apps.has(imp.name) || from.consts.has(imp.name) || from.imports.has(imp.name))) {
      const r = this.resolve(from, [imp.name, ...rest].join("."), hops + 1);
      if (r) return r;
    }
    return this.walk(`${imp.module}.${imp.name}`, rest, hops);
  }

  /** `module` then `rest`: submodules while there are files for them, then a name in the last one. */
  private walk(module: string, rest: string[], hops: number): Target {
    let m = module;
    let k = 0;
    while (k < rest.length && this.fileOf(`${m}.${rest[k]}`)) (this.work.n++, (m = `${m}.${rest[k++]}`));
    const ix = this.fileOf(m);
    if (!ix) return null;
    return k === rest.length ? { module: ix } : this.resolve(ix, rest.slice(k).join("."), hops + 1);
  }

  /** A `PyStr`'s text: as written, or the constant a name resolves to; null when it can't be read. */
  str(ix: Index, s: PyStr): string | null {
    if (typeof s === "string") return s;
    const t = s.ref ? this.resolve(ix, s.ref) : null;
    return t && "value" in t ? t.value : null;
  }

  appOf(ix: Index, dotted: string): { app: PyApp; ix: Index } | null {
    const t = this.resolve(ix, dotted);
    return t && "app" in t ? t : null;
  }
}

// ------------------------------------------------------------ FastAPI and Flask

/**
 * What a framework of apps and routers is: its root and mountable kinds, the verbs its routes may use,
 * the call that mounts, and where a child mounted at `prefix` (undefined when the mount names none)
 * under a parent at `base` is, given the child's own prefix (null when it can't be read).
 */
type AppFramework = {
  label: "fastapi" | "flask";
  root: PyAppKind;
  child: PyAppKind;
  verbs: Set<string>;
  mount: PyMount["verb"];
  under: (base: string, prefix: string | undefined, own: string | null) => string | null;
};

const FRAMEWORKS: AppFramework[] = [
  {
    label: "fastapi",
    root: "fastapi",
    child: "apirouter",
    verbs: new Set(["get", "post", "put", "delete", "patch", "options", "head", "trace", "api_route", "add_api_route"]),
    mount: "include_router",
    // The parent's prefix, the mount's, then the router's own.
    under: (base, prefix, own) => (own === null ? null : join(join(base, prefix ?? ""), own)),
  },
  {
    label: "flask",
    root: "flask",
    child: "blueprint",
    verbs: new Set(["get", "post", "put", "delete", "patch", "route", "add_url_rule"]),
    mount: "register_blueprint",
    // The parent's prefix, then the mount's url_prefix or else the blueprint's own.
    under: (base, prefix, own) => (prefix !== undefined ? join(base, prefix) : own === null ? null : join(base, own)),
  },
];
const BY_KIND = new Map(FRAMEWORKS.flatMap((fw) => [[fw.root, fw] as const, [fw.child, fw] as const]));
const BY_MOUNT = new Map(FRAMEWORKS.map((fw) => [fw.mount, fw] as const));

type Node = { ix: Index; app: PyApp; fw: AppFramework; own: string | null };
type Edge = { to: number; back?: boolean; prefix: string | null | undefined };

/** FastAPI's and Flask's endpoints: apps and routers are nodes, mounts edges, and each route is at every prefix its receiver is mounted at. */
function appEndpoints(names: Names): PyEndpoint[] {
  const nodes: Node[] = [];
  const id = new Map<PyApp, number>();
  for (const ix of names.ix)
    for (const app of ix.apps.values()) {
      id.set(app, nodes.length);
      nodes.push({ ix, app, fw: BY_KIND.get(app.kind)!, own: app.prefix === null ? "" : names.str(ix, app.prefix) });
    }
  const out: Edge[][] = nodes.map(() => []);
  const mounted = new Set<number>();
  for (const ix of names.ix)
    for (const m of ix.f.mounts) {
      const parent = names.appOf(ix, m.parent);
      const child = names.appOf(ix, m.child);
      const fw = BY_MOUNT.get(m.verb)!;
      if (!parent || !child || child.app.kind !== fw.child || BY_KIND.get(parent.app.kind) !== fw) continue;
      const to = id.get(child.app)!;
      mounted.add(to);
      out[id.get(parent.app)!]!.push({ to, prefix: m.prefix === null ? undefined : names.str(ix, m.prefix) });
    }
  const roots = nodes.map((n, i) => i).filter((i) => nodes[i]!.fw.root === nodes[i]!.app.kind || !mounted.has(i));
  const { order } = dag(nodes.length, out, roots, names.work);
  const bases: string[][] = nodes.map(() => []);
  for (const r of roots) if (nodes[r]!.own !== null) bases[r]!.push(nodes[r]!.own!);
  for (const u of order)
    for (const e of out[u]!) {
      if (e.back || e.prefix === null) continue;
      const { fw, own } = nodes[e.to]!;
      for (const b of bases[u]!) {
        const p = fw.under(b, e.prefix, own);
        if (p !== null) add(bases[e.to]!, p, names.work);
      }
    }
  const eps: PyEndpoint[] = [];
  for (const ix of names.ix)
    for (const r of ix.f.routes) {
      const t = names.appOf(ix, r.receiver);
      if (!t) continue;
      const fw = BY_KIND.get(t.app.kind)!;
      const template = fw.verbs.has(r.verb) ? names.str(ix, r.template) : null;
      if (template === null) continue;
      const methods = DEFAULT_GET.has(r.verb) ? (r.methods ?? ["GET"]) : [r.verb.toUpperCase()];
      const local = normalizeTemplate(template, false);
      for (const b of bases[id.get(t.app)!]!)
        for (const method of methods) {
          names.work.n++;
          eps.push({ framework: fw.label, method, path: routePath([normalizeTemplate(b, false), local]), template: local, handler: r.handler, file: ix.f.file, line: r.line });
        }
    }
  return eps;
}

/**
 * A depth-first walk from `roots` (iterative; no root has an edge into it, so each starts new), dropping edges back to a node on the walk's stack:
 * `pre` is the nodes in the order first reached and `order` a topological order of the edges kept
 * (the reverse of the order finished). An edge back to the stack is marked `back`.
 */
function dag(n: number, out: { to: number; back?: boolean }[][], roots: number[], work: Work): { pre: number[]; order: number[] } {
  const state = new Uint8Array(n); // 0 new, 1 on the stack, 2 done
  const pre: number[] = [];
  const post: number[] = [];
  for (const r of roots) {
    const stack: [number, number][] = [[r, 0]];
    state[r] = 1;
    pre.push(r);
    while (stack.length) {
      work.n++;
      const top = stack[stack.length - 1]!;
      const [u, k] = top;
      if (k === out[u]!.length) {
        stack.pop();
        state[u] = 2;
        post.push(u);
        continue;
      }
      const e = out[u]![k]!;
      top[1]++;
      if (state[e.to] === 1) e.back = true;
      else if (state[e.to] === 0) (state[e.to] = 1), pre.push(e.to), stack.push([e.to, 0]);
    }
  }
  return { pre, order: post.reverse() };
}

// ------------------------------------------------------------ Django

/** Django's endpoints: each URLconf list is a node and each `include()` an edge carrying its template. */
function djangoEndpoints(names: Names): PyEndpoint[] {
  type DNode = { ix: Index; list: string; entries: PyUrl[] };
  const nodes: DNode[] = [];
  const id = new Map<string, number>();
  const node = (ix: Index, list: string) => {
    const key = `${ix.at}\0${list}`;
    if (!id.has(key)) (id.set(key, nodes.length), nodes.push({ ix, list, entries: ix.lists.get(list)! }));
    return id.get(key)!;
  };
  const target = (ix: Index, inc: NonNullable<PyUrl["include"]>): Index | string | null => {
    if ("list" in inc) return ix.lists.has(inc.list) ? inc.list : null;
    if ("ref" in inc && ix.lists.has(inc.ref)) return inc.ref;
    const t = "ref" in inc ? names.resolve(ix, inc.ref) : { module: names.fileOf(inc.module) };
    return t && "module" in t && t.module?.lists.has("urlpatterns") ? t.module : null;
  };
  const template = (ix: Index, u: PyUrl): string | null => {
    const s = names.str(ix, u.template);
    return s === null ? null : normalizeTemplate(s, u.regex);
  };
  const included = new Set<Index>();
  for (const ix of names.ix)
    for (const u of ix.f.urls) {
      const t = u.include ? target(ix, u.include) : null;
      if (t && typeof t !== "string" && t !== ix) included.add(t);
    }
  const roots = names.ix.filter((ix) => ix.lists.has("urlpatterns") && !included.has(ix)).map((ix) => node(ix, "urlpatterns"));
  const out: { to: number; back?: boolean; template: string | null }[][] = [];
  for (let i = 0; i < nodes.length; i++) {
    const { ix, entries } = nodes[i]!;
    out[i] = [];
    for (const u of entries) {
      names.work.n++;
      const t = u.include ? target(ix, u.include) : null;
      if (t !== null) out[i]!.push({ to: typeof t === "string" ? node(ix, t) : node(t, "urlpatterns"), template: template(ix, u) });
    }
  }
  const { pre, order } = dag(nodes.length, out, roots, names.work);
  const bases: string[][] = nodes.map(() => []);
  for (const r of roots) bases[r]!.push("");
  for (const u of order) for (const e of out[u]!) if (!e.back && e.template !== null) for (const b of bases[u]!) add(bases[e.to]!, join(b, e.template), names.work);
  const eps: PyEndpoint[] = [];
  for (const i of pre)
    for (const u of nodes[i]!.entries) {
      const t = u.include ? null : template(nodes[i]!.ix, u);
      if (t === null) continue;
      for (const b of bases[i]!) {
        names.work.n++;
        eps.push({ framework: "django", method: "ANY", path: routePath([b, t]), template: t, handler: u.view ?? "", file: nodes[i]!.ix.f.file, line: u.line });
      }
    }
  return eps;
}

/** `p` added to `list` unless it is there or the list is full. */
function add(list: string[], p: string, work: Work) {
  work.n += 1 + list.length;
  if (list.length < MAX_PREFIXES && !list.includes(p)) list.push(p);
}
