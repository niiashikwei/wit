// The Google Earth paradigm: every view is a place on a stylised globe, the altitude is the level of
// detail (orbit = the answer, region = a placemark's "Why?", street = the details), key numbers are
// placemarks, Coach, Discover and Improvements are guided tours, and the graphics are never the only
// way to reach a number: each has a text equivalent (the placemark cards) and is aria-hidden.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  EARTH_PLACES,
  earthAltitude,
  earthGlobe,
  earthNavIcon,
  earthParadigm,
  earthPlacemarks,
  earthProfile,
  earthTour,
  earthZoom,
} from "../web/src/paradigms/earth.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = earthParadigm as any;
const SRC = readFileSync(join(import.meta.dirname, "..", "web", "src", "paradigms", "earth.js"), "utf8");
const model = (view: string, s: Record<string, any> = {}, data: any = DATA) => viewModel(view, data, { ...states(view)[0]!.s, ...s, defs: DEFS }) as any;
const render = (view: string, s: Record<string, any> = {}) => presentView(P, view, DATA, DEFS, { ...states(view)[0]!.s, ...s });
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

// ---------- identity and the shared bundle scope ----------

// @req UX-1 UX-5
test("earth: the Google Earth paradigm keeps its id, label and blurb, and every top-level name in its file starts with earth", () => {
  assert.equal(P.id, "earth");
  assert.equal(P.label, "Google Earth");
  assert.ok(P.blurb.endsWith("."));
  const tops = [...SRC.matchAll(/^(?:export\s+)?(?:const|let|function\*?|class)\s+([\w$]+)/gm)].map((m) => m[1]!);
  assert.ok(tops.length > 5);
  for (const n of tops) assert.match(n, /^(earth|EARTH_)/, `${n}: one shared bundle scope, so every name carries the earth prefix`);
});

// ---------- altitude = level of detail ----------

// @req UX-7 UX-2 UI-9
test("altitude follows the page's level: orbit by default, region with a Why? open, street with details shown (Practices and the Glossary always street)", () => {
  assert.equal(earthAltitude("flow", {}), "orbit");
  assert.equal(earthAltitude("flow", { metric: "dora.leadTime" }), "region");
  assert.equal(earthAltitude("flow", { details: true }), "street");
  assert.equal(earthAltitude("flow", { details: true, metric: "dora.leadTime" }), "street");
  assert.equal(earthAltitude("practices", {}), "street");
  assert.equal(earthAltitude("glossary", {}), "street");
  assert.equal(earthAltitude("cost", undefined), "orbit");
});

