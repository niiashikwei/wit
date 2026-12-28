/**
 * The controller pass of the endpoints-dotnet detector (CODE-19): the endpoints of attribute-routed
 * controller actions, from the methods the structure pass found declared in types.
 *
 * A controller is a public, concrete, non-generic, top-level `class` named `…Controller`, deriving from a
 * type named `…Controller` or `…ControllerBase`, or carrying `[Controller]` or `[ApiController]`, and not
 * `[NonController]`. An action is a public instance method of one that is no constructor, operator,
 * generic method, `[NonAction]` or framework method. Its selectors are built as ASP.NET builds them
 * (`DefaultApplicationModelProvider`): a route provider with a template is a selector of its own, a verb
 * attribute without one gives its method to a `[Route]`'s selector or, with no `[Route]`, forms one more
 * selector on the class route.
 */
import { type Ctx, canonical, charge, concatAt } from "./endpoints-dotnet-strings.ts";
import type { Attr, Declared, Found, TypeDecl } from "./endpoints-dotnet-structure.ts";

/** A type: whether it is a controller, its class routes (null: none), its `[Area]` and its `[controller]` value. */
type Klass = { name: string; controller: boolean; routes: (string | null)[]; area: string | null; token: string };
/** A route provider of an action: a `[Route]` or a verb attribute, its template (null: none; undefined: unresolved), its methods and whether it names itself. */
type Provider = { route: boolean; template: string | null | undefined; verbs: string[]; named: boolean };

const VERBS = new Map([["HttpGet", "GET"], ["HttpPost", "POST"], ["HttpPut", "PUT"], ["HttpDelete", "DELETE"], ["HttpPatch", "PATCH"], ["HttpHead", "HEAD"], ["HttpOptions", "OPTIONS"]]);
const NOT_ACTION = ["static", "abstract", "operator", "delegate", "event", "implicit", "explicit", "extern"];
/** Methods ASP.NET never makes actions: `object`'s, `IDisposable.Dispose` and `Controller`'s filter methods. */
const FRAMEWORK = new Set(["Dispose", "ToString", "Equals", "GetHashCode", "Finalize", "OnActionExecuting", "OnActionExecuted", "OnActionExecutionAsync"]);
const CONTROLLER_BASE = /Controller(Base)?$/i;
const CONTROLLER = /^(.+)Controller$/i;
const MAX_LIST = 16;

/** The endpoints of every controller action among the methods types declare, in the order written. */
export function readControllers(C: Ctx, declared: Declared[]): Found[] {
  const found: Found[] = [];
  const klasses = new Map<TypeDecl, Klass>();
  for (const m of declared) {
    C.work.n++;
    const klass = klasses.get(m.type) ?? klasses.set(m.type, klassOf(C, m.type)).get(m.type)!;
    if (klass.controller) actions(C, klass, m, found);
  }
  return found;
}

/** A declared type: a controller or not, and a controller's routes, area and `[controller]` value. */
function klassOf(C: Ctx, h: TypeDecl): Klass {
  const has = (name: string) => h.attrs.some((a) => a.name === name);
  const controller =
    h.kind === "class" && h.mods.has("public") && !h.mods.has("abstract") && !h.mods.has("static") && !h.generic && !h.nested && !has("NonController") &&
    (CONTROLLER.test(h.name) || h.bases.some((b) => CONTROLLER_BASE.test(b)) || has("Controller") || has("ApiController"));
  const klass: Klass = { name: h.name, controller, routes: [null], area: null, token: h.name.replace(CONTROLLER, "$1") };
  if (!controller) return klass;
  const routes = h.attrs.filter((a) => a.name === "Route");
  if (routes.length) klass.routes = [];
  for (const r of routes) {
    const template = templateOf(C, r);
    if (typeof template === "string" && klass.routes.length < MAX_LIST) klass.routes.push(template);
  }
  const value = (name: string) => {
    const a = h.attrs.find((x) => x.name === name);
    const v = a && templateOf(C, a);
    return typeof v === "string" ? v : null;
  };
  klass.area = value("Area");
  klass.token = value("ControllerName") ?? klass.token;
  return klass;
}

/** An attribute's template: its first positional argument resolved (undefined when it doesn't resolve), or null when it has none. */
function templateOf(C: Ctx, a: Attr): string | null | undefined {
  const arg = a.args.find((x) => x.name === null);
  if (!arg) return null;
  return concatAt(C, arg.from, arg.to) ?? undefined;
}

// ---- actions --------------------------------------------------------------------------------------

