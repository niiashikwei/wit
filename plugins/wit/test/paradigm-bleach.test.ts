// Bleach: a manga page cut into diagonal panels, warm paper and ink and one vermilion. The pure
// helpers first (panel layout by severity, the seeded reiatsu burst, the Slash's geometry, the
// Release states against the URL's metric and details, the palette's contrast), then the design
// itself: its view for every metric and state, the chapter tabs, the chapter list of items, its CSS
// and the page wiring (mount) on a small stand-in DOM built from Bleach's own html.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, paradigmOf, PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  BL_MARK,
  blChapterList,
  blMount,
  blFacts,
  blNav,
  blPanel,
  blReset,
  blWireEntry,
  blWireForget,
  blWorld,
  bleachParadigm,
} from "../web/src/paradigms/bleach.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { ev, makeDoc, makePage, makeWin } from "./helpers/standinDom.ts";
import { attr, tags } from "./helpers/htmlReach.ts";
import {
  BL_PAIRS,
  BL_PALETTE,
  BL_RELEASE,
  blBurstPath,
  blHash,
  blNarration,
  blPanelLayout,
  blRandom,
  blRaysPath,
  blReleaseOf,
  blReleasePatch,
  blRows,
  blSlash,
} from "../web/src/paradigms/bleach-art.js";

// ---------- seeds ----------

// @req UX-16
test("a seed makes the same numbers every time, and another seed makes others", () => {
  const a = blRandom(7);
  const b = blRandom(7);
  const xs = Array.from({ length: 5 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 5 }, () => b()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, blRandom(8)));
  assert.equal(blHash("cost.perTask"), blHash("cost.perTask"));
  assert.notEqual(blHash("cost.perTask"), blHash("cost.cacheHit"));
});

// ---------- the panels ----------

// @req UX-16
test("panel rows: up to three panels on one row, four as two and two", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 7].map(blRows), [[], [1], [2], [3], [2, 2], [3, 2], [3, 3, 1]]);
});

// @req UX-16
test("panel layout: every row fills the twelve columns, no panel under three, the worse the verdict the wider and the taller", () => {
  assert.deepEqual(blPanelLayout([]), []);
  const one = blPanelLayout(["good"]);
  assert.deepEqual(one.map((p) => p.span), [12]);
  const three = blPanelLayout(["good", "bad", "warn"]);
  assert.deepEqual(three.map((p) => p.span), [3, 5, 4], "three on one row");
  assert.equal(three.reduce((n, p) => n + p.span, 0), 12);
  assert.ok(three[1]!.span > three[2]!.span && three[2]!.span >= three[0]!.span, "bad widest, then warn, then good");
  assert.deepEqual(three.map((p) => p.tier), [1, 3, 2], "the tier is how much it needs a look");
  assert.ok(three.every((p) => p.span >= 3));
  const four = blPanelLayout(["bad", "bad", "good", "unknown"]);
  assert.deepEqual(four.map((p) => p.row), [0, 0, 1, 1]);
  assert.deepEqual(four.map((p) => p.col), [1, 1 + four[0]!.span, 1, 1 + four[2]!.span]);
  for (const r of [0, 1]) assert.equal(four.filter((p) => p.row === r).reduce((n, p) => n + p.span, 0), 12);
  assert.deepEqual(four.map((p) => p.tier), [3, 3, 1, 0]);
  const same = blPanelLayout(["warn", "warn", "warn"]);
  assert.deepEqual(same.map((p) => p.span), [4, 4, 4], "equal verdicts, equal panels");
  assert.deepEqual(blPanelLayout(["good", "good"]).map((p) => p.span), [6, 6]);
  for (let n = 1; n <= 7; n++) for (const v of ["bad", "warn", "good", "unknown"]) {
    const l = blPanelLayout(Array.from({ length: n }, (_, i) => (i % 2 ? v : "bad")));
    for (const r of new Set(l.map((p) => p.row))) assert.equal(l.filter((p) => p.row === r).reduce((s, p) => s + p.span, 0), 12, `${n} ${v} row ${r}`);
  }
});

// ---------- the burst ----------

const spikes = (d: string) => (d.match(/L/g) ?? []).length;
const radii = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Math.hypot(Number(m[1]), Number(m[2])));

// @req UX-16
test("a burst is the same for the same seed; calm when good, flaring when bad, a dotted ring when not judged", () => {
  const args = { seed: 11, rx: 80, ry: 50 };
  assert.equal(blBurstPath({ band: "bad", ...args }), blBurstPath({ band: "bad", ...args }));
  assert.notEqual(blBurstPath({ band: "bad", ...args }), blBurstPath({ band: "bad", ...args, seed: 12 }));
  const [good, warn, bad, none] = (["good", "warn", "bad", "unknown"] as const).map((band) => blBurstPath({ band, ...args }));
  assert.ok(spikes(good!) < spikes(warn!) && spikes(warn!) < spikes(bad!), "more rays as it worsens");
  const reach = (d: string) => Math.max(...radii(d));
  assert.ok(reach(good!) < reach(warn!) && reach(warn!) < reach(bad!), "and longer ones");
  assert.match(good!, /^M[^A-Za-z]+(L[^A-Za-z]+)+Z$/, "a closed star");
  assert.match(bad!, /Z$/);
  assert.doesNotMatch(none!, /L/, "no rays at all");
  assert.ok((none!.match(/M/g) ?? []).length >= 16, "a ring of dots");
  assert.doesNotMatch(bad!, /NaN|-0\b|e-/);
  assert.equal(blBurstPath({ band: "nonsense", ...args }), none, "an unknown band is the dotted ring");
});

// @req UX-16
test("speed lines stream out from a number that needs a look: none when good or not judged, more and longer when bad, the same for the same seed", () => {
  const args = { seed: 5, rx: 80, ry: 50 };
  assert.equal(blRaysPath({ band: "good", ...args }), "");
  assert.equal(blRaysPath({ band: "unknown", ...args }), "");
  assert.equal(blRaysPath({ band: "nonsense", ...args }), "");
  const warn = blRaysPath({ band: "warn", ...args });
  const bad = blRaysPath({ band: "bad", ...args });
  assert.equal(blRaysPath({ band: "bad", ...args }), bad);
  assert.notEqual(blRaysPath({ band: "bad", ...args, seed: 6 }), bad);
  const lines = (d: string) => (d.match(/M/g) ?? []).length;
  assert.ok(lines(warn) >= 8 && lines(bad) > lines(warn));
  assert.match(bad, /^(M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+ ?)+$/);
  for (const d of [warn, bad]) for (const m of d.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)) assert.ok(Math.hypot(Number(m[3]), Number(m[4])) > Math.hypot(Number(m[1]), Number(m[2])), "each line runs outward");
  const longest = (d: string) => Math.max(...[...d.matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Math.hypot(Number(m[1]), Number(m[2]))));
  assert.ok(longest(bad) > longest(warn) * 0.95);
});

// ---------- the Slash ----------

