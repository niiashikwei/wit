// Stormlight: a living scene of spren on a dusk plain, lit only near your lantern. The pure helpers
// first (seeds, spren kinds and sizes, seeded drift and shapes, the scene's layout and what is lit,
// bonds from stored relations only, spheres, the four steps against the URL, the nearest spren by
// arrow key, list or scene, the palette's contrast), then the design itself: its view for every
// metric and step, the stones, the ring of items, its CSS and the page wiring (mount) on a small
// stand-in DOM built from Stormlight's own html.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { KEY_NUMBERS, VIEWS } from "../web/src/nav.js";
import { cssFor, paradigmOf, PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { SEVERITY } from "../web/src/paradigms/shared.js";
import {
  SL_BOX,
  SL_KIND_NAME,
  SL_LIT_MAX,
  SL_PAIRS,
  SL_PALETTE,
  SL_STEPS,
  slAltFor,
  slBack,
  slBonds,
  slDrift,
  slHash,
  slHint,
  slLayout,
  slLight,
  slLit,
  slKind,
  slModeFor,
  slNearest,
  slParseAlt,
  slRandom,
  slShape,
  slSize,
  slSphere,
  slStepOf,
  slStepPatch,
  slWall,
  slWhere,
} from "../web/src/paradigms/stormlight-art.js";
import {
  SL_MARK,
  slMount,
  slNav,
  slReset,
  slRing,
  slWireEntry,
  slWorld,
  stormlightParadigm,
} from "../web/src/paradigms/stormlight.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { ev, makeDoc, makePage, makeWin } from "./helpers/standinDom.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

// ---------- seeds ----------

// @req UX-19
test("stormlight: a seed makes the same numbers every time, and another seed makes others", () => {
  const xs = Array.from({ length: 5 }, slRandom(11));
  assert.deepEqual(xs, Array.from({ length: 5 }, slRandom(11)));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, slRandom(12)));
  assert.equal(slHash("cost.perTask"), slHash("cost.perTask"));
  assert.notEqual(slHash("cost.perTask"), slHash("cost.cacheHit"));
});

// ---------- spren ----------

// @req UX-19
test("a spren's kind comes from its view, and from its state: a flaky test is a rotspren, a bad number a painspren, waiting work an anticipationspren", () => {
  assert.equal(slKind("dora.leadTime", "flow", "good"), "wind");
  assert.equal(slKind("cost.estimated", "cost", "warn"), "flame");
  assert.equal(slKind("coverage.lines", "quality", "good"), "concentration");
  assert.equal(slKind("x", "practices", "good"), "logic");
  assert.equal(slKind("hooks.runs", "setup", "unknown"), "creation");
  assert.equal(slKind("coach.promptScore", "coach", "good"), "cryptic");
  assert.equal(slKind("x", "discover", "good"), "cryptic");
  assert.equal(slKind("improvements.score", "improvements", "good"), "anticipation");
  assert.equal(slKind("health.score", "overview", "good"), "glory");
  assert.equal(slKind("x", "nowhere", "good"), "cryptic", "an unknown view is a cryptic-like fractal");
  assert.equal(slKind("tests.flaky", "quality", "bad"), "rot", "flaky before bad");
  assert.equal(slKind("cost.estimated", "cost", "bad"), "pain");
  assert.equal(slKind("status.waiting", "overview", "warn"), "anticipation");
  for (const k of ["wind", "flame", "pain", "rot", "glory", "anticipation", "logic", "creation", "cryptic", "concentration", "oath"]) assert.match((SL_KIND_NAME as any)[k], /spren$|oath/, k);
});

// @req UX-19
test("a spren is as big as its need for a look: bad biggest, then warn, good, not judged smallest", () => {
  const sizes = ["bad", "warn", "good", "unknown"].map(slSize);
  assert.deepEqual([...sizes].sort((a, b) => b - a), sizes);
  assert.equal(new Set(sizes).size, 4);
  assert.equal(slSize("nonsense"), slSize("unknown"));
});

// @req UX-19
test("drift: seeded and still when not judged; slow and gentle when good, restless when it needs a look, agitated when bad", () => {
  assert.deepEqual(slDrift(5, "good"), slDrift(5, "good"));
  assert.notDeepEqual(slDrift(5, "warn"), slDrift(6, "warn"));
  const amp = (v: string) => Math.hypot(slDrift(3, v).dx, slDrift(3, v).dy);
  assert.deepEqual(slDrift(3, "unknown"), { dx: 0, dy: 0, dur: 0, delay: 0 });
  assert.ok(amp("bad") > amp("warn") && amp("warn") > amp("good") && amp("good") > 0);
  assert.ok(slDrift(3, "bad").dur < slDrift(3, "warn").dur && slDrift(3, "warn").dur < slDrift(3, "good").dur, "the worse, the faster");
  const d = slDrift(9, "good");
  assert.ok(d.delay <= 0, "a negative delay starts each one somewhere along its path");
});

// @req UX-19
test("each kind has its own seeded ink shape inside its box, the same for the same seed", () => {
  const kinds = Object.keys(SL_KIND_NAME);
  const paths = kinds.map((k) => slShape(k, 7, 30));
  assert.equal(new Set(paths).size, kinds.length, "a different shape for each kind");
  assert.equal(slShape("wind", 7, 30), paths[0]);
  assert.notEqual(slShape("flame", 7, 30), slShape("flame", 8, 30));
  for (const p of paths) {
    assert.match(p, /^M/);
    for (const n of p.match(/-?\d+(\.\d+)?/g)!.map(Number)) assert.ok(Math.abs(n) <= 30 * 1.6, `${n} in the box`);
  }
  assert.equal(slShape("nonsense", 1, 30), slShape("cryptic", 1, 30));
});

// @req UX-19
test("the storm wall on the horizon is a seeded jagged line across the plain", () => {
  const w = slWall(4);
  assert.equal(w, slWall(4));
  assert.notEqual(w, slWall(5));
  assert.match(w, /^M0 /);
  assert.match(w, /Z$/);
});

// ---------- the scene ----------

const nodes = (keys: number, rels: number) => [
  ...Array.from({ length: keys }, (_, i) => ({ id: `k${i}`, r: 90, ring: 0 })),
  ...Array.from({ length: rels }, (_, i) => ({ id: `r${i}`, r: 55, ring: 1, near: `k${i % keys}` })),
];
const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);

// @req UX-19
test("layout: the same scene every time; key spren near the lantern, relatives further out near what they are bonded to, inside the plain, none overlapping", () => {
  const n = nodes(4, 8);
  const a = slLayout(n, 3);
  assert.deepEqual(a, slLayout(n, 3));
  assert.notDeepEqual(a, slLayout(n, 4), "another seed turns the scene");
  assert.deepEqual(a.map((p: any) => p.id), n.map((x) => x.id));
  const c = { x: SL_BOX.w / 2, y: SL_BOX.h / 2 };
  for (const p of a) {
    assert.ok(p.x - p.r >= 0 && p.x + p.r <= SL_BOX.w && p.y - p.r >= 0 && p.y + p.r <= SL_BOX.h, `${p.id} inside the plain`);
  }
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(dist(a[i], a[j]) >= a[i].r + a[j].r - 1, `${a[i].id} and ${a[j].id} overlap`);
  const mean = (ps: any[]) => ps.reduce((s, p) => s + dist(p, c), 0) / ps.length;
  assert.ok(mean(a.filter((p: any) => p.id.startsWith("k"))) < mean(a.filter((p: any) => p.id.startsWith("r"))), "key spren closer in");
  assert.deepEqual(slLayout([], 1), []);
  const tall = slLayout([...Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, r: 84, ry: 120, ring: 0 })), ...Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, r: 68, ry: 60, ring: 1, near: `t${i % 4}` }))], 5);
  for (const p of tall) assert.ok(p.y - p.ry >= 0 && p.y + p.ry <= SL_BOX.h, `${p.id}: its box is inside the plain`);
  for (let i = 0; i < tall.length; i++) for (let j = i + 1; j < tall.length; j++) {
    const [p, q] = [tall[i], tall[j]];
    assert.ok(Math.abs(p.x - q.x) >= p.r + q.r - 1 || Math.abs(p.y - q.y) >= p.ry + q.ry - 1, `${p.id} and ${q.id}: boxes overlap`);
  }
  const stacked = slLayout([{ id: "a", r: 40, ring: 1, near: "x" }, { id: "b", r: 40, ring: 1, near: "x" }, { id: "c", r: 40, ring: 1, near: "y" }], 1);
  assert.ok(dist(stacked[0], stacked[1]) >= 79, "two spren started on the same spot part");
  const one = slLayout([{ id: "solo", r: 90, ring: 0 }], 1)[0];
  assert.ok(dist(one, c) < 200, "a single spren stays by the lantern");
  const lost = slLayout([{ id: "x", r: 50, ring: 1, near: "gone" }], 1)[0];
  assert.ok(lost.x >= 50 && lost.x <= SL_BOX.w - 50, "bonded to nothing in the scene: still placed");
});

