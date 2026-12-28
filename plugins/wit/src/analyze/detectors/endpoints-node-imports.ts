/**
 * The endpoints-node reader's import and export index (CODE-16): what a file imports (ES `import`,
 * `require` and its members), whether it imports a server framework, the names it exports (ES exports,
 * `module.exports` and `exports.x`, `fp(plugin)` looked through) and the names it registers or wraps as
 * plugins, and the mount reference (`@<module>#<name>`) an imported name stands for. A relative specifier
 * is resolved against the file's folder with its extension dropped; a package, or a specifier over
 * `MAX_PATH` characters, names nothing.
 */
import type { Cursor } from "./endpoints-node-cursor.ts";
import { isServerModule, WRAPPERS } from "./endpoints-node-frameworks.ts";
import { MAX_PATH, moduleOf, nameOf, routerId } from "./endpoints-node-ids.ts";
import type { NodeExport } from "./endpoints-node.ts";

export type Import = { spec: string; name: string };

const DECL = new Set(["const", "let", "var"]);
/** Keywords that start a value rather than name one. */
const STARTS_VALUE = new Set(["function", "async", "class", "new", "await"]);

export class ModuleIndex {
  readonly c: Cursor;
  readonly path: string;
  readonly dir: string;
  readonly imports = new Map<string, Import>();
  /** Names exported (export name, local name), and names registered or wrapped as plugins. */
  readonly exported: [string, string][] = [];
  readonly exportedLocals = new Set<string>();
  readonly plugins = new Set<string>();
  server = false;

  constructor(c: Cursor, path: string, dir: string) {
    this.c = c;
    this.path = path;
    this.dir = dir;
  }

  /** Imports of a server framework, exports, and names registered or wrapped as plugins, before the main pass. */
  prepass() {
    const { c } = this;
    for (let i = 0; i < c.n; i++) {
      c.steps++;
      const v = c.id(i);
      if (v === null) continue;
      let spec: string | null = null;
      if (v === "from") spec = c.str(i + 1);
      else if (v === "import") spec = c.str(i + 1) ?? (c.p(i + 1, "(") ? c.str(i + 2) : null);
      else if (v === "require" && c.p(i + 1, "(")) spec = c.str(i + 2);
      if (spec !== null && isServerModule(spec)) this.server = true;
      if (c.dotBefore(i)) {
        if (v === "register" && c.p(i + 1, "(") && c.id(i + 2) !== null) this.plugins.add(c.id(i + 2)!);
        continue;
      }
      if (this.wrapped(i)) this.plugins.add(c.id(i + 2)!);
      if (v === "module" && c.p(i + 1, ".") && c.id(i + 2) === "exports") {
        if (c.p(i + 3, "=")) this.exportOf("default", i + 4);
        else if (c.p(i + 3, ".") && c.id(i + 4) !== null && c.p(i + 5, "=")) this.namedExport(c.id(i + 4)!, i + 6);
      } else if (v === "exports" && c.p(i + 1, ".") && c.id(i + 2) !== null && c.p(i + 3, "=")) this.namedExport(c.id(i + 2)!, i + 4);
      else if (v === "export") {
        const w = c.id(i + 1);
        if (w === "default") this.exportOf("default", i + 2);
        else if (w !== null && DECL.has(w) && c.id(i + 2) !== null) this.exportLocal(c.id(i + 2)!, c.id(i + 2)!);
        else if (w === "function" || (w === "async" && c.id(i + 2) === "function")) {
          const name = c.id(w === "async" ? i + 3 : i + 2);
          if (name !== null) this.exportLocal(name, name);
        } else if (c.p(i + 1, "{") && c.id(c.close(i + 1) + 1) !== "from") {
          for (const part of c.split(i + 1, c.close(i + 1))) {
            const local = c.id(part.s);
            const as = c.id(part.s + 1) === "as" ? c.id(part.s + 2) : local;
            if (local !== null && as !== null) this.exportLocal(as, local);
          }
        }
      }
    }
  }

