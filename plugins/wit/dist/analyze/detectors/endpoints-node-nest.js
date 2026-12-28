/**
 * The endpoints-node reader's NestJS decorators (CODE-16): a `@Controller(prefix)` class (the prefix none,
 * a string, an array or `{ path }`) is a router mounted under `nest:<folder>`, the file's folder, at each
 * prefix, and each method decorator (`@Get`, `@Post`, …, by the framework table) directly in its body is an
 * endpoint per path, its handler `Class.method` past other decorators and modifiers. A route decorator
 * outside a controller, or too far from its method, gives nothing.
 */
                                                         
                                                     
import { DECORATORS } from "./endpoints-node-frameworks.js";
import { nameOf, REACH, routerId } from "./endpoints-node-ids.js";

const MODIFIERS = new Set(["public", "private", "protected", "static", "async", "readonly", "override", "abstract", "get", "set"]);
const CLASS_MODIFIERS = new Set(["export", "default", "abstract", "declare"]);

export class Nest {
           c        ;
           path        ;
           dir        ;
           emit      ;
           known             ;
  /** The controller class whose body the reader is in. */
  controller                                                                   = null;

  constructor(c        , path        , dir        , emit      , known             ) {
    this.c = c;
    this.path = path;
    this.dir = dir;
    this.emit = emit;
    this.known = known;
  }

  /** Leave the controller whose body ended before token `i`. */
  leave(i        ) {
    if (this.controller && i > this.controller.close) this.controller = null;
  }

  /** `app.setGlobalPrefix(prefix)` at `i`: the base of this folder's Nest app. */
  onGlobalPrefix(i        ) {
    this.emit.base(`nest:${this.dir}`, this.c.str(i + 2));
  }

  /** At `@` (`i`), with `top` the innermost open bracket: `@Controller(…)` on a class, or a method decorator in its body. */
  onDecorator(i        , top                    ) {
    const { c } = this;
    const d = c.id(i + 1);
    const close = c.close(i + 2);
    if (d === null || !c.p(i + 2, "(") || close < 0) return;
    if (d === "Controller") return this.onController(i + 2, close);
    const method = DECORATORS.get(d);
    const ctl = this.controller;
    if (method === undefined || !ctl || top !== ctl.open) return;
    const paths = close === i + 3 ? [""] : c.stringsOf({ s: i + 3, e: close });
    const handler = this.handlerAt(close + 1);
    if (paths && handler !== null) this.emit.endpoints([method], paths, `${ctl.name}.${handler}`, ctl.id);
  }

  /** Past decorators and modifiers from `j`, the method a decorator sits on, or null. */
  handlerAt(j        )                {
    const { c } = this;
    for (let step = 0; step < REACH && j > 0; step++) {
      c.steps++;
      const v = c.id(j);
      if (c.p(j, "@") && c.id(j + 1) !== null) j = c.p(j + 2, "(") ? c.close(j + 2) + 1 : j + 2;
      else if (v !== null && MODIFIERS.has(v) && c.id(j + 1) !== null) j++;
      else return v !== null && (c.p(j + 1, "(") || c.p(j + 1, "<")) ? v : null;
    }
    return null;
  }

  /** `@Controller(prefix)` with its arguments from `open` to `close`: the class it decorates, mounted under `nest:<folder>`. */
  onController(open        , close        ) {
    const { c } = this;
    const arg = { s: open + 1, e: close };
    const prefixes = close === open + 1 ? [""] : (c.stringsOf(arg) ?? c.stringsOf(c.props(arg)?.get("path")));
    let j = close + 1;
    for (const stop = j + REACH; j < stop && c.id(j) !== "class"; ) {
      c.steps++;
      if (c.p(j, "@") && c.id(j + 1) !== null) j = c.p(j + 2, "(") ? c.close(j + 2) + 1 : j + 2;
      else if (CLASS_MODIFIERS.has(c.id(j) ?? "")) j++;
      else return;
      if (j <= 0) return;
    }
    const name = c.id(j + 1);
    if (c.id(j) !== "class" || name === null) return;
    let b = j + 2;
    while (!c.p(b, "{") && b < j + REACH && b < c.n) b++;
    if (!c.p(b, "{")) return;
    const id = routerId(this.path, name);
    this.known.add(id);
    this.controller = { name: nameOf(name), id, open: b, close: c.close(b) < 0 ? c.n : c.close(b) };
    for (const p of prefixes ?? []) this.emit.mount(`nest:${this.dir}`, p, id);
  }
}