// @req UX-19
test("layout: bounded and fast: 60 spren in under 20 ms, and a crowd that cannot fit still comes back", () => {
  const sixty = nodes(4, 56);
  slLayout(sixty, 1);
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    slLayout(sixty, i + 1);
    best = Math.min(best, performance.now() - t);
  }
  assert.ok(best < 20, `layout took ${best.toFixed(2)} ms`);
  const crowd = slLayout(Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, r: 120, ring: i % 2 })), 2);
  assert.equal(crowd.length, 200);
  assert.ok(crowd.every((p: any) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

// @req UX-19
test("light: the lantern's light grows as you call a spren closer", () => {
  const r = ["notice", "hold", "open", "inside"].map(slLight);
  assert.deepEqual([...r].sort((a, b) => a - b), r);
  assert.equal(new Set(r).size, 4);
  assert.equal(slLight("nonsense"), slLight("notice"));
});

// @req UX-19
test("lit: what is in your hand first, then its bonds, then what stands in the lantern's light; never more than twelve", () => {
  const pts = [{ id: "a", x: 500, y: 300 }, { id: "b", x: 560, y: 300 }, { id: "c", x: 950, y: 50 }, { id: "d", x: 100, y: 560 }];
  assert.deepEqual([...slLit(pts, { x: 500, y: 300 }, 200)], ["a", "b"]);
  assert.deepEqual([...slLit(pts, { x: 500, y: 300 }, 200, "c", ["d"])], ["c", "d", "a", "b"]);
  assert.deepEqual([...slLit(pts, { x: 100, y: 560 }, 50)], ["d"], "the lantern moved: what is near it now");
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, x: 500 + i, y: 300 }));
  assert.equal(SL_LIT_MAX, 12);
  assert.equal(slLit(many, { x: 500, y: 300 }, 999).size, 12);
  assert.deepEqual([...slLit(many, { x: 500, y: 300 }, 999, "p29")].slice(0, 2), ["p29", "p0"], "the held one is lit even past the cap");
  assert.deepEqual([...slLit(pts, { x: 500, y: 300 }, 10, "a", ["a", "zz"])], ["a", "zz"], "no doubles");
});

// ---------- bonds ----------

const ACTIONS = [{ id: "fix", what: "Run x on Haiku", metric: "cost.estimated" }, { id: "other", what: "Other", metric: null }];

// @req UX-20
test("bonds come only from stored relations: a metric's related ids, its home view, the view's actions for it and its items; never itself, never one with no definition", () => {
  const def = DEFS.find((d: any) => d.id === "health.score");
  const b = slBonds("health.score", { defs: DEFS, actions: [], view: "overview", items: "Improvement backlog" });
  assert.deepEqual(b.filter((x: any) => x.kind === "related").map((x: any) => x.to), def.related);
  for (const x of b.filter((y: any) => y.kind === "related")) {
    const d = DEFS.find((e: any) => e.id === x.to);
    assert.deepEqual(x, { kind: "related", to: d.id, label: "related metric", view: slWhere(d.id, DEFS), name: d.name });
  }
  assert.deepEqual(b.at(-1), { kind: "items", to: "ring", label: "the items behind it", view: "overview", name: "Improvement backlog" });
  assert.ok(!b.some((x: any) => x.kind === "home"), "already at home");
  const away = slBonds("guardrails.ok", { defs: DEFS, actions: [], view: "improvements", items: null });
  const home = DEFS.find((d: any) => d.id === "guardrails.ok").view;
  assert.deepEqual(away.find((x: any) => x.kind === "home"), { kind: "home", to: `view:${home}`, label: "its home view", view: home, name: VIEWS.find((v: any) => v.key === home)!.label });
  assert.ok(!away.some((x: any) => x.kind === "items"), "no items list, no items bond");
  const cost = slBonds("cost.estimated", { defs: DEFS, actions: ACTIONS, view: "cost", items: null });
  assert.deepEqual(cost.filter((x: any) => x.kind === "action"), [{ kind: "action", to: "action:fix", label: "an action for this", view: "improvements", name: "Run x on Haiku" }]);
  assert.equal(slWhere("dora.leadTime", DEFS), "flow", "a key number travels to its view");
  assert.equal(slWhere("guardrails.ok", DEFS), "quality");
  const notKey = DEFS.find((d: any) => !Object.values(KEY_NUMBERS).flat().some((k: any) => k.id === d.id));
  assert.equal(slWhere(notKey.id, DEFS), "glossary", "a metric no view leads with travels to its Glossary entry");
  const elsewhere = [{ id: "guardrails.ok", name: "G", view: "cost", related: [] }];
  assert.equal(slWhere("guardrails.ok", elsewhere), "quality", "a key number of another view than its home");
  assert.equal(slWhere("nope", DEFS), null);
  const selfish = [{ id: "a", name: "A", view: "cost", related: ["a", "b", "nope", "b"] }, { id: "b", name: "B", view: "flow", related: [] }];
  assert.equal(slBonds("a", { defs: selfish, actions: [], view: "cost", items: null })[0]!.view, "glossary");
  assert.deepEqual(slBonds("a", { defs: selfish, actions: [], view: "cost", items: null }).map((x: any) => x.to), ["b"]);
  assert.deepEqual(slBonds(null, { defs: DEFS, actions: ACTIONS, view: "cost", items: "x" }), []);
  assert.deepEqual(slBonds("unknown.metric", { defs: DEFS, actions: [], view: "cost", items: null }), [], "no definition: nothing stored to bond");
  const glossaryHome = [{ id: "g", name: "G", view: "glossary", related: [] }];
  assert.deepEqual(slBonds("g", { defs: glossaryHome, actions: [], view: "cost", items: null }), []);
  assert.equal(slWhere("g", glossaryHome), "glossary", "the Glossary leads with no number");
});

// ---------- spheres ----------

// @req UX-19
test("a sphere's light says how sure and how fresh: bright when measured, dim for an estimate, faint while calibrating, dun with no data; stale dims it one step", () => {
  assert.deepEqual(["measured", "estimate", "early", "none"].map((c) => slSphere(c).level), [3, 2, 1, 0]);
  assert.match(slSphere("measured").word, /^Bright: measured/);
  assert.match(slSphere("estimate").word, /≈/);
  assert.match(slSphere("early").word, /calibrating/);
  assert.match(slSphere("none").word, /no data/);
  assert.equal(slSphere("measured", false).level, 2);
  assert.match(slSphere("measured", false).word, /not refreshed lately/);
  assert.equal(slSphere("none", false).level, 0);
  assert.deepEqual(slSphere("nonsense"), slSphere("none"));
});

