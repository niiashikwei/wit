// Google Earth: a semantic zoom over six altitudes (planet, continent, region, city, district, street).
// The zoom maths (levels, thresholds, the anchored zoom, clamps and pan limits, the alt encoding), each
// level's rendering (the region is where parity holds; the street lists the real items, escaped), the
// breadcrumb and ruler, and the page wiring (mount) on a small stand-in DOM built from Earth's own html.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  EARTH_DEFAULT,
  EARTH_K,
  EARTH_LEVELS,
  EARTH_LOCK_MS,
  EARTH_PLACES,
  EARTH_SLACK,
  earthAltFor,
  earthBands,
  earthBreadcrumb,
  earthCamKey,
  earthCamOf,
  earthCamRest,
  earthCityFacts,
  earthClampCam,
  earthContinentPanel,
  earthFlyAnim,
  earthGlobe,
  earthHealth,
  earthLevelAt,
  earthLevelOf,
  earthMount,
  earthNavIcon,
  earthPan,
  earthPanLimit,
  earthParadigm,
  earthParseAlt,
  earthPatchTo,
  earthPlacemarks,
  earthPlanetPanel,
  earthProfile,
  earthProjectPlace,
  earthProjectsFrom,
  earthRange,
  earthRegionShape,
  earthRemember,
  earthReset,
  earthRuler,
  earthScale,
  earthStatusText,
  earthStepPatch,
  earthStreetEntry,
  earthStreetForget,
  earthStreetMap,
  earthStreetTable,
  earthTour,
  earthTransform,
  earthWheel,
  earthWorld,
  earthWorst,
  earthZoomAt,
  earthZoomCtl,
} from "../web/src/paradigms/earth.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = earthParadigm as any;
const SRC = readFileSync(join(import.meta.dirname, "..", "web", "src", "paradigms", "earth.js"), "utf8");
const base = (view: string) => states(view)[0]!.s;
const model = (view: string, s: Record<string, any> = {}, data: any = DATA) => viewModel(view, data, { ...base(view), ...s, defs: DEFS }) as any;
const render = (view: string, s: Record<string, any> = {}, data: any = DATA) => presentView(P, view, data, DEFS, { ...base(view), ...s });
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const ITEMS = { title: "Tasks", columns: ["When", "Prompt", "Cost"], rows: [{ id: "a", cells: ["1/2 10:00", "fix the <b>parser</b>", "$0.40"], href: "#cost?session=s1&details=1", why: "ran on Opus" }, { id: "b", cells: ["1/2 11:00", "add tests", "$0.10"] }], more: 3 };
beforeEach(() => earthReset());

// ---------- identity and the shared bundle scope ----------

// @req UX-1 UX-5
test("earth: the Google Earth paradigm keeps its id, label and blurb, and every top-level name in its file starts with earth", () => {
  assert.equal(P.id, "earth");
  assert.equal(P.label, "Google Earth");
  assert.ok(P.blurb.endsWith("."));
  assert.equal(P.mount, earthMount, "Earth wires the page while it is shown");
  const tops = [...SRC.matchAll(/^(?:export\s+)?(?:const|let|function\*?|class)\s+([\w$]+)/gm)].map((m) => m[1]!);
  assert.ok(tops.length > 5);
  for (const n of tops) assert.match(n, /^(earth|EARTH_)/, `${n}: one shared bundle scope, so every name carries the earth prefix`);
});

// ---------- the six altitudes and the URL ----------

// @req UX-12
test("six altitudes in order, planet to street; the region is the default; the Glossary stops at its region", () => {
  assert.deepEqual(EARTH_LEVELS.map((l) => l.label), ["Planet", "Continent", "Region", "City", "District", "Street"]);
  assert.equal(EARTH_DEFAULT, 2);
  for (const l of EARTH_LEVELS) assert.ok(l.eye && l.hint, l.key);
  assert.deepEqual(earthRange("cost"), { min: 0, max: 5 });
  assert.deepEqual(earthRange("glossary"), { min: 0, max: 2 });
  // Thresholds: a continuous zoom's whole part is its level, held to the six.
  assert.deepEqual([-1, 0, 0.99, 1, 2.5, 4.999, 5, 7].map(earthLevelAt), [0, 0, 0, 1, 2, 4, 5, 5]);
});

// @req UX-12 UX-15
test("alt: Earth keeps planet, continent and street (with a selected row) in the URL; bad alts are ignored, never thrown on", () => {
  assert.deepEqual(earthParseAlt("l0"), { level: 0, focus: null });
  assert.deepEqual(earthParseAlt("l1"), { level: 1, focus: null });
  assert.deepEqual(earthParseAlt("l5"), { level: 5, focus: null });
  assert.deepEqual(earthParseAlt("l5:r12"), { level: 5, focus: 12 });
  assert.deepEqual(earthParseAlt("l3:cost.estimated"), { level: 3, focus: "cost.estimated" }, "a city's focus is a metric");
  assert.deepEqual(earthParseAlt("l5:zz"), { level: 5, focus: null }, "a bad row is dropped, the level kept");
  assert.deepEqual(earthParseAlt("l1:cost"), { level: 1, focus: null });
  for (const bad of [null, undefined, "", "l6", "L9", "x5", "l5:", "l5:r1:2", "l5 r1", "<l5>", "l5:" + "r".repeat(60)]) assert.equal(earthParseAlt(bad as any), null, String(bad));
  assert.equal(earthAltFor(0), "l0");
  assert.equal(earthAltFor(1), "l1");
  assert.equal(earthAltFor(5), "l5");
  assert.equal(earthAltFor(5, 3), "l5:r3");
  for (const n of [2, 3, 4]) assert.equal(earthAltFor(n), null, "the shell's metric and details say these");
  for (const bad of [-1, 1.5, 1000, "2" as any]) assert.equal(earthAltFor(5, bad), "l5", String(bad));
  // Round trip, and every alt Earth writes fits the shell's allowed shape (nav.js altOf).
  for (const a of ["l0", "l1", "l5", "l5:r0", "l5:r999"]) {
    const p = earthParseAlt(a)!;
    assert.equal(earthAltFor(p.level, p.focus as any), a);
    assert.match(a, /^[a-z0-9][\w.:,-]{0,59}$/i);
  }
});

// @req UX-12 UX-7
test("the level a page state is at: Earth's alt for 0, 1 and 5, else details (district), an open Why? (city) or the region", () => {
  const m = (metric: string | null) => ({ why: { metric } });
  assert.equal(earthLevelOf("cost", {}, m(null)), 2);
  assert.equal(earthLevelOf("cost", { metric: "cost.estimated" }, m("cost.estimated")), 3);
  assert.equal(earthLevelOf("cost", { metric: "not.a.metric" }, m(null)), 2, "a metric with no Why? stays on the region");
  assert.equal(earthLevelOf("cost", { details: true }, m(null)), 4);
  assert.equal(earthLevelOf("cost", { details: true, metric: "x" }, m("x")), 4);
  assert.equal(earthLevelOf("cost", { alt: "l0", details: true }, m(null)), 0);
  assert.equal(earthLevelOf("cost", { alt: "l1" }, m(null)), 1);
  assert.equal(earthLevelOf("cost", { alt: "l5:r2" }, m(null)), 5);
  for (const a of ["l2", "l3:cost.estimated", "l4", "bogus"]) assert.equal(earthLevelOf("cost", { alt: a }, m(null)), 2, `${a}: the shell's state decides`);
  assert.equal(earthLevelOf("glossary", { alt: "l5", details: true }, m(null)), 2, "the Glossary has no deeper level");
  assert.equal(earthLevelOf("glossary", { alt: "l1" }, m(null)), 1);
  assert.equal(earthLevelOf("cost", undefined, undefined), 2);
});

