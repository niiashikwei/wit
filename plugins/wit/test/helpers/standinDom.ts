// A stand-in DOM for the paradigms' mount tests: just enough of document and window (elements built
// from an html string, simple selectors, listeners, Web Animations, a mutation observer, timers) to wire a
// paradigm to markup it drew itself and fire events at it.
export type El = any;
const VOIDS = new Set(["path", "circle", "rect", "line", "ellipse", "stop", "br", "input", "img"]);
export function makeDoc() {
  const listeners: Record<string, Function[]> = {};
  const anims: { el: El; kf: any[]; opt: any; ret: any }[] = [];
  const doc: any = { activeElement: null, listeners, anims };
  const camel = (s: string) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const mk = (tag: string, attrs: Record<string, string> = {}): El => {
    const el: El = {
      tagName: tag.toUpperCase(), attrs: { ...attrs }, children: [] as El[], parent: null, text: "",
      style: { transform: "", transformOrigin: "", props: {} as Record<string, string>, setProperty(k: string, v: string) { this.props[k] = v; } },
      get id() { return this.attrs.id ?? ""; }, set id(v: string) { this.attrs.id = v; },
      get className() { return this.attrs.class ?? ""; }, set className(v: string) { this.attrs.class = v; },
      get dataset() { return Object.fromEntries(Object.entries(this.attrs as Record<string, string>).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [camel(k.slice(5)), v])); },
      get tabIndex() { return Number(this.attrs.tabindex ?? -1); }, set tabIndex(v: number) { this.attrs.tabindex = String(v); },
      get hidden() { return "hidden" in this.attrs; },
      get firstChild() { return { textContent: this.text }; },
      get textContent() { return this.text; }, set textContent(v: string) { this.text = v; },
      get options() { return this.children.filter((c: El) => c.tagName === "OPTION").map((c: El) => ({ value: c.attrs.value, textContent: c.text, selected: "selected" in c.attrs })); },
      get value() { return this.attrs.value ?? this.options.find((o: any) => o.selected)?.value; }, set value(v: string) { this.attrs.value = v; },
      classList: null as any,
      setAttribute(k: string, v: string) { this.attrs[k] = v; },
      getAttribute(k: string) { return this.attrs[k] ?? null; },
      matches(sel: string) { return sel.split(",").some((s) => matchOne(this, s.trim())); },
      closest(sel: string) { let e: El = this; while (e) { if (e.matches?.(sel)) return e; e = e.parent; } return null; },
      querySelectorAll(sel: string) { const out: El[] = []; const walk = (e: El) => { for (const c of e.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; },
      querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; },
      appendChild(c: El) { c.parent?.children.splice(c.parent.children.indexOf(c), 1); c.parent = this; this.children.push(c); doc.mutated = true; return c; },
      remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
      animate(kf: any[], opt: any) { const ret: any = { onfinish: null }; anims.push({ el, kf, opt, ret }); return ret; },
      focus() { doc.activeElement = el; },
      scrollIntoView(o: any) { doc.scrolled = [el.id, o]; },
      dispatchEvent(e: any) { doc.dispatched = [el.id, e.type]; },
    };
    el.classList = { add: (c: string) => { const s = new Set(el.className.split(" ").filter(Boolean)); s.add(c); el.className = [...s].join(" "); }, remove: (c: string) => { el.className = el.className.split(" ").filter((x: string) => x && x !== c).join(" "); }, contains: (c: string) => el.className.split(" ").includes(c) };
    return el;
  };
  const matchOne = (el: El, sel: string) => {
    const m = /^([a-z]+)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(sel);
    if (!m) throw new Error(`selector ${sel}`);
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    for (const [, kind, name, val] of m[2]!.matchAll(/([.#[])([\w-]+)(?:="([^"]*)")?\]?/g)) {
      if (kind === "." && !el.className.split(" ").includes(name)) return false;
      if (kind === "#" && el.id !== name) return false;
      if (kind === "[" && (!(name! in el.attrs) || (val !== undefined && el.attrs[name!] !== val))) return false;
    }
    return true;
  };
  const parse = (html: string, into: El) => {
    let cur = into;
    for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*)>|([^<]+)/g)) {
      if (m[4]) { cur.text += m[4]; continue; }
      if (m[1]) { cur = cur.parent ?? into; continue; }
      const attrs: Record<string, string> = {};
      for (const a of m[3]!.matchAll(/([\w-:]+)(?:="([^"]*)")?/g)) attrs[a[1]!] = (a[2] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      const el = mk(m[2]!, attrs);
      el.parent = cur;
      cur.children.push(el);
      if (!VOIDS.has(m[2]!.toLowerCase()) && !m[3]!.trimEnd().endsWith("/")) cur = el;
    }
  };
  doc.body = mk("body");
  doc.documentElement = mk("html");
  const main = mk("main", { id: "main" });
  doc.body.appendChild(main);
  doc.main = main;
  doc.createElement = (t: string) => mk(t);
  doc.getElementById = (id: string) => doc.body.querySelector(`#${id}`);
  doc.querySelector = (s: string) => doc.body.querySelector(s);
  doc.querySelectorAll = (s: string) => doc.body.querySelectorAll(s);
  doc.addEventListener = (k: string, f: Function) => (listeners[k] ??= []).push(f);
  doc.removeEventListener = (k: string, f: Function) => { listeners[k] = (listeners[k] ?? []).filter((g) => g !== f); };
  doc.fire = (k: string, e: any) => { for (const f of listeners[k] ?? []) f(e); };
  doc.show = (html: string) => { main.children = []; parse(html, main); };
  doc.add = (html: string) => parse(html, doc.body);
  doc.find = (sel: string) => doc.body.querySelector(sel);
  doc.live = () => Object.values(listeners).reduce((n, fs) => n + fs.length, 0);
  return doc;
}
export function makeWin(reduce = false) {
  const observers: { cb: Function; target: any; on: boolean }[] = [];
  const timers: Function[] = [];
  const win: any = {
    observers, timers, reduce,
    matchMedia: () => ({ matches: win.reduce }),
    Event: class { type: string; constructor(t: string) { this.type = t; } },
    MutationObserver: class { cb: Function; rec: any; constructor(cb: Function) { this.cb = cb; this.rec = { cb, target: null, on: false }; observers.push(this.rec); } observe(t: any) { this.rec.target = t; this.rec.on = true; } disconnect() { this.rec.on = false; } },
    setTimeout: (f: Function) => { timers.push(f); return timers.length; },
    mutate: () => { for (const o of observers) if (o.on) o.cb([]); },
  };
  return win;
}
export function makePage(st: Record<string, any>, items: (...a: any[]) => Promise<any> = () => Promise.resolve({ title: "", columns: [], rows: [], more: 0 })) {
  const gos: any[] = [];
  let rerenders = 0;
  const page = { gos, get rerenders() { return rerenders; }, st, state: () => st, go: (p: any) => { gos.push(p); Object.assign(st, p); }, rerender: () => { rerenders++; }, items };
  return page;
}

/** A pointer, key or click event with the fields a handler reads. */
export const ev = (target: any, more: Record<string, any> = {}) => ({ target, clientX: 600, clientY: 200, button: 0, detail: 1, key: "", metaKey: false, ctrlKey: false, altKey: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...more }) as any;
