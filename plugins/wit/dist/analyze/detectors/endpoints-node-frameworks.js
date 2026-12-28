/**
 * What the endpoints-node detector knows of each framework (CODE-16), one row per framework: the modules
 * that make a file a server file, the constructors that make a router (called, with `new`, imported, as a
 * module member, or `require`d and called), the types that mark a parameter as a router, plugin wrappers,
 * Nest's method decorators, and the handler of each call that may follow a router in a chain. A new
 * framework, or a new call on a router, is a new row or a new handler here; the reader only looks them up.
 *
 * A chain handler sees the call through `ChainCall` and answers `go` (read, the chain goes on), `stop` (the
 * chain ends here) or `skip` (not this handler's call: the next handler for the same name is tried, and
 * when none is left the chain ends).
 */
                                                                

/** One call in a chain on a router, as a handler sees it. */
                            
                     
                              
                         
                                                                                                          
                          
                                                                             
                 
                                                                                                  
                         
                                                                                             
                                                                              
                                                                 
                                                           
                                         
                                    
                                              
                               
                                               
                              
                                                   
                                          
                                                           
                   
                                                                                                 
                  
 
                                          
                                             

                         
               
                                                                                   
                    
                            
                                                                                                          
                   
                  
                                                                                                     
                                                          
                                                                  
                        
                                                                                                               
                          
                                   
                                                                         
                   
                                                          
                      
                                                               
                                      
                                               
                                    
  

const VERBS                     = [["get", "GET"], ["post", "POST"], ["put", "PUT"], ["patch", "PATCH"], ["delete", "DELETE"], ["head", "HEAD"], ["options", "OPTIONS"], ["all", "ALL"]];

/** A shorthand method (`get(path, …handlers)`, Koa's `get(name, path, handler)`, or a method after `route(path)`). */
const verb =
  (method        )          =>
  (x) => {
    const { c, args, route } = x;
    const paths = route ?? (args.length >= 2 ? c.stringsOf(args[0]) : null);
    if (paths === null || !args.length) return "stop";
    const named = route === null && args.length >= 3 ? c.strOf(args[1]) : null;
    x.endpoints([method], named !== null ? [named] : paths, x.handlerOf(route ? args : args.slice(1)));
    return "go";
  };
/** The shorthand methods' handlers, one set that every framework's row shares. */
const VERB_CHAIN                            = Object.fromEntries(VERBS.map(([name, method]) => [name, [verb(method)]]));

/** `use(prefix?, …routers)`: a mount of each router at the prefix, or at none. */
const use          = (x) => {
  const prefix = x.c.strOf(x.args[0]);
  for (const a of prefix === null ? x.args : x.args.slice(1)) x.mount(prefix, x.ref(a));
  return "go";
};
/** Express `route(path)`: the methods after it take its paths. */
const routePath          = (x) => {
  const paths = x.args.length === 1 ? x.c.stringsOf(x.args[0]) : null;
  if (paths === null) return "skip";
  x.route = paths;
  return "go";
};
/** Fastify `route({ method, url | path, handler })`. */
const routeObject          = (x) => {
  if (x.args.length !== 1) return "skip";
  const props = x.c.props(x.args[0]);
  const methods = x.c.stringsOf(props?.get("method"));
  const paths = x.c.stringsOf(props?.get("url") ?? props?.get("path"));
  if (!methods || !paths) return "stop";
  x.endpoints(methods, paths, x.c.dotted(props .get("handler")));
  return "go";
};
/** Fastify `register(plugin, { prefix })`, the plugin a reference or an inline function. */
const register          = (x) => {
  if (!x.args.length) return "skip";
  const child = x.ref(x.args[0] ) ?? (x.inlineFn(x.args[0] ) ? x.inline() : null);
  x.mount(x.c.strOf(x.c.props(x.args[1])?.get("prefix")) ?? "", child);
  return "go";
};
/** Hono `on(methods, paths, …handlers)`. */
const on          = (x) => {
  if (x.args.length < 3) return "skip";
  const methods = x.c.stringsOf(x.args[0]);
  const paths = x.c.stringsOf(x.args[1]);
  if (!methods || !paths) return "stop";
  x.endpoints(methods, paths, x.handlerOf(x.args.slice(2)));
  return "go";
};
/** Hono `route(prefix, app)`: a mount. */
const routeMount          = (x) => {
  if (x.args.length !== 2 || x.c.strOf(x.args[0]) === null) return "skip";
  x.mount(x.c.strOf(x.args[0]), x.ref(x.args[1] ));
  return "go";
};
/** Hono `basePath(prefix)`: a new app's own base, or on an existing app a router mounted at the prefix, which the chain goes on on. */
const basePath          = (x) => {
  const prefix = x.c.strOf(x.args[0]);
  if (prefix === null) return "skip";
  if (x.fresh) x.base(prefix);
  else {
    const based = x.based();
    x.mount(prefix, based);
    x.router = based;
  }
  return "go";
};
/** Koa `prefix(prefix)`: the router's own base. */
const prefix          = (x) => {
  if (x.c.strOf(x.args[0]) === null) return "skip";
  x.base(x.c.strOf(x.args[0]));
  return "go";
};

