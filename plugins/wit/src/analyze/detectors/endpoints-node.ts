/**
 * The endpoints-node detector (CODE-16, plan §5 Detectors): pure, linear in its input and never
 * throwing. From one JavaScript or TypeScript file's tokens (`endpoints-node-lexer.ts`) it reads:
 *
 * - **Endpoints**: method, router-local template, handler name and router, for Express, Fastify, Hono,
 *   Koa (`@koa/router`, `koa-router`) and NestJS. A route call counts only on a router: a variable a
 *   framework constructor made (`express()`, `express.Router()`, `Router()`, `fastify()`, `new Hono()`,
 *   `new Koa()`, `new Router()`, `require('express')()`), a Hono app's `basePath`, or the first parameter
 *   of a plugin or registrar function (`endpoints-node-scopes.ts`). It reads shorthand methods (`get`…`all`,
 *   Koa's `del`, Koa's named routes), Express `route(path)` chains, Fastify `route({method, url})` and
 *   option objects, Hono `on(methods, paths)` and chained calls, path arrays, and Nest's method decorators
 *   in a `@Controller` class (`endpoints-node-nest.ts`).
 * - **Mounts** (`parent`, `prefix`, `child`): `use(prefix?, …routers)`, Koa `use(child.routes())`,
 *   `register(plugin, {prefix})`, Hono `route(prefix, app)` and `basePath` on an existing app (assigned or
 *   chained inline, the chain going on on the router at that prefix), `@Controller(prefix)` (whose parent
 *   is `nest:<folder>`, the file's folder), and a registrar called with a router (`routes(app)`,
 *   `require('./routes')(app)`). A child in another file is `@<module>#<export>`, its module resolved
 *   against this file's path, extension dropped (`endpoints-node-imports.ts`).
 * - **Bases** (a router's own prefix): Koa `new Router({prefix})` and `prefix()`, Hono `basePath` on a new
 *   app, and Nest's `setGlobalPrefix` (on `nest:<folder>`).
 * - **Exports**: which routers this file exports, and under what name (`default` included).
 *
 * What each framework's constructors and chained calls mean is one table, `endpoints-node-frameworks.ts`;
 * the calls on a router are followed by `endpoints-node-chain.ts`. A router's id is `<path>#<name>`,
 * `<path>#default` for a default-exported plugin, and `<path>#@<offset>` for a plugin registered inline or
 * a Hono `basePath` chained on an existing app (`endpoints-node-ids.ts`). Only methods, route templates and
 * names are kept: a path is a string literal, never a URL, at most 256 characters, a name at most 128; a
 * route call gives at most 16 methods by 32 paths, each a counted step (`endpoints-node-emit.ts`), and an
 * import specifier over 256 characters names nothing.
 */
import { Routes } from "./endpoints-node-chain.ts";
import { Cursor } from "./endpoints-node-cursor.ts";
import { Emit } from "./endpoints-node-emit.ts";
import { ModuleIndex } from "./endpoints-node-imports.ts";
import { lexJs, type Work } from "./endpoints-node-lexer.ts";
import { Nest } from "./endpoints-node-nest.ts";
import { Scopes } from "./endpoints-node-scopes.ts";

export type { Work };
export type NodeEndpoint = { method: string; path: string; handler: string | null; router: string };
export type NodeMount = { parent: string; prefix: string; child: string };
export type NodeBase = { router: string; prefix: string };
export type NodeExport = { name: string; router: string };
export type NodeRead = { endpoints: NodeEndpoint[]; mounts: NodeMount[]; bases: NodeBase[]; exports: NodeExport[] };

const empty = (): NodeRead => ({ endpoints: [], mounts: [], bases: [], exports: [] });

/** Read one file's endpoints, mounts, bases and exports; `opts.path` names the file, `opts.work.n` counts steps. */
export function readEndpointsNode(text: string, opts: { path?: string; work?: Work } = {}): NodeRead {
  const out = empty();
  if (typeof text !== "string") return out;
  const path = typeof opts.path === "string" ? opts.path : "";
  const c = new Cursor(lexJs(text, opts));
  read(c, path, out);
  if (opts.work) opts.work.n += c.steps;
  return out;
}

/** One pass over the tokens after the import and export prepass, each token handed to the module that reads it. */
function read(c: Cursor, path: string, out: NodeRead) {
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const emit = new Emit(c, out);
  const index = new ModuleIndex(c, path, dir);
  const scopes = new Scopes(c, path, index);
  const routes = new Routes(c, path, index, scopes, emit);
  const nest = new Nest(c, path, dir, emit, scopes.known);
  /** The brackets open at the current token, innermost last. */
  const open: number[] = [];
  index.prepass();
  for (let i = 0; i < c.n; i++) {
    c.steps++;
    scopes.leave(i);
    nest.leave(i);
    const t = c.toks[i]!;
    if (t.kind === "punct") {
      if (c.close(i) > i) open.push(i);
      else if (open.length && c.close(i) === open[open.length - 1]) open.pop();
      if (t.value === "=") routes.onAssign(i);
      else if (t.value === "=>") scopes.onArrow(i, open[open.length - 1]);
      else if (t.value === "@") nest.onDecorator(i, open[open.length - 1]);
    } else if (t.kind === "ident") onName(i, t.value);
  }
  out.exports.push(...index.exportsOf(scopes.known));

  function onName(i: number, v: string) {
    if (v === "import" && !c.dotBefore(i) && !c.p(i + 1, "(")) return index.onImport(i);
    if (v === "require" && !c.dotBefore(i) && c.p(i + 1, "(") && c.str(i + 2) !== null && c.p(i + 3, ")")) {
      index.onRequire(i);
      return routes.onRequireCall(i);
    }
    if (v === "function") return scopes.onFunction(i);
    if (v === "setGlobalPrefix" && c.dotBefore(i) && c.p(i + 1, "(")) return nest.onGlobalPrefix(i);
    if (c.dotBefore(i)) return;
    const router = scopes.routerOf(v);
    if (router !== undefined && (c.p(i + 1, ".") || c.p(i + 1, "?."))) return routes.onRouter(i, router);
    if (c.p(i + 1, "(")) routes.onCall(i, v);
  }
}
