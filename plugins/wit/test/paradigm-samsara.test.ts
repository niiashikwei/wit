// Samsara: the dashboard as a wheel. Hub = the view's answer, inner ring = what helps and what
// hurts, six realms = the six views, the rim = what moved over the range, the next turn = Discover
// and Improvements, the Glossary = the rim's legend. These tests pin its structure, its tokens and
// CSS (scoped, contrast, reduced motion, 360 px) and the small wiring that turns the wheel.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  samDragSteps,
  samForget,
  samGoHash,
  samRangeStep,
  samsaraParadigm,
  samMount,
  samTurnDir,
} from "../web/src/paradigms/samsara.js";
import { DATA, DEFS, NOW, SUMMARY_VIEWS } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = samsaraParadigm as any;
const base = { canApply: true, discover: { dismissed: [], scanning: false, now: NOW } };
const show = (view: string, s: Record<string, any> = {}, data: Record<string, any> = DATA) => presentView(P, view, data, DEFS, { ...base, ...s });
const visible = (html: string) => tags(html).filter((t) => !t.hidden);
const REALMS = ["flow", "quality", "cost", "practices", "setup", "coach"];

beforeEach(() => samForget());

// ---------- tokens ----------
/** WCAG relative luminance contrast of two #rrggbb colours. */
function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