// ---------- the steps ----------

// @req UX-20
test("four steps, each with its plain name beside the themed one", () => {
  assert.deepEqual(SL_STEPS.map((s: any) => s.id), ["notice", "hold", "open", "inside"]);
  for (const s of SL_STEPS as any[]) assert.ok(s.name && s.plain && s.name !== s.plain, s.id);
});

// @req UX-20
test("the step is read off the URL state (metric, details, alt) and written back to it; a bad alt is no step of ours", () => {
  assert.deepEqual(slStepOf({}), { step: "notice", row: null });
  assert.deepEqual(slStepOf({ metric: "a" }), { step: "hold", row: null });
  assert.deepEqual(slStepOf({ metric: "a", details: true }), { step: "open", row: null });
  assert.deepEqual(slStepOf({ details: true }), { step: "open", row: null });
  assert.deepEqual(slStepOf({ metric: "a", details: true, alt: "ring" }), { step: "inside", row: null });
  assert.deepEqual(slStepOf({ metric: "a", details: true, alt: "ring:r3" }), { step: "inside", row: 3 });
  assert.deepEqual(slStepOf({ metric: "a", alt: "l5:r2" }), { step: "hold", row: null }, "Matrix's alt is not ours");
  for (const bad of [null, "", "ring:", "ring:r", "ring:rx", "ring:r1234", "Ring", "ring:3"]) assert.equal(slParseAlt(bad), null, String(bad));
  assert.deepEqual(slParseAlt("ring:r0"), { row: 0 });
  assert.equal(slAltFor(null), "ring");
  assert.equal(slAltFor(7), "ring:r7");
  for (const alt of [slAltFor(null), slAltFor(42)]) assert.match(alt, /^[a-z0-9][\w.:,-]{0,59}$/i, "fits the shell's alt rule");
  assert.deepEqual(slStepPatch("notice", { metric: "a", worst: "w" }), { metric: null, details: false, alt: null });
  assert.deepEqual(slStepPatch("hold", { metric: "a", worst: "w" }), { metric: "a", details: false, alt: null });
  assert.deepEqual(slStepPatch("hold", { metric: null, worst: "w" }), { metric: "w", details: false, alt: null }, "nothing held: the worst comes to hand");
  assert.deepEqual(slStepPatch("open", { worst: "w" }), { metric: "w", details: true, alt: null });
  assert.deepEqual(slStepPatch("inside", { metric: "a", worst: "w" }), { metric: "a", details: true, alt: "ring" });
  assert.deepEqual(slStepPatch("inside", {}), { metric: null, details: true, alt: "ring" });
});

// @req UX-20
test("letting go steps back one: an open item, then the ring, then the sphere, then your hand; nothing held is nothing to let go", () => {
  assert.deepEqual(slBack({ step: "inside", row: 2 }), { alt: "ring" });
  assert.deepEqual(slBack({ step: "inside", row: null }), { alt: null });
  assert.deepEqual(slBack({ step: "open", row: null }), { details: false });
  assert.deepEqual(slBack({ step: "hold", row: null }), { metric: null });
  assert.equal(slBack({ step: "notice", row: null }), null);
});

// @req UX-21
test("the hint names the next sensible gesture for the step and the mode", () => {
  assert.match(slHint("notice", "scene"), /Hold/);
  assert.match(slHint("notice", "scene"), /drag/i);
  assert.match(slHint("notice", "list"), /Hold/);
  assert.doesNotMatch(slHint("notice", "list"), /drag/i, "no dragging in the list");
  assert.match(slHint("hold", "scene"), /bond/);
  assert.match(slHint("open", "list"), /Look inside/);
  assert.match(slHint("inside", "scene"), /Esc/);
  assert.equal(slHint("nonsense", "list"), slHint("notice", "list"));
});

// @req UX-21
test("the arrow keys move to the nearest spren that way, by where they stand", () => {
  const pts = [{ id: "c", x: 500, y: 300 }, { id: "r", x: 700, y: 320 }, { id: "far", x: 990, y: 300 }, { id: "u", x: 480, y: 100 }, { id: "d", x: 520, y: 520 }, { id: "l", x: 200, y: 300 }];
  assert.equal(slNearest(pts, "c", "ArrowRight"), "r");
  assert.equal(slNearest(pts, "c", "ArrowLeft"), "l");
  assert.equal(slNearest(pts, "c", "ArrowUp"), "u");
  assert.equal(slNearest(pts, "c", "ArrowDown"), "d");
  assert.equal(slNearest(pts, "far", "ArrowRight"), null, "nothing further that way");
  assert.equal(slNearest(pts, "gone", "ArrowRight"), null);
  assert.equal(slNearest(pts, "c", "Enter"), null);
});

// @req UX-21
test("list or scene: the choice kept in the browser wins; without one, the list at 720 px or less and under reduced motion", () => {
  assert.equal(slModeFor({ saved: "scene", reduce: true, width: 360 }), "scene");
  assert.equal(slModeFor({ saved: "list", reduce: false, width: 1440 }), "list");
  assert.equal(slModeFor({ saved: null, reduce: false, width: 1440 }), "scene");
  assert.equal(slModeFor({ saved: null, reduce: true, width: 1440 }), "list");
  assert.equal(slModeFor({ saved: "bogus", reduce: false, width: 720 }), "list");
  assert.equal(slModeFor({ saved: undefined, reduce: false, width: 721 }), "scene");
});

// ---------- the palette ----------

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

// @req UX-21
test("the palette: a night plain in dark and a stormlit day in light, the same names in both, plain hex", () => {
  assert.deepEqual(Object.keys(SL_PALETTE.light).sort(), Object.keys(SL_PALETTE.dark).sort());
  for (const t of [SL_PALETTE.light, SL_PALETTE.dark]) for (const v of Object.values(t) as string[]) assert.match(v, /^#[0-9a-f]{6}$/);
  assert.ok(lum(SL_PALETTE.dark.bg) < 0.05 && lum(SL_PALETTE.light.bg) > 0.8, "night and day");
});

// @req UX-21
test("every text pair passes AA (4.5 to 1) in both themes, and the light, the gem and the bad edge pass 3 to 1 where they mark something", () => {
  assert.ok(SL_PAIRS.length >= 14);
  for (const mode of ["light", "dark"] as const) {
    const t = (SL_PALETTE as any)[mode];
    for (const [fg, bg, min, why] of SL_PAIRS as [string, string, number, string][]) {
      assert.ok(t[fg] && t[bg], `${why}: ${fg} on ${bg} are in the palette`);
      assert.ok(contrast(t[fg], t[bg]) >= min, `${mode} ${why}: ${fg} on ${bg} is ${contrast(t[fg], t[bg]).toFixed(2)}, wants ${min}`);
    }
  }
  assert.ok((SL_PAIRS as any[]).some(([, , min]) => min === 3));
  assert.ok((SL_PAIRS as any[]).some(([fg]) => fg === "bad"), "the bad word on the plain");
  assert.ok((SL_PAIRS as any[]).some(([fg, bg]) => fg === "muted" && bg === "plain"), "a dimmed spren's name in the fog still reads");
});

// ---------- the design ----------

const P = stormlightParadigm as any;
const SRC = join(import.meta.dirname, "..", "web", "src", "paradigms");
beforeEach(() => slReset());
const render = (view: string, s: Record<string, any> = {}, data: any = DATA) => presentView(P, view, data, DEFS, { canApply: true, discover: { dismissed: [], scanning: false, now: 0 }, coachLine: null, ...s }) as string;
const ITEMS = { title: "Tasks", columns: ["When", "Prompt", "Cost"], rows: [{ id: "a", cells: ["1/2 10:00", "fix the <b>parser</b>", "$0.40"], href: "#cost?session=s1&details=1", why: "ran on <i>Opus</i>" }, { id: "b", cells: ["1/2 11:00", "add tests", "$0.10"] }], more: 3 };
const sprenOf = (html: string) => tags(html).filter((t) => t.name === "li" && /\bsl-key\b/.test(attr(t, "class") ?? "")).map((t) => attr(t, "data-sl-id")!);
const kinOf = (html: string) => tags(html).filter((t) => t.name === "li" && /\bsl-rel\b/.test(attr(t, "class") ?? "")).map((t) => attr(t, "data-sl-id")!);

// @req UX-19
test("stormlight: its id, label and blurb, its place in the registry between Bleach and Hybrid, and every top-level name in its files starts with sl", () => {
  assert.equal(P.id, "stormlight");
  assert.equal(P.label, "Stormlight");
  assert.equal(P.blurb, "A living scene: numbers are spren on a dusk plain, lit only near your lantern; hold one, follow its bonds.");
  assert.equal(paradigmOf("stormlight"), P);
  assert.deepEqual((PARADIGMS as any[]).map((p) => p.id), ["classic", "samsara", "matrix", "bleach", "stormlight", "hybrid"]);
  for (const f of ["stormlight.js", "stormlight-art.js"]) {
    const src = readFileSync(join(SRC, f), "utf8");
    for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)) assert.match(m[1]!, /^(sl|SL_|storm)/, `${f}: ${m[1]}`);
    assert.doesNotMatch(src, /Math\.random|Date\.now|new Date|performance\.now|<canvas|fetch\(/, `${f}: seeded, no clock, no canvas, no network`);
  }
});

