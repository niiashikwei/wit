// The paradigm registry: three ways to present the same dashboard (Classic, Samsara, Matrix; Bleach,
// Stormlight and Hybrid were removed in 2.12, UX-29), their tokens, the switcher and the paradigm's place in the URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bundle, MODULES } from "../build/inline.ts";
import { esc } from "../web/src/format.js";
import { DEFAULTS, parseHash, renderResults, search, searchIndex, toHash, VIEWS, withAsk } from "../web/src/nav.js";
import { addAnswer, ANSWER_LIMIT, cssFor, DEFAULT_PARADIGM, navFor, nextParadigm, paradigmFrom, paradigmOf, PARADIGMS, paradigmStage, paradigmSwitcher, presentView } from "../web/src/paradigms/index.js";

const SRC = join(import.meta.dirname, "..", "web", "src");
const DEFS_STUB = [{ id: "x" }];
const PARADIGM_IDS = (PARADIGMS as any[]).map((p) => p.id);

// @req UI-3
test("three paradigms, Classic first and the default; an unknown id is Classic", () => {
  assert.deepEqual(PARADIGMS.map((p: any) => p.id), ["classic", "samsara", "matrix"]);
  assert.equal(DEFAULT_PARADIGM, "classic");
  for (const id of [undefined, null, "", "bogus", "__proto__", "Classic", "bleach", "stormlight", "hybrid"]) assert.equal((paradigmOf(id) as any).id, "classic", String(id));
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
  assert.equal(parseHash("#cost?paradigm=matrix").paradigm, "matrix");
  assert.equal(paradigmFrom("#cost?paradigm=neon", "matrix"), "classic", "a bad value is Classic");
  assert.equal(toHash({ ...parseHash("#cost"), paradigm: "classic" }), "#cost");
  assert.equal(toHash({ ...parseHash("#cost?range=30d&details=1"), paradigm: "samsara" }), "#cost?range=30d&details=1&paradigm=samsara");
  assert.deepEqual(parseHash(toHash({ ...DEFAULTS, view: "coach", paradigm: "matrix" })), { ...DEFAULTS, view: "coach", paradigm: "matrix" });
  // A link with a paradigm wins; a link without one (a tab, a chip) keeps the saved choice.
  assert.equal(paradigmFrom("#coach?paradigm=matrix", "samsara"), "matrix");
  // A design that never shipped (an early link, an old saved choice) is Classic.
  assert.equal(paradigmFrom("#coach?paradigm=earth", "samsara"), "classic", "a stale link");
  assert.equal(paradigmFrom("#coach", "earth"), "classic", "a stale saved choice");
  assert.equal(paradigmFrom("#coach?paradigm=bogus", "samsara"), "classic");
  assert.equal(paradigmFrom("#coach", "samsara"), "samsara");
  assert.equal(paradigmFrom("", "nonsense"), "classic");
  assert.equal(paradigmFrom(undefined, null), "classic");
});

// @req UI-11 UX-1
test("a design named before the # (`/?paradigm=matrix#cost`) is read too: the hash's own wins, a bad one is Classic, none keeps the saved choice", () => {
  assert.equal(paradigmFrom("#cost", "samsara", "?paradigm=matrix"), "matrix", "the real query string counts");
  assert.equal(paradigmFrom("#cost?paradigm=samsara", "classic", "?paradigm=matrix"), "samsara", "the hash wins");
  assert.equal(paradigmFrom("#cost", "samsara", "?paradigm=neon"), "classic", "a bad value is Classic");
  assert.equal(paradigmFrom("#cost", "samsara", "?range=30d"), "samsara", "no design named keeps the saved choice");
  assert.equal(paradigmFrom("#cost", "samsara", ""), "samsara");
  assert.equal(paradigmFrom("#cost", "samsara"), "samsara");
  assert.equal(paradigmFrom("#cost", "samsara", "?paradigm="), "classic", "an empty value is a bad one");
});