export const FRAMEWORKS              = [
  {
    name: "express",
    modules: ["express"],
    calls: ["express", "Router"],
    callImports: { express: (name) => name === "default" || name === "Router" },
    requireCalls: ["express"],
    members: { express: "Router" },
    types: ["Router", "Express", "Application"],
    chain: { ...VERB_CHAIN, route: [routePath], use: [use] },
  },
  {
    name: "fastify",
    modules: ["fastify", "fastify-plugin"],
    calls: ["fastify", "Fastify"],
    callImports: { fastify: (name) => name !== "*" },
    requireCalls: ["fastify"],
    types: ["FastifyInstance"],
    wrappers: ["fp", "fastifyPlugin"],
    chain: { ...VERB_CHAIN, route: [routeObject], register: [register] },
  },
  {
    name: "hono",
    modules: ["hono", "@hono/zod-openapi"],
    modulePrefixes: ["hono/"],
    news: ["Hono", "OpenAPIHono"],
    newImports: ["hono", "@hono/zod-openapi"],
    types: ["Hono"],
    chain: { ...VERB_CHAIN, route: [routeMount], on: [on], use: [use], basePath: [basePath] },
  },
  {
    name: "koa",
    modules: ["koa", "@koa/router", "koa-router"],
    news: ["Router", "KoaRouter", "Koa"],
    newImports: ["koa", "@koa/router", "koa-router"],
    types: ["Koa", "KoaRouter", "Router"],
    chain: { ...VERB_CHAIN, del: [verb("DELETE")], use: [use], prefix: [prefix] },
  },
  {
    name: "nestjs",
    modules: [],
    modulePrefixes: ["@nestjs/"],
    decorators: { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", Head: "HEAD", Options: "OPTIONS", All: "ALL" },
  },
];

const all =    (pick                                   )      => FRAMEWORKS.flatMap((f) => pick(f) ?? []);
const SERVER_MODULES = new Set(all((f) => f.modules));
const SERVER_PREFIXES = all((f) => f.modulePrefixes);

/** Whether an import specifier makes a file a server file. */
export const isServerModule = (spec        )          => SERVER_MODULES.has(spec) || SERVER_PREFIXES.some((p) => spec.startsWith(p));
export const CALL_CTORS = new Set(all((f) => f.calls));
export const NEW_CTORS = new Set(all((f) => f.news));
export const CALL_IMPORTS = new Map(all((f) => Object.entries(f.callImports ?? {})));
export const NEW_IMPORTS = new Set(all((f) => f.newImports));
export const REQUIRE_CALLS = new Set(all((f) => f.requireCalls));
export const MEMBER_CTORS = new Map(all((f) => Object.entries(f.members ?? {})));
export const ROUTER_TYPES = new Set(all((f) => f.types));
export const WRAPPERS = new Set(all((f) => f.wrappers));
export const DECORATORS = new Map(all((f) => Object.entries(f.decorators ?? {})));
/** Each call name's handlers, every framework's in row order, each handler once. */
export const CHAIN = new Map                   ();
for (const f of FRAMEWORKS)
  for (const [name, handlers] of Object.entries(f.chain ?? {})) {
    const list = CHAIN.get(name) ?? [];
    for (const h of handlers) if (!list.includes(h)) list.push(h);
    CHAIN.set(name, list);
  }