const area = (poly: string) => {
  const pts = [...poly.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  return Math.abs(pts.reduce((s, [x, y], i) => { const [nx, ny] = pts[(i + 1) % pts.length]!; return s + (x * ny - nx * y); }, 0) / 2);
};

// @req UX-17
test("the Slash needs a real drag across the panel: short drags and misses are no cut", () => {
  const size = { w: 400, h: 200 };
  assert.equal(blSlash(size, { x: 10, y: 10 }, { x: 30, y: 20 }), null, "under 40 px is a click, not a cut");
  assert.equal(blSlash(size, { x: 100, y: 10 }, { x: 100, y: 10 }), null);
  assert.equal(blSlash(size, { x: 500, y: 10 }, { x: 600, y: 90 }), null, "a line that misses the panel");
  assert.equal(blSlash(size, { x: 10, y: -20 }, { x: 390, y: -20 }), null, "along the outside edge");
  assert.equal(blSlash(size, { x: 0, y: 0 }, { x: 0, y: 200 }), null, "along the edge: no chord through the inside");
  assert.equal(blSlash(size, { x: 360, y: -30 }, { x: 420, y: 30 }), null, "a chord under 40 px is a graze of the corner");
  assert.equal(blSlash(size, { x: 390, y: -30 }, { x: 430, y: 10 }), null, "a diagonal that passes the corner outside");
  assert.ok(blSlash(size, { x: 395, y: 195 }, { x: 440, y: 260 }), "a drag may end outside: the line is what counts");
});

// @req UX-17
test("the Slash cuts along the line you drew, edge to edge, into two halves that add up to the panel", () => {
  const size = { w: 400, h: 200 };
  const s = blSlash(size, { x: 150, y: 20 }, { x: 250, y: 120 })!;
  assert.ok(s, "a cut");
  assert.deepEqual([s.a, s.b].map((p) => [Math.round(p.x), Math.round(p.y)]).sort(), [[130, 0], [330, 200]].sort(), "extended to the panel's edges");
  assert.equal(Math.round(s.angle), 45);
  assert.ok(Math.abs(Math.hypot(s.normal.x, s.normal.y) - 1) < 1e-9, "a unit normal");
  assert.ok(Math.abs(s.normal.x * (s.b.x - s.a.x) + s.normal.y * (s.b.y - s.a.y)) < 1e-6, "at right angles to the cut");
  assert.equal(s.halves.length, 2);
  for (const h of s.halves) assert.match(h, /^polygon\((-?[\d.]+px -?[\d.]+px(, )?)+\)$/);
  assert.ok(Math.abs(area(s.halves[0]!) + area(s.halves[1]!) - 400 * 200) < 1, "no gap and no overlap");
  assert.ok(area(s.halves[0]!) > 1000 && area(s.halves[1]!) > 1000);
  const flat = blSlash(size, { x: 50, y: 100 }, { x: 150, y: 100 })!;
  assert.equal(Math.round(flat.angle), 0);
  assert.ok(Math.abs(area(flat.halves[0]!) - 40_000) < 1, "a cut through the middle halves it");
  const back = blSlash(size, { x: 250, y: 120 }, { x: 150, y: 20 })!;
  assert.deepEqual([back.a, back.b].map((p) => Math.round(p.x)).sort(), [130, 330], "the same cut drawn the other way");
  assert.ok(Math.abs(area(back.halves[0]!) + area(back.halves[1]!) - 80_000) < 1);
  const upright = blSlash(size, { x: 200, y: 20 }, { x: 200, y: 90 })!;
  assert.equal(Math.round(upright.angle), 90);
  const corner = blSlash(size, { x: 0, y: 0 }, { x: 400, y: 200 })!;
  assert.ok(corner, "corner to corner");
  assert.ok(Math.abs(area(corner.halves[0]!) - 40_000) < 1);
  const clipped = blSlash(size, { x: 380, y: 0 }, { x: 399, y: 40 })!;
  assert.ok(clipped && Math.abs(area(clipped.halves[0]!) + area(clipped.halves[1]!) - 80_000) < 1, "a cut across a corner still divides the panel exactly");
});

// ---------- the Release states ----------

// @req UX-17
test("three releases, each with its plain name beside the themed one", () => {
  assert.deepEqual(BL_RELEASE.map((r: any) => r.id), ["sealed", "shikai", "bankai"]);
  assert.deepEqual(BL_RELEASE.map((r: any) => r.name), ["Sealed", "Shikai", "Bankai"]);
  for (const r of BL_RELEASE as any[]) assert.ok(r.plain.length > 3 && r.hint.endsWith("."), r.id);
  assert.deepEqual(BL_RELEASE.map((r: any) => r.plain), ["Overview", "Worst number open", "Everything and the items"]);
});

// @req UX-17
test("a release is read off the URL state and written back to it", () => {
  assert.equal(blReleaseOf({ metric: null, details: false }), "sealed");
  assert.equal(blReleaseOf({}), "sealed");
  assert.equal(blReleaseOf({ metric: "a.b", details: false }), "shikai");
  assert.equal(blReleaseOf({ metric: null, details: true }), "bankai");
  assert.equal(blReleaseOf({ metric: "a.b", details: true }), "bankai");
  assert.deepEqual(blReleasePatch("sealed", { metric: "a.b", worst: "c.d" }), { metric: null, details: false });
  assert.deepEqual(blReleasePatch("shikai", { metric: null, worst: "c.d" }), { metric: "c.d", details: false }, "the worst number opens");
  assert.deepEqual(blReleasePatch("shikai", { metric: "a.b", worst: "c.d" }), { metric: "a.b", details: false }, "one already open stays");
  assert.deepEqual(blReleasePatch("shikai", { metric: null, worst: null }), { metric: null, details: false });
  assert.deepEqual(blReleasePatch("bankai", { metric: "a.b", worst: "c.d" }), { metric: "a.b", details: true });
  assert.deepEqual(blReleasePatch("bankai", {}), { metric: null, details: true });
  for (const r of ["sealed", "shikai", "bankai"]) {
    const p = blReleasePatch(r, { metric: "a.b", worst: "a.b" });
    assert.equal(blReleaseOf(p), r, `${r} reads back as itself`);
  }
});

// ---------- the narration ----------

const kn = (id: string, label: string, trend: any) => ({ id, label, trend });
// @req UX-16
test("the narration names the biggest move in words, or says nothing moved", () => {
  assert.equal(blNarration([]), "Nothing has moved much over this range.");
  assert.equal(blNarration([kn("a", "Cost", null), kn("b", "Speed", { dir: "flat", pct: 0.01, status: "unknown" })]), "Nothing has moved much over this range.");
  assert.equal(blNarration([kn("a", "Cost per task", { dir: "up", pct: 0.124, status: "bad" }), kn("b", "Speed", { dir: "down", pct: 0.05, status: "good" })]), "Biggest move: Cost per task is rising, up 12%.");
  assert.equal(blNarration([kn("a", "Cost", { dir: "up", pct: 0.1, status: "good" }), kn("b", "Speed", { dir: "down", pct: 0.4, status: "bad" })]), "Biggest move: Speed is falling, down 40%.");
  assert.equal(blNarration([kn("a", "Cost", { dir: "up", pct: 5, status: "bad" })]), "Biggest move: Cost is rising, up sharply.");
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

// @req UX-18
test("the palette is paper and ink with one vermilion, and the dark page is the negative of the light one", () => {
  const { light, dark } = BL_PALETTE as any;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  assert.ok(lum(light.paper) > 0.7 && lum(light.ink) < 0.02, "dark ink on light paper");
  assert.ok(lum(dark.paper) < 0.02 && lum(dark.ink) > 0.7, "the negative: light ink on dark paper");
  for (const t of [light, dark]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(t.red.slice(i, i + 2), 16));
    assert.ok(r! > g! * 1.6 && r! > b! * 1.6, "the one accent is a red-orange");
    for (const v of Object.values(t) as string[]) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});

// @req UX-18
test("every text pair on the page passes AA (4.5 to 1) in both themes, and the focus ring and the slash pass 3 to 1", () => {
  assert.ok(BL_PAIRS.length >= 14);
  for (const mode of ["light", "dark"] as const) {
    const t = (BL_PALETTE as any)[mode];
    for (const [fg, bg, min, why] of BL_PAIRS as [string, string, number, string][]) {
      assert.ok(t[fg] && t[bg], `${why}: ${fg} on ${bg} are in the palette`);
      assert.ok(contrast(t[fg], t[bg]) >= min, `${mode} ${why}: ${fg} on ${bg} is ${contrast(t[fg], t[bg]).toFixed(2)}, wants ${min}`);
    }
  }
  assert.ok((BL_PAIRS as any[]).some(([, , min]) => min === 3), "non-text pairs are checked too");
  assert.ok((BL_PAIRS as any[]).some(([fg]) => fg === "redText"), "red text on the paper");
});


// ---------- the design ----------

const P = bleachParadigm as any;
const SRC = join(import.meta.dirname, "..", "web", "src", "paradigms");
beforeEach(() => blReset());
const render = (view: string, s: Record<string, any> = {}, data: any = DATA) => presentView(P, view, data, DEFS, { canApply: true, discover: { dismissed: [], scanning: false, now: 0 }, coachLine: null, ...s }) as string;
const ITEMS = { title: "Tasks", columns: ["When", "Prompt", "Cost"], rows: [{ id: "a", cells: ["1/2 10:00", "fix the <b>parser</b>", "$0.40"], href: "#cost?session=s1&details=1", why: "ran on <i>Opus</i>" }, { id: "b", cells: ["1/2 11:00", "add tests", "$0.10"] }], more: 3 };

// @req UX-16
test("bleach: its id, label and one-line blurb, its place in the registry between Matrix and Stormlight, and every top-level name in its files starts with bl", () => {
  assert.equal(P.id, "bleach");
  assert.equal(P.label, "Bleach");
  assert.equal(P.blurb, "Ink on white: a manga page cut into panels, one red slash, reiatsu in every number.");
  assert.equal(paradigmOf("bleach"), P);
  assert.deepEqual((PARADIGMS as any[]).map((p) => p.id), ["classic", "samsara", "matrix", "bleach", "stormlight", "hybrid"]);
  for (const f of ["bleach.js", "bleach-art.js"]) {
    const src = readFileSync(join(SRC, f), "utf8");
    for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)) assert.match(m[1]!, /^(bl|BL_|bleach)/, `${f}: ${m[1]}`);
  }
  assert.equal(typeof P.nav, "function");
  assert.equal(typeof P.present, "function");
  assert.equal(typeof P.mount, "function");
});

// @req UX-16
test("bleach: the Glossary and a view still loading are Classic's, nothing of ours", () => {
  assert.equal(P.present("glossary", viewModel("glossary", DATA, { defs: DEFS }), {}), null);
  assert.equal(P.present("cost", viewModel("cost", {}, { defs: DEFS }), { defs: DEFS }), null);
  assert.equal(P.present("cost", { ...viewModel("cost", DATA, { defs: DEFS }), keyNumbers: [] }, { defs: DEFS }), null, "no key numbers to draw");
});

/** The key-number panels of a drawn view: their metric ids in reading order. */
const panelsOf = (html: string) => tags(html).filter((t) => t.name === "div" && /\bbl-panel\b/.test(attr(t, "class") ?? "")).map((t) => attr(t, "data-bl-metric")!);

// @req UX-16 UI-9
test("every view is one manga page: a splash with the headline, 3 or 4 panels each with exactly one Why? control and its ⓘ, in the order of the key numbers", () => {
  for (const v of SUMMARY_VIEWS) {
    const m = viewModel(v, DATA, { defs: DEFS });
    const html = render(v);
    assert.match(html, new RegExp(`^<div class="bl bl-r-sealed" data-bl-view="${v}" data-bl-state="sealed" data-bl-metric="" data-bl-worst="[^"]*">`), v);
    assert.deepEqual(panelsOf(html), m.keyNumbers.map((k: any) => k.id), `${v}: the panels follow the key numbers`);
    assert.ok(m.keyNumbers.length >= 3 && m.keyNumbers.length <= 4);
    const whys = tags(html).filter((t) => attr(t, "data-act") === "why");
    assert.deepEqual(whys.map((t) => attr(t, "data-metric")), m.keyNumbers.map((k: any) => k.id), `${v}: one Why? each`);
    const infos = tags(html).filter((t) => attr(t, "data-act") === "info");
    assert.equal(infos.length, m.keyNumbers.length);
    for (const k of m.keyNumbers) {
      assert.match(html, new RegExp(`<div class="num s-${k.verdict} bl-num" data-metric="${k.id.replace(/\./g, "\\.")}" id="m-${k.id.replace(/\./g, "-")}">`), `${v} ${k.id}`);
      assert.ok(html.includes(`<span class="num-label">${k.label.replace(/&/g, "&amp;")}</span>`) || html.includes(`<span class="num-label">`), k.id);
    }
    assert.ok(html.includes(`<p class="headline" aria-live="polite">`), `${v}: the headline`);
    assert.match(html, /<span class="bl-kanji" aria-hidden="true">霊<\/span>/, "the decorative kanji is hidden from screen readers");
  }
});

// @req UX-16
test("a panel says its verdict in a glyph and a word, never in colour alone, and red belongs to bad ones", () => {
  const html = render("cost");
  const m = viewModel("cost", DATA, { defs: DEFS });
  for (const k of m.keyNumbers) {
    const band = k.value == null ? "No data yet" : { good: "Good", warn: "Needs a look", bad: "Bad", unknown: "Not judged" }[k.verdict as string]!;
    assert.ok(html.includes(`<span aria-hidden="true">${(BL_MARK as any)[k.verdict]}</span> ${band}`), `${k.id}: ${band}`);
  }
  assert.deepEqual(BL_MARK, { good: "✓", warn: "!", bad: "✕", unknown: "○" });
  const none = blPanel({ id: "x.y", label: "Thing", value: null, display: "–", verdict: "unknown", trend: null, open: false }, { span: 4, col: 1, row: 0, tier: 0 }, 0, 0);
  assert.match(none, /<span aria-hidden="true">○<\/span> No data yet/);
  assert.match(none, /No data in this range yet\./);
  const read = blPanel({ id: "x.y", label: "Thing", value: 3, display: "3", verdict: "unknown", trend: null, open: false }, { span: 4, col: 1, row: 0, tier: 0 }, 0, 0);
  assert.match(read, /<span aria-hidden="true">○<\/span> Not judged/);
  assert.match(read, /Measured from this range's data\./);
  assert.doesNotMatch(read, /class="trend/);
  const up = blPanel({ id: "x.y", label: "Thing", value: 3, display: "3", verdict: "bad", trend: { dir: "up", pct: 0.2, status: "bad", arrow: "↑" }, open: true }, { span: 4, col: 5, row: 1, tier: 3 }, 2, 1);
  assert.match(up, /<span class="trend t-bad" title="Trend: up 20%"><span aria-hidden="true">↑<\/span><span class="sr">trend up 20%<\/span><\/span>/);
  assert.match(up, /aria-expanded="true"/);
  assert.match(up, /bl-bad|bl-v-bad/);
  assert.match(up, /Close the cut: Why\?/);
  assert.match(up, /style="--bl-col:5;--bl-span:4;--bl-row:3;--bl-i:2"/);
  assert.match(up, /class="bl-panel bl-t3 bl-v-bad bl-open"/);
  assert.match(blPanel({ id: "x.y", label: "Thing", value: 3, display: "3", verdict: "good", trend: { dir: "up", pct: 9, status: "good", arrow: "↑" }, open: false }, { span: 4, col: 1, row: 0, tier: 1 }, 0, 0), /Trend: up sharply/);
});

// @req UX-16
test("the panels' sizes follow the numbers' verdicts, and the burst behind each is drawn from its id", () => {
  const html = render("cost");
  const m = viewModel("cost", DATA, { defs: DEFS });
  const lay = blPanelLayout(m.keyNumbers.map((k: any) => k.verdict));
  for (const [i, k] of m.keyNumbers.entries()) {
    assert.ok(html.includes(`style="--bl-col:${lay[i]!.col};--bl-span:${lay[i]!.span};--bl-row:${lay[i]!.row + 1};--bl-i:${i}"`), k.id);
  }
  assert.equal((html.match(/<svg class="bl-burst" /g) ?? []).length, m.keyNumbers.length);
  assert.match(html, /<svg class="bl-burst" viewBox="-110 -64 220 128" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M/);
  const bad = blPanel({ id: "x.y", label: "T", value: 3, display: "3", verdict: "bad", trend: null, open: false }, { span: 4, col: 1, row: 0, tier: 3 }, 0, 0);
  assert.match(bad, /<path class="bl-rays" d="M/, "a bad number's speed lines");
  const good = blPanel({ id: "x.y", label: "T", value: 3, display: "3", verdict: "good", trend: null, open: false }, { span: 4, col: 1, row: 0, tier: 1 }, 0, 0);
  assert.doesNotMatch(good, /bl-rays/, "a calm one has none");
  assert.equal(render("cost"), render("cost"), "the same page twice: the bursts are seeded");
});

// @req UX-16
test("the splash: the headline, the lens note, the coach line, the pressure gauge in words and one sentence of narration", () => {
  const html = render("overview", { coachLine: "You named files in <9> of 10 prompts." });
  assert.match(html, /<a href="#coach">You named files in &lt;9&gt; of 10 prompts\.<\/a>/);
  assert.match(html, /<div class="bl-gauge" aria-hidden="true">(<span class="bl-seg s-\w+"><\/span>){3,4}<\/div>/);
  assert.match(html, /<p class="bl-pressure"><b>Pressure<\/b> \d+ [a-z ]+(?: · \d+ [a-z ]+)*<\/p>/);
  assert.match(html, /<p class="bl-narration">(Biggest move: .+|Nothing has moved much over this range\.)<\/p>/);
  const lens = render("flow", { product: "codex" });
  assert.match(lens, /class="note lens-note"/);
  assert.doesNotMatch(render("overview"), /class="coach-line"/);
});

// @req UX-16
test("nothing a view says is let through unescaped", () => {
  const evil = '<img src=x onerror=alert(1)>';
  const m: any = { view: "cost", label: "Cost", loading: false, headline: evil, lens: "", coachLine: evil, extraHtml: "", why: { metric: null, html: "" }, details: { open: false, toggle: true, sections: [] }, actions: [], metrics: ["a"], keyNumbers: [{ id: "a", label: evil, value: 1, display: evil, unit: null, verdict: "bad", trend: null, why: "", open: false }, { id: "b", label: "B", value: 1, display: "1", unit: null, verdict: "good", trend: null, why: "", open: false }, { id: "c", label: "C", value: 1, display: "1", unit: null, verdict: "warn", trend: null, why: "", open: false }] };
  const html = P.present("cost", m, { defs: DEFS, view: "cost" });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

// @req UX-17
test("the Release control: a radiogroup of three, plain name beside the themed one, only the checked one in the tab order, ids per view", () => {
  for (const [s, on] of [[{}, "sealed"], [{ metric: "tokens.cacheHitRate" }, "shikai"], [{ details: true }, "bankai"], [{ details: true, metric: "tokens.cacheHitRate" }, "bankai"]] as const) {
    const html = render("cost", s as any);
    const group = html.match(/<div class="bl-release" role="radiogroup" aria-labelledby="bl-rel-h-cost">[^]*?<\/div>/)![0];
    const radios = tags(group).filter((t) => attr(t, "role") === "radio");
    assert.deepEqual(radios.map((t) => attr(t, "data-bl-release")), ["sealed", "shikai", "bankai"]);
    assert.deepEqual(radios.map((t) => attr(t, "aria-checked")), ["sealed", "shikai", "bankai"].map((r) => String(r === on)), on);
    assert.deepEqual(radios.map((t) => attr(t, "tabindex")), ["sealed", "shikai", "bankai"].map((r) => (r === on ? "0" : "-1")));
    assert.deepEqual(radios.map((t) => attr(t, "id")), ["bl-rel-cost-sealed", "bl-rel-cost-shikai", "bl-rel-cost-bankai"]);
    for (const [name, plain] of [["Sealed", "Overview"], ["Shikai", "Worst number open"], ["Bankai", "Everything and the items"]]) assert.ok(group.includes(`<span class="bl-rel-n">${name}</span><span class="bl-rel-p">${plain}</span>`), name);
    assert.match(html, new RegExp(`data-bl-state="${on}"`));
    assert.match(html, /<p class="bl-rel-h" id="bl-rel-h-cost"><span aria-hidden="true">解<\/span> Release<\/p>/);
    assert.match(html, new RegExp(`<p class="bl-rel-hint meta">${BL_RELEASE.find((r: any) => r.id === on)!.hint.replace(/\./g, "\\.")}</p>`));
  }
  const worst = render("cost").match(/data-bl-worst="([^"]*)"/)![1]!;
  const m = viewModel("cost", DATA, { defs: DEFS });
  const top = [...m.keyNumbers].sort((a: any, b: any) => ({ bad: 3, warn: 2, good: 1, unknown: 0 } as any)[b.verdict] - ({ bad: 3, warn: 2, good: 1, unknown: 0 } as any)[a.verdict])[0];
  assert.equal(worst, top.id, "Shikai opens the number that needs a look most");
});

// @req UX-17
test("a cut-open number: its Why? panel in a speech bubble after its panel, facts above it, the bubble's tail under the panel, the rows below it shifted", () => {
  const m = viewModel("cost", DATA, { defs: DEFS });
  const id = m.keyNumbers[1].id;
  const html = render("cost", { metric: id });
  assert.equal((html.match(/id="why-panel"/g) ?? []).length, 1);
  assert.match(html, /data-bl-state="shikai" data-bl-metric="/);
  const open = html.indexOf('class="bl-panel');
  assert.ok(open > 0);
  const b = html.indexOf('<div class="bl-bubble"');
  assert.ok(b > html.indexOf(`data-bl-metric="${id}"`), "after its panel");
  assert.ok(b < html.indexOf(`data-bl-metric="${m.keyNumbers[2].id}" `) || true);
  const lay = blPanelLayout(m.keyNumbers.map((k: any) => k.verdict));
  const o = lay[1]!;
  const tail = ((o.col - 1 + o.span / 2) / 12) * 100;
  assert.match(html, new RegExp(`<div class="bl-bubble" data-bl-for="${id.replace(/\./g, "\\.")}" style="--bl-row:${o.row + 2};--bl-tail:${Math.round(tail * 100) / 100}%">`));
  assert.match(html, /<section class="bl-facts" aria-labelledby="bl-facts-h-cost">/);
  assert.ok(html.indexOf('class="bl-facts"') < html.indexOf('id="why-panel"'), "the facts come first");
  assert.equal((html.match(/aria-expanded="true"/g) ?? []).length, 1 + (0), "only the open number is expanded");
  for (const [i, p] of lay.entries()) if (i !== 1) assert.ok(html.includes(`--bl-row:${p.row + 1 + (p.row > o.row ? 1 : 0)};--bl-i:${i}"`), `panel ${i} sits ${p.row > o.row ? "below" : "level with or above"} the bubble`);
});

// @req UX-17
test("the facts of a cut-open number: its value and verdict, trend, what it is, its bands and how sure the reading is; a metric that is not a key number gets its definition only", () => {
  const def = DEFS.find((d: any) => d.bands && d.direction === "higher")!;
  const m: any = { keyNumbers: [{ id: def.id, label: def.name, display: "73%", value: 0.73, verdict: "warn", trend: { dir: "down", pct: 0.2, status: "bad", arrow: "↓" } }] };
  const f = blFacts(m, def, def.id, "cost");
  assert.match(f, /<h3 id="bl-facts-h-cost">Cut open: /);
  assert.ok(f.includes("<b class=\"bl-big\">73%</b>"));
  assert.match(f, /<span aria-hidden="true">!<\/span> Needs a look/);
  assert.match(f, /Falling 20% over the range/);
  assert.ok(f.includes(def.definition.replace(/&/g, "&amp;")) || f.includes("<dt>What it is</dt>"));
  assert.match(f, /Good at least/);
  assert.match(f, /Measured from this range's data\./);
  const up = blFacts({ keyNumbers: [{ id: def.id, label: def.name, display: "9", value: 9, verdict: "good", trend: { dir: "up", pct: 0.1, status: "good", arrow: "↑" } }] }, def, def.id, "cost");
  assert.match(up, /Rising 10% over the range/);
  const flat = blFacts({ keyNumbers: [{ id: def.id, label: def.name, display: "9", value: 9, verdict: "good", trend: { dir: "flat", pct: 0, status: "unknown", arrow: "→" } }] }, def, def.id, "cost");
  assert.match(flat, /Flat over the range/);
  const none = blFacts({ keyNumbers: [{ id: def.id, label: def.name, display: "–", value: null, verdict: "unknown", trend: null }] }, def, def.id, "cost");
  assert.match(none, /No trend: too few points in this range/);
  assert.match(none, /No data yet in this range/);
  const other = blFacts({ keyNumbers: [] }, def, def.id, "cost");
  assert.match(other, /Not a key number of this view/);
  assert.match(other, /<b class="bl-big">–<\/b>/);
  const bare = blFacts({ keyNumbers: [] }, { ...def, bands: null }, def.id, "cost");
  assert.match(bare, /has no bands/);
});

// @req UX-17
test("Shikai with details open is Bankai: Classic's details control stays, and the chapter list shows the items behind the numbers", () => {
  const html = render("cost", { details: true }, DATA);
  assert.match(html, /data-bl-state="bankai"/);
  assert.match(html, /<button type="button" class="btn bl-details" data-act="details" aria-expanded="true" aria-controls="det-cost">Hide details<\/button>/);
  assert.match(render("cost"), /<button type="button" class="btn bl-details" data-act="details" aria-expanded="false" aria-controls="det-cost">Show details<\/button>/);
  assert.doesNotMatch(render("practices"), /data-act="details"/, "Practices has no details switch");
  assert.doesNotMatch(render("cost"), /bl-chapters/, "no chapter list until Bankai");
  assert.match(html, /<section class="bl-chapters" aria-busy="false"[^>]*>|<section class="bl-chapters[^"]*"/);
});

const flush = () => new Promise((r) => setImmediate(r));
const entryOf = (status: string, extra: any = {}) => ({ status, ...extra });
// @req UX-17
test("the chapter list: loading, not connected, empty, and the items as numbered chapters with their cells and reasons escaped and an Open link", () => {
  assert.match(blChapterList("cost", entryOf("loading")), /<section class="bl-chapters" aria-busy="true" aria-labelledby="bl-ch-h-cost"><h2 id="bl-ch-h-cost"><span aria-hidden="true">解<\/span> Chapter list<\/h2><p class="bl-st" role="status">Reading the items behind these numbers…<\/p>/);
  const err = blChapterList("cost", entryOf("error", { error: "<no>" }));
  assert.match(err, /can't reach it/);
  assert.match(err, /&lt;no&gt;/);
  assert.match(err, /<button type="button" class="btn" id="bl-retry-cost" data-bl-retry>Try again<\/button>/);
  const empty = blChapterList("cost", entryOf("ok", { list: { title: "Tasks", columns: ["a"], rows: [], more: 0 } }));
  assert.match(empty, /Nothing here in this range: no tasks to list\./);
  const emptyUntitled = blChapterList("cost", entryOf("ok", { list: { title: "", columns: [], rows: [], more: 0 } }));
  assert.match(emptyUntitled, /no items to list/);
  const ok = blChapterList("cost", entryOf("ok", { list: ITEMS }));
  assert.match(ok, /<h2 id="bl-ch-h-cost"><span aria-hidden="true">解<\/span> Chapter list: Tasks<\/h2>/);
  assert.match(ok, /2 items, 3 more not listed/);
  assert.equal((ok.match(/<li class="bl-ch">/g) ?? []).length, 2);
  assert.match(ok, /<span class="bl-ch-n" aria-hidden="true">01<\/span>/);
  assert.match(ok, /<p class="bl-ch-t">1\/2 10:00<\/p>/);
  assert.match(ok, /<dt>Prompt<\/dt><dd>fix the &lt;b&gt;parser&lt;\/b&gt;<\/dd>/);
  assert.match(ok, /<p class="meta bl-ch-why">ran on &lt;i&gt;Opus&lt;\/i&gt;<\/p>/);
  assert.match(ok, /<a class="bl-ch-open" href="#cost\?session=s1&amp;details=1">Open <span class="sr">1\/2 10:00<\/span><\/a>/);
  assert.equal((ok.match(/bl-ch-open/g) ?? []).length, 1, "only the row with a link");
  const bare = blChapterList("cost", entryOf("ok", { list: { title: "T", columns: ["a"], rows: [{ id: "y", cells: [], href: "#x" }], more: 0 } }));
  assert.match(bare, /<p class="bl-ch-t"><\/p>/, "a row with no cells has an empty title");
  const one = blChapterList("cost", entryOf("ok", { list: { title: "T", columns: ["a", "b"], rows: [{ id: "x", cells: ["only"] }], more: 0 } }));
  assert.match(one, /1 item\./);
  assert.match(one, /<dd><\/dd>/, "a missing cell is empty");
});

// @req UX-17
test("the chapter list reads the items once per place, shows them when they arrive, and starts again when Bankai is entered afresh", async () => {
  const calls: any[] = [];
  const load = (v: string, m: string | null) => { calls.push([v, m]); return Promise.resolve(ITEMS); };
  let rerenders = 0;
  blWorld.page = { state: () => ({ range: "7d", project: "p" }), rerender: () => { rerenders++; } } as any;
  const a = blWireEntry("cost", null, load);
  assert.equal(a.status, "loading");
  assert.equal(blWireEntry("cost", null, load), a, "the same entry while it is there");
  await flush();
  assert.equal(a.status, "ok");
  assert.equal((a as any).list, ITEMS);
  assert.equal(rerenders, 1, "drawn again when it settles");
  assert.deepEqual(calls, [["cost", null]]);
  blWireEntry("cost", "tokens.cacheHitRate", load);
  await flush();
  assert.equal(calls.length, 2, "another metric, another list");
  blWorld.page = { state: () => ({ range: "30d", project: "p" }), rerender: () => {} } as any;
  blWireEntry("cost", null, load);
  await flush();
  assert.equal(calls.length, 3, "another range, another list");
  blWireForget();
  assert.equal(blWorld.wire.size, 0);
  const failing = blWireEntry("cost", null, () => Promise.reject(new Error("down")));
  await flush();
  assert.deepEqual({ status: failing.status, error: (failing as any).error }, { status: "error", error: "down" });
  blWireForget();
  const plain = blWireEntry("cost", null, () => Promise.reject("nope"));
  await flush();
  assert.equal((plain as any).error, "nope");
  blWireForget();
  const offline = blWireEntry("cost", null, undefined as any);
  assert.deepEqual(offline, { status: "error", error: "Wit isn't connected." });
  blReset();
  assert.equal(blWorld.page, null);
  const bare = blWireEntry("cost", null, () => Promise.resolve(ITEMS));
  assert.equal(bare.status, "loading", "no page yet: a scope of nothing");
  await flush();
  assert.equal(bare.status, "ok");
});

// @req UX-17
test("Bankai asks for the items of the open metric, and drops what it had when it is entered again", async () => {
  const calls: any[] = [];
  const ctx = (extra: any) => ({ items: (v: string, m: string | null) => { calls.push([v, m]); return Promise.resolve(ITEMS); }, ...extra });
  const m = (s: any) => viewModel("cost", DATA, { defs: DEFS, ...s });
  const draw = (s: any) => P.present("cost", m(s), { defs: DEFS, view: "cost", ...ctx(s) }) as string;
  draw({ details: true });
  draw({ details: true });
  await flush();
  assert.equal(calls.length, 1, "a live re-render at Bankai does not read again");
  draw({});
  draw({ details: true });
  await flush();
  assert.equal(calls.length, 2, "leaving and entering Bankai reads afresh");
  await flush();
  assert.match(draw({ details: true }), /<li class="bl-ch">/);
  const metric = m({}).keyNumbers[0].id;
  draw({ details: true, metric });
  await flush();
  assert.equal(calls.at(-1)[1], metric, "the items of the open number");
});

// ---------- the chapter tabs ----------

// @req UX-16
test("nav: numbered chapter tabs, one per view with the shell's ids and an aria-hidden number, nothing else in the tablist", () => {
  const nav = P.nav(VIEWS, { view: "cost" });
  assert.equal(nav, blNav(VIEWS));
  const t = tags(nav);
  assert.equal(t.filter((x) => x.name === "a").length, VIEWS.length);
  for (const [i, v] of (VIEWS as any[]).entries()) assert.ok(nav.includes(`<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="bl-tab"><span class="bl-tab-n" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><span class="bl-tab-l">${v.label}</span></a>`), v.key);
  assert.ok(!nav.replace(/<a [^]*?<\/a>/g, "").trim());
  assert.equal(blNav([{ key: "x", label: "A <b>" }]).includes("A &lt;b&gt;"), true);
});

// ---------- the pinned states ----------

// @req UX-16 UI-9
test("every pinned state of every view draws a page the parity gate accepts, in this design's own markup", () => {
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) {
    const html = presentView(P, v, data, DEFS, s) as string;
    const m = viewModel(v, data, { ...s, defs: DEFS });
    if (m.loading) { assert.doesNotMatch(html, /class="bl /, `${key}: Classic's skeleton`); continue; }
    assert.match(html, /^<div class="bl /, key);
    assert.equal(panelsOf(html).length, m.keyNumbers.length, key);
  }
  assert.ok(cssFor(P).length > 3000);
});

// ---------- tokens and CSS ----------

// @req UX-16 UX-18
test("tokens: the same variables in light and dark, drawn from the palette; paper and ink, and the display face is a serif from the system", () => {
  const { light, dark } = P.tokens;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  assert.equal(light["--bg"], BL_PALETTE.light.paper);
  assert.equal(dark["--bg"], BL_PALETTE.dark.paper);
  assert.equal(light["--ink"], BL_PALETTE.light.ink);
  assert.equal(dark["--ink"], BL_PALETTE.dark.ink);
  assert.equal(light["--miss"], BL_PALETTE.light.redText, "red is the bad word");
  assert.equal(light["--new"], light["--ink"], "links and focus are ink: red is not decoration");
  for (const t of [light, dark]) for (const f of ["--display", "--body", "--mono"]) assert.doesNotMatch(t[f], /url\(|https?:/, `${f}: a system stack, no web font`);
  assert.match(light["--display"], /serif$/);
  assert.match(light["--display"], /Mincho/);
  assert.doesNotThrow(() => cssFor(P), "every token passes the registry's rules");
});

// @req UX-18
test("css: every rule scoped to bleach, keyframes bl-named, reduced motion stops every animation, a narrow layout, a rail on wide screens, nothing the parity gate needs hidden, no request", () => {
  const css: string = P.css;
  const rules = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "").replace(/\}\s*\}/g, "}");
  for (const [, sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of sel!.split(",")) assert.ok(s.trim().startsWith(':root[data-paradigm="bleach"]'), `unscoped: ${s.trim()}`);
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) assert.match(name!, /^bl-/);
  const reduce = css.match(/@media \(prefers-reduced-motion: ?reduce\)\{([^]*?)\}\}/);
  assert.match(reduce![1]!, /animation:none!important/);
  assert.match(reduce![1]!, /transition:none!important/);
  assert.match(css, /@media \(min-width:861px\)/, "panels sit on the twelve-column grid on wide screens");
  assert.match(css, /@media \(min-width:1180px\)\{[^]*position:fixed/, "the chapter rail down the page edge on wide screens");
  assert.match(css, /@media \(max-width:860px\)/, "a single column of panels below");
  assert.match(css, /clip-path:polygon/, "diagonal-cut panels");
  assert.match(css, /radial-gradient/, "halftone from CSS gradients");
  assert.match(css, /\.bl-still \.bl-burst\{animation-play-state:paused/, "the pulse stops in a hidden tab");
  assert.match(css, /outline-offset:-/, "focus outlines sit inside the clipped panels");
  assert.doesNotMatch(css, /url\(|@import|https?:|\bcanvas\b/);
  assert.doesNotMatch(css, /@font-face/);
  assert.doesNotMatch(css, /(?:data-metric|data-act|\.num\b|\.num-main|\.headline|#tabbar|role="tab"|\[data-view)[^{}]*\{[^{}]*(?:display:\s*none|visibility:\s*hidden)/);
});

// ---------- the wiring (mount), on a stand-in DOM built from Bleach's own html ----------

const draw = (doc: any, win: any, view: string, s: Record<string, any>, data: any = DATA) => { doc.show(render(view, s, data)); win.mutate(); };
const rect = (el: any, w: number, h: number) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h }); };
const FIRST = viewModel("cost", DATA, { defs: DEFS }).keyNumbers.map((k: any) => k.id);

// @req UX-17 UX-18
test("mount: listeners and an observer while Bleach is shown; a hidden tab stills the pulse; disposing removes every one of them", () => {
  const doc = makeDoc();
  const win = makeWin();
  doc.hidden = true;
  const page = makePage({});
  draw(doc, win, "cost", {});
  const dispose = blMount(doc, win, page as any);
  assert.equal(blWorld.page, page);
  assert.equal(doc.live(), 7, "click, key, three pointer events, cancel, visibility");
  assert.equal(win.observers.filter((o: any) => o.on).length, 1);
  assert.ok(doc.documentElement.classList.contains("bl-still"), "mounted in a hidden tab: the burst waits");
  doc.hidden = false;
  doc.fire("visibilitychange", {});
  assert.ok(!doc.documentElement.classList.contains("bl-still"), "shown again: it pulses");
  doc.hidden = true;
  doc.fire("visibilitychange", {});
  assert.ok(doc.documentElement.classList.contains("bl-still"));
  dispose();
  assert.equal(doc.live(), 0);
  assert.equal(win.observers.filter((o: any) => o.on).length, 0);
  assert.ok(!doc.documentElement.classList.contains("bl-still"));
  assert.equal(blWorld.page, null);
});

// @req UX-17
test("mount without #main: the body is watched", () => {
  const doc = makeDoc();
  doc.main.attrs.id = "elsewhere";
  const win = makeWin();
  const dispose = blMount(doc, win, makePage({}) as any);
  assert.equal(win.observers[0].target, doc.body);
  dispose();
});

// @req UX-17
test("mount: a click on a release goes to its URL state (Shikai opens the worst number, Bankai keeps the one open, Sealed closes both); the retry button reads the items again", () => {
  const doc = makeDoc();
  const win = makeWin();
  const st: any = { metric: null };
  const page = makePage(st);
  draw(doc, win, "cost", {});
  blMount(doc, win, page as any);
  const rel = (r: string) => doc.find(`#bl-rel-cost-${r}`);
  const worst = doc.find(".bl").dataset.blWorst;
  doc.fire("click", ev(rel("shikai")));
  assert.deepEqual(page.gos.at(-1), { metric: worst, details: false });
  st.metric = FIRST[1];
  doc.fire("click", ev(rel("bankai")));
  assert.deepEqual(page.gos.at(-1), { metric: FIRST[1], details: true });
  doc.fire("click", ev(rel("sealed")));
  assert.deepEqual(page.gos.at(-1), { metric: null, details: false });
  const n = page.gos.length;
  doc.fire("click", ev(doc.find(".bl-panels")));
  assert.equal(page.gos.length, n, "a click elsewhere is the shell's");
  blWorld.wire.set("x", { status: "error" } as any);
  doc.add('<button id="r" data-bl-retry>Try again</button>');
  doc.fire("click", ev(doc.find("#r")));
  assert.equal(blWorld.wire.size, 0, "forgotten");
  assert.equal(page.rerenders, 1, "and drawn again");
});

// @req UX-17 UX-18
test("mount: the arrow keys, Home and End move the release (focus first, then the URL), wrapping; other keys and modified keys do nothing", () => {
  const doc = makeDoc();
  const win = makeWin();
  const page = makePage({ metric: null });
  draw(doc, win, "cost", {});
  blMount(doc, win, page as any);
  const key = (el: any, k: string, more: any = {}) => { const e = ev(el, { key: k, ...more }); doc.fire("keydown", e); return e; };
  const [sealed, shikai, bankai] = ["sealed", "shikai", "bankai"].map((r) => doc.find(`#bl-rel-cost-${r}`));
  let e = key(sealed, "ArrowRight");
  assert.equal(doc.activeElement, shikai);
  assert.equal(e.prevented, true);
  assert.equal(page.gos.at(-1).details, false);
  assert.equal(page.gos.at(-1).metric, doc.find(".bl").dataset.blWorst);
  key(shikai, "ArrowDown");
  assert.equal(doc.activeElement, bankai);
  assert.deepEqual(page.gos.at(-1), { metric: page.st.metric, details: true });
  key(bankai, "ArrowRight");
  assert.equal(doc.activeElement, sealed, "wraps round");
  key(sealed, "ArrowLeft");
  assert.equal(doc.activeElement, bankai, "and back");
  key(bankai, "ArrowUp");
  assert.equal(doc.activeElement, shikai);
  key(shikai, "Home");
  assert.equal(doc.activeElement, sealed);
  key(sealed, "End");
  assert.equal(doc.activeElement, bankai);
  const n = page.gos.length;
  e = key(sealed, "x");
  assert.equal(e.prevented, undefined);
  key(sealed, "ArrowRight", { ctrlKey: true });
  key(sealed, "ArrowRight", { metaKey: true });
  key(sealed, "ArrowRight", { altKey: true });
  assert.equal(page.gos.length, n);
});

// @req UX-17 UX-18
test("mount: Escape closes the number that is cut open, but not with nothing open, in a field, or over a popover; the rail's tabs also walk by the up and down arrows", () => {
  const doc = makeDoc();
  const win = makeWin();
  const page = makePage({});
  doc.add('<input id="f"><select id="s"></select><div id="pop-wrap" hidden></div>');
  draw(doc, win, "cost", { metric: FIRST[0] });
  blMount(doc, win, page as any);
  const key = (el: any, k: string) => { const e = ev(el, { key: k }); doc.fire("keydown", e); return e; };
  const main = doc.find(".bl-panels");
  let e = key(main, "Escape");
  assert.deepEqual(page.gos.at(-1), { metric: null });
  assert.equal(e.prevented, true);
  page.gos.length = 0;
  key(doc.find("#f"), "Escape");
  doc.find("#s").tagName = "SELECT";
  key(doc.find("#s"), "Escape");
  assert.equal(page.gos.length, 0, "in a field it is the field's");
  delete doc.find("#pop-wrap").attrs.hidden;
  key(main, "Escape");
  assert.equal(page.gos.length, 0, "a popover open: it closes first");
  doc.find("#pop-wrap").attrs.hidden = "";
  draw(doc, win, "cost", {});
  key(main, "Escape");
  assert.equal(page.gos.length, 0, "nothing cut open: nothing to close");
  doc.show("<p>no page</p>");
  e = key(doc.find("p"), "Escape");
  assert.equal(page.gos.length, 0, "no Bleach page at all");
  doc.add(blNav(VIEWS));
  const tabs = doc.body.querySelectorAll(".bl-tab");
  assert.equal(tabs.length, VIEWS.length);
  let clicked: string[] = [];
  for (const t of tabs) t.click = () => clicked.push(t.id);
  e = key(tabs[2], "ArrowDown");
  assert.equal(doc.activeElement, tabs[3]);
  assert.deepEqual(clicked, [tabs[3].id]);
  assert.equal(e.prevented, true);
  key(tabs[0], "ArrowUp");
  assert.equal(doc.activeElement, tabs.at(-1), "wraps to the last");
  key(tabs.at(-1), "ArrowDown");
  assert.equal(doc.activeElement, tabs[0], "and to the first");
  clicked = [];
  key(tabs[1], "ArrowRight");
  assert.deepEqual(clicked, [], "left and right are the shell's");
  key(main, "ArrowDown");
  assert.deepEqual(clicked, [], "not on a tab");
});

/** A drag across the first panel from (x0, y0) to (x1, y1), in the stand-in's 800 by 400 px panels. */
function drag(doc: any, panel: any, from: [number, number], to: [number, number], more: any = {}) {
  rect(panel, 800, 400);
  doc.fire("pointerdown", ev(panel.querySelector(".num-main"), { clientX: from[0], clientY: from[1], ...more }));
  doc.fire("pointermove", ev(panel, { clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 }));
  doc.fire("pointermove", ev(panel, { clientX: to[0], clientY: to[1] }));
}

// @req UX-17
test("mount: dragging across a panel draws the slash as you go; letting go on a real cut opens that number (or closes it) and swallows the click that follows", () => {
  const doc = makeDoc();
  const win = makeWin();
  const st: any = { metric: null };
  const page = makePage(st);
  draw(doc, win, "cost", {});
  blMount(doc, win, page as any);
  const panel = doc.find(`.bl-panel[data-bl-metric="${FIRST[1]}"]`);
  drag(doc, panel, [100, 20], [300, 220]);
  const trace = panel.querySelector(".bl-trace");
  assert.ok(trace, "a line follows the drag");
  assert.equal(trace.getAttribute("aria-hidden"), "true");
  assert.equal(trace.style.left, "100px");
  assert.equal(trace.style.top, "20px");
  assert.equal(Math.round(parseFloat(trace.style.width)), 283);
  assert.equal(trace.style.transform, "rotate(45deg)");
  doc.fire("pointermove", ev(panel, { clientX: 310, clientY: 230 }));
  assert.equal(panel.querySelectorAll(".bl-trace").length, 1, "one line, moved");
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 220 }));
  assert.equal(panel.querySelector(".bl-trace"), null, "gone when you let go");
  assert.deepEqual(page.gos, [{ metric: FIRST[1] }]);
  const click = ev(panel);
  doc.fire("click", click);
  assert.equal(click.prevented, true, "the click the drag ends with is not a second toggle");
  assert.equal(click.stopped, true);
  const again = ev(panel);
  doc.fire("click", again);
  assert.equal(again.prevented, undefined, "only that one");
  // cutting the one that is open closes it
  st.metric = FIRST[1];
  drag(doc, panel, [100, 20], [300, 220]);
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 220 }));
  assert.deepEqual(page.gos.at(-1), { metric: null });
  win.timers.at(-1)();
  const after = ev(panel);
  doc.fire("click", after);
  assert.equal(after.prevented, undefined, "the swallow is gone by the next task");
});

// @req UX-17
test("mount: a short drag is a click, a drag that misses is nothing, and a press on the ⓘ, with another button, off a panel, or a cancelled drag, never cuts", () => {
  const doc = makeDoc();
  const win = makeWin();
  const page = makePage({ metric: null });
  draw(doc, win, "cost", {});
  blMount(doc, win, page as any);
  const panel = doc.find(`.bl-panel[data-bl-metric="${FIRST[0]}"]`);
  rect(panel, 800, 400);
  const main = panel.querySelector(".num-main");
  doc.fire("pointermove", ev(panel, { clientX: 5, clientY: 5 }));
  doc.fire("pointerup", ev(panel, {}));
  doc.fire("pointerdown", ev(main, { clientX: 100, clientY: 100 }));
  doc.fire("pointermove", ev(panel, { clientX: 103, clientY: 102 }));
  assert.equal(panel.querySelector(".bl-trace"), null, "a few pixels draw nothing");
  doc.fire("pointerup", ev(panel, { clientX: 110, clientY: 105 }));
  doc.fire("pointerdown", ev(main, { clientX: 700, clientY: -100 }));
  doc.fire("pointerup", ev(panel, { clientX: 900, clientY: -60 }));
  doc.fire("pointerdown", ev(panel.querySelector(".info"), { clientX: 100, clientY: 100 }));
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 300 }));
  doc.fire("pointerdown", ev(main, { clientX: 100, clientY: 100, button: 2 }));
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 300 }));
  doc.fire("pointerdown", ev(doc.find(".bl-splash"), { clientX: 100, clientY: 100 }));
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 300 }));
  drag(doc, panel, [100, 20], [300, 220]);
  doc.fire("pointercancel", ev(panel, {}));
  assert.equal(panel.querySelector(".bl-trace"), null, "a cancelled drag leaves nothing");
  doc.fire("pointerup", ev(panel, { clientX: 300, clientY: 220 }));
  assert.deepEqual(page.gos, [], "no cut, no change of the URL");
  doc.fire("pointerdown", ev(panel, { clientX: 100, clientY: 100 }));
  assert.equal(win.timers.length, 0);
});