// @req UX-19
test("stormlight: the Glossary, a view still loading and a view with no key numbers are Classic's", () => {
  assert.equal(P.present("glossary", viewModel("glossary", DATA, { defs: DEFS }), {}), null);
  assert.equal(P.present("cost", viewModel("cost", {}, { defs: DEFS }), { defs: DEFS }), null);
  assert.equal(P.present("cost", { ...viewModel("cost", DATA, { defs: DEFS }), keyNumbers: [] }, { defs: DEFS }), null);
});

// @req UX-19 UI-9
test("every view is a scene: the headline, then each key number as a spren with exactly one Why? and its ⓘ, the neediest first", () => {
  for (const v of SUMMARY_VIEWS) {
    const m = viewModel(v, DATA, { defs: DEFS });
    const html = render(v);
    assert.match(html, new RegExp(`^<div class="sl sl-m-list sl-s-notice" data-sl-view="${v}" data-sl-at="notice" data-sl-metric="" data-sl-worst="[^"]+" data-sl-sig="\\d+"`), v);
    const ids = sprenOf(html);
    assert.deepEqual([...ids].sort(), m.keyNumbers.map((k: any) => k.id).sort(), v);
    const sev = ids.map((id) => (SEVERITY as Record<string, number>)[m.keyNumbers.find((k: any) => k.id === id).verdict]);
    assert.deepEqual([...sev].sort((a, b) => b! - a!), sev, `${v}: the neediest first`);
    const whys = tags(html).filter((t) => attr(t, "data-act") === "why");
    assert.deepEqual(whys.map((t) => attr(t, "data-metric")), ids, `${v}: one Why? per spren`);
    for (const t of whys) assert.equal(t.hidden, false);
    assert.equal(tags(html).filter((t) => attr(t, "data-act") === "info").length, ids.length);
    assert.ok(html.includes(`<p class="headline" aria-live="polite">`));
  }
});

// @req UX-19
test("a spren says its verdict in a glyph and a word, its kind as a flavour word beside its plain name, and its sphere's light in words; red belongs to bad ones", () => {
  const m = viewModel("cost", DATA, { defs: DEFS });
  const html = render("cost");
  for (const k of m.keyNumbers) {
    const li = html.slice(html.indexOf(`data-sl-id="${k.id}"`) - 200, html.indexOf(`data-sl-id="${k.id}"`) + 3000);
    assert.match(li, new RegExp(`sl-v-${k.verdict}`));
    assert.match(li, new RegExp(`sl-k-${slKind(k.id, "cost", k.verdict)}`));
    assert.ok(li.includes(`<span aria-hidden="true">${(SL_MARK as any)[k.verdict]}</span>`), `${k.id}: a glyph`);
    assert.ok(li.includes((SL_KIND_NAME as any)[slKind(k.id, "cost", k.verdict)]), `${k.id}: a flavour word`);
    assert.ok(li.includes(slSphere(k.certainty).word), `${k.id}: its sphere in words`);
    assert.ok(li.includes(`--r:${slSize(k.verdict)}px`), `${k.id}: sized by need`);
  }
  assert.deepEqual(SL_MARK, { good: "✓", warn: "!", bad: "✕", unknown: "○" });
  const none = render("cost", { metric: "cost.estimated" }, { ...DATA, wit_tasks: { ...DATA.wit_tasks, totals: { ...DATA.wit_tasks.totals, cost: null } } });
  assert.match(none, /<span class="num-band"><span aria-hidden="true">○<\/span> No data yet/);
  assert.match(none, /<span class="sl-verdict sl-vd-unknown"><span aria-hidden="true">○<\/span> No data yet/, "in the hand too");
});

