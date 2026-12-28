/**
 * The endpoints-node reader's routing (CODE-16): routers made by a framework constructor, the call chains
 * on a router (each call looked up in the per-framework table, `endpoints-node-frameworks.ts`), and a
 * registrar called with a router (`routes(app)`, `require('./routes')(app)`), a mount with no prefix.
 */
import type { Cursor, Range } from "./endpoints-node-cursor.ts";
import type { Emit } from "./endpoints-node-emit.ts";
import { CALL_CTORS, CALL_IMPORTS, CHAIN, type ChainCall, MEMBER_CTORS, NEW_CTORS, NEW_IMPORTS, REQUIRE_CALLS, type Step } from "./endpoints-node-frameworks.ts";
import { routerId } from "./endpoints-node-ids.ts";
import type { ModuleIndex } from "./endpoints-node-imports.ts";
import type { Scopes } from "./endpoints-node-scopes.ts";

const NOT_CALLS = new Set(["if", "while", "for", "switch", "catch", "return", "typeof", "await", "function", "new", "super", "constructor"]);

export class Routes {
  readonly c: Cursor;
  readonly path: string;
  readonly index: ModuleIndex;
  readonly scopes: Scopes;
  readonly emit: Emit;

  constructor(c: Cursor, path: string, index: ModuleIndex, scopes: Scopes, emit: Emit) {
    this.c = c;
    this.path = path;
    this.index = index;
    this.scopes = scopes;
    this.emit = emit;
  }

  /** What a mount argument names: a router, an imported router or plugin, `require('./x')`, `import('./x')`, `x.routes()`. */
  refArg(r: Range): string | null {
    const { c, index } = this;
    let { s, e } = r;
    if (e - s >= 4 && c.p(e - 1, ")") && c.p(e - 2, "(") && (c.id(e - 3) === "routes" || c.id(e - 3) === "middleware") && c.p(e - 4, ".")) e -= 4;
    const v = c.id(s);
    if (v === null) return null;
    if (e - s === 1) return this.scopes.routerOf(v) ?? index.importRef(v) ?? (index.plugins.has(v) || index.exportedLocals.has(v) ? routerId(this.path, v) : null);
    if (e - s === 3 && c.p(s + 1, ".") && c.id(s + 2) !== null) return index.importRef(v, c.id(s + 2)!);
    if ((v === "require" || v === "import") && c.p(s + 1, "(") && c.str(s + 2) !== null && c.p(s + 3, ")")) {
      if (e - s === 4) return index.refOf(c.str(s + 2)!, "default");
      if (e - s === 6 && c.p(s + 4, ".") && c.id(s + 5) !== null) return index.refOf(c.str(s + 2)!, c.id(s + 5)!);
    }
    return null;
  }
  /** Whether a range is an inline function (`async (…) => …`, `function (…) {…}`, `x => …`). */
  inlineFn(r: Range): boolean {
    const { c } = this;
    const v = c.id(r.s);
    return v === "async" || v === "function" || (v !== null && c.p(r.s + 1, "=>")) || (c.p(r.s, "(") && c.p(c.close(r.s) + 1, "=>"));
  }
  /** The handler a route call names: its last argument as a name, or an options object's `handler`. */
  handlerOf(args: Range[]): string | null {
    const last = args[args.length - 1];
    return this.c.dotted(last) ?? this.c.dotted(this.c.props(last)?.get("handler"));
  }

  /**
   * Follow a call chain on `router` from the `.` at `j`, each call by its handlers in the framework table.
   * `fresh` says a constructor made the router in this chain; `assigned` names what the chain is assigned
   * to, for a `basePath` on an existing app.
   */
  chain(router: string, j: number, fresh: boolean, assigned: string | null = null) {
    const { c } = this;
    let k = j;
    let named = assigned;
    const x: ChainCall & { args: Range[] } = {
      c,
      args: [],
      fresh,
      router,
      route: null,
      endpoints: (methods, paths, handler) => this.emit.endpoints(methods, paths, handler, x.router),
      mount: (prefix, child) => this.emit.mount(x.router, prefix, child),
      base: (prefix) => this.emit.base(x.router, prefix),
      ref: (r) => this.refArg(r),
      inlineFn: (r) => this.inlineFn(r),
      handlerOf: (args) => this.handlerOf(args),
      inline: () => routerId(this.path, `@${c.tok(k).start}`),
      based: () => {
        const id = named !== null ? this.scopes.addRouter(named) : routerId(this.path, `@${c.tok(k).start}`);
        named = null;
        return id;
      },
    };
    while (c.p(j, ".") || c.p(j, "?.")) {
      c.steps++;
      const m = c.id(j + 1);
      k = j + 2;
      if (c.p(k, "<")) k = c.skipTypeArgs(k);
      if (m === null || !c.p(k, "(") || c.close(k) < k) return;
      x.args = c.split(k, c.close(k));
      let step: Step = "skip";
      for (const handle of CHAIN.get(m) ?? []) {
        step = handle(x);
        if (step !== "skip") break;
      }
      if (step !== "go") return;
      j = c.close(k) + 1;
    }
  }