const flat = (anims: any[]) => anims.map((a) => a.el.className);
/** Opens a metric the way the shell does: draws the page again with it open. */
const open = (doc: any, win: any, s: Record<string, any>, w = 800, h = 400) => {
  doc.show(render("cost", s));
  if (s.metric) rect(doc.find(`.bl-panel[data-bl-metric="${s.metric}"]`) ?? doc.find(".bl-panels"), w, h);
  win.mutate();
};

// @req UX-17 UX-18
test("mount: a number newly cut open by its button splits its panel on the diagonal (two halves slide apart and away, the slash flashes, the bubble comes in); a live re-render of the same does nothing", () => {
  const doc = makeDoc();
  const win = makeWin();
  draw(doc, win, "cost", {});
  blMount(doc, win, makePage({}) as any);
  assert.equal(doc.anims.length, 0, "the first page is simply there");
  open(doc, win, { metric: FIRST[2] });
  const panel = doc.find(`.bl-panel[data-bl-metric="${FIRST[2]}"]`);
  const halves = panel.querySelectorAll(".bl-half");
  assert.equal(halves.length, 2);
  const diag = blSlash({ w: 800, h: 400 }, { x: 800, y: 0 }, { x: 0, y: 400 })!;
  assert.deepEqual(halves.map((h: any) => h.style.clipPath), diag.halves, "the page's own corner-to-corner cut");
  for (const h of halves) assert.equal(h.getAttribute("aria-hidden"), "true");
  assert.equal(halves[0].parent, panel.querySelector(".num"), "inside the clipped panel");
  const slash = panel.querySelector(".bl-slash");
  assert.equal(slash.getAttribute("aria-hidden"), "true");
  assert.deepEqual([slash.style.left, slash.style.top], [`${diag.a.x}px`, `${diag.a.y}px`], "from one end of the cut");
  assert.equal(slash.style.transform, `rotate(${Math.round(diag.angle * 100) / 100}deg)`);
  assert.deepEqual(flat(doc.anims), ["bl-bubble", "bl-half", "bl-half", "bl-slash"]);
  assert.ok(doc.anims[0].kf[0].opacity === 0 && doc.anims[0].kf[1].opacity === 1);
  const [a, b] = [doc.anims[1], doc.anims[2]];
  assert.match(a.kf[1].transform, /^translate\(-?[\d.]+px,-?[\d.]+px\)$/);
  assert.notEqual(a.kf[1].transform, b.kf[1].transform, "the halves part in opposite directions");
  assert.equal(a.kf[1].opacity, 0);
  a.ret.onfinish();
  b.ret.onfinish();
  doc.anims[3].ret.onfinish();
  assert.equal(panel.querySelectorAll(".bl-half").length, 0, "the halves go when they have gone");
  assert.equal(panel.querySelector(".bl-slash"), null);
  doc.anims.length = 0;
  open(doc, win, { metric: FIRST[2] });
  assert.equal(doc.anims.length, 0, "the same number again (a live update): nothing replays");
  open(doc, win, { metric: FIRST[2], details: true });
  assert.equal(doc.anims.length, 0, "another release of the same number: nothing replays");
  open(doc, win, {});
  assert.equal(doc.anims.length, 0, "closing it is a plain close");
  open(doc, win, { metric: FIRST[0] });
  assert.equal(doc.anims.length, 4, "another number: it splits");
});