// @req UX-7 UX-2 UI-9 UI-13
test("the zoom cluster: + descends to street level (details), − climbs one level (details off, else the Why? closed); a disabled end says why", () => {
  const z = (view: string, s: Record<string, any>) => earthZoom(view, model(view, s), earthAltitude(view, s));
  const orbit = z("flow", {});
  assert.match(orbit, /role="group" aria-label="Altitude"/);
  assert.match(orbit, /<button[^>]*class="earth-zoom earth-in"[^>]*data-act="details"[^>]*aria-expanded="false"[^>]*aria-controls="det-flow"[^>]*aria-label="Descend to street level: show details"/);
  assert.match(orbit, /<button[^>]*class="earth-zoom earth-out"[^>]*disabled[^>]*aria-label="Already in orbit"/);
  assert.match(orbit, /aria-current="step"[^>]*>[^<]*<span[^>]*>Orbit/);
  const region = z("flow", { metric: "dora.leadTime" });
  assert.match(region, /class="earth-zoom earth-out"[^>]*data-act="close-why"[^>]*aria-label="Climb to orbit: close Lead time for changes"/);
  assert.match(region, /aria-current="step"[^>]*>[^<]*<span[^>]*>Region/);
  const street = z("flow", { details: true, metric: "dora.leadTime" });
  assert.match(street, /class="earth-zoom earth-in"[^>]*disabled[^>]*aria-label="Already at street level"/);
  assert.match(street, /class="earth-zoom earth-out"[^>]*data-act="details"[^>]*aria-expanded="true"[^>]*aria-label="Climb from street level: hide details"/);
  assert.match(street, /aria-current="step"[^>]*>[^<]*<span[^>]*>Street/);
  const prac = z("practices", {});
  assert.match(prac, /earth-in"[^>]*disabled[^>]*aria-label="Practices stay at street level"/);
  assert.match(prac, /earth-out"[^>]*disabled/);
  assert.match(z("practices", { metric: "practices.on" }), /earth-out"[^>]*data-act="close-why"/);
  assert.match(z("flow", { metric: "dora.timeToRestore" }), /aria-label="Climb to orbit: close the open Why\?"/, "a Why? that is not a key number");
  assert.match(z("flow", { metric: "not.a.metric" }), /earth-out"[^>]*disabled[^>]*aria-label="Already in orbit"/, "a metric with no Why? has nothing to close");
  assert.match(render("flow", { metric: "dora.timeToRestore" }), /<div class="earth-balloon"><section class="why"/, "no placemark, no tail position");
  assert.equal(count(orbit, /<svg[^>]*aria-hidden="true"/g), 1, "the compass is decoration");
});

// ---------- the presentation ----------

// @req UX-2 UI-9
test("present: the headline over the globe, the key numbers as numbered placemark cards, the coach line, lens, Why? balloon, field notes and a details button", () => {
  const html = render("overview");
  const m = model("overview");
  assert.match(html, /^<div class="earth-scene earth-alt-orbit" data-earth-view="overview">/);
  assert.ok(html.includes(`<p class="headline" aria-live="polite">${m.headline.replace(/&/g, "&amp;")}</p>`) || html.includes('<p class="headline" aria-live="polite">'), "headline");
  assert.match(html, /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts.<\/a><\/p>/);
  assert.equal(count(html, /class="earth-pm"/g), 4);
  for (const [i, k] of m.keyNumbers.entries()) {
    assert.match(html, new RegExp(`<li class="earth-pm"><span class="earth-badge earth-b-${k.verdict}" aria-hidden="true">${i + 1}</span><div class="num s-${k.verdict}`), k.id);
  }
  assert.match(html, /<div class="earth-notes">/, "Overview's next actions sit in field notes");
  assert.match(html, /class="btn earth-descend" data-act="details" aria-expanded="false" aria-controls="det-overview">Descend to street level · Show details</);
  assert.ok(!html.includes("earth-balloon"));
  const why = render("flow", { metric: "dora.leadTime" });
  assert.match(why, /earth-alt-region/);
  assert.match(why, /<div class="earth-balloon" data-earth-pin="2">/, "the open Why? is a balloon on its placemark");
  const det = render("flow", { details: true });
  assert.match(det, /earth-alt-street/);
  assert.match(det, /Climb to orbit · Hide details/);
  assert.match(render("flow", { details: true, metric: "dora.leadTime" }), /Climb to region · Hide details/);
  assert.ok(!render("flow").includes("earth-notes"), "no empty notes");
  assert.ok(!render("practices").includes("earth-descend"), "Practices has no details toggle");
  assert.match(render("flow", { product: "codex" }), /<div class="earth-loc">[^]*lens-note[^]*class="headline"/, "the lens note sits with the headline");
});

// @req UX-2 UI-9
test("the location card tallies its placemarks by band, in words", () => {
  assert.match(render("quality"), /<p class="earth-tally">4 placemarks · 1 bad · 3 need a look<\/p>/);
  assert.match(render("flow"), /<p class="earth-tally">4 placemarks · 1 bad · 2 good<\/p>/);
  assert.match(render("overview"), /<p class="earth-tally">4 placemarks · 1 needs a look<\/p>/);
  assert.match(render("setup"), /<p class="earth-tally">4 placemarks<\/p>/);
});

// @req UX-2
test("present falls back to Classic while loading and for the Glossary; the frame still wraps it", () => {
  assert.equal(P.present("flow", model("flow", {}, {}), {}), null);
  assert.equal(P.present("glossary", viewModel("glossary", DATA, { defs: DEFS }), {}), null);
  const loading = presentView(P, "flow", {}, DEFS, {});
  assert.match(loading, /^<div class="earth-scene earth-alt-orbit" data-earth-view="flow"><div class="earth-acquire"[^>]*>/);
  assert.match(loading, /skel/);
});

// @req UX-2 UI-14
test("placemarks: each action is a flagged pin with what, impact and status, on the views whose Classic summary does not list them already", () => {
  const cost = model("cost");
  const pm = earthPlacemarks("cost", cost);
  assert.match(pm, /<section class="earth-flags" aria-labelledby="earth-flags-cost">/);
  assert.equal(count(pm, /<li/g), cost.actions.length);
  assert.match(pm, /Run x on Haiku/);
  assert.match(pm, /saves ~\$1–2 a week/);
  assert.match(pm, /Suggested/);
  assert.match(pm, /Worked/);
  assert.match(pm, /on Estimated cost/);
  assert.equal(earthPlacemarks("overview", model("overview")), "", "Overview lists them in Do this next");
  assert.equal(earthPlacemarks("improvements", model("improvements")), "", "Improvements lists them in its details");
  assert.equal(earthPlacemarks("flow", model("flow")), "", "no actions, no section");
  const odd = { ...cost, actions: [{ id: "z", what: "Do <b>it</b>", status: "weird", impact: "<i>", metric: "nope" }] };
  const h = earthPlacemarks("cost", odd);
  assert.ok(h.includes("Do &lt;b&gt;it&lt;/b&gt;") && h.includes("&lt;i&gt;") && h.includes(">weird<") && h.includes("on nope"), "escaped; unknown status and metric shown as given");
});

// @req UX-2 UI-9
test("guided tours (Voyager): Coach, Discover and Improvements walk headline → each key number → the next step; other views have none", () => {
  for (const v of ["coach", "discover", "improvements"]) {
    const m = model(v);
    const t = earthTour(v, m);
    assert.match(t, new RegExp(`<section class="earth-tour" aria-labelledby="earth-tour-${v}">`));
    assert.equal(count(t, /<li class="earth-stop/g), m.keyNumbers.length + 2, v);
    for (const k of m.keyNumbers) assert.ok(t.includes(k.display.replace(/&/g, "&amp;")), `${v} ${k.id}`);
  }
  assert.match(earthTour("coach", model("coach")), /Run x on Haiku/, "the last stop is the first action");
  assert.match(earthTour("discover", model("discover")), /Descend to street level/, "no action: the last stop is the details");
  assert.equal(earthTour("flow", model("flow")), "");
  assert.ok(render("coach").includes("earth-tour") && !render("cost").includes("earth-tour"));
});

// ---------- the graphics, and their text equivalents ----------

// @req UI-13 UX-2
test("the globe is decoration with a text equivalent: aria-hidden, one numbered pin per placemark card, coloured by its band", () => {
  for (const v of SUMMARY_VIEWS) {
    const m = model(v);
    const g = earthGlobe(v, m, "orbit");
    assert.match(g, /^<svg class="earth-globe" viewBox="0 0 400 400" aria-hidden="true" focusable="false">/, v);
    assert.equal(count(g, /<g class="earth-pin /g), m.keyNumbers.length, v);
    for (const [i, k] of m.keyNumbers.entries()) assert.match(g, new RegExp(`<g class="earth-pin earth-p-${k.verdict}[^"]*"[^>]*>[^]*?>${i + 1}</text>`), `${v} pin ${i + 1}`);
    assert.ok(!/data-act|tabindex|<a /.test(g), `${v}: nothing in the picture is a control`);
    const cards = render(v);
    for (const [i] of m.keyNumbers.entries()) assert.match(cards, new RegExp(`aria-hidden="true">${i + 1}</span><div class="num`), `${v} card ${i + 1}`);
  }
  assert.match(earthGlobe("flow", model("flow", { metric: "dora.leadTime" }), "region"), /<g class="earth-pin earth-p-good earth-open"/, "the open placemark is raised");
});

// @req UI-13
test("the globe is drawn from the view's place: land and graticule stay on the disc, the far side is not drawn, ids are per view", () => {
  const views = VIEWS.map((v: any) => v.key);
  assert.deepEqual(Object.keys(EARTH_PLACES), views);
  for (const v of views) assert.ok(Math.abs((EARTH_PLACES as any)[v].lat) <= 60 && Math.abs((EARTH_PLACES as any)[v].lon) <= 180, v);
  const g = earthGlobe("cost", model("cost"), "orbit");
  assert.equal(g, earthGlobe("cost", model("cost"), "orbit"), "deterministic");
  assert.notEqual(g, earthGlobe("flow", model("flow"), "orbit"), "each view is somewhere else");
  for (const m of g.matchAll(/<path class="earth-(?:land|grid)[^"]*" d="([^"]+)"/g)) {
    for (const [, x, y] of m[1]!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) assert.ok(Math.hypot(Number(x) - 200, Number(y) - 200) <= 170.01, `${x},${y} on the disc`);
  }
  assert.match(g, /id="earth-sea-cost"/);
  assert.match(g, /fill="url\(#earth-sea-cost\)"/);
  // The other places: dots on the near side only, the focus place is the one at the centre.
  const dots = [...g.matchAll(/<circle class="earth-city( earth-here)?" cx="([\d.-]+)" cy="([\d.-]+)"/g)];
  assert.ok(dots.length >= 2 && dots.length < views.length, "far-side places are not drawn");
  const here = dots.filter((d) => d[1]);
  assert.equal(here.length, 1);
  assert.deepEqual([here[0]![2], here[0]![3]], ["200", "200"]);
  assert.match(g, /<g class="earth-body">/, "the altitude scales the body from CSS, so the fly-to never replays on a live re-render");
  assert.match(earthGlobe("cost", model("cost"), "street"), /<g class="earth-pins earth-at-street">/);
});

// @req UI-13 UX-2
test("the elevation profile: peaks are the placemarks that need a look, in a figure whose caption says so; none for fewer than two numbers", () => {
  const m = model("quality");
  const p = earthProfile("quality", m);
  assert.match(p, /^<figure class="earth-profile"><div class="earth-prof-plot" aria-hidden="true"><svg/);
  assert.match(p, /<figcaption[^>]*>Elevation profile: the higher the ground, the more that placemark needs a look\. Its numbers are the cards above\.<\/figcaption>/);
  assert.equal(count(p, /<span class="earth-wp/g), m.keyNumbers.length);
  const y = (verdict: string) => Number(p.match(new RegExp(`<span class="earth-wp earth-p-${verdict}" style="left:[\\d.]+%;top:([\\d.]+)px"`))![1]);
  assert.ok(y("bad") < y("warn"), "bad stands higher than warn");
  const flow = earthProfile("flow", model("flow"));
  const fy = (verdict: string) => Number(flow.match(new RegExp(`<span class="earth-wp earth-p-${verdict}" style="left:[\\d.]+%;top:([\\d.]+)px"`))![1]);
  assert.ok(fy("bad") < fy("good") && fy("unknown") > fy("bad"), "good and unknown lie low");
  assert.equal(earthProfile("x", { keyNumbers: [{ verdict: "good" }] }), "");
});

// ---------- navigation ----------

// @req UI-13 UX-4 UI-8
test("nav: a rail of places, one tab per view with an aria-hidden icon and its label, nothing else in the tablist", () => {
  const nav = P.nav(VIEWS, { view: "cost" });
  const t = tags(nav);
  const top = t.filter((x) => x.name === "a");
  assert.equal(top.length, VIEWS.length);
  for (const v of VIEWS as any[]) {
    assert.ok(nav.includes(`<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="earth-tab">`), v.key);
    assert.ok(nav.includes(`<span class="earth-tab-l">${v.label}</span>`), v.key);
  }
  assert.equal(count(nav, /<svg[^>]*aria-hidden="true"/g), VIEWS.length);
  assert.ok(!nav.replace(/<a [^]*?<\/a>/g, "").trim(), "only tabs at the top level of the tablist");
  for (const v of VIEWS as any[]) assert.match(earthNavIcon(v.key), /^<svg/);
  assert.equal(earthNavIcon("nope"), earthNavIcon("overview"), "an unknown view gets the globe");
  for (const x of t.filter((x) => x.name === "svg")) assert.equal(attr(x, "focusable"), "false");
});

// ---------- tokens and CSS ----------

/** WCAG relative luminance and contrast of two #rrggbb colours. */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

// @req UI-13 UX-4
test("tokens: light is day, dark is night; the page background is pinned; every text colour passes AA on the surfaces it sits on", () => {
  const { light, dark } = P.tokens;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  assert.equal(light["--bg"], "#eef3f7");
  assert.equal(dark["--bg"], "#0d1620");
  for (const [mode, t] of [["light", light], ["dark", dark]] as const) {
    for (const fg of ["--ink", "--ink-2", "--muted", "--ok", "--part", "--miss", "--run", "--new"]) {
      for (const bg of ["--bg", "--surface", "--earth-card"]) {
        const c = contrast(t[fg], t[bg]);
        assert.ok(c >= 4.5, `${mode} ${fg} on ${bg}: ${c.toFixed(2)}`);
      }
    }
    for (const fg of ["--earth-hud-ink"]) assert.ok(contrast(t[fg], t["--earth-hud"]) >= 4.5, `${mode} status bar`);
    assert.ok(contrast(t["--earth-rail-ink"], t["--earth-rail"]) >= 4.5, `${mode} rail`);
    assert.ok(contrast(t["--earth-rail-on"], t["--earth-rail"]) >= 4.5, `${mode} rail selected`);
    for (const [b, ink] of [["--earth-pin-good", "--earth-pin-ink"], ["--earth-pin-bad", "--earth-pin-ink"], ["--earth-pin-unknown", "--earth-pin-ink"], ["--earth-pin-warn", "--earth-pin-ink-warn"]]) assert.ok(contrast(t[ink!], t[b!]) >= 4.5, `${mode} ${b}`);
  }
});

// @req UX-7 UX-5 UI-13
test("css: every rule is scoped to the earth paradigm, keyframes are earth-named, reduced motion stops every animation, and a 360 px layout exists", () => {
  const css: string = P.css;
  const props = [...css.matchAll(/@property\s+([\w-]+)\s*\{[^{}]*\}/g)].map((m) => m[1]);
  assert.deepEqual(props, ["--earth-zz", "--earth-tilt"], "registered so the altitude can transition");
  for (const [lvl, z] of [["region", "1.8"], ["street", "3.2"]]) assert.ok(css.includes(`.viewpanel:has(.earth-alt-${lvl}){--earth-zz:${z}`), lvl);
  assert.match(css, /\.viewpanel\{--earth-zz:1;[^}]*transition:--earth-zz/, "the fly-to: the persistent panel transitions the altitude");
  const rules = css.replace(/@property[^{]+\{[^{}]*\}/g, "").replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "").replace(/\}\s*\}/g, "}");
  for (const [, sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const s of sel!.split(",")) assert.ok(s.trim().startsWith(':root[data-paradigm="earth"]'), `unscoped: ${s.trim()}`);
  }
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) assert.match(name!, /^earth-/);
  assert.ok(count(css, /@keyframes/g) >= 3);
  const reduce = css.match(/@media \(prefers-reduced-motion: ?reduce\)\{([^]*?)\}\}/);
  assert.ok(reduce, "a reduced-motion block");
  assert.match(reduce![1]!, /animation:none!important/);
  assert.match(reduce![1]!, /transition:none!important/);
  assert.match(css, /@media \(max-width: ?640px\)/);
  assert.match(css, /#ranges::before\{[^}]*linear-gradient/, "the range is a time slider: a track behind its stops");
  assert.match(css, /#ranges button\[aria-pressed="true"\]::before\{/, "the chosen range is the slider's thumb");
  assert.match(css, /\.cmdk::before\{[^}]*border-radius:50%/, "⌘K is the search box, with a magnifier");
  assert.doesNotThrow(() => cssFor(P));
  assert.ok(!/url\((?!#)/.test(css.replace(/url\(#/g, "")) || !/url\(["']?https?:/.test(css), "no network");
  assert.ok(!/@import|https?:\/\//.test(css), "no network, no external fonts");
});

// @req UI-13
test("the frame marks the altitude and the view, and every view at every state renders without throwing", () => {
  for (const v of SUMMARY_VIEWS) for (const { s, data } of states(v)) assert.match(presentView(P, v, data, DEFS, s), /^<div class="earth-scene earth-alt-(orbit|region|street)" data-earth-view=/);
  assert.match(P.frame("glossary", "<p>x</p>", { view: "glossary" }, { loading: false }), /earth-alt-street" data-earth-view="glossary"><p>x<\/p>/);
  // The "acquiring imagery" overlay follows the model's loading flag, not the shape of the html.
  assert.doesNotMatch(P.frame("flow", '<div class="skel">x</div>', { view: "flow" }, { loading: false }), /earth-acquire/);
  assert.match(P.frame("flow", "<p>anything</p>", { view: "flow" }, { loading: true }), /earth-acquire/);
});

// @req UI-14
test("untrusted strings stay text: a poisoned headline, key number, coach line and action are escaped everywhere earth puts them", () => {
  const bad = '<img src=x onerror=alert(1)>"';
  const m = model("cost");
  const poisoned = { ...m, headline: bad, coachLine: bad, keyNumbers: m.keyNumbers.map((k: any) => ({ ...k, label: bad, display: bad })), actions: m.actions.map((a: any) => ({ ...a, what: bad, impact: bad })) };
  for (const html of [P.present("cost", poisoned, { view: "cost" }), earthTour("coach", poisoned), earthPlacemarks("cost", poisoned)]) {
    assert.ok(!html.includes("<img"), html.slice(0, 200));
  }
});
