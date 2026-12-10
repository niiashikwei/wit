// The paradigm registry: four ways to present the same dashboard (Classic, Samsara, Google Earth,
// Hybrid), their tokens, the switcher and the paradigm's place in the URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bundle, MODULES } from "../build/inline.ts";
import { DEFAULTS, parseHash, toHash, VIEWS } from "../web/src/nav.js";
import { cssFor, DEFAULT_PARADIGM, navFor, nextParadigm, paradigmFrom, paradigmOf, PARADIGMS, paradigmStage, paradigmSwitcher, presentView } from "../web/src/paradigms/index.js";

const SRC = join(import.meta.dirname, "..", "web", "src");
const DEFS_STUB = [{ id: "x" }];
const PARADIGM_IDS = (PARADIGMS as any[]).map((p) => p.id);

// @req UI-3
test("four paradigms, Classic first and the default; an unknown id is Classic", () => {
  assert.deepEqual(PARADIGMS.map((p: any) => p.id), ["classic", "samsara", "earth", "hybrid"]);
  assert.equal(DEFAULT_PARADIGM, "classic");
  for (const id of [undefined, null, "", "bogus", "__proto__", "Classic"]) assert.equal((paradigmOf(id) as any).id, "classic", String(id));
  for (const p of PARADIGMS as any[]) {
    assert.equal(paradigmOf(p.id), p);
    assert.ok(p.label && p.blurb.endsWith("."), p.id);
    for (const f of ["nav", "present"]) assert.equal(typeof p[f], "function", `${p.id}.${f}`);
    for (const f of ["frame", "mount"]) assert.ok(p[f] === undefined || typeof p[f] === "function", `${p.id}.${f} is optional`);
    assert.equal(typeof p.css, "string", `${p.id}.css`);
    assert.deepEqual(Object.keys(p.tokens.light).sort(), Object.keys(p.tokens.dark).sort(), `${p.id}: light and dark set the same variables, so neither leaks into the other`);
  }
  assert.deepEqual((paradigmOf("classic") as any).tokens, { light: {}, dark: {} }, "Classic changes no token: it is today's look");
});

// @req UI-13 UX-5
test("a paradigm's tokens become CSS scoped to <html data-paradigm>, light, dark by system preference and dark by toggle", () => {
  assert.equal(cssFor(paradigmOf("classic")), "");
  const p = { id: "x", tokens: { light: { "--bg": "#fff", "--ink": "#000" }, dark: { "--bg": "#000", "--ink": "#fff" } }, css: ".a{color:red}" };
  assert.equal(
    cssFor(p),
    ':root[data-paradigm="x"]{--bg:#fff;--ink:#000}\n@media (prefers-color-scheme: dark){:root[data-paradigm="x"]:not([data-theme="light"]){--bg:#000;--ink:#fff}}\n:root[data-paradigm="x"][data-theme="dark"]{--bg:#000;--ink:#fff}\n.a{color:red}',
  );
  assert.equal(cssFor({ id: "y", tokens: { light: {}, dark: {} }, css: "" }), "");
  assert.throws(() => cssFor({ id: "z", tokens: { light: { bg: "#fff" }, dark: {} }, css: "" }), /token/);
  assert.throws(() => cssFor({ id: "z", tokens: { light: { "--bg": "red;}body{display:none" }, dark: {} }, css: "" }), /token/);
  for (const q of PARADIGMS as any[]) assert.doesNotThrow(() => cssFor(q), q.id);
});

// @req UI-11 UX-1
test("the paradigm lives in the URL as `paradigm`: Classic is left out, a bad value is Classic, the saved choice fills a link without one", () => {
  assert.equal(DEFAULTS.paradigm, "classic");
  assert.equal(parseHash("#cost?paradigm=earth").paradigm, "earth");
  assert.equal(paradigmFrom("#cost?paradigm=neon", "earth"), "classic", "a bad value is Classic");
  assert.equal(toHash({ ...parseHash("#cost"), paradigm: "classic" }), "#cost");
  assert.equal(toHash({ ...parseHash("#cost?range=30d&details=1"), paradigm: "samsara" }), "#cost?range=30d&details=1&paradigm=samsara");
  assert.deepEqual(parseHash(toHash({ ...DEFAULTS, view: "flow", paradigm: "hybrid" })), { ...DEFAULTS, view: "flow", paradigm: "hybrid" });
  // A link with a paradigm wins; a link without one (a tab, a chip) keeps the saved choice.
  assert.equal(paradigmFrom("#flow?paradigm=earth", "samsara"), "earth");
  assert.equal(paradigmFrom("#flow?paradigm=bogus", "samsara"), "classic");
  assert.equal(paradigmFrom("#flow", "samsara"), "samsara");
  assert.equal(paradigmFrom("", "nonsense"), "classic");
  assert.equal(paradigmFrom(undefined, null), "classic");
});