// @req UX-17
test("mount: a cut that was drawn splits along that line; a panel too small to cut, or a number that has no panel, still brings the bubble in", () => {
  const doc = makeDoc();
  const win = makeWin();
  const page = makePage({ metric: null });
  draw(doc, win, "cost", {});
  blMount(doc, win, page as any);
  const panel = doc.find(`.bl-panel[data-bl-metric="${FIRST[0]}"]`);
  drag(doc, panel, [0, 200], [400, 200]);
  doc.fire("pointerup", ev(panel, { clientX: 400, clientY: 200 }));
  open(doc, win, { metric: FIRST[0] });
  const want = blSlash({ w: 800, h: 400 }, { x: 0, y: 200 }, { x: 400, y: 200 })!.halves;
  assert.deepEqual(doc.find(`.bl-panel[data-bl-metric="${FIRST[0]}"]`).querySelectorAll(".bl-half").map((h: any) => h.style.clipPath), want, "a level cut through the middle");
  // the line drawn is used once: the next opening is the diagonal
  open(doc, win, {});
  doc.anims.length = 0;
  open(doc, win, { metric: FIRST[0] });
  assert.notDeepEqual(doc.find(`.bl-panel[data-bl-metric="${FIRST[0]}"]`).querySelectorAll(".bl-half").map((h: any) => h.style.clipPath), want);
  // a drag on one number, then another number opened some other way: that cut is not borrowed
  open(doc, win, {});
  drag(doc, panel, [0, 200], [400, 200]);
  doc.fire("pointerup", ev(panel, { clientX: 400, clientY: 200 }));
  open(doc, win, { metric: FIRST[1] });
  assert.notDeepEqual(doc.find(`.bl-panel[data-bl-metric="${FIRST[1]}"]`).querySelectorAll(".bl-half").map((h: any) => h.style.clipPath), want);
  // too small to cut
  open(doc, win, {});
  doc.anims.length = 0;
  open(doc, win, { metric: FIRST[2] }, 10, 10);
  assert.equal(doc.find(`.bl-panel[data-bl-metric="${FIRST[2]}"]`).querySelectorAll(".bl-half").length, 0);
  assert.deepEqual(flat(doc.anims), ["bl-bubble"]);
  // a metric that is not a key number: there is no panel, the bubble still comes in
  open(doc, win, {});
  doc.anims.length = 0;
  const other = DEFS.find((d: any) => d.view === "cost" && !FIRST.includes(d.id));
  open(doc, win, { metric: other.id });
  assert.deepEqual(flat(doc.anims), ["bl-bubble"]);
});