  /** A router name at `i` followed by `.`: its chain, named by an assignment just before it. */
  onRouter(i: number, router: string) {
    this.chain(router, i + 1, false, this.c.p(i - 1, "=") ? this.scopes.declName(i - 1) : null);
  }

  /** A registrar called with a router (`routes(app)`) at `i`: a mount with no prefix. */
  onCall(i: number, v: string) {
    const { c } = this;
    if (NOT_CALLS.has(v) || c.id(i - 1) === "function") return;
    const close = c.close(i + 1);
    const arg = c.id(i + 2);
    const parent = arg === null ? undefined : this.scopes.routerOf(arg);
    if (parent === undefined || !(c.p(i + 3, ",") || c.p(i + 3, ")")) || c.p(close + 1, "{")) return;
    this.emit.mount(parent, "", this.index.imports.has(v) ? this.index.importRef(v) : routerId(this.path, v));
  }

  /** `require('./routes')(app)` at the `require` at `i`: a mount of the module's default export with no prefix. */
  onRequireCall(i: number) {
    const { c } = this;
    const arg = c.id(i + 5);
    const parent = arg === null ? undefined : this.scopes.routerOf(arg);
    if (c.p(i + 4, "(") && parent !== undefined && (c.p(i + 6, ")") || c.p(i + 6, ","))) this.emit.mount(parent, "", this.index.refOf(c.str(i + 2)!, "default"));
  }

  /** Whether the import or bare name `name` is a framework constructor, called (`express()`) or with `new`. */
  isCtor(name: string, how: "call" | "new"): boolean {
    const imp = this.index.imports.get(name);
    if (!imp) return (how === "call" ? CALL_CTORS : NEW_CTORS).has(name);
    if (how === "call") return CALL_IMPORTS.get(imp.spec)?.(imp.name) ?? false;
    return NEW_IMPORTS.has(imp.spec);
  }

  /** A framework constructor at `k`: the index of its closing `)` and any prefix its options give, or null. */
  ctorAt(k: number): { end: number; base: string | null } | null {
    const { c } = this;
    const v = c.id(k);
    let open = -1;
    if (v === "new" && c.id(k + 1) !== null && this.isCtor(c.id(k + 1)!, "new")) open = c.p(k + 2, "<") ? c.skipTypeArgs(k + 2) : k + 2;
    else if (v === "require" && c.p(k + 1, "(") && c.p(k + 3, ")") && REQUIRE_CALLS.has(c.str(k + 2) ?? "")) {
      const member = MEMBER_CTORS.get(c.str(k + 2)!);
      open = member !== undefined && c.p(k + 4, ".") && c.id(k + 5) === member ? k + 6 : k + 4;
    } else if (v !== null && c.p(k + 1, ".") && c.id(k + 2) === MEMBER_CTORS.get(this.index.imports.get(v)?.spec ?? v)) open = k + 3;
    else if (v !== null && this.isCtor(v, "call")) open = k + 1;
    if (!c.p(open, "(") || c.close(open) < open) return null;
    const end = c.close(open);
    return { end, base: v === "new" ? c.strOf(c.props({ s: open + 1, e: end })?.get("prefix")) : null };
  }

  /** At an `=`: a router made by a constructor, with its own prefix if its options give one, and its chained calls. */
  onAssign(i: number) {
    const { c } = this;
    const name = this.scopes.declName(i);
    if (name === null) return;
    const ctor = this.ctorAt(c.id(i + 1) === "await" ? i + 2 : i + 1);
    if (!ctor) return;
    const id = this.scopes.addRouter(name);
    if (ctor.base !== null) this.emit.base(id, ctor.base);
    this.chain(id, ctor.end + 1, true);
  }
}