// @req UI-13
test("the switcher is a labelled radiogroup with one checked, focusable radio; arrows, Home and End move the choice", () => {
  const html = paradigmSwitcher("earth");
  assert.match(html, /role="radiogroup"/);
  assert.match(html, /aria-labelledby="paradigm-l"/);
  assert.match(html, /<span[^>]*id="paradigm-l"[^>]*>Design<\/span>/);
  assert.equal((html.match(/role="radio"/g) ?? []).length, 4);
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(html, /data-paradigm="earth" aria-checked="true" tabindex="0"/);
  assert.equal((html.match(/tabindex="-1"/g) ?? []).length, 3, "roving tabindex: only the checked radio is in the tab order");
  assert.match(paradigmSwitcher("bogus"), /data-paradigm="classic" aria-checked="true"/);
  for (const p of PARADIGMS as any[]) assert.ok(html.includes(`title="${p.blurb}"`) || html.includes(p.label), p.id);
  assert.deepEqual(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End", "x", "Enter"].map((k) => nextParadigm("classic", k)), ["samsara", "samsara", "hybrid", "hybrid", "classic", "hybrid", null, null]);
  assert.equal(nextParadigm("hybrid", "ArrowRight"), "classic", "wraps round");
  assert.equal(nextParadigm("bogus", "ArrowRight"), "samsara", "an unknown current is Classic");
});

// @req UI-3
test("the page bundle holds the paradigm files after nav.js, and all of them evaluate together in one scope (no clashing names)", () => {
  for (const f of ["paradigms/geometry.js", "paradigms/model.js", "paradigms/classic.js", "paradigms/samsara.js", "paradigms/earth.js", "paradigms/hybrid.js", "paradigms/index.js"]) assert.ok(MODULES.includes(f), f);
  assert.ok(MODULES.indexOf("paradigms/index.js") === MODULES.length - 1 && MODULES.indexOf("nav.js") < MODULES.indexOf("paradigms/geometry.js"));
  const W = new Function(`${bundle((f) => readFileSync(join(SRC, f), "utf8"))}; return W;`)();
  assert.deepEqual(W.PARADIGMS.map((p: any) => p.id), PARADIGM_IDS);
  assert.equal(typeof W.presentView, "function");
  assert.equal(typeof W.viewModel, "function");
  assert.ok(W.paradigmOf("earth").nav(VIEWS, {}).includes('href="#glossary"'));
});

// ---------- the contract: what each member gets, and the optional ones ----------

/** A stand-in for document and window that counts the listeners still attached. */
function listenerCounter() {
  const live: { on: string; type: string; f: unknown; capture: boolean }[] = [];
  let adds = 0;
  const capture = (o: unknown) => (typeof o === "boolean" ? o : !!(o as { capture?: boolean } | undefined)?.capture);
  const target = (on: string) => ({
    addEventListener: (type: string, f: unknown, o?: unknown) => { adds++; live.push({ on, type, f, capture: capture(o) }); },
    removeEventListener: (type: string, f: unknown, o?: unknown) => {
      const i = live.findIndex((l) => l.on === on && l.type === type && l.f === f && l.capture === capture(o));
      if (i >= 0) live.splice(i, 1);
    },
  });
  const doc = { ...target("doc"), documentElement: { dataset: {} as Record<string, string> }, querySelector: () => null };
  const win = { ...target("win"), location: { hash: "#flow?paradigm=samsara" }, setTimeout: () => 1, clearTimeout: () => {} };
  return { doc, win, live, adds: () => adds };
}

// @req UX-4 UX-5
test("lifecycle: a paradigm's mount is optional; the stage disposes the one before, mounts the new one once, and leaves no listener behind", () => {
  assert.deepEqual((PARADIGMS as any[]).filter((p) => p.mount).map((p) => p.id), ["samsara"], "only Samsara wires the page");
  const c = listenerCounter();
  const stage = paradigmStage(c.doc, c.win);
  assert.equal(stage.show(paradigmOf("classic")), true, "Classic has no mount: nothing wired");
  assert.equal(c.live.length, 0);
  assert.equal(stage.show(paradigmOf("samsara")), true);
  const wired = c.live.length;
  assert.ok(wired >= 5, `Samsara wires the page (${wired} listeners)`);
  assert.equal(stage.show(paradigmOf("samsara")), false, "the same paradigm again changes nothing");
  assert.equal(c.live.length, wired, "no double wiring");
  stage.show(paradigmOf("earth"));
  assert.deepEqual(c.live, [], "switching away removes every Samsara listener");
  stage.show(paradigmOf("samsara"));
  assert.equal(c.live.length, wired, "switching back mounts once");
  assert.equal(c.adds(), wired * 2);
  stage.show(paradigmOf("hybrid"));
  assert.deepEqual(c.live, []);
});

// @req UX-5 UI-3
test("nav is a pure string function in every paradigm: it touches no page, even when one is there", () => {
  const g = globalThis as any;
  const had = "document" in g;
  const before = g.document;
  g.document = new Proxy({}, { get: () => { throw new Error("nav touched the page"); } });
  try {
    for (const p of PARADIGMS as any[]) assert.equal(typeof p.nav(VIEWS, { view: "overview", defs: [] }), "string", p.id);
  } finally {
    if (had) g.document = before; else delete g.document;
  }
});

// @req UX-5 UI-9
test("frame is optional with a pass-through default; a paradigm that has one gets the view, the html, the ctx and the model", () => {
  const bare = { id: "bare", present: () => "<p>mine</p>", nav: () => "" };
  assert.equal(presentView(bare, "flow", {}, [], {}), "<p>mine</p>", "no frame: the html as it is");
  assert.equal((paradigmOf("classic") as any).frame, undefined, "Classic is the pass-through: it has no frame");
  const seen: any[] = [];
  const framed = { ...bare, frame: (...a: any[]) => { seen.push(a); return "framed"; } };
  assert.equal(presentView(framed, "flow", {}, [], {}), "framed");
  const [view, html, ctx, model] = seen[0];
  assert.equal(view, "flow");
  assert.equal(html, "<p>mine</p>");
  assert.equal(ctx.view, "flow");
  assert.equal(model.view, "flow");
  assert.equal(model.loading, true, "the model says when the view is still loading: no need to read the html");
});

// @req UX-5 UI-3
test("ctx: nav gets only {view, defs}; present and frame get the page state plus defs and view", () => {
  const got: Record<string, any> = {};
  const spy = { id: "spy", nav: (_v: unknown, ctx: any) => { got.nav = ctx; return ""; }, present: (_v: unknown, _m: unknown, ctx: any) => { got.present = ctx; return ""; }, frame: (_v: unknown, h: string, ctx: any) => { got.frame = ctx; return h; } };
  const state = { view: "cost", defs: DEFS_STUB, metric: "x", details: true, product: "codex", canApply: false, discover: {}, coachLine: null, range: "30d", paradigm: "spy" };
  navFor(spy, VIEWS, state);
  assert.deepEqual(Object.keys(got.nav).sort(), ["defs", "view"]);
  assert.deepEqual(got.nav, { view: "cost", defs: DEFS_STUB });
  navFor(spy, VIEWS, { view: "flow" });
  assert.deepEqual(got.nav, { view: "flow", defs: [] }, "before the registry loads, no defs");
  const page = { metric: "x", details: true, product: "codex", canApply: false, discover: {}, coachLine: null };
  presentView(spy, "cost", {}, DEFS_STUB, page);
  assert.deepEqual(got.present, { ...page, defs: DEFS_STUB, view: "cost" });
  assert.deepEqual(got.frame, got.present);
  // The contract's own words say the same.
  const doc = readFileSync(join(SRC, "paradigms", "index.js"), "utf8");
  assert.match(doc, /nav\(views, \{ view, defs \}\)/);
  assert.match(doc, /mount\?\(doc, win\) -> dispose\(\)/);
  assert.match(doc, /frame\?\(view, contentHtml, ctx, model\)/);
});

// @req UX-1 UI-11
test("the URL accepts exactly the registry's ids, so a fifth paradigm is one registry entry", async () => {
  const nav = await import("../web/src/nav.js");
  assert.equal("PARADIGM_IDS" in nav, false, "no second list of ids outside the registry");
  const ids = (PARADIGMS as any[]).map((p) => p.id);
  const candidates = [...ids, "neon", "Classic", "__proto__", "", "fifth"];
  const accepted = () => candidates.filter((id) => paradigmFrom(`#cost?paradigm=${id}`, "classic") === id);
  assert.deepEqual(accepted(), ids);
  (PARADIGMS as any[]).push({ ...paradigmOf("classic"), id: "fifth", label: "Fifth" });
  try {
    assert.deepEqual(accepted(), [...ids, "fifth"]);
    assert.equal(nextParadigm("hybrid", "ArrowRight"), "fifth");
    assert.match(paradigmSwitcher("fifth"), /data-paradigm="fifth" aria-checked="true"/);
  } finally {
    (PARADIGMS as any[]).pop();
  }
});