// @req UX-19
test("each spren stands where the layout put it and drifts on its own seeded path; the scene draws threads only between spren it shows", () => {
  slWorld.mode = "scene";
  const html = render("cost");
  assert.match(html, /^<div class="sl sl-m-scene /);
  for (const t of tags(html).filter((x) => x.name === "li" && /\bsl-spren\b/.test(attr(x, "class") ?? ""))) {
    assert.match(attr(t, "style")!, /^--x:[\d.]+%;--y:[\d.]+%;--r:\d+px;--dx:-?[\d.]+px;--dy:-?[\d.]+px;--dur:[\d.]+s;--delay:-?[\d.]+s$/, attr(t, "data-sl-id")!);
    assert.match(attr(t, "data-sl-x")!, /^[\d.]+$/);
  }
  assert.equal(html, render("cost"), "the same scene every time");
  assert.match(html, /<svg class="sl-sky" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="sl-wall" d="M0 /);
  for (const [, x1, y1, x2, y2] of html.matchAll(/<line class="sl-thread[^"]*" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)) {
    for (const v of [x1, y1, x2, y2].map(Number)) assert.ok(v >= 0 && v <= 1000);
  }
  assert.ok(/<line class="sl-thread/.test(html), "the related metrics are bonded by threads");
});

// @req UX-20
test("relatives from the registry stand beyond the key spren, each a link that travels there (scope kept by the page), dimmed in the fog unless lit; never a Why? of their own", () => {
  const m = viewModel("overview", DATA, { defs: DEFS });
  const keys = new Set(m.keyNumbers.map((k: any) => k.id));
  const want = [...new Set(m.keyNumbers.flatMap((k: any) => k.related))].filter((r: any) => !keys.has(r) && DEFS.some((d: any) => d.id === r));
  const html = render("overview");
  const kin = kinOf(html);
  assert.ok(kin.length > 0);
  assert.ok(kin.every((id) => want.includes(id) || id.startsWith("action:")), "only stored relations");
  assert.ok(kin.filter((id) => !id.startsWith("action:")).length <= 8);
  for (const id of kin.filter((x) => !x.startsWith("action:"))) {
    const w = slWhere(id, DEFS);
    assert.ok(html.includes(`<a class="sl-go" href="#${w}?metric=${id}" data-sl-go data-sl-view="${w}" data-sl-to="${id}">`), id);
  }
  const kinHtml = html.slice(html.indexOf('<ul class="sl-kin"'));
  assert.doesNotMatch(kinHtml.slice(0, kinHtml.indexOf("</ul>")), /data-act=|data-metric=/, "relatives are links, not key numbers");
  assert.doesNotMatch(html, /aria-hidden="true"[^>]*data-metric|hidden[^>]*data-metric/);
  assert.ok(/class="sl-spren sl-rel[^"]*sl-fog/.test(html) || /class="sl-spren sl-rel[^"]*sl-lit/.test(html));
  const cost = render("cost");
  assert.ok(cost.includes('data-sl-id="action:agent-model-x"'), "the view's action for a number is an oath spren");
  const alone = presentView(P, "flow", DATA, DEFS.map((d: any) => ({ ...d, related: [] })), {});
  assert.doesNotMatch(alone, /sl-kin|sl-thread/, "nothing stored to bond: no relatives, no threads");
  assert.ok(cost.includes('href="#improvements?details=1" data-sl-go data-sl-view="improvements" data-sl-details'));
});

// @req UX-19
test("never more than twelve spren lit; the rest are fog, dimmed by colour and size, never hidden", () => {
  slWorld.mode = "scene";
  for (const v of SUMMARY_VIEWS) for (const s of [{}, { metric: KEY_NUMBERS[v as keyof typeof KEY_NUMBERS]?.[0]?.id }]) {
    const html = render(v, s);
    const lit = tags(html).filter((t) => t.name === "li" && /\bsl-lit\b/.test(attr(t, "class") ?? ""));
    assert.ok(lit.length <= 12, `${v}: ${lit.length} lit`);
    assert.ok(tags(html).filter((t) => t.name === "li" && /\bsl-spren\b/.test(attr(t, "class") ?? "")).every((t) => !t.hidden));
  }
  slWorld.lantern = { x: 0, y: 0 };
  const dark = render("cost");
  assert.ok(/sl-key[^"]*sl-fog/.test(dark), "moved away, the lantern leaves key spren in the fog");
});

// @req UX-20
test("holding a spren brings it to your hand: its facts, its sphere, its bonds as links and Classic's open Why?; the step trail marks where you are", () => {
  const m = viewModel("overview", DATA, { defs: DEFS });
  const held = "health.score";
  const html = render("overview", { metric: held });
  assert.match(html, /^<div class="sl sl-m-list sl-s-hold" data-sl-view="overview" data-sl-at="hold" data-sl-metric="health.score"/);
  assert.ok(html.includes('<section class="sl-hand" aria-labelledby="sl-hand-h-overview" data-sl-for="health.score">'));
  assert.ok(html.includes('id="why-panel"'));
  assert.match(html, /<dt>Now<\/dt>/);
  assert.match(html, /<dt>Sphere<\/dt>/);
  assert.match(html, /<dt>Bands<\/dt>/);
  const bonds = slBonds(held, { defs: DEFS, actions: m.actions, view: "overview", items: "Improvement backlog" });
  for (const b of bonds) assert.ok(html.includes(b.label), b.label);
  assert.match(html, /class="sl-spren sl-key[^"]*sl-held/);
  assert.match(html, /data-act="why" data-metric="health.score" aria-expanded="true"/);
  assert.match(html, /Let go: Why\?/);
  assert.match(html, /<li><button type="button" class="sl-step" id="sl-step-overview-hold" data-sl-step="hold" aria-current="step">/);
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1);
  const none = render("cost", { metric: "cost.estimated" }, { ...DATA, wit_actions: { actions: [], next: [] } });
  assert.ok(none.includes("sl-bonds"));
  assert.ok(bonds.some((b: any) => b.kind === "items"), "every view's numbers have items behind them, so a held spren always has a bond");
});

// @req UX-20
test("open the sphere is Classic's details; look inside shows the ring of items; the details control is always there", () => {
  const open = render("cost", { metric: "cost.estimated", details: true });
  assert.match(open, /data-sl-at="open"/);
  assert.match(open, /data-sl-step="inside">Look inside: the items/);
  assert.match(open, /data-act="details" aria-expanded="true"/);
  assert.doesNotMatch(open, /class="sl-ring/);
  const inside = render("cost", { metric: "cost.estimated", details: true, alt: "ring", items: () => new Promise(() => {}) });
  assert.match(inside, /data-sl-at="inside"/);
  assert.match(inside, /<section class="sl-ring" aria-busy="true"/);
  assert.match(render("cost", { metric: "tokens.cacheHitRate", details: true, alt: "ring:r2" }), /<section class="sl-ring sl-err"/, "not connected: says so");
  assert.match(render("cost"), /data-act="details" aria-expanded="false"/);
  assert.doesNotMatch(render("practices"), /data-act="details"/, "Practices has no details toggle");
});

// @req UX-20
test("the ring: loading, not connected, empty, and up to twelve items as motes that open their cells (escaped) and link to their view", () => {
  assert.match(slRing("cost", { status: "loading" }, null), /aria-busy="true"[^]*role="status"/);
  const err = slRing("cost", { status: "error", error: "no <wit>" }, null);
  assert.match(err, /can't reach it/);
  assert.ok(err.includes("no &lt;wit&gt;"));
  assert.match(err, /data-sl-retry/);
  assert.match(slRing("cost", { status: "ok", list: { ...ITEMS, rows: [], title: "" } }, null), /Nothing here in this range/);
  const ok = slRing("cost", { status: "ok", list: ITEMS }, null);
  assert.match(ok, /Look inside: Tasks/);
  assert.match(ok, /2 items, 3 more not listed/);
  assert.equal((ok.match(/data-sl-row="/g) ?? []).length, 2);
  assert.match(ok, /data-sl-row="0" aria-expanded="false">/);
  assert.doesNotMatch(ok, /aria-controls/, "nothing to control while closed");
  assert.doesNotMatch(ok, /<b>parser/);
  const one = slRing("cost", { status: "ok", list: ITEMS }, 0);
  assert.match(one, /data-sl-row="0" aria-expanded="true" aria-controls="sl-row-cost">/);
  assert.match(one, /<div class="sl-row" id="sl-row-cost"/);
  assert.ok(one.includes("fix the &lt;b&gt;parser&lt;/b&gt;"));
  assert.ok(one.includes("ran on &lt;i&gt;Opus&lt;/i&gt;"));
  assert.match(one, /<a class="sl-row-open" href="#cost\?session=s1&amp;details=1">Open in its view/);
  const two = slRing("cost", { status: "ok", list: ITEMS }, 1);
  assert.doesNotMatch(two, /sl-row-open/, "no link, no Open");
  assert.doesNotMatch(slRing("cost", { status: "ok", list: ITEMS }, 9), /class="sl-row"/, "a row that is not there is no row");
  const big = { ...ITEMS, rows: Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, cells: [`t${i}`] })), more: 0 };
  const ring = slRing("cost", { status: "ok", list: big }, null);
  assert.equal((ring.match(/data-sl-row="/g) ?? []).length, 12);
  assert.match(ring, /and 18 more in the details/);
  assert.match(slRing("cost", { status: "ok", list: { ...ITEMS, rows: [ITEMS.rows[1]!], more: 0 } }, null), /1 item\./);
  const bare = slRing("cost", { status: "ok", list: { title: "T", columns: ["A", "B"], rows: [{ id: "z", cells: [], href: "#flow" }], more: 0 } }, 0);
  assert.match(bare, /<span class="sl-mote-t"><\/span>/, "a row with no cells is an empty mote, not an error");
  assert.match(bare, /<dt>B<\/dt><dd><\/dd>/);
});

// @req UX-20
test("the ring reads the items once per place, shows them when they arrive, and a failure says so", async () => {
  let calls = 0;
  const page = makePage({ project: "p", range: "7d" }, async () => { calls++; return ITEMS; });
  slWorld.page = page;
  const a = slWireEntry("cost", "cost.estimated", page.items);
  assert.equal(a.status, "loading");
  assert.equal(slWireEntry("cost", "cost.estimated", page.items), a);
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.status, "ok");
  assert.equal(calls, 1);
  assert.ok(page.rerenders >= 1);
  const b = slWireEntry("cost", null, () => Promise.reject(new Error("down")));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([b.status, b.error], ["error", "down"]);
  const c = slWireEntry("flow", null, () => Promise.reject("plain"));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(c.error, "plain");
  assert.deepEqual(slWireEntry("quality", null, undefined), { status: "error", error: "Wit isn't connected." });
  slWorld.page = null;
  assert.equal(slWireEntry("setup", null, page.items).status, "loading", "no page: no scope, still loads");
});

// @req UX-20
test("inside the ring, the open item is the alt's row; the ring asks for the items of the held metric", async () => {
  const asked: any[] = [];
  const items = async (v: string, metric: string | null) => { asked.push([v, metric]); return ITEMS; };
  render("cost", { metric: "tokens.cacheHitRate", details: true, alt: "ring", items });
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, [["cost", "tokens.cacheHitRate"]]);
  const html = render("cost", { metric: "tokens.cacheHitRate", details: true, alt: "ring:r0", items });
  assert.match(html, /data-sl-row="0" aria-expanded="true"/);
  assert.match(html, /data-sl-row="[^"]*"/);
});

// @req UX-21
test("the header: the hint line, the step trail, the list switch and the reading guide (shown on first visit, three steps, dismissable)", () => {
  const html = render("cost");
  assert.match(html, /<p class="sl-hint"><b>Next<\/b> /);
  assert.match(html, /<nav class="sl-trail" aria-label="How close you have called it"><ol>/);
  for (const s of SL_STEPS as any[]) assert.ok(html.includes(s.name) && html.includes(s.plain), s.id);
  assert.match(html, /data-sl-mode aria-pressed="true">List mode<\/button>/);
  assert.match(html, /data-sl-guide aria-expanded="false">How to read this scene<\/button>/);
  assert.doesNotMatch(html, /class="sl-guide"/);
  slWorld.guide = true;
  const g = render("cost");
  assert.match(g, /data-sl-guide aria-expanded="true" aria-controls="sl-guide-cost">/);
  assert.match(g, /<aside class="sl-guide" id="sl-guide-cost" aria-labelledby="sl-guide-h-cost">/);
  assert.equal((g.match(/<li class="sl-guide-s">/g) ?? []).length, 3);
  assert.match(g, /Got it/);
  slWorld.mode = "scene";
  assert.match(render("cost"), /data-sl-mode aria-pressed="false">List mode<\/button>/);
});

// @req UX-19
test("nothing a view says is let through unescaped, and the lens note and coach line are kept", () => {
  const html = render("overview", { coachLine: "Name <files>", product: "codex" });
  assert.ok(html.includes("Name &lt;files&gt;"));
  assert.doesNotMatch(html, /<files>/);
  const m = viewModel("overview", DATA, { defs: DEFS, product: "codex" });
  if (m.lens) assert.ok(html.includes(m.lens));
  const bad = P.present("cost", { ...viewModel("cost", DATA, { defs: DEFS }), headline: "<img>", keyNumbers: viewModel("cost", DATA, { defs: DEFS }).keyNumbers.map((k: any) => ({ ...k, label: "<b>x</b>", display: "<i>" })) }, { defs: DEFS });
  assert.doesNotMatch(bad, /<img>|<b>x|<i>/);
});

// @req UX-19 UI-9
test("every pinned state of every view draws a scene the parity gate accepts, in this design's own markup", () => {
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) {
    const html = presentView(P, v, data, DEFS, s) as string;
    const m = viewModel(v, data, { ...s, defs: DEFS });
    if (m.loading) { assert.doesNotMatch(html, /class="sl /, `${key}: Classic's skeleton`); continue; }
    assert.match(html, /^<div class="sl /, key);
    assert.equal(sprenOf(html).length, m.keyNumbers.length, key);
  }
});

// @req UX-19
test("nav: the ten views as quiet Herald stones with the shell's ids, the stone mark aria-hidden, nothing else in the tablist", () => {
  const nav = slNav(VIEWS);
  const t = tags(nav).filter((x) => x.name === "a");
  assert.equal(t.length, VIEWS.length);
  for (const [i, v] of (VIEWS as any[]).entries()) {
    assert.equal(attr(t[i]!, "id"), `tab-${v.key}`);
    assert.equal(attr(t[i]!, "role"), "tab");
    assert.equal(attr(t[i]!, "href"), `#${v.key}`);
    assert.equal(attr(t[i]!, "aria-controls"), `panel-${v.key}`);
  }
  assert.equal((nav.match(/class="sl-stone-g" aria-hidden="true"/g) ?? []).length, VIEWS.length);
  assert.ok(!nav.replace(/<a [^]*?<\/a>/g, "").trim());
  assert.ok(slNav([{ key: "x", label: "A <b>" }]).includes("A &lt;b&gt;"));
});

// ---------- tokens and CSS ----------

// @req UX-21
test("tokens: the same variables in light and dark from the palette, system fonts only", () => {
  const { light, dark } = P.tokens;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  assert.equal(light["--bg"], SL_PALETTE.light.bg);
  assert.equal(dark["--bg"], SL_PALETTE.dark.bg);
  assert.equal(light["--ink"], SL_PALETTE.light.ink);
  assert.equal(dark["--miss"], SL_PALETTE.dark.bad, "the bad word");
  for (const t of [light, dark]) for (const f of ["--display", "--body", "--mono"]) assert.doesNotMatch(t[f], /url\(|https?:/);
  assert.doesNotThrow(() => cssFor(P));
});

// @req UX-21 UX-19
test("css: every rule scoped to stormlight, keyframes sl-named, reduced motion stops every animation, the scene only on wide screens and in scene mode, a hidden tab stills it, fog never hides, no request", () => {
  const css: string = P.css;
  const rules = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "").replace(/\}\s*\}/g, "}");
  for (const [, sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of sel!.split(",")) assert.ok(s.trim().startsWith(':root[data-paradigm="stormlight"]'), `unscoped: ${s.trim()}`);
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) assert.match(name!, /^sl-/);
  const reduce = css.match(/@media \(prefers-reduced-motion: ?reduce\)\{([^]*?)\}\}/);
  assert.match(reduce![1]!, /animation:none!important/);
  assert.match(reduce![1]!, /transition:none!important/);
  assert.match(css, /@media \(min-width:600px\)\{[^]*\.sl-m-scene \.sl-spren\{[^}]*position:absolute/, "the scene places spren only on wide screens");
  assert.match(css, /\.sl-still [^{]*\{animation-play-state:paused/);
  assert.match(css, /\.sl-fog/);
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/sl-fog|sl-dim/.test(sel!)) assert.doesNotMatch(body!, /display:\s*none|visibility:\s*hidden/, sel!);
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/sl-fog|sl-dim/.test(sel!) && /opacity/.test(body!)) assert.match(sel!, /sl-body|sl-thread|svg/, `${sel}: opacity only on the drawing, never on words`);
  assert.doesNotMatch(css, /url\(|@import|https?:|\bcanvas\b|@font-face/);
});

// ---------- the wiring (mount), on a stand-in DOM built from Stormlight's own html ----------

const draw = (doc: any, win: any, view: string, s: Record<string, any>, data: any = DATA) => { doc.show(render(view, s, data)); win.mutate(); };

// @req UX-21
test("mount: list or scene from the saved choice, the width and motion; the guide on first visit; listeners and an observer; a hidden tab stills the scene; dispose removes every one", () => {
  const doc = makeDoc();
  const win = makeWin();
  win.innerWidth = 1440;
  const store: Record<string, string> = {};
  win.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  doc.hidden = true;
  const page = makePage({});
  draw(doc, win, "cost", {});
  const dispose = slMount(doc, win, page as any);
  assert.equal(slWorld.page, page);
  assert.equal(slWorld.mode, "scene");
  assert.equal(slWorld.guide, true, "first visit: the guide");
  assert.equal(page.rerenders, 1, "the mode changed from the list it was drawn in: drawn again");
  assert.equal(doc.live(), 7, "click, key, three pointer events, cancel, visibility");
  assert.equal(win.observers.filter((o: any) => o.on).length, 1);
  assert.ok(doc.documentElement.classList.contains("sl-still"));
  doc.hidden = false;
  doc.fire("visibilitychange", {});
  assert.ok(!doc.documentElement.classList.contains("sl-still"));
  dispose();
  assert.equal(doc.live(), 0);
  assert.equal(win.observers.filter((o: any) => o.on).length, 0);
  assert.ok(!doc.documentElement.classList.contains("sl-still"));
  assert.equal(slWorld.page, null);
  store["wit-sl-mode"] = "list";
  store["wit-sl-guide"] = "seen";
  const again = makePage({});
  slWorld.mode = "list";
  const d2 = slMount(doc, win, again as any);
  assert.equal(slWorld.mode, "list");
  assert.equal(slWorld.guide, false);
  assert.equal(again.rerenders, 0, "nothing changed: not drawn again");
  d2();
});

// @req UX-21
test("mount without storage, without #main, and with reduced motion: the body is watched and the list is the default", () => {
  const doc = makeDoc();
  doc.main.attrs.id = "elsewhere";
  const win = makeWin(true);
  win.innerWidth = 1440;
  const dispose = slMount(doc, win, makePage({}) as any);
  assert.equal(win.observers[0].target, doc.body);
  assert.equal(slWorld.mode, "list");
  assert.equal(slWorld.guide, true);
  dispose();
  const broken = makeWin();
  broken.innerWidth = 1440;
  broken.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  const bdoc = makeDoc();
  const bpage = makePage({});
  const d2 = slMount(bdoc, broken, bpage as any);
  assert.equal(slWorld.mode, "scene", "storage that throws is no saved choice");
  bdoc.show(render("cost"));
  click(bdoc, bdoc.find("[data-sl-mode]"));
  assert.equal(slWorld.mode, "list", "the switch still works when the choice can't be kept");
  d2();
  const ndoc = makeDoc();
  const nwin = makeWin();
  nwin.innerWidth = 1440;
  const d3 = slMount(ndoc, nwin, makePage({}) as any);
  ndoc.show(render("cost"));
  click(ndoc, ndoc.find("[data-sl-mode]"));
  assert.equal(slWorld.mode, "list", "no storage at all: the switch still works");
  d3();
});

const mounted = (s: Record<string, any> = {}, opts: { reduce?: boolean; view?: string } = {}) => {
  const doc = makeDoc();
  const win = makeWin(opts.reduce ?? false);
  win.innerWidth = 1440;
  const store: Record<string, string> = { "wit-sl-guide": "seen" };
  win.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  const page = makePage({ ...s });
  draw(doc, win, opts.view ?? "cost", s);
  const dispose = slMount(doc, win, page as any);
  draw(doc, win, opts.view ?? "cost", s);
  const redraw = (patch: Record<string, any> = {}, view = opts.view ?? "cost") => { Object.assign(page.st, patch); draw(doc, win, page.st.view ?? view, page.st); };
  return { doc, win, page, dispose, store, redraw };
};
const click = (doc: any, el: any) => { const e = ev(el); doc.fire("click", e); return e; };
const key = (doc: any, el: any, k: string, more: Record<string, any> = {}) => { const e = ev(el, { key: k, ...more }); doc.fire("keydown", e); return e; };

// @req UX-20
test("mount: following a bond travels there through the page (scope kept), the step trail goes to its URL state, and Let go steps back", () => {
  const { doc, page, dispose } = mounted({});
  const go = doc.find("[data-sl-go]");
  const e = click(doc, go);
  assert.equal(e.prevented, true, "the page travels, not the bare link");
  assert.deepEqual(page.gos.at(-1), { view: go.dataset.slView, metric: go.dataset.slTo ?? null, details: go.dataset.slDetails != null, alt: null });
  for (const x of Object.keys(page.st)) delete page.st[x];
  const worst = doc.find(".sl").dataset.slWorst;
  click(doc, doc.find('[data-sl-step="hold"]'));
  assert.deepEqual(page.gos.at(-1), { metric: worst, details: false, alt: null });
  click(doc, doc.find('[data-sl-step="inside"]'));
  assert.deepEqual(page.gos.at(-1), { metric: worst, details: true, alt: "ring" });
  page.st.alt = "ring:r1";
  click(doc, doc.find('[data-sl-step="notice"]'));
  assert.deepEqual(page.gos.at(-1), { metric: null, details: false, alt: null });
  Object.assign(page.st, { metric: "cost.estimated", details: true, alt: null });
  doc.show(render("cost", page.st));
  click(doc, doc.find("[data-sl-back]"));
  assert.deepEqual(page.gos.at(-1), { details: false });
  const k = page.gos.length;
  for (const x of Object.keys(page.st)) delete page.st[x];
  click(doc, doc.find("[data-sl-back]"));
  assert.equal(page.gos.length, k, "nothing held: nothing to let go");
  const n = page.gos.length;
  click(doc, doc.find(".sl-hint"));
  assert.equal(page.gos.length, n, "a click on nothing of ours does nothing");
  dispose();
});

// @req UX-20
test("mount: an oath spren travels to Improvements with its details open", () => {
  const { doc, page, dispose } = mounted({});
  const oath = doc.find("[data-sl-details]");
  click(doc, oath);
  assert.deepEqual(page.gos.at(-1), { view: "improvements", metric: null, details: true, alt: null });
  dispose();
});

// @req UX-20
test("mount: a mote in the ring opens its item (the alt's row) and closes it again; the retry button reads the items afresh", async () => {
  const s = { metric: "cost.estimated", details: true, alt: "ring" };
  const { doc, page, dispose } = mounted(s);
  page.items = async () => ITEMS;
  slWorld.wire.clear();
  doc.show(render("cost", { ...s, items: page.items }));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  doc.show(render("cost", { ...s, items: page.items }));
  click(doc, doc.find('[data-sl-row="1"]'));
  assert.deepEqual(page.gos.at(-1), { alt: "ring:r1" });
  page.st.alt = "ring:r1";
  click(doc, doc.find('[data-sl-row="1"]'));
  assert.deepEqual(page.gos.at(-1), { alt: "ring" });
  slWorld.wire.clear();
  doc.show(render("cost", { ...s, items: () => Promise.reject(new Error("x")) }));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  doc.show(render("cost", { ...s, items: () => Promise.reject(new Error("x")) }));
  const before = page.rerenders;
  click(doc, doc.find("[data-sl-retry]"));
  assert.equal(slWorld.wire.size, 0, "forgotten");
  assert.equal(page.rerenders, before + 1);
  dispose();
});

// @req UX-21
test("mount: the list switch flips list and scene and keeps the choice; the guide opens, and Got it closes it for good", () => {
  const { doc, page, store, dispose } = mounted({});
  assert.equal(slWorld.mode, "scene");
  const r0 = page.rerenders;
  click(doc, doc.find("[data-sl-mode]"));
  assert.equal(slWorld.mode, "list");
  assert.equal(store["wit-sl-mode"], "list");
  click(doc, doc.find("[data-sl-mode]"));
  assert.equal(slWorld.mode, "scene");
  assert.equal(store["wit-sl-mode"], "scene");
  click(doc, doc.find("[data-sl-guide]"));
  assert.equal(slWorld.guide, true);
  doc.show(render("cost"));
  click(doc, doc.find(".sl-guide").querySelector("[data-sl-guide]"));
  assert.equal(slWorld.guide, false);
  assert.equal(store["wit-sl-guide"], "seen");
  assert.equal(page.rerenders, r0 + 4);
  dispose();
});

// @req UX-20 UX-21
test("mount: Escape lets go one step, but not with nothing held, in a field, over a popover, or with a modifier", () => {
  const { doc, page, dispose } = mounted({ metric: "cost.estimated" });
  key(doc, doc.find(".sl"), "Escape");
  assert.deepEqual(page.gos.at(-1), { metric: null });
  const n = page.gos.length;
  page.st.metric = null;
  key(doc, doc.find(".sl"), "Escape");
  page.st.metric = "cost.estimated";
  const input = { tagName: "INPUT", closest: () => null };
  key(doc, input, "Escape");
  doc.add('<div id="pop-wrap"></div>');
  key(doc, doc.find(".sl"), "Escape");
  doc.find("#pop-wrap").attrs.hidden = "";
  key(doc, doc.find(".sl"), "Escape", { metaKey: true });
  key(doc, doc.find(".sl"), "x");
  assert.equal(page.gos.length, n);
  key(doc, doc.find(".sl"), "Escape");
  assert.equal(page.gos.length, n + 1, "the popover closed: Escape lets go again");
  dispose();
});

// @req UX-21
test("mount: in the scene the arrow keys move focus to the nearest spren that way; in the list, up and down walk it; elsewhere they do nothing", () => {
  const { doc, dispose } = mounted({});
  const mains = doc.querySelectorAll(".sl-main,.sl-go");
  const first = mains[0];
  const pts = doc.querySelectorAll(".sl-spren").map((li: any) => ({ id: li.dataset.slId, x: Number(li.dataset.slX), y: Number(li.dataset.slY) }));
  const from = first.closest(".sl-spren").dataset.slId;
  for (const dir of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]) {
    doc.activeElement = null;
    const e = key(doc, first, dir);
    const want = slNearest(pts, from, dir);
    if (want) {
      assert.equal(e.prevented, true, dir);
      assert.equal(doc.activeElement.closest(".sl-spren").dataset.slId, want, dir);
    } else assert.equal(doc.activeElement, null, dir);
  }
  const e = key(doc, doc.find(".sl-hint"), "ArrowRight");
  assert.equal(e.prevented, undefined, "not on a spren: the page's own keys");
  dispose();
  slWorld.mode = "list";
  const l = mounted({}, { reduce: true });
  doc.activeElement = null;
  const items = l.doc.querySelectorAll(".sl-main,.sl-go");
  key(l.doc, items[0], "ArrowDown");
  assert.equal(l.doc.activeElement, items[1]);
  key(l.doc, items[1], "ArrowUp");
  assert.equal(l.doc.activeElement, items[0]);
  l.doc.activeElement = null;
  key(l.doc, items[0], "ArrowUp");
  assert.equal(l.doc.activeElement, null, "nothing before the first");
  key(l.doc, items[0], "ArrowRight");
  assert.equal(l.doc.activeElement, null, "left and right are not the list's");
  l.dispose();
});

// @req UX-19
test("mount: dragging on the plain moves the lantern (its light follows, what it reaches is lit when you let go); a press on a spren or in the list does not", () => {
  const { doc, page, dispose } = mounted({});
  const plain = doc.find(".sl-plain");
  plain.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600 });
  doc.fire("pointerdown", ev(plain, { clientX: 500, clientY: 300 }));
  doc.fire("pointermove", ev(plain, { clientX: 520, clientY: 310 }));
  assert.equal(plain.style.props["--sl-lx"], "52%");
  assert.equal(plain.style.props["--sl-ly"], "51.67%");
  const r = page.rerenders;
  doc.fire("pointerup", ev(plain, { clientX: 100, clientY: 60 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 });
  assert.equal(page.rerenders, r + 1);
  doc.fire("pointermove", ev(plain, { clientX: 1, clientY: 1 }));
  doc.fire("pointerup", ev(plain, { clientX: 1, clientY: 1 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 }, "no drag, no move");
  doc.fire("pointerdown", ev(doc.find(".sl-main"), { clientX: 10, clientY: 10 }));
  doc.fire("pointerup", ev(plain, { clientX: 10, clientY: 10 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 }, "a press on a spren is a hold, not a drag");
  doc.fire("pointerdown", ev(plain, { clientX: 10, clientY: 10, button: 2 }));
  doc.fire("pointerup", ev(plain, { clientX: 10, clientY: 10 }));
  doc.fire("pointerdown", ev(plain, { clientX: 10, clientY: 10 }));
  doc.fire("pointercancel", {});
  doc.fire("pointerup", ev(plain, { clientX: 900, clientY: 500 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 }, "another button, or a cancelled drag, moves nothing");
  doc.fire("pointerdown", ev(doc.find(".sl-hint"), { clientX: 10, clientY: 10 }));
  doc.fire("pointerup", ev(plain, { clientX: 10, clientY: 10 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 }, "off the plain: nothing");
  slWorld.mode = "list";
  doc.show(render("cost"));
  doc.fire("pointerdown", ev(doc.find(".sl-plain"), { clientX: 10, clientY: 10 }));
  doc.fire("pointerup", ev(doc.find(".sl-plain"), { clientX: 10, clientY: 10 }));
  assert.deepEqual(slWorld.lantern, { x: 100, y: 60 }, "the list has no lantern to drag");
  dispose();
});

// @req UX-19 UX-21
test("mount: a new view glides in, a newly held spren comes to hand, refreshed numbers bring a highstorm across the wall; reduced motion plays none; the stale mark dims the spheres", () => {
  const { doc, win, page, redraw, dispose } = mounted({});
  const n0 = doc.anims.length;
  redraw({}, "cost");
  assert.equal(doc.anims.length, n0, "a live redraw of the same: nothing");
  page.st.view = "flow";
  redraw();
  const glide = doc.anims.at(-1);
  assert.match(glide.el.className, /sl-plain/);
  assert.equal(glide.opt.duration > 0, true);
  redraw({ metric: viewModel("flow", DATA, { defs: DEFS }).keyNumbers[0].id });
  assert.match(doc.anims.at(-1).el.className, /sl-body/);
  const data2 = { ...DATA, wit_dora: { ...DATA.wit_dora, leadTime: { ...DATA.wit_dora.leadTime, p50: (DATA.wit_dora.leadTime.p50 ?? 1) * 3 + 7 } } };
  doc.show(render("flow", page.st, data2));
  win.mutate();
  assert.match(doc.anims.at(-1).el.getAttribute("class") ?? doc.anims.at(-1).el.className, /sl-wall/);
  doc.add('<span id="stamp" class="stamp stale"></span>');
  win.mutate();
  assert.ok(doc.documentElement.classList.contains("sl-stale"));
  assert.equal(slWorld.stale, true, "the spheres say so in words on the next draw");
  assert.match(render("flow", page.st), /not refreshed lately/);
  doc.find("#stamp").className = "stamp";
  win.mutate();
  assert.ok(!doc.documentElement.classList.contains("sl-stale"));
  doc.main.children = [];
  win.mutate();
  dispose();
  assert.ok(!doc.documentElement.classList.contains("sl-stale"));
  const calm = mounted({}, { reduce: true });
  const c0 = calm.doc.anims.length;
  calm.page.st.view = "flow";
  calm.redraw();
  calm.redraw({ metric: "dora.leadTime" });
  assert.equal(calm.doc.anims.length, c0, "reduced motion: nothing plays");
  calm.dispose();
});
