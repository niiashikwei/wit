// A stand-in DOM for the mount tests: just enough of document and window (elements built from an html
// string, simple selectors, listeners that bubble, pointer capture, Web Animations, a mutation observer,
// timers) to wire a paradigm or the Code tab's stage to markup it drew itself and fire events at it.
export type El = any;
const FRAGMENT = "#DOCUMENT-FRAGMENT";
const VOIDS = new Set(["path", "circle", "rect", "line", "ellipse", "stop", "br", "input", "img"]);
export function makeDoc() {
  const listeners: Record<string, Function[]> = {};
  const captured = new Map<number, El>();
  const anims: { el: El; kf: any[]; opt: any; ret: any }[] = [];
  // writes: how many times the tree was written to (an attribute set or removed, a child put in, markup set).
  const doc: any = { activeElement: null, listeners, anims, writes: 0 };
  const camel = (s: string) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const mk = (tag: string, attrs: Record<string, string> = {}): El => {
    const el: El = {
      tagName: tag.toUpperCase(), nodeType: 1, attrs: { ...attrs }, children: [] as El[], parent: null, text: "", listeners: {} as Record<string, Function[]>,
      // As the DOM has them: the parent, the attributes, and the children with the element's text as a text node first.
      get parentNode() { return this.parent; },
      get attributes() { return Object.entries(this.attrs as Record<string, string>).map(([name, value]) => ({ name, value })); },
      get childNodes() { const self = this; return [...(this.text ? [{ nodeType: 3, nodeValue: this.text, remove() { self.text = ""; } }] : []), ...this.children]; },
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
      setAttribute(k: string, v: string) { this.attrs[k] = v; doc.writes++; },
      removeAttribute(k: string) { delete this.attrs[k]; doc.writes++; },
      getAttribute(k: string) { return this.attrs[k] ?? null; },
      matches(sel: string) { return sel.split(",").some((s) => matchOne(this, s.trim())); },
      closest(sel: string) { let e: El = this; while (e) { if (e.matches?.(sel)) return e; e = e.parent; } return null; },
      querySelectorAll(sel: string) { const out: El[] = []; const walk = (e: El) => { for (const c of e.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; },
      querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; },
      appendChild(c: El) { return this.insertBefore(c, null); },
      /** Puts `c` before `ref` (at the end when null), moving it from where it was; a fragment's children move in instead. */
      insertBefore(c: El, ref: El | null) {
        // A text node joins the element's text.
        if (c.nodeType === 3) { this.text += c.nodeValue; doc.writes++; return c; }
        const kids = c.tagName === FRAGMENT ? [...c.children] : [c];
        for (const k of kids) {
          k.remove();
          k.parent = this;
          const at = ref ? this.children.indexOf(ref) : -1;
          this.children.splice(at < 0 ? this.children.length : at, 0, k);
        }
        doc.mutated = true;
        doc.writes++;
        return c;
      },
      replaceChildren(...nodes: El[]) {
        for (const k of [...this.children]) k.remove();
        for (const n of nodes) this.appendChild(n);
        doc.mutated = true;
      },
      get innerHTML(): string { return this.children.map(markup).join("") || esc(this.text); },
      // A template's markup goes into its content.
      set innerHTML(html: string) { const into = this.content ?? this; into.replaceChildren(); this.text = ""; parse(html, into); doc.writes++; },
      cloneNode(deep = false) {
        const copy = mk(tag, this.attrs);
        copy.text = this.text;
        if (deep) for (const k of [...this.children, ...(this.content?.children ?? [])]) (k.parent === this ? copy : copy.content).appendChild(k.cloneNode(true));
        return copy;
      },
      remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
      animate(kf: any[], opt: any) { const ret: any = { onfinish: null }; anims.push({ el, kf, opt, ret }); return ret; },
      focus() { doc.activeElement = el; },
      scrollIntoView(o: any) { doc.scrolled = [el.id, o]; },
      addEventListener(k: string, f: Function) { (this.listeners[k] ??= []).push(f); },
      removeEventListener(k: string, f: Function) { this.listeners[k] = (this.listeners[k] ?? []).filter((g: Function) => g !== f); },
      /** Calls this element's listeners, then each ancestor's, then (when it is in the document) the document's, until one stops propagation; false when one prevented the default. */
      dispatchEvent(e: any) {
        doc.dispatched = [el.id, e.type];
        e.target ??= el;
        e.stopPropagation ??= function (this: any) { this.stopped = true; };
        e.preventDefault ??= function (this: any) { this.prevented = true; };
        let node: El = el;
        for (; node && !e.stopped; node = node.parent) {
          e.currentTarget = node;
          for (const f of [...(node.listeners[e.type] ?? [])]) f(e);
        }
        if (!e.stopped && root(el) === doc.body) doc.fire(e.type, e);
        return !e.prevented;
      },
      setPointerCapture(id: number) { captured.set(id, el); },
      releasePointerCapture(id: number) { if (captured.get(id) === el) captured.delete(id); },
      hasPointerCapture(id: number) { return captured.get(id) === el; },
    };
    if (tag.toLowerCase() === "template") el.content = mk(FRAGMENT);
    if (tag.toLowerCase() === "canvas") canvas(el);
    el.classList = { add: (c: string) => { const s = new Set(el.className.split(" ").filter(Boolean)); s.add(c); el.className = [...s].join(" "); }, remove: (c: string) => { el.className = el.className.split(" ").filter((x: string) => x && x !== c).join(" "); }, contains: (c: string) => el.className.split(" ").includes(c) };
    return el;
  };
  /** A canvas: 300 by 150 unless its attributes say otherwise, with one recording 2D context and no WebGL. */
  const canvas = (el: El) => {
    let ctx: any = null;
    Object.defineProperty(el, "width", { get: () => Number(el.attrs.width ?? 300), set: (v: number) => (el.attrs.width = String(v)) });
    Object.defineProperty(el, "height", { get: () => Number(el.attrs.height ?? 150), set: (v: number) => (el.attrs.height = String(v)) });
    el.getContext = (kind: string) => (kind === "2d" ? (ctx ??= ctx2d(el)) : null);
  };
  const root = (el: El): El => (el.parent ? root(el.parent) : el);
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
    const open: El[] = [into];
    for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*)>|([^<]+)/g)) {
      const cur = open.at(-1)!;
      if (m[4]) { cur.text += m[4]; continue; }
      if (m[1]) { if (open.length > 1) open.pop(); continue; }
      const attrs: Record<string, string> = {};
      for (const a of m[3]!.matchAll(/([\w-:]+)(?:="([^"]*)")?/g)) attrs[a[1]!] = (a[2] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      const el = mk(m[2]!, attrs);
      el.parent = cur;
      cur.children.push(el);
      // A template's markup goes into its content, which is not in the document.
      if (!VOIDS.has(m[2]!.toLowerCase()) && !m[3]!.trimEnd().endsWith("/")) open.push(el.content ?? el);
    }
  };
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const markup = (el: El): string => {
    const t = el.tagName.toLowerCase();
    const attrs = Object.entries(el.attrs as Record<string, string>).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
    return VOIDS.has(t) ? `<${t}${attrs}>` : `<${t}${attrs}>${el.innerHTML}</${t}>`;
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
  /** A pointer event (pointer 1, a mouse, unless `more` says otherwise) dispatched at `target`, or at the element holding that pointer's capture; pointerup and pointercancel release it. */
  doc.pointer = (type: string, target: El, more: Record<string, any> = {}) => {
    const e = event(type, target, more);
    const holder = captured.get(e.pointerId) ?? target;
    e.target = holder;
    holder.dispatchEvent(e);
    if (type === "pointerup" || type === "pointercancel") captured.delete(e.pointerId);
    return e;
  };
  doc.show = (html: string) => { main.children = []; parse(html, main); };
  doc.add = (html: string) => parse(html, doc.body);
  doc.find = (sel: string) => doc.body.querySelector(sel);
  /** The element an `aria-activedescendant` names, or null. */
  doc.activeDescendant = (el: El) => (el.getAttribute("aria-activedescendant") ? doc.getElementById(el.getAttribute("aria-activedescendant")) : null);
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

/** An event of `type` at `target` with every field a handler reads: pointer 1 (a mouse), no wheel movement, not composing; `more` overrides. */
export const event = (type: string, target: any, more: Record<string, any> = {}) => ev(target, { type, pointerId: 1, pointerType: "mouse", deltaX: 0, deltaY: 0, deltaMode: 0, isComposing: false, ...more });

/** The 2D context's state before anything is set, as the browser's. */
const CTX_DEFAULTS = { fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, globalAlpha: 1, font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic" };
/**
 * A recording 2D context: every method call is kept in `calls` as [name, ...args] and every property
 * set as [name + "=", value], in order; a set property reads back; measureText is 6 px a character.
 */
export function ctx2d(canvas: El) {
  const calls: any[][] = [];
  const props: Record<string, unknown> = { ...CTX_DEFAULTS };
  return new Proxy({}, {
    get: (_t, k: string) => {
      if (k === "calls") return calls;
      if (k === "canvas") return canvas;
      if (k in props) return props[k];
      return (...args: unknown[]) => {
        calls.push([k, ...args]);
        return k === "measureText" ? { width: 6 * String(args[0]).length } : undefined;
      };
    },
    set: (_t, k: string, v) => {
      calls.push([`${k}=`, v]);
      props[k] = v;
      return true;
    },
  }) as any;
}
