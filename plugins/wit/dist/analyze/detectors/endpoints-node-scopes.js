/**
 * The endpoints-node reader's names and scopes (CODE-16): which names are routers in this file, and where.
 * A router made by a constructor is the file's for good; the first parameter of a plugin or registrar
 * function is a router only inside that function's body (typed as a router, passed to `register`, or
 * exported or registered in a file that imports a server framework or with a parameter named `app`,
 * `router`, `server`, `fastify` or `instance`), shadowing any outer router of the same name there.
 */
                                                         
import { ROUTER_TYPES, WRAPPERS } from "./endpoints-node-frameworks.js";
import { REACH, routerId } from "./endpoints-node-ids.js";
                                                               

const ROUTER_PARAMS = new Set(["app", "router", "server", "fastify", "instance"]);
const DECL = new Set(["const", "let", "var"]);
/** Punctuation a declaration's name and type never hold, so a look back for `const` stops there. */
const ENDS_DECL = new Set([";", "{", "}", "(", ")", ",", "=", "=>"]);

export class Scopes {
           c        ;
           path        ;
           index             ;
  /** Routers made in the file, by name; parameters bound as routers, innermost last; and where each binding ends. */
           routers = new Map                ();
           bound = new Map                  ();
           scopes                                  = [];
  /** Every router id the file defines. */
           known = new Set        ();

  constructor(c        , path        , index             ) {
    this.c = c;
    this.path = path;
    this.index = index;
  }

  /** Drop the bindings whose function body ended before token `i`. */
  leave(i        ) {
    while (this.scopes.length && this.scopes[this.scopes.length - 1] .end < i) {
      const s = this.scopes.pop() ;
      this.bound.get(s.name) .pop();
    }
  }
  routerOf(name        )                     {
    const b = this.bound.get(name);
    return b?.length ? b[b.length - 1] : this.routers.get(name);
  }
  addRouter(name        )         {
    const id = routerId(this.path, name);
    this.routers.set(name, id);
    this.known.add(id);
    return id;
  }

  /** The name a declaration or assignment ending at the `=` at `i` gives (`const a: T = …`, `a = …`). */
  declName(i        )                {
    const { c } = this;
    for (let j = i - 1; j >= 0 && j >= i - REACH; j--) {
      c.steps++;
      const v = c.id(j);
      if (v !== null && DECL.has(v)) return c.id(j + 1);
      if (c.tok(j).kind === "punct" && ENDS_DECL.has(c.tok(j).value)) break;
    }
    return c.id(i - 1) !== null && !c.dotBefore(i - 1) && !c.p(i - 2, ":") ? c.id(i - 1) : null;
  }

  /** At `=>`: an arrow function whose first parameter may be a router; `top` is the innermost open bracket. */
  onArrow(k        , top                    ) {
    const { c } = this;
    let s = k - 1;
    let param = c.id(s);
    let type                = null;
    if (param === null) {
      let close = k - 1;
      while (close > k - REACH && close >= 0 && !c.p(close, ")")) close--;
      s = c.p(close, ")") ? c.close(close) : -1;
      if (s < 0) return;
      param = c.id(s + 1);
      type = c.p(s + 2, ":") && !c.p(s + 4, ".") ? c.id(s + 3) : null;
    }
    if (c.id(s - 1) === "async") s--;
    const end = c.p(k + 1, "{") ? c.close(k + 1) : top === undefined ? c.n : c.close(top);
    this.bindFunction(s, param, type, end < 0 ? c.n : end, null);
  }

  /** At `function`: a function whose first parameter may be a router. */
  onFunction(i        ) {
    const { c } = this;
    let j = i + 1;
    if (c.p(j, "*")) j++;
    const own = c.id(j);
    if (own !== null) j++;
    const close = c.close(j);
    if (!c.p(j, "(") || close < j) return;
    let b = close + 1;
    while (!c.p(b, "{") && b < close + REACH && b < c.n) b++;
    if (!c.p(b, "{")) return;
    const end = c.close(b);
    this.bindFunction(c.id(i - 1) === "async" ? i - 1 : i, c.id(j + 1), c.p(j + 2, ":") && !c.p(j + 4, ".") ? c.id(j + 3) : null, end < 0 ? c.n : end, own);
  }

  /**
   * Where a function starting at `s` sits: passed to `register` (an inline plugin), the default export, or
   * named by an assignment (`const x = …`, `exports.x = …`); a plugin wrapper around it is looked through.
   */
  contextOf(s        )                                                   {
    const { c } = this;
    let q = s - 1;
    if (c.p(q, "(") && WRAPPERS.has(c.id(q - 1) ?? "") && !c.dotBefore(q - 1)) q -= 2;
    if (c.p(q, "(") && c.id(q - 1) === "register" && c.dotBefore(q - 1)) return { register: routerId(this.path, `@${c.tok(q).start}`), name: null };
    if (c.id(q) === "default" && c.id(q - 1) === "export") return { register: null, name: "default" };
    if (!c.p(q, "=")) return { register: null, name: null };
    if (c.id(q - 1) === "exports" && c.p(q - 2, ".") && c.id(q - 3) === "module") return { register: null, name: "default" };
    if (c.id(q - 1) !== null && c.p(q - 2, ".") && c.id(q - 3) === "exports") return { register: null, name: c.id(q - 1) };
    return { register: null, name: this.declName(q) };
  }

  /** Bind a function's first parameter as a router for its body, when the function is a plugin or registrar. */
  bindFunction(s        , param               , type               , end        , own               ) {
    if (param === null) return;
    const ctx = this.contextOf(s);
    const name = ctx.name ?? own;
    const { index } = this;
    const exported = name !== null && (name === "default" || index.plugins.has(name) || index.exportedLocals.has(name));
    const id =
      ctx.register ??
      ((exported && (index.server || ROUTER_PARAMS.has(param))) || (type !== null && ROUTER_TYPES.has(type)) ? routerId(this.path, name ?? `@${this.c.tok(s).start}`) : null);
    if (id === null) return;
    this.known.add(id);
    const stack = this.bound.get(param) ?? [];
    stack.push(id);
    this.bound.set(param, stack);
    this.scopes.push({ end, name: param });
  }
}
