// The paradigm registry: four ways to present the same dashboard (Classic, Samsara, Google Earth,
// Hybrid), their tokens, the switcher and the paradigm's place in the URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bundle, MODULES } from "../build/inline.ts";
import { DEFAULTS, PARADIGM_IDS, parseHash, toHash, VIEWS } from "../web/src/nav.js";
import { cssFor, DEFAULT_PARADIGM, nextParadigm, paradigmFrom, paradigmOf, PARADIGMS, paradigmSwitcher } from "../web/src/paradigms/index.js";

const SRC = join(import.meta.dirname, "..", "web", "src");

// @req UI-3
test("four paradigms, Classic first and the default; an unknown id is Classic; ids match the URL's list", () => {
  assert.deepEqual(PARADIGMS.map((p: any) => p.id), ["classic", "samsara", "earth", "hybrid"]);
  assert.deepEqual(PARADIGM_IDS, PARADIGMS.map((p: any) => p.id));
  assert.equal(DEFAULT_PARADIGM, "classic");
  for (const id of [undefined, null, "", "bogus", "__proto__", "Classic"]) assert.equal((paradigmOf(id) as any).id, "classic", String(id));
  for (const p of PARADIGMS as any[]) {
    assert.equal(paradigmOf(p.id), p);
    assert.ok(p.label && p.blurb.endsWith("."), p.id);
    for (const f of ["frame", "nav", "present"]) assert.equal(typeof p[f], "function", `${p.id}.${f}`);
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
  assert.equal(parseHash("#cost?paradigm=neon").paradigm, "classic");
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