/** Adds the endpoints of a method a controller declares, if it is an action. */
function actions(C: Ctx, klass: Klass, m: Declared, found: Found[]) {
  const name = m.name;
  if (m.generic || name === klass.name || !m.mods.has("public") || NOT_ACTION.some((x) => m.mods.has(x)) || FRAMEWORK.has(name)) return;
  if (m.attrs.some((a) => a.name === "NonAction")) return;
  const named = m.attrs.find((a) => a.name === "ActionName");
  const renamed = named ? templateOf(C, named) : null;
  const action = typeof renamed === "string" ? renamed : name.length > 5 && name.endsWith("Async") ? name.slice(0, -5) : name;
  const keys = new Set<string>();
  for (const s of selectors(C, m.attrs)) {
    if (s.template === undefined) continue;
    const verbs = s.verbs.length ? s.verbs : ["ANY"];
    const templates: string[] = [];
    if (s.template !== null && (s.template.startsWith("/") || s.template.startsWith("~/"))) templates.push(s.template);
    else
      for (const r of klass.routes) {
        if (r === null && s.template === null) continue;
        if (C.budget < 0) return;
        const joined = [r, s.template].filter((x) => x !== null).map(rooted).join("/");
        charge(C, joined.length + 1);
        templates.push(joined);
      }
    for (const template of templates) {
      const replaced = tokens(C, rooted(template), klass, action);
      const path = replaced === null ? null : canonical(C, replaced);
      if (path === null) continue;
      for (const method of verbs) {
        const key = `${method} ${path}`;
        if (keys.has(key)) continue;
        charge(C, key.length);
        keys.add(key);
        found.push({ at: m.open, e: { method, path, key, handler: `${klass.name}.${name}` } });
      }
    }
  }
}

/** A template without the leading `~/` or `/` that makes it replace the class route. */
const rooted = (t: string) => (t.startsWith("~/") ? t.slice(2) : t.startsWith("/") ? t.slice(1) : t);

/** An action's selectors, as ASP.NET groups its route providers and silent verb attributes. */
function selectors(C: Ctx, attrs: Attr[]): { template: string | null | undefined; verbs: string[] }[] {
  const providers: Provider[] = [];
  for (const a of attrs) {
    const verb = VERBS.get(a.name);
    if (a.name === "Route" || verb) {
      const named = a.args.some((x) => x.name === "Name" || x.name === "Order");
      providers.push({ route: !verb, template: templateOf(C, a), verbs: verb ? [verb] : [], named });
    } else if (a.name === "AcceptVerbs") {
      const verbs: string[] = [];
      for (const x of a.args) {
        const v = x.name === null ? concatAt(C, x.from, x.to)?.toUpperCase() : undefined;
        if (v && /^[A-Z]+$/.test(v) && !verbs.includes(v) && verbs.length < MAX_LIST) verbs.push(v);
      }
      const route = a.args.find((x) => x.name === "Route");
      const template = route ? (concatAt(C, route.from, route.to) ?? undefined) : null;
      providers.push({ route: false, template, verbs, named: !!route || a.args.some((x) => x.name === "Name" || x.name === "Order") });
    }
  }
  const silent = providers.filter((p) => !p.route && p.template === null && !p.named);
  const quiet = new Set(silent);
  const routed = providers.filter((p) => !quiet.has(p)).slice(0, MAX_LIST);
  const silentVerbs = [...new Set(silent.flatMap((p) => p.verbs))];
  const out = routed.map((p) => ({ template: p.template, verbs: p.route ? silentVerbs : p.verbs }));
  if ((silent.length && routed.every((p) => !p.route)) || !providers.length) out.push({ template: null, verbs: silentVerbs });
  return out;
}

/** A template with `[controller]`, `[action]` and `[area]` replaced and `[[`/`]]` unescaped; null for another or an unclosed token. */
function tokens(C: Ctx, template: string, klass: Klass, action: string): string | null {
  if (!charge(C, template.length)) return null;
  let out = "";
  for (let i = 0; i < template.length; ) {
    const c = template[i]!;
    if ((c === "[" || c === "]") && template[i + 1] === c) {
      out += c;
      i += 2;
    } else if (c === "[") {
      const close = template.indexOf("]", i + 1);
      const word = close < 0 ? "" : template.slice(i + 1, close).toLowerCase();
      const value = word === "controller" ? klass.token : word === "action" ? action : word === "area" ? klass.area : null;
      if (value === null || !charge(C, value.length)) return null;
      out += value;
      i = close + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
