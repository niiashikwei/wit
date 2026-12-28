// Samsara: the dashboard as a wheel. Hub = the view's answer, inner ring = what helps and what
// hurts, six realms = the six views, the rim = what moved over the range, the next turn = Discover
// and Improvements, the Glossary = the rim's legend. These tests pin its structure, its tokens and
// CSS (scoped, contrast, reduced motion, 360 px) and the small wiring that turns the wheel.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { parseHash, VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  samDragSteps,
  samForget,
  samGoHash,
  samRangeStep,
  samsaraParadigm,
  samMount,
  samRingAt,
  samHref,
  samLabel,
  samList,
  samRealmKey,
  SAM_SPLITS,
  SAM_TURN_MS,
  samTurnDir,
  samTurnFrom,
  samWheelOf,
} from "../web/src/paradigms/samsara.js";
import { CODEBASE, DATA, DEFS, NOW, SUMMARY_VIEWS } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = samsaraParadigm as any;
const base = { canApply: true, discover: { dismissed: [], scanning: false, now: NOW } };
const show = (view: string, s: Record<string, any> = {}, data: Record<string, any> = DATA) => presentView(P, view, data, DEFS, { ...base, ...s });
const visible = (html: string) => tags(html).filter((t) => !t.hidden);
// Setup's realm is Practices' Tools (2.16): a realm reached through Practices' Views, with no tab of its own.
const REALMS = ["code:delivery", "code", "cost", "practices", "practices:tools", "coach"];
/** Code › Delivery's place on the wheel (FLOW-14): the realm Flow was. */
const DL = { pic: "delivery" };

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
test("samsara: every rule is scoped to data-paradigm=samsara; motion stops under reduced motion; the wheel gives way to the list only on narrow screens", () => {
  const css: string = P.css;
  const sel = ':root[data-paradigm="samsara"]';
  // Strip at-rule wrappers, then every selector list must start each selector with the scope (keyframes aside).
  const flat = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "");
  for (const [, s] of flat.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const one of s!.split(",")) if (one.trim()) assert.ok(one.trim().startsWith(sel), `unscoped: ${one.trim()}`);
  }
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{[^}]*animation:none!important;transition:none!important/);
  assert.match(css, /@media \(max-width:560px\)\{[^{]*\.sam-wheel\{display:none\}/);
  // The list is the wheel's stand-in: hidden wherever the wheel shows, shown where it is hidden.
  assert.match(css, /^:root\[data-paradigm="samsara"\] \.sam-realms\{display:none\}$/m);
  assert.match(css, /@media \(max-width:560px\)\{[^\n]*\.sam-realms\{display:block\}/);
  // The turn is played from script (one clock, so a re-render never restarts it): no CSS turn left behind.
  assert.doesNotMatch(css, /data-sam-turn|@keyframes sam-turn|@keyframes sam-rise/);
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
  // A tab per view: Delivery is a View of Code's tab and Tools one of Practices', so their realms have no tab of their own.
  for (const [i, k] of REALMS.entries()) if (!k.includes(":")) assert.match(html, new RegExp(`data-view="${k}" class="sam-tab sam-realm" style="--sam-i:${i}"`));
  assert.equal((html.match(/class="sam-tab sam-realm"/g) ?? []).length, 4, "four realm tabs: Delivery is a Code View, Tools a Practices View");
  assert.doesNotMatch(html, /data-view="flow"/, "Flow is Code › Delivery");
  assert.match(html, /data-view="improvements" class="sam-tab sam-next"/);
  assert.doesNotMatch(html, /data-view="discover"/, "Discover is Improvements › Next");
  assert.match(html, /data-view="glossary" class="sam-tab sam-rim"/, "the Glossary sits on the rim, outside the six realms");
  assert.equal((html.match(/<span class="sam-glyph" aria-hidden="true"><\/span>/g) ?? []).length, VIEWS.length);
  assert.match(html, />Overview<\/a>/, "the tab's name is its label");
});

// ---------- present ----------
// @req UX-6
test("samsara wheel: the realms and the way round come from the table of split realms, so another row is one more realm in its place", () => {
  const one = samWheelOf(SAM_SPLITS);
  assert.deepEqual(one.realms, REALMS);
  assert.equal(one.step, 60, "six realms, a sixth of a turn each");
  assert.deepEqual(one.order.slice(0, 3), ["overview", "code:delivery", "code"]);
  assert.deepEqual(one.order, samList());
  const two = samWheelOf([...SAM_SPLITS, { view: "cost", pic: "budget", before: true }]);
  assert.deepEqual(two.realms, ["code:delivery", "code", "cost:budget", "cost", "practices", "practices:tools", "coach"], "another row is a realm, just before its view's when it says so");
  assert.equal(two.step, 360 / 7);
  assert.equal(two.order.indexOf("cost:budget") + 1, two.order.indexOf("cost"));
  assert.equal(two.order.length, VIEWS.length + 3);
  const after = samWheelOf([{ view: "coach", pic: "x" }]);
  assert.equal(after.order.indexOf("coach") + 1, after.order.indexOf("coach:x"), "else just after its view's");
  assert.ok(!samWheelOf([{ view: "improvements", pic: "trials" }]).realms.includes("improvements:trials"), "a split of a view off the realms is no realm");
});

// @req UX-2 UI-9
test("samsara present: the hub answer, 3–4 key-number beads each with Why? and ⓘ, the details toggle, every way round the wheel", () => {
  const html = show("code", DL);
  const m = viewModel("code", DATA, { ...base, ...DL, defs: DEFS });
  assert.ok(html.startsWith('<div class="sam" data-sam-view="code">'));
  assert.match(html, /<p class="sam-eyebrow">Realm 1 of 6 · Delivery<\/p>/);
  assert.ok(html.includes(`<p class="headline" aria-live="polite">${m.headline}</p>`));
  const t = visible(html);
  const whys = t.filter((x) => attr(x, "data-act") === "why").map((x) => attr(x, "data-metric"));
  assert.deepEqual(whys, m.metrics);
  assert.deepEqual(t.filter((x) => attr(x, "data-act") === "info").map((x) => attr(x, "data-metric")), m.metrics);
  for (const id of m.metrics) assert.match(html, new RegExp(`<div class="num sam-bead s-\\w+" data-metric="${id.replace(/\./g, "\\.")}" id="m-${id.replace(/\./g, "-")}"`));
  assert.match(html, /data-act="details" aria-expanded="false" aria-controls="det-code">Show details<\/button>/);
  assert.match(html, /Change failure rate[\s\S]*?✕<\/span> Bad/);
  assert.match(html, /Why\?<\/span>/, "each bead says it opens Why?");
  // The compact list that stands in for the wheel on narrow screens: every view, the current one
  // marked, with what was read of it; no headings and no questions (the wheel already says it all).
  const list = html.slice(html.indexOf('<nav class="sam-realms" aria-label="Around the wheel">'));
  assert.ok(list.length < html.length, "the list is there");
  for (const v of VIEWS as any[]) assert.match(list, new RegExp(`<a href="#${v.key}" data-sam-go="${v.key}"`), v.key);
  assert.match(list, /<a href="#code\?pic=delivery" data-sam-go="code" data-sam-pic="delivery" aria-current="page">/);
  for (const g of ["The hub", "Six realms", "The next turn", "The rim", "<h2", "<h3", "sam-q"]) assert.ok(!list.includes(g), `no ${g}`);
  for (const v of VIEWS as any[]) assert.ok(!list.includes(v.question), `no question for ${v.key}`);
  assert.match(list, /^<nav class="sam-realms" aria-label="Around the wheel"><ul class="sam-list"><li class="sam-r sam-hub"><a href="#overview"/);
  assert.match(list, /<li class="sam-r sam-realm" style="--sam-i:2"><a href="#cost" data-sam-go="cost">/, "a realm's glyph is its sixth");
  // Turning: back to Overview, on to Code.
  assert.match(html, /<nav class="sam-turn" aria-label="Turn the wheel"><a href="#overview" data-sam-go="overview" rel="prev"><span aria-hidden="true">←<\/span> Overview<\/a><a href="#code" data-sam-go="code" rel="next">Code <span aria-hidden="true">→<\/span><\/a><\/nav>/);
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
  const flow = show("code", DL);
  assert.match(flow, /<p class="sam-moved"><b>What changed<\/b> Lead time for changes rose 300%; change failure rate fell 100%\.<\/p>/);
  const m = viewModel("cost", DATA, { ...base, defs: DEFS });
  const sharp = P.present("cost", { ...m, keyNumbers: m.keyNumbers.map((n: any, i: number) => (i ? n : { ...n, trend: { ...n.trend, pct: 4.2 } })) }, { view: "cost" });
  assert.match(sharp, /Estimated cost rose sharply\./, "more than fourfold reads as sharply, as Classic's headline says it");
  const quiet = show("code");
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
  assert.match(show("code", DL), /<p class="sam-balance"><span class="sam-k k-good">2 helping<\/span><span class="sam-k k-bad">1 hurting<\/span><span class="sam-k k-unknown">1 not judged<\/span><\/p>/);
  assert.match(show("code", { pic: "tests" }), /<span class="sam-k k-warn">3 worth a look<\/span><span class="sam-k k-bad">1 hurting<\/span>/);
  samForget();
  const first = show("overview");
  assert.match(first, /Not read yet this visit/);
  assert.match(first, /<li class="sam-r sam-realm"[^>]*><a href="#code\?pic=delivery" data-sam-go="code" data-sam-pic="delivery">[\s\S]*?Not read yet this visit/);
  show("code", DL);
  const after = show("overview");
  assert.match(after, /<a href="#code\?pic=delivery" data-sam-go="code" data-sam-pic="delivery">[\s\S]*?<span class="sam-tally">2 helping · 1 hurting · 1 not judged<\/span>/);
  assert.match(show("cost"), /class="sam-bead-mini s-good"/, "visited realms show their beads on the wheel (on Overview the briefing's items are its beads)");
  assert.match(after, /<p class="sam-eyebrow">The hub · 1 of 6 realms read<\/p>/);
});

// @req UX-2 UI-34
test("samsara: the Code realm stands for the tab, its tally the View that needs a look most (the one read last on a tie), each View remembered on its own", () => {
  const codeTally = (html: string) => html.match(/<a href="#code" data-sam-go="code">[\s\S]*?<span class="sam-tally">([^<]*)<\/span>/)![1]!;
  const quiet = { ...DATA, wit_codebase: CODEBASE.none };
  show("code", { pic: "deps" }, quiet);
  assert.equal(codeTally(show("overview")), "4 not judged", "Dependencies with no scan: nothing judged");
  show("code", { pic: "tests" });
  assert.equal(codeTally(show("overview")), "3 worth a look · 1 hurting", "Tests read: its hurt shows");
  show("code", { pic: "deps" }, quiet);
  assert.equal(codeTally(show("overview")), "3 worth a look · 1 hurting", "Dependencies read again: Tests still needs a look most");
  show("code", { pic: "deps" });
  assert.notEqual(codeTally(show("overview")), "3 worth a look · 1 hurting", "both hurt: the View read last, Dependencies");
  assert.match(codeTally(show("overview")), /hurting/);
  assert.match(show("overview"), /<p class="sam-eyebrow">The hub · 1 of 6 realms read<\/p>/, "two Views, one realm");
});

// @req UX-2
test("samsara next turn: Improvements' four Views are a second wheel of quarters, the one shown at the top, the hub leads back to the first", () => {
  for (const pic of ["next", "trials", "guardrails", "catalogue"]) {
    const html = show("improvements", { pic });
    const fig = html.match(/<figure[\s\S]*?<\/figure>/)![0];
    assert.match(fig, /class="sam-next-wheel"/, pic);
    assert.equal((fig.match(/class="sam-sector/g) ?? []).length, 4, `${pic}: four quarters`);
    assert.match(fig, new RegExp(`<a href="#improvements${pic === "next" ? "" : `\\?pic=${pic}`}" data-sam-go="improvements" data-sam-pic="${pic}" tabindex="-1" class="sam-sector on">`));
    assert.match(fig, /<a href="#overview" data-sam-go="overview" tabindex="-1" class="sam-hub-a">/);
    assert.match(html, /<p class="sam-eyebrow">The next turn · /);
  }
  assert.match(show("glossary"), /<p class="sam-eyebrow">The rim · Glossary<\/p>/);
  assert.match(show("overview"), /<p class="sam-eyebrow">The hub · 0 of 6 realms read<\/p>/);
});

// @req UX-2 UI-9 UI-18
test("samsara keeps Classic's parts: the open Why?, extras, the lens note, the coach line, an empty lens", () => {
  const why = show("code", { ...DL, metric: "dora.leadTime" });
  assert.match(why, /id="why-panel"/);
  assert.match(why, /<div class="num sam-bead s-good open" data-metric="dora\.leadTime"[\s\S]*?aria-expanded="true"/);
  assert.match(show("overview", { coachLine: "You named files in 9 of 10 prompts." }), /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts\.<\/a><\/p>/);
  assert.match(show("overview"), /<div class="sam-turns">[^]*class="brief-cards"/, "Overview's extras are the briefing, its turns beside the wheel (OVER-1)");
  assert.match(show("code", { ...DL, product: "codex" }), /lens-note/);
  assert.match(show("code", { ...DL, details: true }), /aria-expanded="true" aria-controls="det-code">Hide details/);
  assert.doesNotMatch(show("practices"), /data-act="details"/, "Practices shows its cards without a toggle");
  const none = show("cost", { product: "codex" }, { ...DATA, wit_tasks: { ...DATA.wit_tasks, totals: { ...DATA.wit_tasks.totals, tasks: 0 } } });
  assert.match(none, /No sessions for/);
});

// @req UX-2 UI-14
test("samsara escapes what it is given: labels, headlines and coach lines", () => {
  const html = show("overview", { coachLine: '<img src=x onerror="1">' });
  assert.doesNotMatch(html, /<img src=x/);
  const nav = P.nav([{ key: "cost", label: "<b>x</b>" }], {});
  assert.doesNotMatch(nav, /<b>x<\/b>/);
});

// @req UX-2 UI-9
test("samsara while loading: a quiet outline of the wheel, busy and labelled", () => {
  const html = show("code", DL, {});
  assert.match(html, /^<div class="sam" data-sam-view="code"><div class="sam-loading" role="status" aria-busy="true">/);
  assert.match(html, /<figure class="sam-wheel sam-ghost" aria-hidden="true"/);
  assert.equal(P.present("code", { ...viewModel("code", {}, { ...DL, defs: DEFS }) }, { view: "code", ...DL }).includes("Turning the wheel"), true);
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
  assert.equal(samGoHash("#code?pic=delivery&range=30d&metric=dora.leadTime&details=1&paradigm=samsara", "cost"), "#cost?range=30d&paradigm=samsara");
  // Delivery is Code's View: turning to it names the View, and off it to the Code realm is the Map.
  assert.equal(samGoHash("#cost?range=30d", "code", "delivery"), "#code?range=30d&pic=delivery");
  assert.equal(samGoHash("#code?pic=delivery&range=30d", "code"), "#code?range=30d");
  assert.equal(samGoHash("#code?pic=tests&range=30d", "code"), "#code?range=30d&pic=tests", "another View is kept");
  // Practices › Tools is a split realm too (its Products and Machine with it): off it to the Practices realm is By practice.
  assert.equal(samGoHash("#practices?pic=tools&range=30d", "practices"), "#practices?range=30d");
  assert.equal(samGoHash("#practices?pic=machine&range=30d", "practices"), "#practices?range=30d", "Machine stands in the Tools realm");
  assert.deepEqual([samRealmKey("code", "delivery"), samRealmKey("code", "tests"), samRealmKey("cost", "delivery")], ["code:delivery", "code", "cost"]);
  assert.equal(samGoHash("", "code"), "#code");
  assert.equal(samGoHash("#improvements?range=30d", "improvements", "trials"), "#improvements?range=30d&pic=trials", "a quarter of the next turn opens its View");
  assert.equal(samTurnDir("code:delivery", "code"), "fwd");
  assert.equal(samTurnDir("code", "code:delivery"), "back");
  assert.equal(samTurnDir("glossary", "overview"), "fwd", "the wheel wraps forward");
  assert.equal(samTurnDir("overview", "glossary"), "back");
  assert.equal(samTurnDir("code:delivery", "code:delivery"), null);
  assert.equal(samTurnDir("bogus", "code:delivery"), null);
  // Where each view puts the wheel: a realm's sixth (the hub and the rim keep Delivery at the top), the next turn's half.
  assert.deepEqual(samRingAt("code:delivery"), { ring: "realms", deg: 0 });
  assert.deepEqual(samRingAt("practices:tools"), { ring: "realms", deg: 240 });
  assert.deepEqual(samRingAt("coach"), { ring: "realms", deg: 300 });
  assert.equal(samTurnDir("practices", "practices:tools"), "fwd", "By practice to Tools turns a sixth on");
  assert.equal(samTurnDir("practices:tools", "coach"), "fwd");
  assert.deepEqual(samRingAt("overview"), { ring: "realms", deg: 0 });
  assert.deepEqual(samRingAt("glossary"), { ring: "realms", deg: 0 });
  assert.deepEqual(samRingAt("improvements"), { ring: "next", deg: 0 });
  // The angle a new wheel starts at so it picks up where the old one stood, the short way round.
  assert.equal(samTurnFrom("code:delivery", "code"), 60, "Code stood a sixth clockwise");
  assert.equal(samTurnFrom("code", "code:delivery"), -60);
  assert.equal(samTurnFrom("cost", "practices:tools"), 120, "two realms on: two sixths, not one");
  assert.equal(samTurnFrom("code:delivery", "coach"), -60, "the short way round");
  assert.equal(samTurnFrom("code:delivery", "practices"), -180, "half a turn either way");
  assert.equal(samTurnFrom("overview", "code:delivery"), 0, "Delivery is already at the top: nothing turns");
  assert.equal(samTurnFrom("glossary", "overview"), 0);
  assert.equal(samTurnFrom("overview", "code"), 60);
  assert.equal(samTurnFrom("coach", "improvements"), 60, "onto the next turn's wheel: a sixth forward");
  assert.equal(samTurnFrom("improvements", "coach"), -60, "and back");
  assert.equal(samTurnFrom("code:delivery", "code:delivery"), 0);
  assert.equal(samTurnFrom("bogus", "code:delivery"), 0);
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
type Anim = { on: string; frames: any[]; duration: number; easing: string; currentTime: number; cancelled: boolean; cancel(): void };
/**
 * A tiny stand-in for the page: listeners, a clock, reduced motion, a MutationObserver, the range
 * buttons and the wheels on the page. render(view) replaces a view's wheel as the shell's
 * innerHTML does (the old node leaves the page, a new one arrives) and tells the observer.
 */
function fakePage(paradigm = "samsara") {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  const timers: (() => void)[] = [];
  const rootData: Record<string, string> = { paradigm };
  const clicked: string[] = [];
  const anims: Anim[] = [];
  const clock = { now: 1000, reduced: false };
  let observer: { cb: () => void; on: boolean } | null = null;
  const animatable = (on: string) => ({
    animate: (frames: any[], o: { duration: number; easing: string }) => {
      const a: Anim = { on, frames, duration: o.duration, easing: o.easing, currentTime: 0, cancelled: false, cancel: () => { a.cancelled = true; } };
      anims.push(a);
      return a;
    },
  });
  const wheels: any[] = [];
  const makeWheel = (view: string) => {
    const style: Record<string, string> = {};
    const answers = [animatable(`${view} answer`), animatable(`${view} beads`)];
    const w = {
      dataset: { samWheel: view },
      isConnected: true,
      style: { setProperty: (k: string, v: string) => { style[k] = v; }, removeProperty: (k: string) => { delete style[k]; } },
      classList: { add: (c: string) => { style[`class:${c}`] = "1"; }, remove: (...cs: string[]) => { for (const c of cs) delete style[`class:${c}`]; } },
      querySelector: (sel: string) => (sel === "svg" ? { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) } : sel === ".sam-rot" ? animatable(`${view} rot`) : sel === ".sam-rim" ? animatable(`${view} rim`) : null),
      closest: (sel: string) => (sel === ".sam" ? { querySelectorAll: (q: string) => (q === ".sam-answer, .sam-beads" ? answers : []) } : null),
      getAnimations: (o: { subtree: boolean }) => (o.subtree ? anims.filter((a) => a.on.startsWith(`${view} `) && !a.cancelled) : []),
      held: style,
    };
    return w;
  };
  /** The shell re-renders a view: its wheel is a new node. */
  const render = (view: string) => {
    const i = wheels.findIndex((w) => w.dataset.samWheel === view);
    if (i >= 0) wheels.splice(i, 1)[0].isConnected = false;
    const w = makeWheel(view);
    wheels.push(w);
    if (observer?.on) observer.cb();
    return w;
  };
  const pressed = { dataset: { r: "7d" } };
  const off = (k: string, f: any) => { listeners[k] = (listeners[k] ?? []).filter((g) => g !== f); };
  const doc = {
    documentElement: { dataset: rootData },
    addEventListener: (k: string, f: any) => (listeners[k] ??= []).push(f),
    removeEventListener: (k: string, f: any) => off(k, f),
    querySelectorAll: (sel: string) => (sel === "[data-sam-wheel]" ? [...wheels] : []),
    querySelector: (sel: string) => {
      if (sel === "#ranges [aria-pressed=true]") return pressed.dataset.r ? pressed : null;
      const w = sel.match(/^\[data-sam-wheel="(.+)"\]$/);
      if (w) return wheels.find((x) => x.dataset.samWheel === w[1]) ?? null;
      const m = sel.match(/^#ranges \[data-r="(.+)"\]$/);
      // A range button's click goes through the page's click listeners, as a real one does: only a click nobody swallowed counts.
      return m ? { click: () => { let eaten = false; fire("click", { target: target({}), preventDefault: () => { eaten = true; }, stopPropagation: () => {} }); if (!eaten) clicked.push(m[1]!); } } : null;
    },
  };
  const win = {
    location: { hash: "#code?pic=delivery&range=30d&paradigm=samsara" },
    addEventListener: (k: string, f: any) => (listeners[`win:${k}`] ??= []).push(f),
    removeEventListener: (k: string, f: any) => off(`win:${k}`, f),
    setTimeout: (f: () => void) => { timers.push(f); return timers.length; },
    clearTimeout: () => {},
    performance: { now: () => clock.now },
    matchMedia: (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" && clock.reduced }),
    MutationObserver: class {
      constructor(cb: () => void) { observer = { cb, on: false }; }
      observe(target: unknown, o: { childList: boolean; subtree: boolean }) { assert.equal(target, doc.documentElement); assert.deepEqual(o, { childList: true, subtree: true }); observer!.on = true; }
      disconnect() { observer!.on = false; }
    },
  };
  const fire = (k: string, e: any = {}) => { for (const f of listeners[k] ?? []) f(e); };
  const target = (match: Record<string, any>) => ({ closest: (sel: string) => match[sel] ?? null });
  const live = () => Object.values(listeners).reduce((n, fs) => n + fs.length, 0) + (observer?.on ? 1 : 0);
  /** Goes to a hash as the shell does: it renders the new view first, then the paradigm hears the hashchange. */
  const go = (hash: string, renderFirst = true) => {
    win.location.hash = hash;
    const h = parseHash(hash);
    if (renderFirst) render(samRealmKey(h.view, h.pic));
    fire("win:hashchange");
  };
  const wheel = render("code:delivery");
  return { doc, win, fire, target, wheel, wheels, render, go, anims, clock, rootData, clicked, timers, pressed, live };
}
/** The turn's angles, as "from→to", for what is animated on `on`. */
const turns = (anims: Anim[], on: string) => anims.filter((a) => a.on === on).map((a) => `${a.frames[0].transform}→${a.frames[1].transform}@${a.currentTime}`);

// @req UX-6 UX-4 UI-13
test("samsara turn: the wheel starts where the old one stood and eases to rest on one clock, so a re-render mid-turn, early or late, never restarts or drops it", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  // Delivery to Cost by a tab: the new wheel starts two sixths round, where Cost stood, and the answer rises.
  p.go("#cost?paradigm=samsara");
  assert.deepEqual(turns(p.anims, "cost rot"), ["rotate(120deg)→rotate(0deg)@0"]);
  assert.deepEqual(turns(p.anims, "cost rim"), [], "the whole wheel turns: the rim turns in it, with no turn of its own");
  const rot = p.anims.find((a) => a.on === "cost rot")!;
  assert.equal(rot.duration, SAM_TURN_MS);
  assert.match(rot.easing, /^cubic-bezier\(/);
  assert.deepEqual(p.anims.filter((a) => a.on.startsWith("cost a") || a.on.startsWith("cost b")).map((a) => `${a.on} ${a.frames[0].opacity}→${a.frames[1].opacity}`), ["cost answer 0→1", "cost beads 0→1"]);
  // Data arrives 300 ms in and the shell re-renders: the new node picks the turn up at 300 ms, not from the start.
  p.clock.now += 300;
  p.render("cost");
  assert.deepEqual(turns(p.anims, "cost rot"), ["rotate(120deg)→rotate(0deg)@0", "rotate(120deg)→rotate(0deg)@300"]);
  // A Why? or details on the same view is not a turn; a re-render of another view is left alone.
  p.go("#cost?metric=x&paradigm=samsara");
  p.render("code");
  assert.equal(p.anims.filter((a) => a.on === "cost rot").length, 3, "the same-view re-render carries on the same turn");
  assert.equal(p.anims.filter((a) => a.on.startsWith("code")).length, 0);
  // Late in the turn, 850 ms in, a re-render still carries it on from there: it never drops to rest before the turn's time.
  p.clock.now += 550;
  p.render("cost");
  assert.deepEqual(turns(p.anims, "cost rot").at(-1), "rotate(120deg)→rotate(0deg)@850");
  // Once the turn is over, a live refresh (the ten-second re-read) plays nothing: no replay, no snap.
  p.clock.now += SAM_TURN_MS;
  p.render("cost");
  p.render("cost");
  assert.equal(p.anims.filter((a) => a.on === "cost rot").length, 4);
  // A view whose numbers are still loading: the turn waits for its wheel, then starts from the top of its clock.
  // Practices › Tools is the Tools realm, two sixths on from Cost: the Practices wheel turns from there.
  p.go("#practices?pic=tools&paradigm=samsara", false);
  p.clock.now += 5000;
  p.render("practices:tools");
  assert.deepEqual(turns(p.anims, "practices:tools rot"), ["rotate(120deg)→rotate(0deg)@0"]);
  // Tools to Machine stays in the Tools realm: no turn; By practice is the realm before it, a sixth back.
  p.clock.now += SAM_TURN_MS;
  p.go("#practices?pic=machine&paradigm=samsara", false);
  p.render("practices:tools");
  assert.equal(turns(p.anims, "practices:tools rot").length, 1, "the same realm: nothing turns");
  p.go("#practices?paradigm=samsara", false);
  p.render("practices");
  assert.deepEqual(turns(p.anims, "practices rot"), ["rotate(-60deg)→rotate(0deg)@0"], "By practice's wheel turns on from the Tools realm");
  // Overview to Delivery: Delivery is already at the top, so nothing turns, but the answer still rises.
  p.go("#overview?paradigm=samsara");
  p.clock.now += SAM_TURN_MS;
  const before = p.anims.length;
  p.go("#code?pic=delivery&paradigm=samsara");
  assert.deepEqual(p.anims.slice(before).map((a) => a.on), ["code:delivery answer", "code:delivery beads"]);
  // Under reduced motion nothing animates and the state is instant.
  p.clock.reduced = true;
  p.go("#code?paradigm=samsara");
  p.render("code");
  assert.equal(p.anims.filter((a) => a.on.startsWith("code ")).length, 0);
  dispose();
});

// @req UX-6 UX-4 UI-13
test("samsara wiring: turning links keep the scope; once disposed nothing happens", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  // A turning link keeps range and design.
  let prevented = false;
  const link = { dataset: { samGo: "cost" } };
  p.win.location.hash = "#code?range=90d&details=1&paradigm=samsara";
  p.fire("click", { target: p.target({ "a[data-sam-go]": link }), preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
  assert.equal(p.win.location.hash, "#cost?range=90d&paradigm=samsara");
  // Not a turning link, or no closest() (a text node): left alone.
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("left alone") });
  p.fire("click", { target: {}, preventDefault: () => assert.fail("left alone") });
  // Switched away (disposed): no turn, links left to the browser.
  dispose();
  assert.equal(p.live(), 0, "every listener and the observer removed");
  p.go("#code");
  assert.equal(p.anims.length, 0);
  p.fire("click", { target: p.target({ "a[data-sam-go]": link }), preventDefault: () => assert.fail("classic links are the browser's") });
  assert.equal(p.rootData.samTurn, undefined, "no mark on the page");
});

// @req UX-6 UX-4 UI-13
test("samsara wiring: dragging the realms turns the view, dragging the rim turns the range, a short drag is a click", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  const at = (x: number, y: number, extra: Record<string, any> = {}) => ({ clientX: x, clientY: y, target: p.target({ "[data-sam-wheel]": p.wheels.at(-1) }), ...extra });
  // Not on the wheel, or no drag under way: nothing.
  p.fire("pointerdown", { clientX: 0, clientY: 0, target: p.target({}) });
  p.fire("pointermove", at(10, 10));
  p.fire("pointerup", at(10, 10));
  assert.deepEqual(p.wheel.held, {});
  // Realms: from the top (100, 30) a sixth of a turn clockwise (160.62, 65): one realm back.
  p.win.location.hash = "#code?pic=delivery&range=30d&paradigm=samsara";
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(160.62, 65));
  assert.equal(p.wheel.held["--sam-drag"], "60deg");
  assert.equal(p.wheel.held["class:sam-dragging"], "1");
  let swallowed = false;
  p.fire("pointerup", at(160.62, 65));
  assert.equal(p.win.location.hash, "#coach?range=30d&paradigm=samsara", "Delivery turned back one: coach, the last realm");
  assert.equal(p.wheel.held["--sam-drag"], "60deg", "the old wheel holds where it was let go until the new one is shown (no snap back)");
  p.render("coach");
  p.fire("win:hashchange");
  assert.deepEqual(p.wheel.held, {}, "then lets go");
  assert.deepEqual(turns(p.anims, "coach rot"), [], "Coach was let go right at the top: the new wheel starts there, nothing left to turn, no jump");
  assert.deepEqual(p.anims.map((a) => a.on), ["coach answer", "coach beads"], "the answer still rises");
  p.fire("click", { target: p.target({}), preventDefault: () => { swallowed = true; }, stopPropagation: () => {} });
  assert.ok(swallowed, "the click that ends a drag does not also follow a link");
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("only one click swallowed") });
  // Rim: near the edge, a sixth of a turn anticlockwise shortens the range by two, and the rim eases back from where it was let go.
  p.clock.now += SAM_TURN_MS;
  p.render("coach");
  const coach = p.wheels.at(-1);
  p.fire("pointerdown", at(100, 2));
  p.fire("pointermove", at(15.13, 51));
  assert.equal(coach.held["class:sam-dragging-rim"], "1");
  p.fire("pointerup", at(15.13, 51));
  assert.deepEqual(p.clicked, ["1h"]);
  assert.deepEqual(coach.held, {});
  assert.deepEqual(turns(p.anims, "coach rim"), ["rotate(-60deg)→rotate(0deg)@0"]);
  assert.deepEqual(turns(p.anims, "coach rot"), [], "the rim alone eases back: the realms stay put");
  for (const t of p.timers.splice(0)) t();
  // A short drag is a click: nothing turns.
  p.clock.now += SAM_TURN_MS;
  const before = p.win.location.hash;
  const n = p.anims.length;
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(101, 30));
  p.fire("pointerup", at(101, 30));
  assert.equal(p.win.location.hash, before);
  assert.equal(p.anims.length, n);
  p.fire("click", { target: p.target({}), preventDefault: () => assert.fail("a click after no drag is a click") });
  // A drag shorter than half a realm turns nothing, is still not a click, and eases back rather than snapping.
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(110, 31));
  p.fire("pointerup", at(110, 31));
  assert.equal(p.win.location.hash, before);
  assert.deepEqual(turns(p.anims, "coach rot").at(-1), "rotate(8.2deg)→rotate(0deg)@0");
  assert.deepEqual(turns(p.anims, "coach rim"), ["rotate(-60deg)→rotate(0deg)@0"], "a short drag of the realms leaves the rim alone");
  p.fire("click", { target: p.target({}), preventDefault: () => {}, stopPropagation: () => {} });
  // A live re-render in the middle of a drag: the new wheel takes the drag over where it stood.
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(160.62, 65));
  p.render("code:delivery");
  const fresh = p.render("coach");
  assert.equal(fresh.held["--sam-drag"], "60deg", "the drag carries on on the new node");
  p.fire("pointercancel", at(160.62, 65));
  assert.deepEqual(fresh.held, {});
  // Pressing on the wheel mid-turn stops the turn there, so the drag and the turn never fight.
  p.go("#code?paradigm=samsara");
  const q = p.wheels.at(-1);
  assert.ok(q.getAnimations({ subtree: true }).length > 0);
  p.fire("pointerdown", at(100, 30));
  assert.equal(q.getAnimations({ subtree: true }).length, 0, "the turn is cancelled");
  p.fire("pointerup", at(100, 30));
  p.render("code");
  assert.equal(p.anims.filter((a) => a.on === "code rot").length, 1, "and does not come back on the next render");
  // A drag with no wheel to take it over (the view is loading): it ends on the old node.
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(160.62, 65));
  q.isConnected = false;
  p.wheels.splice(p.wheels.indexOf(q), 1);
  p.render("code:delivery");
  p.fire("pointerup", at(160.62, 65));
  assert.equal(p.win.location.hash, "#code?paradigm=samsara&pic=delivery", "code turned back one: Delivery");
  // From a view off the realms (Overview), dragging starts from Delivery.
  p.render("overview");
  p.win.location.hash = "#overview?paradigm=samsara";
  p.fire("win:hashchange");
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(30, 100));
  p.fire("pointerup", at(30, 100));
  assert.equal(p.win.location.hash, "#code?paradigm=samsara");
  // No range pressed: the rim reads 7 days.
  for (const t of p.timers.splice(0)) t();
  p.pressed.dataset.r = undefined as any;
  p.fire("pointerdown", at(100, 2));
  p.fire("pointermove", at(198, 100));
  p.fire("pointerup", at(198, 100));
  assert.deepEqual(p.clicked, ["1h", "all"]);
  // Switched away: the wheel is not there to drag, and a held wheel is let go.
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(170, 100));
  p.fire("pointerup", at(170, 100));
  const left = p.wheels.at(-1);
  assert.ok(left.held["--sam-drag"], "held until the hashchange");
  dispose();
  assert.deepEqual(left.held, {}, "dispose lets it go");
  p.fire("pointerdown", at(100, 30));
  p.fire("pointermove", at(170, 100));
  assert.equal(p.wheels.at(-1).held["--sam-drag"], undefined);
  // The swallow lasts one task: a later click is a click again.
  for (const t of p.timers.splice(0)) t();
});

