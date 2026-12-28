/**
 * What the endpoints-node reader writes (CODE-16): endpoints, mounts and bases, each capped as it is
 * written. A template is a string literal, never a URL, cut to `MAX_PATH` characters; a handler name is
 * cut to `MAX_NAME`; a call gives at most `MAX_METHODS` methods by `MAX_PATHS` paths, each endpoint a
 * counted step.
 */
                                                         
import { MAX_PATH, nameOf } from "./endpoints-node-ids.js";
                                                    

/** The most methods and paths one route call gives endpoints for. */
export const MAX_METHODS = 16;
export const MAX_PATHS = 32;
const METHOD = /^[A-Za-z]{1,16}$/;

/** A route template from a string: null for a URL; capped. */
const template = (s               ) => (s === null || s.includes("://") ? null : s.slice(0, MAX_PATH));

export class Emit {
           c        ;
           out          ;

  constructor(c        , out          ) {
    this.c = c;
    this.out = out;
  }

  /** One endpoint per method (the first `MAX_METHODS` that are names, upper-cased) and path (the first `MAX_PATHS`). */
  endpoints(methods          , paths          , handler               , router        ) {
    for (const verb of methods.filter((v) => METHOD.test(v)).slice(0, MAX_METHODS))
      for (const p of paths.slice(0, MAX_PATHS)) {
        this.c.steps++;
        const path = template(p);
        if (path !== null) this.out.endpoints.push({ method: verb.toUpperCase(), path, handler: handler === null ? null : nameOf(handler), router });
      }
  }
  mount(parent        , prefix               , child               ) {
    const p = template(prefix ?? "");
    if (child !== null && p !== null) this.out.mounts.push({ parent, prefix: p, child });
  }
  base(router        , prefix               ) {
    const p = template(prefix);
    if (p !== null) this.out.bases.push({ router, prefix: p });
  }
}