// @req UI-13
test("the switcher is a labelled radiogroup with one checked, focusable radio; arrows, Home and End move the choice", () => {
  const html = paradigmSwitcher("matrix");
  assert.match(html, /role="radiogroup"/);
  assert.match(html, /aria-labelledby="paradigm-l"/);
  assert.match(html, /<[a-z]+[^>]*id="paradigm-l"[^>]*>Design<\/[a-z]+>/);
  assert.equal((html.match(/role="radio"/g) ?? []).length, 3, "three designs");
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(html, /data-paradigm="matrix" aria-checked="true" tabindex="0"/);
  assert.match(html, /role="radiogroup"[^>]*style="--n:3;--i:2"/, "the sliding indicator sits under the checked lens");
  assert.equal((html.match(/tabindex="-1"/g) ?? []).length, 2, "roving tabindex: only the checked radio is in the tab order");
  for (const id of ["bleach", "stormlight", "hybrid"]) assert.ok(!html.includes(`data-paradigm="${id}"`), `no ${id}`);
  assert.match(paradigmSwitcher("bogus"), /data-paradigm="classic" aria-checked="true"/);
  for (const p of PARADIGMS as any[]) assert.ok(html.includes(p.blurb) && html.includes(p.label), p.id);
  assert.deepEqual(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End", "x", "Enter"].map((k) => nextParadigm("classic", k)), ["samsara", "samsara", "matrix", "matrix", "classic", "matrix", null, null]);
  assert.equal(nextParadigm("matrix", "ArrowRight"), "classic", "wraps round");
  assert.equal(nextParadigm("hybrid", "ArrowRight"), "samsara", "a removed design is Classic");
  assert.equal(nextParadigm("bogus", "ArrowRight"), "samsara", "an unknown current is Classic");
});

// @req UI-3
test("the page bundle holds the paradigm files after nav.js, and all of them evaluate together in one scope (no clashing names)", () => {
  for (const f of ["paradigms/geometry.js", "paradigms/model.js", "paradigms/classic.js", "paradigms/samsara.js", "paradigms/matrix.js", "paradigms/removed.js", "paradigms/index.js"]) assert.ok(MODULES.includes(f), f);
  for (const f of ["paradigms/bleach-art.js", "paradigms/bleach.js", "paradigms/stormlight-art.js", "paradigms/stormlight.js", "paradigms/hybrid.js"]) assert.ok(!MODULES.includes(f), `${f} was removed with its design`);
  assert.ok(MODULES.indexOf("paradigms/removed.js") < MODULES.indexOf("paradigms/index.js"));
  assert.ok(MODULES.indexOf("paradigms/index.js") === MODULES.length - 1 && MODULES.indexOf("nav.js") < MODULES.indexOf("paradigms/geometry.js"));
  const W = new Function(`${bundle((f) => readFileSync(join(SRC, f), "utf8"))}; return W;`)();
  assert.deepEqual(W.PARADIGMS.map((p: any) => p.id), PARADIGM_IDS);
  assert.equal(typeof W.presentView, "function");
  assert.equal(typeof W.viewModel, "function");
  assert.ok(W.paradigmOf("matrix").nav(VIEWS, {}).includes('href="#glossary"'));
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
  assert.deepEqual((PARADIGMS as any[]).filter((p) => p.mount).map((p) => p.id), ["samsara", "matrix"], "Samsara and Matrix wire the page");
  const c = listenerCounter();
  const stage = paradigmStage(c.doc, c.win);
  assert.equal(stage.show(paradigmOf("classic")), true, "Classic has no mount: nothing wired");
  assert.equal(c.live.length, 0);
  assert.equal(stage.show(paradigmOf("samsara")), true);
  const wired = c.live.length;
  assert.ok(wired >= 5, `Samsara wires the page (${wired} listeners)`);
  assert.equal(stage.show(paradigmOf("samsara")), false, "the same paradigm again changes nothing");
  assert.equal(c.live.length, wired, "no double wiring");
  stage.show(paradigmOf("classic"));
  assert.deepEqual(c.live, [], "switching away removes every Samsara listener");
  stage.show(paradigmOf("samsara"));
  assert.equal(c.live.length, wired, "switching back mounts once");
  assert.equal(c.adds(), wired * 2);
  stage.show(paradigmOf("classic"));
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
  assert.equal(presentView(bare, "coach", {}, [], {}), "<p>mine</p>", "no frame: the html as it is");
  assert.equal((paradigmOf("classic") as any).frame, undefined, "Classic is the pass-through: it has no frame");
  const seen: any[] = [];
  const framed = { ...bare, frame: (...a: any[]) => { seen.push(a); return "framed"; } };
  assert.equal(presentView(framed, "coach", {}, [], {}), "framed");
  const [view, html, ctx, model] = seen[0];
  assert.equal(view, "coach");
  assert.equal(html, "<p>mine</p>");
  assert.equal(ctx.view, "coach");
  assert.equal(model.view, "coach");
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
  navFor(spy, VIEWS, { view: "coach" });
  assert.deepEqual(got.nav, { view: "coach", defs: [] }, "before the registry loads, no defs");
  const page = { metric: "x", details: true, product: "codex", canApply: false, discover: {}, coachLine: null };
  presentView(spy, "cost", {}, DEFS_STUB, page);
  assert.deepEqual(got.present, { ...page, defs: DEFS_STUB, view: "cost" });
  assert.deepEqual(got.frame, got.present);
  // The contract's own words say the same.
  const doc = readFileSync(join(SRC, "paradigms", "index.js"), "utf8");
  assert.match(doc, /nav\(views, \{ view, defs \}\)/);
  assert.match(doc, /mount\?\(doc, win, page\) -> dispose\(\)/);
  assert.match(doc, /items\(view, metric\?\) -> Promise<\{ title, columns, rows, more \}>/);
  assert.match(doc, /ask\?\(text, ctx\) -> \{ answer, evidence \} \| null/);
  assert.match(doc, /askSlot\?\(ctx\) -> html/);
  assert.match(doc, /frame\?\(view, contentHtml, ctx, model\)/);
});

// @req UX-1 UI-11
test("the URL accepts exactly the registry's ids, so a further paradigm is one registry entry", async () => {
  const nav = await import("../web/src/nav.js");
  assert.equal("PARADIGM_IDS" in nav, false, "no second list of ids outside the registry");
  const ids = (PARADIGMS as any[]).map((p) => p.id);
  const candidates = [...ids, "neon", "Classic", "__proto__", "", "fifth"];
  const accepted = () => candidates.filter((id) => paradigmFrom(`#cost?paradigm=${id}`, "classic") === id);
  assert.deepEqual(accepted(), ids);
  (PARADIGMS as any[]).push({ ...paradigmOf("classic"), id: "fifth", label: "Fifth" });
  try {
    assert.deepEqual(accepted(), [...ids, "fifth"]);
    assert.equal(nextParadigm("matrix", "ArrowRight"), "fifth");
    assert.match(paradigmSwitcher("fifth"), /data-paradigm="fifth" aria-checked="true"/);
  } finally {
    (PARADIGMS as any[]).pop();
  }
});

// @req UX-11
test("the design bar: three lens tiles, each a drawn glyph, its name and its one line; never a .btn, and no paradigm token", () => {
  const html = paradigmSwitcher("samsara");
  assert.doesNotMatch(html, /class="[^"]*\bbtn\b/, "not styled as a button among buttons");
  assert.doesNotMatch(html, /class="[^"]*\bseg\b/, "not the range buttons' segmented look");
  const tiles = [...html.matchAll(/<button [^>]*class="lens"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.equal(tiles.length, PARADIGMS.length);
  const glyphs = new Set<string>();
  for (const [i, p] of (PARADIGMS as any[]).entries()) {
    const t = tiles[i]![0];
    assert.match(t, new RegExp(`data-paradigm="${p.id}"`));
    assert.match(t, /<svg class="lens-g" viewBox="0 0 32 32" aria-hidden="true" focusable="false">/, `${p.id}: a drawn glyph, hidden from screen readers`);
    const g = t.match(/<svg[\s\S]*?<\/svg>/)![0];
    glyphs.add(g);
    assert.match(t, new RegExp(`<span class="lens-n">${p.label}</span>`), `${p.id}: its name is the radio's accessible name`);
    assert.match(t, new RegExp(`aria-describedby="lens-d-${p.id}"`));
    assert.match(t, new RegExp(`<span class="lens-d" id="lens-d-${p.id}" aria-hidden="true">${esc(p.blurb).replace(/[.?*+()]/g, "\\$&")}</span>`), `${p.id}: its one line describes it`);
  }
  assert.equal(glyphs.size, PARADIGMS.length, "a different glyph for each lens");
  assert.match(html, /<span class="lens-ind" aria-hidden="true"><\/span>/, "one sliding indicator");
  assert.doesNotMatch(html, /var\(--(?!dbar-)/, "the bar reads no paradigm token");
  assert.match(paradigmSwitcher("bogus"), /style="--n:3;--i:0"/);
  // A paradigm with no glyph of its own gets the plain grid.
  (PARADIGMS as any[]).push({ ...paradigmOf("classic"), id: "fourth", label: "Fourth", blurb: "Another." });
  try {
    const h = paradigmSwitcher("fourth");
    assert.match(h, /style="--n:4;--i:3"/);
    const svgs = [...h.matchAll(/<svg[\s\S]*?<\/svg>/g)].map((m) => m[0]);
    assert.equal(svgs[3], svgs[0], "the grid");
  } finally {
    (PARADIGMS as any[]).pop();
  }
});

// ---------- the hooks the shell gives a paradigm: its own place in the URL, the page API, Ask ----------

// @req UX-15 UI-11
test("`alt` is a paradigm's own place in the URL (Matrix's depth and focus): kept when set, left out when not, a bad value dropped", () => {
  assert.equal(DEFAULTS.alt, null);
  assert.equal(parseHash("#cost").alt, null);
  assert.equal(parseHash("#cost?alt=3:cost.estimated&paradigm=matrix").alt, "3:cost.estimated");
  for (const bad of ["", "<x>", "a b", "x".repeat(61), "-1"]) assert.equal(parseHash(`#cost?alt=${encodeURIComponent(bad)}`).alt, null, bad);
  assert.equal(toHash({ ...parseHash("#coach"), alt: "4" }), "#coach?alt=4");
  assert.equal(toHash({ ...parseHash("#coach?details=1&paradigm=matrix"), alt: "1,2.5" }), "#coach?details=1&paradigm=matrix&alt=1%2C2.5");
  assert.deepEqual(parseHash(toHash({ ...DEFAULTS, view: "cost", alt: "2:x", paradigm: "matrix" })), { ...DEFAULTS, view: "cost", alt: "2:x", paradigm: "matrix" });
});

// @req UX-15 UX-5
test("mount gets the page: the stage hands every mount the same page API, and Classic's pipeline ignores the hooks in ctx", () => {
  const c = listenerCounter();
  const page = { items: async () => ({ title: "", columns: [], rows: [], more: 0 }), go: () => {}, state: () => ({}), rerender: () => {}, ask: () => {} };
  const got: unknown[][] = [];
  const p = { id: "spy", nav: () => "", present: () => null, mount: (...a: unknown[]) => { got.push(a); return () => {}; } };
  paradigmStage(c.doc, c.win, page).show(p);
  assert.deepEqual(got, [[c.doc, c.win, page]]);
  paradigmStage(c.doc, c.win).show(p);
  assert.deepEqual(got[1], [c.doc, c.win, undefined], "a page with no hooks (a test) passes none");
  const s = { metric: null, details: false, items: page.items, answers: [{ q: "q", answer: "<p>a</p>", evidence: [], at: 1 }], alt: "2" };
  const seen: any[] = [];
  presentView({ id: "x", nav: () => "", present: (_v: unknown, m: any, ctx: any) => { seen.push([m, ctx]); return ""; } }, "cost", {}, [], s);
  assert.equal(seen[0][1].items, page.items, "ctx.items is the page's feed");
  assert.deepEqual(seen[0][1].answers, s.answers);
  assert.deepEqual(seen[0][0].answers, s.answers, "the model carries the answers too");
  assert.equal(seen[0][1].alt, "2");
  presentView({ id: "x", nav: () => "", present: (_v: unknown, m: any) => { seen.push([m]); return ""; } }, "cost", {}, [], {});
  assert.deepEqual(seen[1][0].answers, [], "no answers: an empty list");
});

// @req UX-15
test("answers: a paradigm's Ask answer joins the list newest first with its question and evidence; null or a malformed one is no answer", () => {
  const a1 = { answer: "<p>Cost is up.</p>", evidence: [{ view: "cost", metric: "cost.estimated" }, { view: "nowhere" }, { view: "coach", metric: 7 }, null, { view: "coach" }] };
  const one = addAnswer([], " why is cost up? ", a1, 5);
  assert.deepEqual(one, [{ q: "why is cost up?", answer: "<p>Cost is up.</p>", evidence: [{ view: "cost", metric: "cost.estimated" }, { view: "coach" }], at: 5 }], "evidence names known views (a metric only as text)");
  const two = addAnswer(one, "and flow?", { answer: "<p>Flow.</p>" }, 6);
  assert.deepEqual(two.map((x: any) => [x.q, x.evidence]), [["and flow?", []], ["why is cost up?", one[0]!.evidence]]);
  for (const bad of [null, undefined, {}, { answer: 3 }, { answer: "" }, "text"]) assert.equal(addAnswer(two, "q", bad as any, 7), two, JSON.stringify(bad));
  assert.equal(addAnswer(two, "  ", a1, 7), two, "no question, no answer");
  assert.equal(addAnswer(two, undefined, a1, 7), two);
  let list: any[] = [];
  for (let i = 0; i < ANSWER_LIMIT + 3; i++) list = addAnswer(list, `q${i}`, { answer: "<p>a</p>" }, i);
  assert.equal(list.length, ANSWER_LIMIT);
  assert.equal(list[0].q, `q${ANSWER_LIMIT + 2}`);
});

// @req UX-15 UI-34
test("answers: Code evidence keeps the View it names when it is one of the Code tab's, and only on Code", () => {
  const ev = [{ view: "code", pic: "tests", metric: "tests.flaky" }, { view: "code", pic: "pie" }, { view: "code" }, { view: "cost", pic: "tests" }];
  assert.deepEqual(addAnswer([], "q", { answer: "<p>a</p>", evidence: ev }, 1)[0].evidence, [{ view: "code", pic: "tests", metric: "tests.flaky" }, { view: "code" }, { view: "code" }, { view: "cost" }]);
});

// @req UX-15 UI-10
test("⌘K offers \"Ask: <text>\" first only when the design answers questions; otherwise its results are as before", () => {
  const index = searchIndex([], [], []);
  const plain = search(index, "why is ci slow");
  assert.equal(withAsk(plain, "why is ci slow", false), plain, "no ask: the same results");
  const asked = withAsk(plain, "  why is ci slow ", true);
  assert.deepEqual(asked[0], { kind: "ask", label: "Ask: why is ci slow", hint: "Answered from your data", terms: "", target: { ask: "why is ci slow" } });
  assert.deepEqual(asked.slice(1), plain);
  assert.equal(withAsk(plain, "   ", true), plain, "nothing typed: nothing to ask");
  assert.equal(withAsk(plain, undefined, true), plain);
  assert.match(renderResults(asked, 0), /<li role="option" id="pal-0" data-i="0" aria-selected="true"><span class="k k-ask">ask<\/span><b>Ask: why is ci slow<\/b>/);
  assert.deepEqual((PARADIGMS as any[]).filter((p) => p.ask).map((p) => p.id), [], "no design answers questions since Hybrid was removed; the hook stays in the contract (contract.spec.ts's design uses it)");
  for (const p of PARADIGMS as any[]) for (const f of ["ask", "askSlot"]) assert.ok(p[f] === undefined || typeof p[f] === "function", `${p.id}.${f} is optional`);
});