// @req UX-4 UI-13 UX-5
test("samsara: warm tokens for light and dark, text and band colours at AA contrast on the page and its cards", () => {
  for (const mode of ["light", "dark"] as const) {
    const t = P.tokens[mode];
    for (const k of ["--bg", "--surface", "--ink", "--ink-2", "--muted", "--line", "--new", "--ok", "--part", "--miss", "--sam-accent", "--sam-help", "--sam-hurt"]) assert.match(t[k], /^#[0-9a-f]{6}$/, `${mode} ${k}`);
    for (const fg of ["--ink", "--ink-2", "--muted", "--ok", "--part", "--miss", "--sam-accent"]) {
      for (const bg of ["--bg", "--surface"]) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${mode} ${fg} on ${bg}: ${contrast(t[fg], t[bg]).toFixed(2)}`);
    }
    for (const [fg, bg] of [["--ok", "--ok-bg"], ["--part", "--part-bg"], ["--miss", "--miss-bg"]]) assert.ok(contrast(t[fg!], t[bg!]) >= 4.5, `${mode} ${fg} on ${bg}`);
    assert.ok(contrast(t["--new"], t["--bg"]) >= 3, `${mode}: the focus ring stands out`);
    assert.ok(contrast(t["--sam-help"], t["--sam-hurt"]) >= 3, `${mode}: the light and dark paths differ`);
  }
  assert.doesNotMatch(JSON.stringify(P.tokens), /url\(|@import|https?:/, "no external fonts or images");
});

// @req UX-6 UX-5 UI-13
test("samsara: every rule is scoped to data-paradigm=samsara; motion stops under reduced motion; the wheel collapses to the list on narrow screens", () => {
  const css: string = P.css;
  const sel = ':root[data-paradigm="samsara"]';
  // Strip at-rule wrappers, then every selector list must start each selector with the scope (keyframes aside).
  const flat = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "");
  for (const [, s] of flat.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const one of s!.split(",")) if (one.trim()) assert.ok(one.trim().startsWith(sel), `unscoped: ${one.trim()}`);
  }
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{[^}]*animation:none!important;transition:none!important/);
  assert.match(css, /@media \(max-width:560px\)\{[^{]*\.sam-wheel\{display:none\}/);
  assert.match(css, /@keyframes sam-turn-fwd/);
  assert.doesNotMatch(css, /url\(|@import|@font-face/, "no network");
  assert.doesNotThrow(() => cssFor(P));
});

// ---------- nav ----------
// @req UX-2 UI-8 UI-13
test("samsara nav: one tab per view, grouped as hub, six realms, the next turn and the rim, each with a glyph that names nothing", () => {
  const html = P.nav(VIEWS, { view: "overview", defs: DEFS });
  const as = tags(html).filter((t) => t.name === "a");
  assert.deepEqual(as.map((t) => attr(t, "data-view")), VIEWS.map((v: any) => v.key));
  for (const t of as) {
    const k = attr(t, "data-view")!;
    assert.equal(attr(t, "role"), "tab");
    assert.equal(attr(t, "id"), `tab-${k}`);
    assert.equal(attr(t, "href"), `#${k}`);
    assert.equal(attr(t, "aria-controls"), `panel-${k}`);
  }
  assert.match(html, /class="sam-tab sam-hub"[^>]*data-view="overview"|data-view="overview"[^>]*class="sam-tab sam-hub"/);
  for (const [i, k] of REALMS.entries()) assert.match(html, new RegExp(`data-view="${k}" class="sam-tab sam-realm" style="--sam-i:${i}"`));
  for (const k of ["discover", "improvements"]) assert.match(html, new RegExp(`data-view="${k}" class="sam-tab sam-next"`));
  assert.match(html, /data-view="glossary" class="sam-tab sam-rim"/);
  assert.equal((html.match(/<span class="sam-glyph" aria-hidden="true"><\/span>/g) ?? []).length, 10);
  assert.match(html, />Overview<\/a>/, "the tab's name is its label");
});

// ---------- present ----------
// @req UX-2 UI-9
test("samsara present: the hub answer, 3–4 key-number beads each with Why? and ⓘ, the details toggle, every way round the wheel", () => {
  const html = show("flow");
  const m = viewModel("flow", DATA, { ...base, defs: DEFS });
  assert.ok(html.startsWith('<div class="sam" data-sam-view="flow">'));
  assert.match(html, /<p class="sam-eyebrow">Realm 1 of 6 · Flow<\/p>/);
  assert.ok(html.includes(`<p class="headline" aria-live="polite">${m.headline}</p>`));
  const t = visible(html);
  const whys = t.filter((x) => attr(x, "data-act") === "why").map((x) => attr(x, "data-metric"));
  assert.deepEqual(whys, m.metrics);
  assert.deepEqual(t.filter((x) => attr(x, "data-act") === "info").map((x) => attr(x, "data-metric")), m.metrics);
  for (const id of m.metrics) assert.match(html, new RegExp(`<div class="num sam-bead s-\\w+" data-metric="${id.replace(/\./g, "\\.")}" id="m-${id.replace(/\./g, "-")}"`));
  assert.match(html, /data-act="details" aria-expanded="false" aria-controls="det-flow">Show details<\/button>/);
  assert.match(html, /Change failure rate[\s\S]*?✕<\/span> Bad/);
  assert.match(html, /Why\?<\/span>/, "each bead says it opens Why?");
  // The list round the wheel: every view, the current one marked, in four groups.
  const list = html.slice(html.indexOf('<nav class="sam-realms"'));
  for (const v of VIEWS as any[]) assert.match(list, new RegExp(`<a href="#${v.key}" data-sam-go="${v.key}"`), v.key);
  assert.match(list, /<a href="#flow" data-sam-go="flow" aria-current="page">/);
  for (const g of ["The hub", "Six realms", "The next turn", "The rim"]) assert.ok(list.includes(g), g);
  // Turning: back to Overview, on to Quality.
  assert.match(html, /<nav class="sam-turn" aria-label="Turn the wheel"><a href="#overview" data-sam-go="overview" rel="prev"><span aria-hidden="true">←<\/span> Overview<\/a><a href="#quality" data-sam-go="quality" rel="next">Quality <span aria-hidden="true">→<\/span><\/a><\/nav>/);
  assert.match(show("glossary"), /rel="prev">[\s\S]*Improvements<\/a><a href="#overview" data-sam-go="overview" rel="next">/, "the wheel wraps round");
});

// @req UX-2 UI-13
test("samsara wheel: decorative and out of the tab order, with the current realm at the top, the paths, the beads and the rim", () => {
  const html = show("cost");
  const fig = html.match(/<figure class="sam-wheel"[^>]*>[\s\S]*?<\/figure>/)![0];
  assert.match(fig, /^<figure class="sam-wheel" aria-hidden="true" data-sam-wheel="cost">/);
  for (const a of tags(fig).filter((x) => x.name === "a")) assert.equal(attr(a, "tabindex"), "-1", "links in the picture never take focus");
  assert.equal(tags(fig).filter((x) => x.name === "a").length, 7, "the hub and six realms");
  assert.match(fig, /<a href="#cost" data-sam-go="cost" tabindex="-1" class="sam-sector on">/);
  // The current realm sits at the top: its label is straight above the hub.
  assert.match(fig, /<text x="320" y="\d+(\.\d+)?" class="sam-rl on">Cost<\/text>/);
  assert.equal((fig.match(/class="sam-path s-/g) ?? []).length, 4, "one path per key number");
  assert.equal((fig.match(/class="sam-seg/g) ?? []).length, 12, "twelve rim segments");
  assert.match(fig, /class="sam-path s-bad"/);
  assert.match(fig, /<text[^>]*class="sam-hub-l">Cost<\/text>/);
  assert.match(fig, /<g class="sam-rot">/);
  assert.match(html, /<figcaption/);
});

// @req UX-2 UI-9
test("samsara rim: what moved over the range, as words beside the wheel; nothing moved says so", () => {
  const flow = show("flow");
  assert.match(flow, /<p class="sam-moved"><b>What changed<\/b> Lead time for changes rose 300%; change failure rate fell 100%\.<\/p>/);
  const m = viewModel("cost", DATA, { ...base, defs: DEFS });
  const sharp = P.present("cost", { ...m, keyNumbers: m.keyNumbers.map((n: any, i: number) => (i ? n : { ...n, trend: { ...n.trend, pct: 4.2 } })) }, { view: "cost" });
  assert.match(sharp, /Estimated cost rose sharply\./, "more than fourfold reads as sharply, as Classic's headline says it");
  const quiet = show("quality");
  assert.match(quiet, /<p class="sam-moved"><b>What changed<\/b> No key number moved by 5% or more over the range\.<\/p>/);
  // Rising segments brighten clockwise; falling ones fade; flat ones hold; no trend is an empty segment.
  const fig = flow.match(/<figure[\s\S]*?<\/figure>/)![0];
  const segs = [...fig.matchAll(/class="sam-seg ([a-z-]+)" style="--sam-o:([\d.]+)"/g)].map((x) => [x[1], Number(x[2])]);
  assert.equal(segs.length, 12);
  assert.deepEqual(segs.slice(0, 3).map((s) => s[0]), ["t-unknown", "t-unknown", "t-unknown"], "deploy frequency is flat");
  assert.ok(segs[3]![1] < segs[5]![1], "lead time rose: brighter clockwise");
  assert.ok(segs[6]![1] > segs[8]![1], "failure rate fell: fades clockwise");
  assert.deepEqual(segs.slice(9).map((s) => s[0]), ["none", "none", "none"], "critical path has no trend");
});

// @req UX-2 UI-9
test("samsara balance: helping and hurting in words; the hub tally on Overview reads the realms visited so far", () => {
  assert.match(show("flow"), /<p class="sam-balance"><span class="sam-k k-good">2 helping<\/span><span class="sam-k k-bad">1 hurting<\/span><span class="sam-k k-unknown">1 not judged<\/span><\/p>/);
  assert.match(show("quality"), /<span class="sam-k k-warn">3 worth a look<\/span><span class="sam-k k-bad">1 hurting<\/span>/);
  samForget();
  const first = show("overview");
  assert.match(first, /Not read yet this visit/);
  assert.match(first, /<li class="sam-r sam-realm"[^>]*><a href="#flow" data-sam-go="flow">[\s\S]*?Not read yet this visit/);
  show("flow");
  const after = show("overview");
  assert.match(after, /<a href="#flow" data-sam-go="flow">[\s\S]*?<span class="sam-tally">2 helping · 1 hurting · 1 not judged<\/span>/);
  assert.match(after, /class="sam-bead-mini s-good"/, "visited realms show their beads on the wheel");
  assert.match(after, /<p class="sam-eyebrow">The hub · 1 of 6 realms read<\/p>/);
});

// @req UX-2
test("samsara next turn: Discover and Improvements are a second wheel of two halves, the hub leads back to the first", () => {
  for (const v of ["discover", "improvements"]) {
    const html = show(v);
    const fig = html.match(/<figure[\s\S]*?<\/figure>/)![0];
    assert.match(fig, /class="sam-next-wheel"/, v);
    assert.equal((fig.match(/class="sam-sector/g) ?? []).length, 2, `${v}: two halves`);
    assert.match(fig, new RegExp(`<a href="#${v}" data-sam-go="${v}" tabindex="-1" class="sam-sector on">`));
    assert.match(fig, /<a href="#overview" data-sam-go="overview" tabindex="-1" class="sam-hub-a">/);
    assert.match(html, /<p class="sam-eyebrow">The next turn · /);
  }
  assert.match(show("glossary"), /<p class="sam-eyebrow">The rim · Glossary<\/p>/);
  assert.match(show("overview"), /<p class="sam-eyebrow">The hub · 0 of 6 realms read<\/p>/);
});

// @req UX-2 UI-9 UI-18
test("samsara keeps Classic's parts: the open Why?, extras, the lens note, the coach line, an empty lens", () => {
  const why = show("flow", { metric: "dora.leadTime" });
  assert.match(why, /id="why-panel"/);
  assert.match(why, /<div class="num sam-bead s-good open" data-metric="dora\.leadTime"[\s\S]*?aria-expanded="true"/);
  assert.match(show("overview", { coachLine: "You named files in 9 of 10 prompts." }), /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts\.<\/a><\/p>/);
  assert.match(show("overview"), /class="do-next"/);
  assert.match(show("flow", { product: "codex" }), /lens-note/);
  assert.match(show("flow", { details: true }), /aria-expanded="true" aria-controls="det-flow">Hide details/);
  assert.doesNotMatch(show("practices"), /data-act="details"/, "Practices shows its cards without a toggle");
  const none = show("cost", { product: "codex" }, { ...DATA, wit_tasks: { ...DATA.wit_tasks, totals: { ...DATA.wit_tasks.totals, tasks: 0 } } });
  assert.match(none, /No sessions for/);
});

// @req UX-2 UI-14
test("samsara escapes what it is given: labels, headlines and coach lines", () => {
  const html = show("overview", { coachLine: '<img src=x onerror="1">' });
  assert.doesNotMatch(html, /<img src=x/);
  const nav = P.nav([{ key: "flow", label: "<b>x</b>" }], {});
  assert.doesNotMatch(nav, /<b>x<\/b>/);
});

// @req UX-2 UI-9
test("samsara while loading: a quiet outline of the wheel, busy and labelled", () => {
  const html = show("flow", {}, {});
  assert.match(html, /^<div class="sam" data-sam-view="flow"><div class="sam-loading" role="status" aria-busy="true">/);
  assert.match(html, /<figure class="sam-wheel sam-ghost" aria-hidden="true"/);
  assert.equal(P.present("flow", { ...viewModel("flow", {}, { defs: DEFS }) }, { view: "flow" }).includes("Turning the wheel"), true);
});

// @req UX-2
test("samsara on every summary view offers the wheel, the list and the turn", () => {
  for (const v of SUMMARY_VIEWS) {
    const html = show(v);
    for (const want of ['class="sam-wheel"', 'class="sam-realms"', 'class="sam-turn"', 'class="sam-beads"']) assert.ok(html.includes(want), `${v}: ${want}`);
  }
});

// ---------- turning: pure helpers ----------
// @req UX-6 UX-4 UI-11
test("samsara turning: a turn keeps the scope and drops the Why? and details; direction follows the wheel; drags turn in whole steps", () => {
  assert.equal(samGoHash("#flow?range=30d&metric=dora.leadTime&details=1&paradigm=samsara", "cost"), "#cost?range=30d&paradigm=samsara");
  assert.equal(samGoHash("", "quality"), "#quality");
  assert.equal(samTurnDir("flow", "quality"), "fwd");
  assert.equal(samTurnDir("quality", "flow"), "back");
  assert.equal(samTurnDir("glossary", "overview"), "fwd", "the wheel wraps forward");
  assert.equal(samTurnDir("overview", "glossary"), "back");
  assert.equal(samTurnDir("flow", "flow"), null);
  assert.equal(samTurnDir("bogus", "flow"), null);
  // Dragging the realms clockwise brings the realm on the left to the top: one step back.
  assert.equal(samDragSteps(0, "realm"), 0);
  assert.equal(samDragSteps(Math.PI / 3, "realm"), -1);
  assert.equal(samDragSteps(-Math.PI / 3 - 0.2, "realm"), 1);
  assert.equal(samDragSteps(0.2, "realm"), 0, "less than half a realm does nothing");
  assert.equal(samDragSteps(Math.PI / 6 + 0.01, "rim"), 1, "the rim: clockwise is longer");
  assert.equal(samDragSteps(-Math.PI / 3, "rim"), -2);
  assert.equal(samRangeStep("7d", 1), "30d");
  assert.equal(samRangeStep("7d", -5), "1h", "held at the ends");
  assert.equal(samRangeStep("all", 2), "all");
  assert.equal(samRangeStep("bogus", 1), "30d", "unknown reads as the default, 7 days");
});

// ---------- turning: the wiring ----------
/** A tiny stand-in for the page: listeners, a root with data attributes, a wheel, the range buttons. */
function fakePage(paradigm = "samsara") {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  const timers: (() => void)[] = [];
  const rootData: Record<string, string> = { paradigm };
  const style: Record<string, string> = {};
  const clicked: string[] = [];
  const cleared: number[] = [];
  const wheel = {
    dataset: { samWheel: "flow" },
    querySelector: (sel: string) => (sel === "svg" ? { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) } : null),
    style: { setProperty: (k: string, v: string) => { style[k] = v; }, removeProperty: (k: string) => { delete style[k]; } },
    classList: { add: (c: string) => { style[`class:${c}`] = "1"; }, remove: (c: string) => { delete style[`class:${c}`]; } },
  };
  const pressed = { dataset: { r: "7d" } };
  const off = (k: string, f: any) => { listeners[k] = (listeners[k] ?? []).filter((g) => g !== f); };
  const doc = {
    documentElement: { dataset: rootData },
    addEventListener: (k: string, f: any) => (listeners[k] ??= []).push(f),
    removeEventListener: (k: string, f: any) => off(k, f),
    querySelector: (sel: string) => {
      if (sel === "#ranges [aria-pressed=true]") return pressed.dataset.r ? pressed : null;
      const m = sel.match(/^#ranges \[data-r="(.+)"\]$/);
      return m ? { click: () => clicked.push(m[1]!) } : null;
    },
  };
  const win = {
    location: { hash: "#flow?range=30d&paradigm=samsara" },
    addEventListener: (k: string, f: any) => (listeners[`win:${k}`] ??= []).push(f),
    removeEventListener: (k: string, f: any) => off(`win:${k}`, f),
    setTimeout: (f: () => void) => { timers.push(f); return timers.length; },
    clearTimeout: (id: number) => { cleared.push(id); },
  };
  const fire = (k: string, e: any = {}) => { for (const f of listeners[k] ?? []) f(e); };
  const target = (match: Record<string, any>) => ({ closest: (sel: string) => match[sel] ?? null });
  const live = () => Object.values(listeners).reduce((n, fs) => n + fs.length, 0);
  return { doc, win, fire, target, wheel, style, rootData, clicked, timers, pressed, cleared, live };
}

// @req UX-6 UX-4 UI-13
test("samsara wiring: a turn marks the wheel's direction for one turn; turning links keep the scope; once disposed nothing happens", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  p.win.location.hash = "#quality?paradigm=samsara";
  p.fire("win:hashchange");
  assert.equal(p.rootData.samTurn, "fwd");
  p.timers.shift()!();
  assert.equal(p.rootData.samTurn, undefined, "cleared after the turn");
  p.win.location.hash = "#quality?metric=x&paradigm=samsara";
  p.fire("win:hashchange");
  assert.equal(p.rootData.samTurn, undefined, "a Why? is not a turn");
  // A turning link keeps range and design.
  let prevented = false;
  const link = { dataset: { samGo: "cost" } };
  p.win.location.hash = "#quality?range=90d&details=1&paradigm=samsara";
  p.fire("click", { target: p.target({ "a[data-sam-go]": link }), preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
  assert.equal(p.win.location.hash, "#cost?range=90d&paradigm=samsara");
  // Not a turning link, or no closest() (a text node): left alone.
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("left alone") });
  p.fire("click", { target: {}, preventDefault: () => assert.fail("left alone") });
  // Switched away (disposed): no marks, links left to the browser.
  dispose();
  assert.equal(p.live(), 0, "every listener removed");
  p.win.location.hash = "#flow";
  p.fire("win:hashchange");
  assert.equal(p.rootData.samTurn, undefined);
  p.fire("click", { target: p.target({ "a[data-sam-go]": link }), preventDefault: () => assert.fail("classic links are the browser's") });
});

// @req UX-6 UX-4 UI-13
test("samsara wiring: dragging the realms turns the view, dragging the rim turns the range, a short drag is a click", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  const at = (x: number, y: number, extra: Record<string, any> = {}) => ({ clientX: x, clientY: y, target: p.target({ "[data-sam-wheel]": p.wheel }), ...extra });
  // Not on the wheel, or no drag under way: nothing.
  p.fire("pointerdown", { clientX: 0, clientY: 0, target: p.target({}) });
  p.fire("pointermove", at(10, 10));
  p.fire("pointerup", at(10, 10));
  assert.deepEqual(p.style, {});
  // Realms: from the top (100, 30) a sixth of a turn clockwise (160.62, 65): one realm back.
  p.win.location.hash = "#flow?range=30d&paradigm=samsara";
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(160.62, 65));
  assert.equal(p.style["--sam-drag"], "60deg");
  assert.equal(p.style["class:sam-dragging"], "1");
  let swallowed = false;
  p.fire("pointerup", at(160.62, 65));
  assert.equal(p.style["--sam-drag"], undefined);
  assert.equal(p.win.location.hash, "#coach?range=30d&paradigm=samsara", "flow turned back one: coach, the last realm");
  p.fire("click", { target: p.target({}), preventDefault: () => { swallowed = true; }, stopPropagation: () => {} }, );
  assert.ok(swallowed, "the click that ends a drag does not also follow a link");
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("only one click swallowed") });
  // Rim: near the edge, a sixth of a turn anticlockwise shortens the range by two.
  p.fire("pointerdown", at(100, 2));
  p.fire("pointermove", at(15.13, 51));
  p.fire("pointerup", at(15.13, 51));
  assert.deepEqual(p.clicked, ["1h"]);
  for (const t of p.timers.splice(0)) t();
  // A short drag is a click: nothing turns.
  const before = p.win.location.hash;
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(101, 30));
  p.fire("pointerup", at(101, 30));
  assert.equal(p.win.location.hash, before);
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("a click after no drag is a click") });
  // A drag shorter than half a realm turns nothing, but is still not a click.
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(110, 31));
  p.fire("pointerup", at(110, 31));
  assert.equal(p.win.location.hash, before);
  p.fire("click", { target: p.target({}), preventDefault: () => {}, stopPropagation: () => {} });
  // From a view off the realms (Overview), dragging starts from Flow.
  p.win.location.hash = "#overview?paradigm=samsara";
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(30, 100));
  p.fire("pointerup", at(30, 100));
  assert.equal(p.win.location.hash, "#quality?paradigm=samsara");
  // No range pressed: the rim reads 7 days. Cancel ends a drag without turning.
  p.pressed.dataset.r = undefined as any;
  p.fire("pointerdown", at(100, 2));
  p.fire("pointermove", at(198, 100));
  p.fire("pointerup", at(198, 100));
  assert.deepEqual(p.clicked, ["1h", "all"]);
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(170, 100));
  p.fire("pointercancel", at(170, 100));
  assert.equal(p.style["--sam-drag"], undefined);
  // Switched away: the wheel is not there to drag.
  dispose();
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(170, 100));
  assert.equal(p.style["--sam-drag"], undefined);
  // The swallow lasts one task: a later click is a click again.
  for (const t of p.timers.splice(0)) t();
});

// @req UX-6 UX-4
test("samsara mounts its wiring and disposes it whole: no listener, no pending turn and no turn mark outlive it", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  assert.equal(p.live(), 6, "hashchange on the window; click, pointerdown, pointermove, pointerup and pointercancel on the page");
  p.win.location.hash = "#quality?paradigm=samsara";
  p.fire("win:hashchange");
  assert.equal(p.rootData.samTurn, "fwd");
  dispose();
  assert.equal(p.live(), 0);
  assert.equal(p.rootData.samTurn, undefined, "the turn mark goes with it");
  assert.ok(p.cleared.length > 0, "the pending timer is cleared");
  dispose();
  assert.equal(p.live(), 0, "disposing twice is harmless");
  assert.equal(typeof P.nav(VIEWS, {}), "string");
});