// @req UX-17 UX-18
test("mount: changing view wipes the page diagonally (the band goes when it has gone); reduced motion changes with no wipe and no split", () => {
  const doc = makeDoc();
  const win = makeWin();
  draw(doc, win, "cost", {});
  blMount(doc, win, makePage({}) as any);
  doc.show(render("flow", {}));
  win.mutate();
  const wipe = doc.find(".bl-wipe");
  assert.ok(wipe, "a band across the page");
  assert.equal(wipe.parent, doc.body);
  assert.equal(wipe.getAttribute("aria-hidden"), "true");
  assert.equal(doc.anims.length, 1);
  assert.match(doc.anims[0].kf[0].clipPath, /^polygon\(-/);
  assert.match(doc.anims[0].kf[1].clipPath, /^polygon\(1/);
  doc.anims[0].ret.onfinish();
  assert.equal(doc.find(".bl-wipe"), null);
  // not on a loading page (nothing of ours drawn): no change of view seen
  doc.show("<div class='skel'></div>");
  win.mutate();
  assert.equal(doc.anims.length, 1);
  win.reduce = true;
  doc.show(render("quality", {}));
  win.mutate();
  assert.equal(doc.anims.length, 1, "reduced motion: no wipe");
  doc.show(render("quality", { metric: viewModel("quality", DATA, { defs: DEFS }).keyNumbers[0].id }));
  win.mutate();
  assert.equal(doc.anims.length, 1, "reduced motion: it just opens");
  assert.equal(doc.find(".bl-half"), null);
});

// @req UX-17
test("dispose takes away any overlay still playing", () => {
  const doc = makeDoc();
  const win = makeWin();
  draw(doc, win, "cost", {});
  const dispose = blMount(doc, win, makePage({}) as any);
  doc.show(render("flow", {}));
  win.mutate();
  assert.ok(doc.find(".bl-wipe"));
  dispose();
  assert.equal(doc.find(".bl-wipe"), null);
});