  /** Whether token `k` is a plugin wrapper around one name (`fp(plugin)`, `fp(plugin, opts)`). */
  wrapped(k: number): boolean {
    const { c } = this;
    return WRAPPERS.has(c.id(k) ?? "") && c.p(k + 1, "(") && c.id(k + 2) !== null && (c.p(k + 3, ")") || c.p(k + 3, ","));
  }
  /** `module.exports = …` or `export default …` at `k`: a name, `fp(name)`, an object of names, or an inline value (`default`). */
  exportOf(name: string, k: number) {
    const { c } = this;
    const v = c.id(k);
    if (this.wrapped(k)) return this.exportLocal(name, c.id(k + 2)!);
    if (v !== null && this.plainName(k)) return this.exportLocal(name, v);
    const props = c.p(k, "{") ? c.props({ s: k, e: c.close(k) + 1 }) : null;
    if (props) {
      for (const [key, r] of props) if (r.e - r.s === 1 && c.id(r.s) !== null) this.exportLocal(key, c.id(r.s)!);
      return;
    }
    this.exportLocal(name, "default");
  }
  /** `exports.name = …` at `k`: the name assigned, or the export's own name for an inline value. */
  namedExport(name: string, k: number) {
    const v = this.c.id(k);
    this.exportLocal(name, v !== null && this.plainName(k) ? v : name);
  }
  exportLocal(name: string, local: string) {
    this.exported.push([name, local]);
    this.exportedLocals.add(local);
  }
  /** Whether token `k` is a lone name (not called, not a member chain, not a keyword that starts a value). */
  plainName(k: number) {
    const { c } = this;
    const v = c.id(k);
    return v !== null && !STARTS_VALUE.has(v) && !c.p(k + 1, "(") && !c.p(k + 1, ".") && !c.p(k + 1, "=>") && !c.p(k + 1, "?.");
  }
  /** The file's exports of the routers in `known`, names cut to `MAX_NAME`. */
  exportsOf(known: Set<string>): NodeExport[] {
    const out: NodeExport[] = [];
    for (const [name, local] of this.exported) {
      const router = routerId(this.path, local);
      if (known.has(router)) out.push({ name: nameOf(name), router });
    }
    return out;
  }

  /** A relative module specifier resolved against this file's folder, extension dropped; null for a package or an over-long specifier. */
  module(spec: string): string | null {
    if ((!spec.startsWith("./") && !spec.startsWith("../")) || spec.length > MAX_PATH) return null;
    const parts: string[] = this.dir ? this.dir.split("/") : [];
    for (const seg of spec.split("/")) {
      this.c.steps++;
      if (seg === "..") parts.pop();
      else if (seg !== "." && seg !== "") parts.push(seg);
    }
    return moduleOf(parts.join("/"));
  }
  refOf(spec: string, name: string): string | null {
    const mod = this.module(spec);
    return mod === null ? null : `@${routerId(mod, name)}`;
  }
  /** The mount reference of an imported name, or of one of its members. */
  importRef(name: string, member?: string): string | null {
    const imp = this.imports.get(name);
    if (!imp) return null;
    if (member !== undefined) return this.refOf(imp.spec, member);
    return imp.name === "*" ? null : this.refOf(imp.spec, imp.name);
  }

  /** An ES `import` at `i`: default, namespace and named imports (type-only ones left out). */
  onImport(i: number) {
    const { c } = this;
    let k = i + 1;
    if (c.id(k) === "type" && (c.id(k + 1) !== null || c.p(k + 1, "{"))) return;
    const names: [string, string][] = [];
    if (c.id(k) !== null && c.id(k) !== "from") names.push([c.id(k++)!, "default"]);
    if (c.p(k, ",")) k++;
    if (c.p(k, "*") && c.id(k + 1) === "as" && c.id(k + 2) !== null) {
      names.push([c.id(k + 2)!, "*"]);
      k += 3;
    }
    if (c.p(k, "{") && c.close(k) > k) {
      for (const part of c.split(k, c.close(k))) {
        const s = c.id(part.s) === "type" && part.e - part.s > 1 ? part.s + 1 : part.s;
        const orig = c.id(s);
        const local = c.id(s + 1) === "as" ? c.id(s + 2) : orig;
        if (orig !== null && local !== null) names.push([local, orig]);
      }
      k = c.close(k) + 1;
    }
    const spec = c.id(k) === "from" ? c.str(k + 1) : null;
    if (spec !== null) for (const [local, name] of names) this.imports.set(local, { spec, name });
  }

  /** `const x = require('m')`, `.name`, and `const { a, b: c } = require('m')` at the `require` at `i`. */
  onRequire(i: number) {
    const { c } = this;
    const spec = c.str(i + 2)!;
    const member = !c.p(i + 4, ".") ? "default" : c.id(i + 5) !== null && !c.p(i + 6, "(") ? c.id(i + 5) : null;
    if (c.p(i - 1, "=") && c.id(i - 2) !== null && !c.dotBefore(i - 2) && !c.p(i + 4, "(")) {
      if (member !== null) this.imports.set(c.id(i - 2)!, { spec, name: member });
    } else if (c.p(i - 1, "=") && c.p(i - 2, "}") && c.close(i - 2) >= 0) {
      for (const part of c.split(c.close(i - 2), i - 2)) {
        const orig = c.id(part.s);
        const local = c.p(part.s + 1, ":") ? c.id(part.s + 2) : orig;
        if (orig !== null && local !== null) this.imports.set(local, { spec, name: orig });
      }
    }
  }
}