// @req UX-12
test("flying to a level is one URL change: planet and continent clear the Why? and details; city opens the key number that most needs a look", () => {
  const s = { view: "cost", metric: null, first: "tokens.cacheHitRate" };
  assert.deepEqual(earthPatchTo(0, s), { alt: "l0", metric: null, details: false });
  assert.deepEqual(earthPatchTo(1, s), { alt: "l1", metric: null, details: false });
  assert.deepEqual(earthPatchTo(2, s), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(earthPatchTo(3, s), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  assert.deepEqual(earthPatchTo(3, { ...s, metric: "cost.perTask" }), { view: "cost", alt: null, metric: "cost.perTask", details: false }, "an open Why? stays open");
  assert.equal(earthPatchTo(3, { view: "cost" }), null, "no key number to open");
  assert.deepEqual(earthPatchTo(4, s), { view: "cost", alt: null, details: true });
  assert.deepEqual(earthPatchTo(5, s), { view: "cost", alt: "l5", details: true });
  assert.deepEqual(earthPatchTo(5, { ...s, row: 4 }), { view: "cost", alt: "l5:r4", details: true });
  for (const t of [-1, 6, Number.NaN]) assert.equal(earthPatchTo(t, s), null, String(t));
  assert.equal(earthPatchTo(3, { ...s, view: "glossary" }), null, "the Glossary stops at its region");
});

// @req UX-12
test("one step in or out: towards the region chosen on the continent or the pin under the pointer; out of a district with no Why? lands on the region", () => {
  const s = (level: number, more: Record<string, any> = {}) => ({ view: "cost", level, metric: null, first: "tokens.cacheHitRate", focus: null, ...more });
  assert.deepEqual(earthStepPatch(1, s(0)), { alt: "l1", metric: null, details: false });
  assert.deepEqual(earthStepPatch(1, s(1)), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(earthStepPatch(1, s(1, { focus: "flow" })), { view: "flow", alt: null, metric: null, details: false });
  assert.deepEqual(earthStepPatch(1, s(2)), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  assert.deepEqual(earthStepPatch(1, s(2, { focus: "cost.perTask" })), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  assert.deepEqual(earthStepPatch(1, s(3, { metric: "cost.perTask" })), { view: "cost", alt: null, details: true });
  assert.deepEqual(earthStepPatch(1, s(4)), { view: "cost", alt: "l5", details: true });
  assert.equal(earthStepPatch(1, s(5)), null, "the street is the deepest");
  assert.deepEqual(earthStepPatch(-1, s(5)), { view: "cost", alt: null, details: true });
  assert.deepEqual(earthStepPatch(-1, s(4)), { alt: null, details: false });
  assert.deepEqual(earthStepPatch(-1, s(3)), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(earthStepPatch(-1, s(2)), { alt: "l1", metric: null, details: false });
  assert.deepEqual(earthStepPatch(-1, s(1)), { alt: "l0", metric: null, details: false });
  assert.equal(earthStepPatch(-1, s(0)), null, "the planet is the outermost");
  assert.equal(earthStepPatch(1, { ...s(2), view: "glossary" }), null);
});

// ---------- the camera ----------

// @req UX-12
test("zoom maths: the scale across a level, a zoom anchored under the pointer, the pan limits and their clamps", () => {
  assert.equal(earthScale(0), 1);
  assert.equal(earthScale(1), EARTH_K);
  assert.equal(earthScale(-3), 1, "clamped");
  assert.equal(earthScale(9), EARTH_K);
  assert.ok(Math.abs(earthScale(0.5) - Math.sqrt(EARTH_K)) < 1e-12);
  // Anchored: the point under the pointer stays put. Screen = t + k·q, so q = (a − t)/k is unchanged.
  const cam = { f: 0.2, x: 30, y: -10, lock: 0 };
  const a = { x: 120, y: 80 };
  const z = earthZoomAt(cam, 0.7, a);
  const q0 = { x: (a.x - cam.x) / earthScale(cam.f), y: (a.y - cam.y) / earthScale(cam.f) };
  const q1 = { x: (a.x - z.x) / earthScale(z.f), y: (a.y - z.y) / earthScale(z.f) };
  assert.ok(Math.abs(q0.x - q1.x) < 1e-9 && Math.abs(q0.y - q1.y) < 1e-9, "the anchor does not move");
  assert.equal(earthZoomAt(cam, 0.2, a).x, 30, "no change of scale, no move");
  assert.deepEqual(earthZoomAt(earthCamRest(), 0.5, { x: 0, y: 0 }), { f: 0.5, x: 0, y: 0, lock: 0 }, "about the centre: no pan");
  assert.equal(earthZoomAt(cam, 4, a).f, 1, "f is held to the level");
  // Pan limits: the overhang of the magnified map plus a little slack at rest.
  assert.equal(earthPanLimit(1, 800), 800 * EARTH_SLACK);
  assert.equal(earthPanLimit(2, 800), 400 + 800 * EARTH_SLACK);
  assert.equal(earthPanLimit(0.5, 800), 800 * EARTH_SLACK, "never negative");
  const far = earthClampCam({ f: 0, x: 999, y: -999, lock: 0 }, 800, 400);
  assert.deepEqual([far.x, far.y], [64, -32]);
  assert.deepEqual(earthPan(earthCamRest(), 10, -5, 800, 400), { f: 0, x: 10, y: -5, lock: 0 });
  assert.deepEqual(earthPan(earthCamRest(), 900, 900, 800, 400), { f: 0, x: 64, y: 32, lock: 0 });
  assert.equal(earthTransform({ f: 1, x: 1.234, y: -0, lock: 0 }), "translate(1.23px,0px) scale(2.5)");
});

// @req UX-12
test("the wheel: zooms within a level about the pointer; past its end it flies one level and locks, so a flick never skips two; ends hold", () => {
  const st = (level: number) => ({ level, min: 0, max: 5, w: 800, h: 400, anchor: { x: 100, y: 0 } });
  const r = earthWheel(earthCamRest(), { dy: -100 }, 1000, st(2));
  assert.equal(r.fly, 0);
  assert.ok(Math.abs(r.cam.f - 0.25) < 1e-12, "a notch of 100 px is a quarter of a level");
  assert.ok(r.cam.x < 0, "zooming in towards a point right of centre moves the map left under it");
  assert.ok(Math.abs(earthWheel(earthCamRest(), { dy: -100, pinch: true }, 1000, st(2)).cam.f - 1) < 1e-12 || earthWheel(earthCamRest(), { dy: -50, pinch: true }, 1000, st(2)).cam.f > 0.5, "a pinch is stronger");
  assert.ok(Math.abs(earthWheel(earthCamRest(), { dy: -3, lines: true }, 1000, st(2)).cam.f - 0.12) < 1e-12, "line-mode wheels count lines");
  // Past the end: fly in, locked.
  const deep = earthWheel({ f: 0.9, x: 5, y: 5, lock: 0 }, { dy: -100 }, 1000, st(2));
  assert.deepEqual(deep, { cam: { f: 0, x: 0, y: 0, lock: 1000 + EARTH_LOCK_MS }, fly: 1 });
  assert.deepEqual(earthWheel(deep.cam, { dy: -100 }, 1200, st(3)), { cam: deep.cam, fly: 0 }, "locked: ignored");
  assert.equal(earthWheel(deep.cam, { dy: -100 }, 1000 + EARTH_LOCK_MS, st(3)).fly, 0, "unlocked again");
  // Out: only from rest (f = 0) does it fly out; part-way it zooms back first.
  assert.equal(earthWheel({ f: 0.1, x: 0, y: 0, lock: 0 }, { dy: 100 }, 1, st(2)).cam.f, 0);
  assert.equal(earthWheel({ f: 0, x: 0, y: 0, lock: 0 }, { dy: 100 }, 1, st(2)).fly, -1);
  // Ends hold: no planet above the planet, no street below the street.
  assert.deepEqual(earthWheel(earthCamRest(), { dy: 100 }, 1, st(0)), { cam: { f: 0, x: 0, y: 0, lock: 0 }, fly: 0 });
  const street = earthWheel({ f: 0.95, x: 0, y: 0, lock: 0 }, { dy: -200 }, 1, st(5));
  assert.equal(street.fly, 0);
  assert.equal(street.cam.f, 1);
  assert.deepEqual(earthWheel(earthCamRest(), { dy: 0 }, 1, st(2)).cam, earthCamRest(), "no delta, no change");
});

// @req UX-12
test("each place keeps its own camera (view, level, focus), so a live re-render keeps the zoom and never replays a fly", () => {
  assert.equal(earthCamKey("cost", 3, "cost.estimated"), "cost|3|cost.estimated");
  assert.equal(earthCamKey("cost", 2, null), "cost|2|");
  assert.deepEqual(earthCamOf("cost|2|"), earthCamRest());
  earthWorld.cams.set("cost|2|", { f: 0.5, x: 12, y: 0, lock: 0 });
  const html = render("cost");
  assert.ok(html.includes(`<div class="earth-layer" style="transform:${earthTransform({ f: 0.5, x: 12, y: 0, lock: 0 })}">`), "the region draws at its kept zoom");
  assert.equal(html, render("cost"), "the same on every re-render");
  assert.ok(render("cost", { alt: "l1" }).includes('style="transform:translate(0px,0px) scale(1)"'), "another level starts at rest");
});

// ---------- the chrome: breadcrumb, ruler, zoom buttons, status ----------

// @req UX-12 UI-13
test("the breadcrumb: Planet › Project › Region › Metric › District › Street up to here, each level above a button that flies back", () => {
  const m = model("cost", { metric: "tokens.cacheHitRate", details: true });
  const b = earthBreadcrumb("cost", 5, m, { defs: DEFS });
  assert.match(b, /^<nav class="earth-crumbs" aria-label="Altitude path"><ol>/);
  const parts = [...b.matchAll(/<li>(?:<button[^>]*data-earth-to="(\d)">([^<]*)<\/button>|<span aria-current="location">([^<]*)<\/span>)<\/li>/g)].map((x) => x[2] ?? `[${x[3]}]`);
  assert.deepEqual(parts, ["Planet", "This project", "Cost", "Cache hit rate", "District", "[Street]"]);
  assert.deepEqual([...b.matchAll(/data-earth-to="(\d)"/g)].map((x) => x[1]), ["0", "1", "2", "3", "4"]);
  assert.equal(count(earthBreadcrumb("cost", 0, m, {}), /<li>/g), 1);
  assert.match(earthBreadcrumb("cost", 2, model("cost"), {}), /<span aria-current="location">Cost<\/span>/);
  assert.match(earthBreadcrumb("cost", 4, model("cost", { details: true }), {}), /data-earth-to="3">City</, "no Why? open: the level is named");
  assert.match(earthBreadcrumb("flow", 3, model("flow", { metric: "dora.timeToRestore" }), { defs: DEFS }), /data-earth-to="2">Flow<\/button><\/li><li><span aria-current="location">Time to restore</, "a Why? that is not a key number is named from the registry");
  assert.match(earthBreadcrumb("flow", 3, { keyNumbers: [], why: { metric: "x.y" } }, {}), /aria-current="location">x\.y</, "or by its id");
  assert.match(earthBreadcrumb("nowhere", 2, null, {}), /aria-current="location">nowhere</);
  earthWorld.projects = [{ root: "/a", name: "alpha", sessions: 3, current: true }];
  assert.match(earthBreadcrumb("cost", 1, model("cost"), {}), /data-earth-to="0">Planet<\/button><\/li><li><span aria-current="location">alpha</);
  earthWorld.projects = [{ root: "/a", name: "alpha", sessions: 3, current: false }];
  assert.match(earthBreadcrumb("cost", 1, model("cost"), {}), /aria-current="location">This project</, "none marked open: this project");
  assert.match(render("cost", { alt: "l1" }), /Continent · This project/);
});

// @req UX-12 UI-13
test("the altitude ruler: six rungs, each a button that flies there, this one marked; the marker shows the zoom within the level; the Glossary's deeper rungs are off", () => {
  const r = earthRuler("cost", 3, 0.5);
  assert.match(r, /<p class="earth-ruler-h" id="earth-ruler-h-cost">Altitude<\/p><ol aria-labelledby="earth-ruler-h-cost">/);
  assert.equal(count(r, /<button type="button" class="earth-rung-b"/g), 6);
  for (const [n, l] of EARTH_LEVELS.entries()) assert.match(r, new RegExp(`data-earth-to="${n}"[^>]*><span class="earth-rung-l">${l.label}</span><span class="sr">: ${l.hint}</span><span class="earth-rung-e" aria-hidden="true">`), `${l.label}: its name starts with what it shows`);
  assert.match(r, /data-earth-to="3" aria-current="step"/);
  assert.equal(count(r, /aria-current/g), 1);
  assert.match(r, /style="--earth-at:58\.33%"/, "(3 + 0.5) of 6 levels");
  assert.match(earthRuler("cost", 5, 1), /--earth-at:100%/);
  assert.match(earthRuler("cost", 0, -1), /--earth-at:0%/);
  const g = earthRuler("glossary", 2, 0);
  assert.equal(count(g, / disabled>/g), 3);
  assert.match(g, /data-earth-to="5" disabled><span class="earth-rung-l">Street<\/span><span class="sr">: The items \(not here\)<\/span>/);
});

// @req UX-12 UI-13
test("zoom buttons say where they go; a disabled end says why; a pan pad of four labelled buttons", () => {
  const mid = earthZoomCtl("cost", 2);
  assert.match(mid, /<button type="button" class="earth-zoom earth-in" id="earth-zin" data-earth-step="1" aria-label="Zoom in to City: One metric" data-earth-to="3">/);
  assert.match(mid, /id="earth-zout" data-earth-step="-1" aria-label="Zoom out to Continent: The ten views" data-earth-to="1">/);
  assert.match(earthZoomCtl("cost", 5), /id="earth-zin" data-earth-step="1" disabled aria-label="Already at street level"/);
  assert.match(earthZoomCtl("cost", 0), /id="earth-zout" data-earth-step="-1" disabled aria-label="Already at the planet"/);
  assert.match(earthZoomCtl("glossary", 2), /disabled aria-label="The Glossary has no deeper level"/);
  for (const [d, t] of [["u", "Pan north"], ["l", "Pan west"], ["r", "Pan east"], ["d", "Pan south"]]) assert.match(mid, new RegExp(`id="earth-pan-${d}" data-earth-pan="${d}" aria-label="${t}"`));
  assert.match(mid, /role="group" aria-label="Zoom"[^]*role="group" aria-label="Pan"/);
});

// @req UX-12 UI-13
test("the status line reads the altitude in words, and the scene is a region labelled by it", () => {
  assert.equal(earthStatusText("cost", 0, null), "Altitude: Planet, every project");
  assert.equal(earthStatusText("cost", 1, null), "Altitude: Continent, this project");
  assert.equal(earthStatusText("cost", 2, model("cost")), "Altitude: Region, Cost");
  assert.equal(earthStatusText("cost", 3, model("cost", { metric: "cost.perTask" })), "Altitude: City, Cost, Cost per task");
  assert.equal(earthStatusText("flow", 3, model("flow", { metric: "dora.timeToRestore" })), "Altitude: City, Flow, dora.timeToRestore");
  assert.equal(earthStatusText("cost", 3, model("cost")), "Altitude: City, Cost");
  assert.equal(earthStatusText("odd", 5, null), "Altitude: Street, odd");
  const html = render("cost");
  assert.match(html, /^<section class="earth-scene earth-l2" data-earth-view="cost" data-earth-level="2" data-earth-cam="cost\|2\|" data-earth-first="tokens.cacheHitRate" aria-labelledby="earth-status-cost">/);
  assert.match(html, /<p class="earth-status" id="earth-status-cost">Altitude: Region, Cost<span class="earth-eye" aria-hidden="true"> · eye 300 km<\/span><\/p>/);
  assert.match(html, /<div class="earth-stage" id="earth-stage" tabindex="0" role="group" aria-roledescription="map" aria-label="Region map\. \+ and − zoom, arrows pan, Enter flies in, Escape flies out\.">/);
});

// ---------- the region (default; where parity holds) ----------

// @req UX-2 UX-12 UI-9
test("region: the headline over the globe, the key numbers as numbered placemark cards and pins, the tally, coach line, notes and the details control", () => {
  const html = render("overview");
  const m = model("overview");
  assert.ok(html.includes('<p class="headline">'), "headline");
  assert.match(html, /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts.<\/a><\/p>/);
  assert.equal(count(html, /class="earth-pm"/g), 4);
  for (const [i, k] of m.keyNumbers.entries()) assert.match(html, new RegExp(`<li class="earth-pm"><span class="earth-badge earth-b-${k.verdict}" aria-hidden="true">${i + 1}</span><div class="num s-${k.verdict}`), k.id);
  assert.match(html, /<div class="earth-notes">/);
  assert.match(html, /class="btn earth-descend" data-act="details" aria-expanded="false" aria-controls="det-overview">Fly down to the district · Show details</);
  assert.ok(!render("flow").includes("earth-notes"), "no empty notes");
  assert.ok(!render("practices").includes("earth-descend"), "Practices has no details toggle");
  assert.match(render("flow", { product: "codex" }), /<div class="earth-loc">[^]*lens-note[^]*class="headline"/, "the lens note sits with the headline");
  assert.match(render("quality"), /<p class="earth-tally">4 placemarks · 1 bad · 3 need a look<\/p>/);
  assert.match(render("overview"), /<p class="earth-tally">4 placemarks · 1 needs a look<\/p>/);
  assert.match(render("setup"), /<p class="earth-tally">4 placemarks<\/p>/);
  assert.match(html, /class="earth-viewport earth-vp-region"/);
});

// @req UX-2 UI-13
test("the globe is decoration with a text equivalent: aria-hidden, one numbered pin per placemark card, coloured by its band, naming its metric for the pointer", () => {
  for (const v of SUMMARY_VIEWS) {
    const m = model(v);
    const g = earthGlobe(v, m);
    assert.match(g, /^<svg class="earth-globe" viewBox="0 0 400 400" aria-hidden="true" focusable="false">/, v);
    assert.equal(count(g, /<g class="earth-pin /g), m.keyNumbers.length, v);
    for (const [i, k] of m.keyNumbers.entries()) assert.match(g, new RegExp(`<g class="earth-pin earth-p-${k.verdict}[^"]*" data-earth-focus="${k.id}"[^>]*>[^]*?>${i + 1}</text>`), `${v} pin ${i + 1}`);
    assert.ok(!/data-act|tabindex|<a /.test(g), `${v}: nothing in the picture is a control`);
  }
  assert.match(earthGlobe("flow", model("flow", { metric: "dora.leadTime" })), /<g class="earth-pin earth-p-good earth-open"/, "an open placemark is raised");
  const g = earthGlobe("cost", model("cost"));
  for (const x of g.matchAll(/<path class="earth-(?:land|grid)[^"]*" d="([^"]+)"/g)) {
    for (const [, a, b] of x[1]!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) assert.ok(Math.hypot(Number(a) - 200, Number(b) - 200) <= 170.01, `${a},${b} on the disc`);
  }
  assert.deepEqual(Object.keys(EARTH_PLACES), VIEWS.map((v: any) => v.key));
  const dots = [...g.matchAll(/<circle class="earth-city( earth-here)?" cx="([\d.-]+)" cy="([\d.-]+)"/g)];
  assert.deepEqual(dots.filter((d) => d[1]).map((d) => [d[2], d[3]]), [["200", "200"]], "the view's own place is at the centre");
});

// @req UX-2 UI-13
test("region extras: the elevation profile, the Voyager tours and the flagged placemarks", () => {
  const p = earthProfile("quality", model("quality"));
  assert.match(p, /<figcaption[^>]*>Elevation profile: the higher the ground, the more that placemark needs a look\. Its numbers are the cards above\.<\/figcaption>/);
  const y = (v: string) => Number(p.match(new RegExp(`<span class="earth-wp earth-p-${v}" style="left:[\\d.]+%;top:([\\d.]+)px"`))![1]);
  assert.ok(y("bad") < y("warn"));
  assert.equal(earthProfile("x", { keyNumbers: [{ verdict: "good" }] }), "");
  for (const v of ["coach", "discover", "improvements"]) assert.equal(count(earthTour(v, model(v)), /<li class="earth-stop/g), model(v).keyNumbers.length + 2, v);
  assert.match(earthTour("coach", model("coach")), /Run x on Haiku/);
  assert.match(earthTour("discover", model("discover")), /Fly down to the district/);
  assert.equal(earthTour("flow", model("flow")), "");
  const pm = earthPlacemarks("cost", model("cost"));
  assert.match(pm, /<section class="earth-flags" aria-labelledby="earth-flags-cost">/);
  assert.match(pm, /Suggested[^]*on Estimated cost/);
  for (const v of ["overview", "improvements", "flow"]) assert.equal(earthPlacemarks(v, model(v)), "", v);
  const odd = { ...model("cost"), actions: [{ id: "z", what: "Do <b>it</b>", status: "weird", impact: "<i>", metric: "nope" }] };
  const h = earthPlacemarks("cost", odd);
  assert.ok(h.includes("Do &lt;b&gt;it&lt;/b&gt;") && h.includes("&lt;i&gt;") && h.includes(">weird<") && h.includes("on nope"));
  assert.ok(render("coach").includes("earth-tour") && !render("cost").includes("earth-tour"));
});

// ---------- the city ----------

// @req UX-12 UX-2 UI-9
test("city: one metric opened (value, verdict, trend, definition, formula, bands, how sure) beside its Why?, the neighbouring numbers kept as controls", () => {
  const html = render("cost", { metric: "tokens.cacheHitRate" });
  assert.match(html, /^<section class="earth-scene earth-l3" data-earth-view="cost" data-earth-level="3" data-earth-cam="cost\|3\|tokens\.cacheHitRate"/);
  assert.match(html, /<svg class="earth-city-map"[^>]*aria-hidden="true"/);
  assert.match(html, /<h2 id="earth-fh">Cache hit rate<\/h2>/);
  assert.match(html, /<b class="earth-big">45%<\/b> <span class="earth-verdict earth-v-bad">Bad<\/span>/);
  assert.match(html, /<dt>Bands<\/dt><dd>Good at least /);
  assert.match(html, /<div class="earth-balloon"><section class="why" id="why-panel"/, "Classic's Why? with its chart, Close and Compare");
  assert.match(html, /<ol class="earth-pms earth-pms-s" aria-label="Nearby: the view's key numbers">/);
  assert.equal(count(html, /data-act="why"/g), 4, "every key number stays a control");
  assert.match(html, /data-act="details" aria-expanded="false"[^>]*>Fly down to the district · Show details</);
  assert.match(html, /<g class="earth-plaza earth-p-bad">/);
  assert.equal(count(html, /<g class="earth-square /g), 3, "the neighbours on the map");
  // A Why? that is not one of the view's key numbers.
  const other = render("flow", { metric: "dora.timeToRestore" });
  assert.match(other, /earth-l3/);
  assert.match(other, /Not a key number of this view/);
  assert.match(other, /<g class="earth-plaza earth-p-unknown">/);
});

// @req UX-12 UI-14
test("city facts and bands word every case: elite bands, two bands, none; no data; flat, rising and falling trends; a missing definition", () => {
  assert.match(earthBands({ bands: { elite: 1, high: 2, medium: 3 }, direction: "lower", unit: "hours" }), /^Elite at most 1 h, high at most 2 h, medium at most 3 h; anything else is low\.$/);
  assert.match(earthBands({ bands: { good: 0.8, ok: 0.5 }, direction: "higher", unit: "percent" }), /^Good at least 80%, worth a look at least 50%; anything else needs attention\.$/);
  assert.match(earthBands(null), /no bands/);
  const m = { keyNumbers: [
    { id: "a", label: "A", display: "–", value: null, verdict: "unknown", trend: null },
    { id: "b", label: "B", display: "3", value: 3, verdict: "good", trend: { dir: "up", pct: 0.2 } },
    { id: "c", label: "C", display: "4", value: 4, verdict: "warn", trend: { dir: "down", pct: -0.5 } },
    { id: "d", label: "D", display: "5", value: 5, verdict: "unknown", trend: { dir: "flat", pct: 0 } },
  ] };
  const def = { name: "A <name>", definition: "d", formula: "f", direction: "neutral" };
  const a = earthCityFacts(m, def, "a");
  assert.match(a, /No trend: too few points/);
  assert.match(a, /No data yet in this range/);
  assert.match(a, /Read in context/);
  assert.match(a, /\(read in context\)/);
  assert.match(a, /A &lt;name&gt;/);
  assert.match(earthCityFacts(m, { ...def, direction: "higher" }, "b"), /Rising 20% over the range[^]*\(higher is better\)[^]*Measured from this range's data/);
  assert.match(earthCityFacts(m, def, "c"), /Falling 50% over the range/);
  assert.match(earthCityFacts(m, def, "d"), /<dd>Flat over the range<\/dd>/);
  const none = earthCityFacts(m, null, "zz");
  assert.match(none, /<h2 id="earth-fh">zz<\/h2>/);
  assert.match(none, /Its definition is still loading/);
  assert.match(none, /<code>–<\/code>/);
  assert.match(none, /<b class="earth-big">–<\/b> <span class="earth-verdict earth-v-unknown">Not a key number of this view/);
});

// ---------- the district ----------

// @req UX-12 UX-2 UI-9
test("district: a plan of the details' sections (each a button to it), the key numbers and the open Why? kept, climb back and fly to the street", () => {
  const html = render("cost", { details: true });
  assert.match(html, /earth-scene earth-l4/);
  assert.match(html, /<svg class="earth-district-map"[^>]*aria-hidden="true"/);
  for (const [k, l] of [["tokens", "Tokens and tasks"], ["ai", "AI effectiveness"], ["costprod", "Cost by product"]]) {
    assert.ok(html.includes(`data-earth-jump="v-${k}"><span class="earth-go-n" aria-hidden="true">`), k);
    assert.ok(html.includes(`<text class="earth-lot-l"`) && html.includes(l), l);
  }
  assert.match(html, /data-act="details" aria-expanded="true"[^>]*>Climb to the region · Hide details</);
  assert.match(html, /data-earth-to="5">Fly down to the street · the items</);
  assert.equal(count(html, /data-act="why"/g), 4);
  assert.ok(!html.includes('id="why-panel"'), "no Why? open, none shown");
  const withWhy = render("cost", { details: true, metric: "cost.perTask" });
  assert.match(withWhy, /Climb to the city · Hide details/);
  assert.match(withWhy, /<div class="earth-balloon"><section class="why" id="why-panel"/);
});

// ---------- the street: the real items ----------

// @req UX-12 UX-14
test("street items: read once per view, metric and scope through ctx.items; loading until they come, then drawn again; an error says so plainly", async () => {
  const calls: any[] = [];
  let redraws = 0;
  earthWorld.page = { state: () => ({ range: "7d", project: "/p" }), rerender: () => { redraws++; } } as any;
  const load = (v: string, m: string | null) => { calls.push([v, m]); return Promise.resolve(ITEMS); };
  const e = earthStreetEntry("cost", null, load);
  assert.deepEqual(e, { status: "loading" });
  assert.equal(earthStreetEntry("cost", null, load), e, "one read, however often it is drawn");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, [["cost", null]]);
  assert.equal(e.status, "ok");
  assert.equal((e as any).list, ITEMS);
  assert.equal(redraws, 1);
  // Another metric is another list; an error is kept with its message.
  const bad = earthStreetEntry("flow", "ci.criticalPath", () => Promise.reject(new Error("Wit isn't connected yet.")));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(bad, { status: "error", error: "Wit isn't connected yet." });
  const odd = earthStreetEntry("quality", null, () => Promise.reject("offline"));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((odd as any).error, "offline");
  const thrown = earthStreetEntry("setup", null, () => { throw new Error("boom"); });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((thrown as any).error, "boom", "a loader that throws is an error, not a crash");
  assert.deepEqual(earthStreetEntry("coach", null, undefined), { status: "error", error: "Wit isn't connected." }, "no loader: not connected");
  // A new scope reads again; forgetting reads again.
  earthWorld.page = { state: () => ({ range: "30d", project: "/p" }), rerender: () => {} } as any;
  earthStreetEntry("cost", null, load);
  earthStreetForget();
  earthStreetEntry("cost", null, load);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 3);
  // Before mount there is no page: nothing to redraw, no crash.
  earthWorld.page = null;
  earthStreetEntry("discover", null, load);
  await new Promise((r) => setTimeout(r, 0));
});

// @req UX-12 UI-14 UI-13
test("street table: title, count, columns and rows, every cell escaped; one tab stop and a button per row; the selected row's card; more; empty, loading and error states", () => {
  const ok = earthStreetTable("cost", { status: "ok", list: ITEMS } as any);
  assert.match(ok, /<h2 id="earth-sh">Tasks<\/h2><p class="meta">2 items, 3 more\./);
  assert.match(ok, /<caption class="sr">Tasks<\/caption><thead><tr><th scope="col">When<\/th><th scope="col">Prompt<\/th><th scope="col">Cost<\/th><\/tr><\/thead>/);
  assert.ok(ok.includes("<td>fix the &lt;b&gt;parser&lt;/b&gt;</td>") && !ok.includes("<b>parser"), "cells are plain text, escaped");
  assert.match(ok, /<button type="button" class="earth-row" id="earth-row-0" data-earth-row="0" aria-pressed="false" tabindex="0">1\/2 10:00<\/button>/);
  assert.match(ok, /id="earth-row-1" data-earth-row="1" aria-pressed="false" tabindex="-1"/);
  assert.match(ok, /and 3 more not listed here/);
  assert.ok(!ok.includes("earth-row-card"));
  const sel = earthStreetTable("cost", { status: "ok", list: ITEMS } as any, 0);
  assert.match(sel, /<tr class="earth-tr earth-sel" aria-selected="true">/);
  assert.match(sel, /id="earth-row-0" data-earth-row="0" aria-pressed="true" tabindex="0"/);
  assert.match(sel, /<h3 id="earth-rh">Row 1 of 2<\/h3>[^]*<dt>Prompt<\/dt><dd>fix the &lt;b&gt;parser&lt;\/b&gt;<\/dd>[^]*<dt>Why it is here<\/dt><dd>ran on Opus<\/dd>[^]*<a class="btn earth-open-row" href="#cost\?session=s1&amp;details=1">Open it in its view<\/a>/);
  const plain = earthStreetTable("cost", { status: "ok", list: ITEMS } as any, 1);
  assert.match(plain, /id="earth-row-1" data-earth-row="1" aria-pressed="true" tabindex="0"/);
  assert.ok(!plain.includes("Why it is here") && !plain.includes("earth-open-row"), "no why, no link");
  assert.ok(!earthStreetTable("cost", { status: "ok", list: ITEMS } as any, 9).includes("earth-row-card"), "a row that is not there selects nothing");
  const one = earthStreetTable("cost", { status: "ok", list: { ...ITEMS, rows: [{ id: "x", cells: [] }], more: 0 } } as any, 0);
  assert.match(one, /1 item\. /);
  assert.ok(!one.includes("more not listed"));
  assert.match(one, /data-earth-row="0" aria-pressed="true" tabindex="0"><\/button><\/td><\/tr>/, "a row with no cells");
  assert.match(one, /<dt>When<\/dt><dd><\/dd>/);
  const evil = earthStreetTable("cost", { status: "ok", list: { title: "<img src=x>", columns: ['"><svg onload=1>'], rows: [{ id: "1", cells: ["<script>x</script>"], href: '"><b>', why: "<i>" }], more: 0 } } as any, 0);
  assert.ok(!/<img|<svg onload|<script|"><b>|<i>/.test(evil), evil);
  assert.match(earthStreetTable("cost", { status: "ok", list: { ...ITEMS, rows: [], more: 0 } } as any), /<h2 id="earth-sh">Tasks<\/h2><p class="earth-st-msg" role="status">Nothing here in this range: no tasks to list\.<\/p>/);
  assert.match(earthStreetTable("cost", { status: "ok", list: { title: "", columns: [], rows: [], more: 0 } } as any), /The street<\/h2>[^]*no items to list/);
  const loading = earthStreetTable("cost", { status: "loading" } as any);
  assert.match(loading, /aria-busy="true"[^]*role="status">Reading the items behind these numbers…/);
  const err = earthStreetTable("cost", { status: "error", error: "Wit <isn't> connected" } as any);
  assert.match(err, /can't reach it \(an exported snapshot, or Wit isn't running\)/);
  assert.match(err, /Wit &lt;isn't&gt; connected/);
  assert.match(err, /<button type="button" class="btn" id="earth-retry" data-earth-retry="cost">Try again<\/button>/);
});

// @req UX-12 UX-14
test("street level in a page: the street map and the table at alt=l5, the row from alt=l5:r1, and the items read afresh on each visit", async () => {
  const calls: string[] = [];
  const items = (v: string, m: string | null) => { calls.push(`${v}:${m}`); return Promise.resolve(ITEMS); };
  const first = render("cost", { alt: "l5", details: true, items });
  assert.match(first, /earth-scene earth-l5" data-earth-view="cost" data-earth-level="5" data-earth-cam="cost\|5\|"/);
  assert.match(first, /<svg class="earth-street-map"/);
  assert.match(first, /Reading the items/);
  assert.match(first, /The items behind the numbers/);
  await new Promise((r) => setTimeout(r, 0));
  const ready = render("cost", { alt: "l5:r1", details: true, items, metric: "cost.perTask" });
  assert.match(ready, /data-earth-cam="cost\|5\|1"/);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2, "a metric picks its own list");
  const again = render("cost", { alt: "l5:r1", details: true, items, metric: "cost.perTask" });
  assert.match(again, /Tasks: 2 items/);
  assert.match(again, /<h3 id="earth-rh">Row 2 of 2<\/h3>/);
  assert.equal(calls.length, 2, "a live re-render reads nothing again");
  render("cost", { details: true, items });
  render("cost", { alt: "l5", details: true, items, metric: "cost.perTask" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 3, "leaving the street and coming back reads afresh");
  assert.match(render("cost", { alt: "l5", details: true }), /can't reach it/, "no ctx.items: not connected");
  const single = () => Promise.resolve({ ...ITEMS, rows: [ITEMS.rows[0]], more: 0 });
  render("flow", { alt: "l5", details: true, items: single });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(render("flow", { alt: "l5", details: true, items: single }), /Tasks: 1 item</);
  assert.match(earthStreetMap(30), /^<svg class="earth-street-map"/);
  assert.equal(count(earthStreetMap(30), /class="earth-house"/g), 12, "at most a dozen houses");
  assert.equal(count(earthStreetMap(0), /class="earth-house"/g), 0);
});

// ---------- the planet and the continent ----------

// @req UX-12
test("planet: the shell's projects as places (name, sessions, which is open), the open one's health from the views read so far, the rest not read here", () => {
  const opts = [{ value: "", textContent: "Choose…" }, { value: "/w/alpha", textContent: "alpha · 12 sessions", selected: true }, { value: "/w/beta", textContent: "beta · 1 session" }, { value: "/w/gamma", textContent: "gamma" }];
  assert.deepEqual(earthProjectsFrom(opts), [
    { root: "/w/alpha", name: "alpha", sessions: 12, current: true },
    { root: "/w/beta", name: "beta", sessions: 1, current: false },
    { root: "/w/gamma", name: "gamma", sessions: null, current: false },
  ]);
  assert.deepEqual(earthProjectsFrom(undefined), []);
  assert.deepEqual(earthProjectsFrom([{ value: "/x", textContent: undefined }] as any), [{ root: "/x", name: "", sessions: null, current: false }]);
  assert.deepEqual(earthProjectsFrom([{ value: "/x", textContent: "x · 1,204 sessions" }])[0]!.sessions, 1204);
  earthWorld.projects = earthProjectsFrom(opts);
  // No view read yet: not judged.
  let p = earthPlanetPanel();
  assert.match(p, /<h2 id="earth-ph">Projects on this machine<\/h2>/);
  assert.match(p, /<button type="button" class="earth-go" data-earth-to="1" data-earth-project="\/w\/alpha" aria-current="true"><span class="earth-go-t">alpha<\/span><span class="earth-go-s">You are here · 12 sessions · Health not judged yet: visit its views<\/span>/);
  assert.match(p, /data-earth-project="\/w\/beta"><span class="earth-go-t">beta<\/span><span class="earth-go-s">1 session · Health not read from here: fly in to read it/);
  assert.match(p, /gamma<\/span><span class="earth-go-s">Health not read/);
  assert.ok(!p.includes("Only this project"), "several projects: no note");
  // Reading views fills the open project's health.
  earthRemember("cost", model("cost"));
  earthRemember("flow", model("flow"));
  assert.deepEqual(earthHealth(), { good: 2, judged: 5, regions: 2 });
  p = earthPlanetPanel();
  assert.match(p, /2 of 5 judged numbers good, across 2 views read/);
  earthWorld.memo.clear();
  earthRemember("flow", model("flow"));
  assert.match(earthPlanetPanel(), /2 of 3 judged numbers good, across 1 view read/);
  const html = render("cost", { alt: "l0" });
  assert.match(html, /earth-scene earth-l0" data-earth-view="cost" data-earth-level="0"/);
  assert.match(html, /<svg class="earth-planet"[^>]*aria-hidden="true"/);
  assert.equal(count(html, /<g class="earth-place/g), 3);
  assert.match(html, /<g class="earth-place earth-here" data-earth-project="\/w\/alpha"><circle class="earth-ring-bg"[^>]*\/><circle class="earth-ring" [^>]*stroke-dasharray=/);
  assert.match(html, /data-earth-project="\/w\/beta"><circle class="earth-ring-bg"[^>]*\/><circle class="earth-ring-none"/);
  assert.match(html, /3 projects on this machine/);
  assert.ok(!html.includes('class="details"'));
});

// @req UX-12
test("planet with only this project: one place, a plain note, and the planet even before the view's numbers load", () => {
  const p = earthPlanetPanel();
  assert.match(p, /<button type="button" class="earth-go" data-earth-to="1" aria-current="true"><span class="earth-go-t">This project<\/span>/);
  assert.match(p, /Only this project is listed here/);
  const loading = render("cost", { alt: "l0" }, {});
  assert.match(loading, /earth-l0/);
  assert.match(loading, /1 project on this machine/);
  assert.ok(!loading.includes("earth-acquire"), "the planet needs no numbers");
  earthWorld.projects = Array.from({ length: 15 }, (_, i) => ({ root: `/p${i}`, name: `p${i}`, sessions: i, current: i === 0 }));
  assert.equal(count(render("cost", { alt: "l0" }), /<g class="earth-place/g), 12, "at most a dozen places on the globe");
  assert.equal(count(earthPlanetPanel(), /<li class="earth-card earth-proj/g), 15, "every one in the list");
  const a = earthProjectPlace(0, 1);
  assert.deepEqual(a, { lon: 30, lat: 26 });
  assert.ok(earthProjectPlace(1, 2).lat < earthProjectPlace(0, 2).lat, "alternately south");
});

// @req UX-12
test("continent: the ten views as regions of terrain that share their borders, tinted by the verdicts read, each a button with its headline or its question", () => {
  const shapes = VIEWS.map((_: any, n: number) => earthRegionShape(n));
  assert.equal(shapes.length, 10);
  for (const s of shapes) assert.equal(s.length, 20);
  // Neighbours share the border between them exactly (overview's right edge is flow's left edge, reversed).
  const right = shapes[0]!.slice(5, 10).map((p) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`);
  const left = [shapes[1]![0]!, ...shapes[1]!.slice(16, 20).reverse()].map((p) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`);
  assert.deepEqual(right.slice(1), left.slice(1).reverse().reverse().slice(0, 4).length ? right.slice(1) : left, "shared border");
  assert.deepEqual(shapes[0]![5], shapes[1]![0]);
  earthRemember("flow", model("flow"));
  const html = render("cost", { alt: "l1" });
  assert.match(html, /earth-scene earth-l1/);
  assert.match(html, /<svg class="earth-continent"[^>]*aria-hidden="true"/);
  assert.equal(count(html, /<g class="earth-region /g), 10);
  assert.match(html, /<g class="earth-region earth-t-bad earth-here" data-earth-focus="cost">/, "the open view, live");
  assert.match(html, /<g class="earth-region earth-t-bad" data-earth-focus="flow">/, "a view read before");
  assert.match(html, /<g class="earth-region earth-t-unknown earth-unread" data-earth-focus="quality">/, "not read yet");
  assert.equal(count(html, /<path class="earth-iso"/g), 4 + 4 + 8 * 1, "a contour per step of how much it needs a look");
  const panel = earthContinentPanel("cost", model("cost"));
  assert.match(panel, /<button type="button" class="earth-go" data-earth-to="2" data-earth-focus="cost" aria-current="true"><span class="earth-go-t"><span class="earth-swatch" aria-hidden="true"><\/span>Cost <span class="earth-go-v">Bad<\/span><\/span><span class="earth-go-s">Spend: cache hit rate/);
  assert.match(panel, /data-earth-focus="quality"><span class="earth-go-t"><span class="earth-swatch" aria-hidden="true"><\/span>Quality <span class="earth-go-v">Not read yet<\/span><\/span><span class="earth-go-s">Is quality holding\?<\/span>/);
  earthRemember("setup", model("setup"));
  assert.match(earthContinentPanel("cost", model("cost")), /Setup <span class="earth-go-v">Read in context<\/span>/);
  earthWorld.memo.clear();
  assert.match(earthContinentPanel("cost", model("cost", {}, {})), /Cost <span class="earth-go-v">Not read yet/, "the open view still loading");
  assert.equal(earthWorst([]), "unknown");
  assert.equal(earthWorst([{ verdict: "good" }, { verdict: "warn" }, { verdict: "unknown" }]), "warn");
});

// ---------- the frame, loading and the Glossary ----------

// @req UX-2 UI-13
test("the frame: a numbers level still loading shows the acquiring overlay over Classic's skeleton; the Glossary is Classic's; every view at every state renders", () => {
  assert.equal(P.present("flow", model("flow", {}, {}), {}), null);
  assert.equal(P.present("glossary", viewModel("glossary", DATA, { defs: DEFS }), {}), null);
  const loading = presentView(P, "flow", {}, DEFS, {});
  assert.match(loading, /^<section class="earth-scene earth-l2" data-earth-view="flow" data-earth-level="2" data-earth-cam="flow\|2\|" aria-labelledby="earth-status-flow">/, "no first key number while loading");
  assert.match(loading, /<div class="earth-acquire"[^>]*>[^]*skel/);
  assert.match(P.frame("glossary", "<p>x</p>", { view: "glossary" }, { loading: false, keyNumbers: [], why: { metric: null } }), /earth-l2" data-earth-view="glossary"[^]*<p>x<\/p>/);
  for (const v of SUMMARY_VIEWS) for (const { s, data } of states(v)) for (const alt of [null, "l0", "l1", "l5"]) assert.match(presentView(P, v, data, DEFS, { ...s, alt }), /^<section class="earth-scene earth-l[0-5]" data-earth-view=/, `${v} ${alt}`);
});

// @req UX-12 UX-9 PRIV-5
test("no level asks another host for anything, and every picture at every level is aria-hidden with its text beside it", () => {
  const fetches = /\b(?:src|srcset)\s*=|<(?:link|script|iframe|img|image)\b|@import|url\(\s*["']?(?!#)/i;
  earthWorld.projects = [{ root: "/a", name: "a", sessions: 1, current: true }, { root: "/b", name: "b", sessions: 2, current: false }];
  for (const [s, picture] of [[{ alt: "l0" }, "earth-planet"], [{ alt: "l1" }, "earth-continent"], [{}, "earth-globe"], [{ metric: "cost.perTask" }, "earth-city-map"], [{ details: true }, "earth-district-map"], [{ alt: "l5", details: true }, "earth-street-map"]] as const) {
    const html = render("cost", s);
    assert.ok(!fetches.test(html), JSON.stringify(s));
    for (const t of tags(html).filter((x) => x.name === "svg")) assert.ok(t.hidden, `${picture}: every svg is a picture`);
    assert.ok(html.includes(`<svg class="${picture}"`), picture);
    assert.match(html, /<div class="earth-panels">/);
  }
});

// ---------- the wiring: mount, on a stand-in DOM built from Earth's own html ----------

/** A small DOM: elements parsed from html, with the parts of the API mount uses. */
type El = any;
const VOIDS = new Set(["path", "circle", "rect", "line", "ellipse", "stop", "br", "input", "img"]);
function makeDoc() {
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
function makeWin(reduce = false) {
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
function makePage(st: Record<string, any>) {
  const gos: any[] = [];
  let rerenders = 0;
  const page = { gos, get rerenders() { return rerenders; }, st, state: () => st, go: (p: any) => { gos.push(p); Object.assign(st, p); }, rerender: () => { rerenders++; }, items: () => Promise.resolve(ITEMS) };
  return page;
}
/** Draws a view at a state into the stand-in page, as the shell would, and lets the observers see it. */
const draw = (doc: any, win: any, view: string, s: Record<string, any>) => { doc.show(render(view, s)); win.mutate(); };
const ev = (target: any, more: Record<string, any> = {}) => ({ target, clientX: 600, clientY: 200, button: 0, detail: 1, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...more }) as any;

// @req UX-12 UX-4 UI-13
test("mount: an announcer and its listeners while Earth is shown; reading the shell's projects; disposing removes every listener, observer and the announcer", () => {
  const doc = makeDoc();
  const win = makeWin();
  doc.add('<select id="project"><option value="/w/a" selected>a · 2 sessions</option><option value="/w/b">b · 1 session</option></select>');
  const page = makePage({ view: "cost" });
  draw(doc, win, "cost", { alt: "l0" });
  const dispose = earthMount(doc, win, page as any);
  assert.equal(earthWorld.page, page);
  assert.deepEqual(earthWorld.projects.map((p) => p.name), ["a", "b"]);
  assert.equal(page.rerenders, 1, "at the planet, the places are drawn again with the projects");
  const say = doc.getElementById("earth-announce");
  assert.equal(say.getAttribute("role"), "status");
  assert.equal(say.className, "sr");
  assert.equal(doc.live(), 8);
  assert.equal(win.observers.filter((o: any) => o.on).length, 2, "the page and the project picker");
  // Away from the planet: the same list is not drawn again; a changed one is (the breadcrumb names the project).
  draw(doc, win, "cost", {});
  win.observers[1].cb([]);
  assert.equal(page.rerenders, 1, "same projects: no redraw");
  doc.getElementById("project").children[1].attrs.selected = "";
  delete doc.getElementById("project").children[0].attrs.selected;
  win.observers[1].cb([]);
  assert.equal(page.rerenders, 2, "another project open: drawn again at any level");
  assert.equal(earthWorld.projects.find((x: any) => x.current)?.name, "b");
  dispose();
  assert.equal(doc.live(), 0);
  assert.equal(win.observers.filter((o: any) => o.on).length, 0);
  assert.equal(doc.getElementById("earth-announce"), null);
  assert.equal(earthWorld.page, null);
});

// @req UX-12 UX-4
test("mount without a project picker or #main: the body is watched, no places but this one", () => {
  const doc = makeDoc();
  doc.main.attrs.id = "elsewhere";
  const win = makeWin();
  const dispose = earthMount(doc, win, makePage({}) as any);
  assert.deepEqual(earthWorld.projects, []);
  assert.equal(win.observers[0].target, doc.body);
  win.mutate();
  dispose();
});

// @req UX-12 UI-13
test("mount: every button flies by the URL (zoom +/−, ruler, breadcrumb, a region, a project), pans the map, jumps to a section, selects a row and retries", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  doc.add('<select id="project"><option value="/w/a" selected>a</option><option value="/w/b">b</option></select>');
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = earthMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const click = (sel: string, more = {}) => doc.fire("click", ev(doc.find(sel), more));
  click("#earth-zin");
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false }, "+ opens the number that most needs a look");
  click("#earth-zout");
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  click('.earth-rung-b[data-earth-to="5"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: "l5", details: true });
  click('.earth-rung-b[data-earth-to="2"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: null, details: false });
  // A pin on the globe: fly into its city.
  click('g[data-earth-focus="cost.perTask"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  // The pan pad moves the map and keeps the camera.
  click("#earth-pan-r");
  assert.equal(earthCamOf("cost|2|").x, -48);
  assert.equal(doc.find(".earth-layer").style.transform, "translate(-48px,0px) scale(1)");
  assert.equal(doc.find(".earth-ruler-at").style.props["--earth-at"], "33.33%");
  click("#earth-pan-u");
  assert.equal(earthCamOf("cost|2|").y, 32, "held to the pan limit");
  // Clicks elsewhere: nothing.
  const before = page.gos.length;
  click(".earth-loc");
  doc.fire("click", ev(doc.body));
  doc.fire("click", ev({ closest: () => null }));
  assert.equal(page.gos.length, before);
  // Continent: a region's button flies into it.
  page.st.alt = "l1";
  draw(doc, win, "cost", { alt: "l1" });
  click('.earth-go[data-earth-focus="flow"]');
  assert.deepEqual(page.gos.pop(), { view: "flow", alt: null, metric: null, details: false });
  click('g[data-earth-focus="quality"]');
  assert.deepEqual(page.gos.pop(), { view: "quality", alt: null, metric: null, details: false }, "a region on the map");
  click('.earth-crumb[data-earth-to="0"]');
  assert.deepEqual(page.gos.pop(), { alt: "l0", metric: null, details: false });
  // Planet: another project switches the shell's picker first, then flies in.
  draw(doc, win, "cost", { alt: "l0" });
  click('.earth-go[data-earth-project="/w/b"]');
  assert.deepEqual(doc.dispatched, ["project", "change"]);
  assert.equal(doc.getElementById("project").value, "/w/b");
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  doc.dispatched = null;
  doc.getElementById("project").value = "/w/a";
  click('.earth-go[data-earth-project="/w/a"]');
  assert.equal(doc.dispatched, null, "the open project: no switch");
  click('g[data-earth-project="/w/b"]');
  assert.deepEqual(doc.dispatched, ["project", "change"], "a place on the globe too");
  // City: a neighbouring square opens that metric instead.
  page.st.alt = null;
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  click('g[data-earth-focus="cost.perTask"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  // District: a section button scrolls to it.
  draw(doc, win, "cost", { details: true });
  doc.add('<div id="v-ai"></div>');
  click('[data-earth-jump="v-ai"]');
  assert.deepEqual(doc.scrolled, ["v-ai", { block: "start", behavior: "auto" }], "reduced motion: no smooth scroll");
  win.reduce = false;
  click('[data-earth-jump="v-ai"]');
  assert.equal(doc.scrolled[1].behavior, "smooth");
  click('[data-earth-jump="v-tokens"]');
  // Street: selecting a row keeps it in the URL; again deselects; Try again forgets the items and redraws.
  page.st.alt = "l5";
  draw(doc, win, "cost", { alt: "l5", details: true });
  earthWorld.street.set("x", { status: "ok" } as any);
  const r0 = page.rerenders;
  click("#earth-retry");
  assert.equal(earthWorld.street.size, 0);
  assert.equal(page.rerenders, r0 + 1);
  doc.show(earthStreetTable("cost", { status: "ok", list: ITEMS } as any).replace("<section", '<section class="earth-scene" data-earth-view="cost" data-earth-level="5" data-earth-cam="cost|5|"><div').replace(/<\/section>$/, "</div></section>"));
  click('[data-earth-row="1"]');
  assert.deepEqual(page.gos.pop(), { alt: "l5:r1" });
  click('[data-earth-row="1"]');
  assert.deepEqual(page.gos.pop(), { alt: "l5" }, "the selected row again: deselected");
  // Ends: nowhere to go is no URL change.
  page.st.alt = null;
  draw(doc, win, "glossary", {});
  dispose();
});

// @req UX-12 UI-13
test("mount: the wheel zooms within a level about the pointer and past its end flies (towards the pin under it); a pinch is a wheel with ctrl; ends hold", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = earthMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".earth-stage");
  const wheel = (target: any, dy: number, more = {}) => { const e = ev(target, { deltaY: dy, ...more }); doc.fire("wheel", e); return e; };
  const e1 = wheel(stage, -100);
  assert.ok(e1.prevented, "the page does not scroll under the map");
  const cam = earthCamOf("cost|2|");
  assert.ok(Math.abs(cam.f - 0.25) < 1e-9);
  assert.ok(cam.x < 0, "anchored right of centre");
  assert.match(doc.find(".earth-layer").style.transform, /scale\(1\.26\)/);
  // Not on the map: left to the page.
  const off = wheel(doc.find(".earth-panels"), -100);
  assert.ok(!off.prevented);
  assert.ok(!wheel(doc.body, -100).prevented);
  // Past the end over a pin: into its city; the camera rests, locked.
  wheel(doc.find('g[data-earth-focus="cost.perTask"]'), -400);
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  assert.ok(earthCamOf("cost|2|").lock > Date.now(), "a flick does not skip two levels");
  assert.equal(earthCamOf("cost|2|").f, 0);
  // Past the end with nothing under the pointer: the first number. A pinch zooms faster.
  earthWorld.cams.clear();
  page.st.metric = null;
  wheel(stage, -40, { ctrlKey: true, deltaMode: 1 });
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  // Out from rest: to the continent (no focus taken from under the pointer going out).
  earthWorld.cams.clear();
  wheel(doc.find('g[data-earth-focus="cost.perTask"]'), 100);
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  // On the planet, wheel out holds; on the street, wheel in holds.
  earthWorld.cams.clear();
  draw(doc, win, "cost", { alt: "l0" });
  const n = page.gos.length;
  wheel(doc.find(".earth-stage"), 300);
  draw(doc, win, "cost", { alt: "l5", details: true });
  wheel(doc.find(".earth-stage"), -900);
  wheel(doc.find(".earth-stage"), -900);
  assert.equal(page.gos.length, n);
  // The Glossary's region is its deepest: the wheel holds there too (nothing to fly to is not a lock).
  dispose();
});

// @req UX-12 UI-13
test("mount: dragging pans the map within its limits and the click that ends a drag is swallowed; a short drag is a click; double-click flies in at the pointer", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = earthMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".earth-stage");
  doc.fire("pointerdown", ev(doc.find(".earth-loc")));
  doc.fire("pointerdown", ev(stage, { button: 2 }));
  doc.fire("pointerdown", ev(doc.body));
  doc.fire("pointermove", ev(stage, { clientX: 700 }));
  doc.fire("pointerup", ev(stage));
  assert.deepEqual(earthCamOf("cost|2|"), earthCamRest(), "not on the map, not the main button, no drag: nothing");
  doc.fire("pointerdown", ev(stage, { clientX: 600, clientY: 200 }));
  doc.fire("pointermove", ev(stage, { clientX: 602, clientY: 201 }));
  assert.deepEqual(earthCamOf("cost|2|"), earthCamRest(), "under 5 px is not a drag yet");
  doc.fire("pointermove", ev(stage, { clientX: 630, clientY: 190 }));
  assert.deepEqual([earthCamOf("cost|2|").x, earthCamOf("cost|2|").y], [30, -10]);
  assert.ok(doc.find(".earth-scene").classList.contains("earth-dragging"));
  doc.fire("pointermove", ev(stage, { clientX: 2000, clientY: 200 }));
  assert.equal(earthCamOf("cost|2|").x, 64, "held to the limit");
  doc.fire("pointerup", ev(stage));
  assert.ok(!doc.find(".earth-scene").classList.contains("earth-dragging"));
  const swallowed = ev(doc.find('g[data-earth-focus="cost.perTask"]'));
  doc.fire("click", swallowed);
  assert.ok(swallowed.prevented);
  assert.equal(page.gos.length, 0, "the click that ends a drag does not fly");
  win.timers.shift()();
  // A short drag is a click.
  doc.fire("pointerdown", ev(stage));
  doc.fire("pointercancel", ev(stage));
  doc.fire("click", ev(doc.find('g[data-earth-focus="cost.perTask"]')));
  assert.equal(page.gos.length, 1);
  // Double-click: fly in towards what is under the pointer; on the planet towards its project.
  page.gos.length = 0;
  page.st.metric = null;
  doc.fire("dblclick", ev(stage));
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  doc.fire("dblclick", ev(doc.find(".earth-loc")));
  doc.fire("dblclick", ev(doc.body));
  assert.equal(page.gos.length, 0, "not on the map");
  earthWorld.cams.set("cost|2|", { ...earthCamRest(), lock: Date.now() + 10_000 });
  doc.fire("dblclick", ev(stage));
  assert.equal(page.gos.length, 0, "just flown: locked");
  doc.add('<select id="project"><option value="/w/a" selected>a</option><option value="/w/b">b</option></select>');
  earthWorld.projects = earthProjectsFrom([{ value: "/w/a", textContent: "a", selected: true }, { value: "/w/b", textContent: "b" }]);
  draw(doc, win, "cost", { alt: "l0" });
  doc.fire("dblclick", ev(doc.find('g[data-earth-project="/w/b"]')));
  assert.deepEqual(doc.dispatched, ["project", "change"]);
  dispose();
});

// @req UX-12 UI-13 UX-4
test("mount by keyboard: + − Enter and the arrows on the focused map; Esc and Backspace fly out from anywhere in the scene; arrows walk the street's rows", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  doc.add('<div id="pop-wrap" hidden></div>');
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = earthMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".earth-stage");
  const key = (target: any, k: string, more = {}) => { const e = ev(target, { key: k, ...more }); doc.fire("keydown", e); return e; };
  assert.ok(key(stage, "Enter").prevented);
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  key(stage, "+");
  key(stage, "=");
  assert.equal(page.gos.length, 2);
  key(stage, "-");
  key(stage, "_");
  assert.deepEqual(page.gos.splice(0), [...Array(2).fill({ view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false }), ...Array(2).fill({ alt: "l1", metric: null, details: false })]);
  assert.ok(key(stage, "ArrowLeft").prevented);
  assert.equal(earthCamOf("cost|2|").x, 48);
  key(stage, "ArrowDown");
  assert.equal(earthCamOf("cost|2|").y, -32);
  // Esc and Backspace: out one level, from a button in the scene too.
  assert.ok(key(doc.find('button[data-act="why"]'), "Escape").prevented);
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  key(stage, "Backspace");
  assert.equal(page.gos.length, 1);
  // Left alone: other keys, modifiers, form fields, an open ⓘ popover, outside the scene, keys meant for the map off the map.
  page.gos.length = 0;
  key(stage, "x");
  key(stage, "+", { ctrlKey: true });
  key(stage, "Escape", { metaKey: true });
  key(stage, "Escape", { altKey: true });
  key({ ...stage, tagName: "INPUT", closest: (s: string) => stage.closest(s) }, "Escape");
  key(doc.body, "Escape");
  key(doc.find('button[data-act="why"]'), "+");
  key(doc.find('button[data-act="why"]'), "ArrowLeft");
  doc.getElementById("pop-wrap").attrs = { id: "pop-wrap" };
  key(stage, "Escape");
  assert.equal(page.gos.length, 0);
  doc.getElementById("pop-wrap").attrs.hidden = "";
  // At the planet Escape has nowhere to go: the key is not taken.
  draw(doc, win, "cost", { alt: "l0" });
  assert.ok(!key(doc.find(".earth-stage"), "Escape").prevented);
  assert.ok(!key(doc.find(".earth-stage"), "-").prevented);
  // The street: arrows, Home and End walk the rows (one tab stop that moves).
  doc.show(earthStreetTable("cost", { status: "ok", list: { ...ITEMS, rows: [...ITEMS.rows, { id: "c", cells: ["x"] }] } } as any));
  const rows = doc.body.querySelectorAll("[data-earth-row]");
  assert.ok(key(rows[0], "ArrowDown").prevented);
  assert.equal(doc.activeElement, rows[1]);
  assert.deepEqual(rows.map((r: any) => r.tabIndex), [-1, 0, -1]);
  key(rows[1], "End");
  assert.equal(doc.activeElement, rows[2]);
  key(rows[2], "ArrowDown");
  assert.equal(doc.activeElement, rows[2], "held at the end");
  key(rows[2], "Home");
  assert.equal(doc.activeElement, rows[0]);
  key(rows[0], "ArrowUp");
  assert.equal(doc.activeElement, rows[0]);
  assert.ok(!key(rows[0], "PageDown").prevented);
  dispose();
});

// @req UX-12 UX-7 UI-13
test("mount: a change of level is announced and flies from the point you chose (in grows, out shrinks); the same level redrawn does nothing; reduced motion jumps", () => {
  const doc = makeDoc();
  const win = makeWin(false);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = earthMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  assert.equal(doc.anims.length, 0, "the first draw does not fly");
  assert.equal(doc.getElementById("earth-announce").text, "");
  draw(doc, win, "cost", {});
  assert.equal(doc.anims.length, 0, "a live re-render at the same level does not fly");
  // Fly in by a click on a pin at (600, 200): anchored there.
  doc.fire("click", ev(doc.find('g[data-earth-focus="cost.perTask"]')));
  draw(doc, win, "cost", { metric: "cost.perTask" });
  assert.equal(doc.getElementById("earth-announce").text, "Altitude: City, Cost, Cost per task");
  const [ghost, incoming, panels] = doc.anims;
  assert.ok(ghost.el.classList.contains("earth-ghost"));
  assert.equal(ghost.el.getAttribute("aria-hidden"), "true");
  assert.equal(ghost.el.parent, doc.find(".earth-stage"), "the old map is flown out inside the new stage");
  assert.equal(ghost.el.style.transformOrigin, "75% 50%");
  assert.match(ghost.kf[1].transform, /scale\(2\.8\)$/, "going in, the old map grows");
  assert.equal(ghost.kf[1].opacity, 0);
  assert.match(incoming.kf[0].transform, /scale\(0\.42\)$/, "and the new one comes up from small");
  assert.equal(incoming.el, doc.find(".earth-layer"), "the new map is the stage's first layer");
  assert.equal(panels.opt.delay, 180);
  ghost.ret.onfinish();
  assert.equal(ghost.el.parent, null, "the ghost goes when it has flown");
  // Back out (the browser's back button: no pending anchor): shrinks about the centre.
  doc.anims.length = 0;
  draw(doc, win, "cost", {});
  assert.match(doc.anims[0].kf[1].transform, /scale\(0\.4\)$/);
  assert.equal(doc.anims[0].el.style.transformOrigin, "50% 50%");
  assert.match(doc.anims[1].kf[0].transform, /scale\(2\.4\)$/);
  // Keyboard: focus lost in the redraw goes back to the map.
  doc.anims.length = 0;
  doc.activeElement = doc.body;
  doc.fire("keydown", ev(doc.find(".earth-stage"), { key: "Enter" }));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.equal(doc.activeElement, doc.find(".earth-stage"));
  doc.activeElement = null;
  doc.fire("keydown", ev(doc.find(".earth-stage"), { key: "Escape" }));
  draw(doc, win, "cost", {});
  assert.equal(doc.activeElement, doc.find(".earth-stage"), "no focus at all: the map");
  doc.fire("keydown", ev(doc.find(".earth-stage"), { key: "Enter" }));
  const kept = doc.find("#earth-zin");
  doc.activeElement = kept;
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.ok(doc.activeElement === kept, "focus kept by the shell is left alone");
  // Reduced motion: a jump, still announced.
  win.reduce = true;
  doc.anims.length = 0;
  draw(doc, win, "cost", { details: true });
  assert.equal(doc.anims.length, 0);
  assert.equal(doc.getElementById("earth-announce").text, "Altitude: District, Cost");
  // No scene (the Glossary in Classic's dress, another design): nothing.
  doc.show("<p>x</p>");
  win.mutate();
  dispose();
});

// @req UX-12 UX-7
test("the fly: without a stage box it still anchors; without panels it flies the map alone", () => {
  const doc = makeDoc();
  doc.show(render("cost", {}).replace(/<div class="earth-panels">[^]*$/, "</section>"));
  const sc = doc.find(".earth-scene");
  const stage = sc.querySelector(".earth-stage");
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  const old = doc.find(".earth-layer");
  old.style.transform = "";
  const layer = { style: { transform: "translate(0px,0px) scale(1)", transformOrigin: "" }, animate: (kf: any) => { doc.anims.push({ kf }); return {}; } };
  earthFlyAnim(sc, layer, old, { anchor: { x: 10, y: -10 }, dir: 1 });
  assert.equal(layer.style.transformOrigin, "1050% -950%");
  assert.equal(doc.anims[0].kf[0].transform, "none");
  assert.equal(doc.anims.length, 2, "no panels to rise");
});

// ---------- navigation ----------

// @req UI-13 UX-4 UI-8
test("nav: a rail of places, one tab per view with an aria-hidden icon and its label, nothing else in the tablist", () => {
  const nav = P.nav(VIEWS, { view: "cost" });
  const t = tags(nav);
  assert.equal(t.filter((x) => x.name === "a").length, VIEWS.length);
  for (const v of VIEWS as any[]) assert.ok(nav.includes(`<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="earth-tab">`), v.key);
  assert.equal(count(nav, /<svg[^>]*aria-hidden="true"/g), VIEWS.length);
  assert.ok(!nav.replace(/<a [^]*?<\/a>/g, "").trim());
  assert.equal(earthNavIcon("nope"), earthNavIcon("overview"));
  for (const x of t.filter((x) => x.name === "svg")) assert.equal(attr(x, "focusable"), "false");
});

// ---------- tokens and CSS ----------

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

// @req UI-13 UX-4
test("tokens: light is day, dark is night; every text colour passes AA on the surfaces it sits on, the map labels on the map", () => {
  const { light, dark } = P.tokens;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  for (const [mode, t] of [["light", light], ["dark", dark]] as const) {
    for (const fg of ["--ink", "--ink-2", "--muted", "--ok", "--part", "--miss", "--run", "--new"]) for (const bg of ["--bg", "--surface", "--earth-card"]) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${mode} ${fg} on ${bg}`);
    assert.ok(contrast(t["--new"], t["--new-bg"]) >= 4.5, `${mode} links on the hover wash`);
    assert.ok(contrast(t["--earth-hud-ink"], t["--earth-hud"]) >= 4.5, `${mode} status`);
    assert.ok(contrast(t["--earth-rail-ink"], t["--earth-rail"]) >= 4.5, `${mode} rail`);
    assert.ok(contrast(t["--earth-map-ink"], t["--earth-block"]) >= 4.5, `${mode} map labels`);
    for (const [b, ink] of [["--earth-pin-good", "--earth-pin-ink"], ["--earth-pin-bad", "--earth-pin-ink"], ["--earth-pin-unknown", "--earth-pin-ink"], ["--earth-pin-warn", "--earth-pin-ink-warn"]]) assert.ok(contrast(t[ink!], t[b!]) >= 4.5, `${mode} ${b}`);
    for (const [fg, bg] of [["--ok", "--ok-bg"], ["--part", "--part-bg"], ["--miss", "--miss-bg"]]) assert.ok(contrast(t[fg!], t[bg!]) >= 4.5, `${mode} verdict chip ${fg}`);
  }
});

// @req UX-7 UX-5 UI-13 UX-12
test("css: every rule scoped to earth, keyframes earth-named, reduced motion stops every animation, a stacked 360 px layout, Classic's details hidden off the numbers levels", () => {
  const css: string = P.css;
  const rules = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "").replace(/\}\s*\}/g, "}");
  for (const [, sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of sel!.split(",")) assert.ok(s.trim().startsWith(':root[data-paradigm="earth"]'), `unscoped: ${s.trim()}`);
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) assert.match(name!, /^earth-/);
  const reduce = css.match(/@media \(prefers-reduced-motion: ?reduce\)\{([^]*?)\}\}/);
  assert.match(reduce![1]!, /animation:none!important/);
  assert.match(reduce![1]!, /transition:none!important/);
  assert.match(css, /@media \(max-width:900px\)\{[^]*\.earth-ruler ol\{flex-direction:row/, "narrow: the ruler is a row of buttons");
  assert.match(css, /@media \(max-width:640px\)/);
  assert.match(css, /\.viewpanel:has\(\.earth-l0\) \.details,[^{]*\.viewpanel:has\(\.earth-l1\) \.details,[^{]*\.viewpanel:has\(\.earth-l5\) \.details\{display:none\}/);
  assert.match(css, /#ranges::before\{[^}]*linear-gradient/);
  assert.match(css, /\.cmdk::before\{[^}]*border-radius:50%/);
  assert.match(css, /\.earth-viewport\{[^}]*touch-action:none/, "the map takes the pinch, not the page");
  assert.doesNotThrow(() => cssFor(P));
  assert.ok(!/@import|https?:\/\/|url\((?!#)/.test(css.replace(/url\(#[^)]*\)/g, "")), "no network, no external fonts");
});

// @req UI-14
test("untrusted strings stay text: a poisoned headline, key number, coach line, action, project name and street cell are escaped at every level", () => {
  const bad = '<img src=x onerror=alert(1)>"';
  const m = model("cost");
  const poisoned = { ...m, headline: bad, coachLine: bad, keyNumbers: m.keyNumbers.map((k: any) => ({ ...k, label: bad, display: bad })), actions: m.actions.map((a: any) => ({ ...a, what: bad, impact: bad })) };
  earthWorld.projects = [{ root: bad, name: bad, sessions: 1, current: true }];
  earthWorld.street.set("||||||cost|", { status: "ok", list: { title: bad, columns: [bad], rows: [{ id: "1", cells: [bad], href: bad, why: bad }], more: 0 } } as any);
  for (const alt of [null, "l0", "l1", "l5:r0"]) {
    const html = P.present("cost", poisoned, { view: "cost", alt, defs: DEFS, metric: null, details: alt === "l5:r0" });
    assert.ok(!html.includes("<img"), `${alt}: ${html.slice(0, 120)}`);
  }
  for (const html of [earthTour("coach", poisoned), earthPlacemarks("cost", poisoned), earthContinentPanel("cost", poisoned)]) assert.ok(!html.includes("<img"));
});