// @req UX-6 UX-4
test("samsara mounts its wiring and disposes it whole: no listener, no observer and no turn outlive it", () => {
  const p = fakePage();
  const dispose = samMount(p.doc, p.win);
  assert.equal(p.live(), 7, "hashchange on the window; click, pointerdown, pointermove, pointerup and pointercancel on the page; the observer");
  p.go("#code?paradigm=samsara", false);
  dispose();
  assert.equal(p.live(), 0);
  p.render("code");
  assert.equal(p.anims.length, 0, "the pending turn goes with it");
  dispose();
  assert.equal(p.live(), 0, "disposing twice is harmless");
  assert.equal(typeof P.nav(VIEWS, {}), "string");
});

// @req UX-6 UX-4
test("samsara wires a page with no MutationObserver too: the turn plays on the wheel already shown", () => {
  const p = fakePage();
  delete (p.win as any).MutationObserver;
  const dispose = samMount(p.doc, p.win);
  assert.equal(p.live(), 6, "the listeners, no observer");
  p.go("#code?paradigm=samsara");
  assert.deepEqual(turns(p.anims, "code rot"), ["rotate(60deg)→rotate(0deg)@0"]);
  dispose();
  assert.equal(p.live(), 0);
});

// @req UX-12
test("a realm that stands for some of a view's Views is one SAM_SPLITS entry: its key, link, name and place in the list all read it", () => {
  assert.deepEqual([samRealmKey("practices", "products"), samRealmKey("practices", "cards"), samRealmKey("practices"), samHref("practices:tools"), samLabel("practices:tools"), samHref("cost"), samLabel("cost")], ["practices:tools", "practices", "practices", "#practices?pic=tools", "Practices › Tools", "#cost", "Cost"]);
  SAM_SPLITS.push({ view: "improvements", pic: "trials", pics: ["trials"], label: "Improvements › Trials" });
  try {
    assert.deepEqual([samRealmKey("improvements", "trials"), samRealmKey("improvements", "next"), samHref("improvements:trials"), samLabel("improvements:trials")], ["improvements:trials", "improvements", "#improvements?pic=trials", "Improvements › Trials"]);
    const list = samList();
    assert.equal(list[list.indexOf("improvements") + 1], "improvements:trials", "listed after its view");
  } finally {
    SAM_SPLITS.pop();
  }
});
