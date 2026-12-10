// The Hybrid paradigm ("verdict, then evidence", docs/hybrid-design.md): an answer line whose verdict
// is capped by how many of its numbers can be judged, key numbers on one shared worse-to-better
// bullet scale with a certainty mark, the level dial, the Pulse on Overview twinned by a ranked
// list, a quantile dotplot where a number carries an interval, and a table-and-method twin at
// level 4 written from the same rows as the charts. Pure functions over the shared view model.
import assert from "node:assert/strict";
import { test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { hybBandScale, hybDescribe, hybridParadigm, hybRow, hybVerdict } from "../web/src/paradigms/hybrid.js";
import { DATA, DEFS, NOW, SUMMARY_VIEWS } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = hybridParadigm as any;
const row = (n: any, d: any) => hybRow(n, d) as any;
const ctxOf = (view: string, s: Record<string, any> = {}) => ({ canApply: true, discover: { dismissed: [], scanning: false, now: NOW }, coachLine: null, ...s, defs: DEFS, view });
const model = (view: string, s: Record<string, any> = {}) => viewModel(view, DATA, ctxOf(view, s));
const render = (view: string, s: Record<string, any> = {}) => presentView(P, view, DATA, DEFS, ctxOf(view, s));
const def = (id: string) => DEFS.find((d) => d.id === id);
/** A key number as the view model gives it. */
const num = (id: string, value: any, display: string, verdict = "unknown", extra: Record<string, any> = {}) => ({ id, label: def(id)?.name ?? id, value, display, unit: def(id)?.unit ?? null, verdict, trend: null, why: "", open: false, ...extra });
/** A whole view model with these key numbers. */
const synth = (view: string, keyNumbers: any[], extra: Record<string, any> = {}) => ({ view, label: view, question: "?", loading: false, headline: "A headline.", lens: "", coachLine: null, keyNumbers, why: { metric: null, html: "" }, details: { open: false, toggle: true, sections: [] }, actions: [], extraHtml: "", metrics: keyNumbers.map((n) => n.id), ...extra });

/** WCAG 2.x contrast between two #rrggbb colours. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

// @req UX-5 UI-13
test("hybrid tokens: computed contrast passes AA in light and dark (text 4.5:1, graphics, control borders and focus 3:1)", () => {
  for (const mode of ["light", "dark"] as const) {
    const t = P.tokens[mode] as Record<string, string>;
    for (const v of Object.values(t)) assert.match(v, /^#[0-9a-f]{6}$/i, `${mode}: tokens are plain hex, so they are checkable`);
    for (const bg of ["--bg", "--surface"]) {
      for (const fg of ["--ink", "--ink-2", "--muted", "--new", "--hyb-accent", "--ok", "--part", "--miss", "--hyb-nodiff"]) assert.ok(contrast(t[fg]!, t[bg]!) >= 4.5, `${mode} ${fg} on ${bg}: ${contrast(t[fg]!, t[bg]!).toFixed(2)}`);
      for (const fg of ["--hyb-line-strong", "--new"]) assert.ok(contrast(t[fg]!, t[bg]!) >= 3, `${mode} ${fg} on ${bg}`);
    }
    for (const [fg, bg] of [["--ok", "--ok-bg"], ["--part", "--part-bg"], ["--miss", "--miss-bg"], ["--hyb-on-accent", "--hyb-accent"], ["--ink", "--code-bg"], ["--muted", "--code-bg"], ["--run", "--run-bg"]]) assert.ok(contrast(t[fg!]!, t[bg!]!) >= 4.5, `${mode} ${fg} on ${bg}: ${contrast(t[fg!]!, t[bg!]!).toFixed(2)}`);
  }
  assert.equal(contrast("#ffffff", "#000000").toFixed(1), "21.0", "the checker itself");
});

// @req UX-8 UX-5 UI-13
test("hybrid CSS is scoped to data-paradigm=hybrid, animates only under no-preference, and hides no parity element", () => {
  const css = P.css as string;
  const sels = [...css.replace(/@media[^{]+\{/g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1]!.trim()).filter(Boolean);
  assert.ok(sels.length > 40, "a real stylesheet");
  for (const s of sels) for (const part of s.split(",")) assert.ok(part.trim().startsWith(':root[data-paradigm="hybrid"]'), `unscoped: ${part}`);
  // Motion only where the user has not asked for less: every transition or animation sits in a no-preference block.
  const outside = css.replace(/@media \(prefers-reduced-motion:no-preference\)\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  assert.doesNotMatch(outside, /transition|animation/, "motion outside @media (prefers-reduced-motion:no-preference)");
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)/);
  assert.doesNotMatch(css, /@keyframes/, "no entrance animations: a live refresh re-renders, so they would replay");
  assert.match(css, /@media \(max-width:760px\)\{[^@]*\.hyb-pulse\{display:none\}/, "on a narrow screen (360 px included) the Pulse gives way to its ranked list");
  assert.match(css, /@media \(forced-colors:active\)/, "marks fall back to system colours");
  assert.doesNotThrow(() => cssFor(P));
});

// @req UX-2 UI-9 UI-13
test("the answer line: the headline as a polite live region, a verdict chip (glyph and word) and the evidence it rests on", () => {
  const html = render("flow");
  assert.match(html, /<p class="headline hyb-answer" aria-live="polite">Delivery: change failure rate needs attention at 20%; lead time for changes rose 300% lately\.<\/p>/);
  assert.match(html, /<span class="hyb-chip hyb-c-bad"><svg class="hyb-g hyb-g-bad"[^>]*aria-hidden="true"[^>]*>.*?<\/svg>Needs attention<\/span>/);
  assert.match(html, /Evidence: 3 of 4 judged against a band/);
  assert.match(render("quality"), /hyb-c-bad/);
  assert.match(render("setup"), /<span class="hyb-chip hyb-c-unknown">.*?Read in context<\/span>/, "nothing on Setup has a band: no verdict is claimed");
  assert.match(render("setup"), /Evidence: 0 of 4 judged against a band/);
  assert.match(render("cost"), /Evidence: 2 of 4 judged against a band · 3 estimates/);
  assert.match(render("coach"), /1 without data/);
  assert.match(render("overview", { coachLine: "You named files in 9 of 10 prompts." }), /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts\.<\/a><\/p>/);
  assert.doesNotMatch(render("overview"), /coach-line/);
});

// @req UX-2 UI-9
test("the verdict is capped by its evidence: On track needs two measured numbers judged good; half without data is Too early, shown as progress", () => {
  const g = (id: string) => num(id, 0.9, "90%", "good");
  assert.deepEqual(pick(hybVerdict([g("coverage.lines"), g("tokens.cacheHitRate")], DEFS)), { state: "good", word: "On track", have: 2, total: 2 });
  assert.equal(hybVerdict([g("coverage.lines"), num("hooks.runs", 3, "3")], DEFS).word, "On track so far", "one judged number is not enough to call it");
  assert.equal(hybVerdict([g("coverage.lines"), num("model.avoidable", 0.5, "$0.50", "good")], DEFS).word, "On track so far", "an estimate does not firm it up");
  assert.equal(hybVerdict([num("coverage.lines", 0.7, "70%", "warn"), g("tokens.cacheHitRate")], DEFS).word, "Worth a look");
  assert.deepEqual(pick(hybVerdict([g("coverage.lines"), num("tests.flaky", null, "–"), num("tests.failingShare", null, "–")], DEFS)), { state: "none", word: "Too early to say", have: 1, total: 3 });
  assert.equal(hybVerdict([], DEFS).word, "Read in context");
  const rising = num("cost.estimated", 9, "$9.00", "unknown", { trend: { dir: "up", pct: 1, status: "bad", arrow: "↑" } });
  assert.deepEqual(pick(hybVerdict([g("coverage.lines"), g("tokens.cacheHitRate"), rising], DEFS)), { state: "warn", word: "Worth a look", have: 3, total: 3 }, "a number with no band moving the wrong way is worth a look, as the headline says");
  assert.match(render("cost"), /hyb-chip hyb-c-bad/);
  const early = hybridParadigm.present("quality", synth("quality", [g("coverage.lines"), num("tests.flaky", null, "–"), num("tests.failingShare", null, "–")]), ctxOf("quality")) as string;
  assert.match(early, /hyb-c-none/);
  assert.match(early, /<svg class="hyb-progress" viewBox="0 0 200 10" role="img" aria-label="1 of 3 key numbers have data so far">/);
});
const pick = (v: any) => ({ state: v.state, word: v.word, have: v.have, total: v.total });

// @req UX-2 UI-9 UI-13
test("key-number tiles: Why? and ⓘ per number, the state in glyph and word, trend in words, and a certainty mark with pips", () => {
  const html = render("flow");
  for (const id of ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"]) {
    const dash = id.replace(/\./g, "-");
    assert.match(html, new RegExp(`<li class="hyb-tile s-\\w+" data-metric="${id}" id="m-${dash}">`), id);
    assert.match(html, new RegExp(`<button type="button" class="hyb-num" id="hyb-why-flow-${dash}" data-act="why" data-metric="${id}" aria-expanded="false" aria-controls="why-panel">`), id);
    assert.match(html, new RegExp(`<button type="button" class="info" data-act="info" data-metric="${id}" aria-haspopup="dialog" aria-label="What is [^"]+\\?">ⓘ</button>`), id);
  }
  assert.match(html, /<span class="hyb-state"><svg class="hyb-g hyb-g-bad"[^>]*>.*?<\/svg>Bad<\/span>/);
  assert.match(html, /<span class="hyb-trend t-bad"><span aria-hidden="true">↑<\/span> up 300%<\/span>/);
  assert.match(html, /<span class="hyb-trend t-unknown"><span aria-hidden="true">→<\/span> steady<\/span>/);
  assert.match(html, /<span class="hyb-cert"><span class="hyb-pips" aria-hidden="true">(<i class="hyb-pip on"><\/i>){3}<\/span>Measured<\/span>/);
  assert.match(render("discover"), /(<i class="hyb-pip on"><\/i>){2}<i class="hyb-pip"><\/i><\/span>Estimate<\/span>/, "≈ is an estimate");
  assert.match(render("coach"), /(<i class="hyb-pip"><\/i>){3}<\/span>No data yet<\/span>/);
  assert.match(render("flow", { metric: "dora.leadTime" }), /class="hyb-tile s-good open"[^>]*>\s*<button[^>]*aria-expanded="true"/, "the open Why? is marked on its tile");
  const sharp = hybridParadigm.present("cost", synth("cost", [num("cost.estimated", 9, "$9.00", "unknown", { trend: { dir: "down", pct: -4, status: "good", arrow: "↓" } })]), ctxOf("cost")) as string;
  assert.match(sharp, /↓<\/span> down sharply/);
});

// @req UX-2 UI-9
test("certainty: Calibrating is Early with a progress bullet, a missing number is No data yet, estimates and counts by their definitions", () => {
  const cal = row(num("coach.promptScore", null, "Calibrating 3/10"), def("coach.promptScore"));
  assert.equal(cal.cert.word, "Early");
  assert.equal(cal.mark.kind, "progress");
  assert.equal(hybDescribe(cal), "Prompt score: Calibrating 3/10; no data yet; 3 of 10 so far; early.");
  const tile = hybridParadigm.present("coach", synth("coach", [num("coach.promptScore", null, "Calibrating 3/10")]), ctxOf("coach")) as string;
  assert.match(tile, /<rect class="hyb-pg-track" x="1" y="5" width="198" height="10" rx="5"\/><rect class="hyb-mk" x="0" y="7" width="60" height="6"\/>/, "a dashed progress bullet: the state looks like progress, not failure");
  assert.match(tile, /<span class="hyb-trend">3 of 10 so far<\/span>/);
  assert.equal(row(num("tests.flaky", null, "–"), def("tests.flaky")).cert.word, "No data yet");
  assert.equal(row(num("cost.perTask", 0.4, "$0.40"), def("cost.perTask")).cert.word, "Estimate");
  assert.equal(row(num("hooks.runs", 3, "3"), def("hooks.runs")).cert.word, "Measured");
  assert.equal(row(num("hooks.runs", 3, "3"), undefined).cert.word, "Measured", "a number with no definition still renders");
  assert.equal(row(num("guardrails.ok", false, "Broken", "bad"), def("guardrails.ok")).mark, null, "a yes/no status has no scale to draw");
});

// @req UX-2 UI-9
test("one shared bullet scale: bands from worse (left) to better (right), the target where good starts, log steps for bands a decade apart", () => {
  const cov = hybBandScale(def("coverage.lines"));
  assert.deepEqual([cov.regions, cov.target, cov.goodAt], [3, 2 / 3, 0.8]);
  assert.deepEqual([0.6, 0.8, 0.7, 0, 1].map((v) => +cov.pos(v).toFixed(4)), [0.3333, 0.6667, 0.5, 0, 1]);
  const fail = hybBandScale(def("tests.failingShare"));
  assert.ok(fail.pos(0) > fail.pos(0.05) && fail.pos(0.05) > fail.pos(0.2), "lower is better: smaller sits further right");
  const lead = hybBandScale(def("dora.leadTime"));
  assert.deepEqual([lead.regions, lead.target, lead.goodAt], [4, 0.5, 604_800_000]);
  assert.equal(+lead.pos(86_400_000).toFixed(4), 0.75, "elite starts three quarters along");
  assert.ok(Math.abs(lead.pos(Math.sqrt(86_400_000 * 604_800_000)) - 0.625) < 1e-9, "log steps: the geometric mean of two thresholds is halfway");
  const freq = hybBandScale(def("dora.deployFrequency"));
  assert.equal(freq.pos(0), 0, "nothing deployed sits at the far left");
  const html = render("flow");
  assert.match(html, /<svg class="hyb-mark" viewBox="0 0 200 20" preserveAspectRatio="none" role="img" aria-label="Change failure rate: 20%; bad; good at or below 10%; trend down 100%; measured\.">/);
  assert.match(html, /aria-label="Deploy frequency: 3\.5\/wk; good; good at or above 1\.0\/wk; trend steady; measured\."/, "per-week bands read in the unit shown");
  assert.match(html, /<rect class="hyb-r-bad" x="0" y="0" width="50" height="20"\/>/);
  assert.match(html, /<line class="hyb-tk" x1="100" y1="1" x2="100" y2="19"\/>/);
});

// @req UX-2 UI-9
test("other marks: part of a whole as segments, an unbanded share as a bar, nothing drawn for a bare count", () => {
  const parts = render("practices");
  assert.match(parts, /aria-label="Practices on: 3 of 10; read in context; measured\."/);
  assert.equal((parts.match(/class="hyb-seg on"/g) ?? []).length, 3);
  assert.equal((parts.match(/class="hyb-seg"/g) ?? []).length, 7);
  assert.match(parts, /aria-label="Practice adherence: 81%; read in context; measured\."[^>]*>.*?<rect class="hyb-mk" x="0" y="7" width="162" height="6"\/>/s);
  const big = row(num("practices.on", 30, "30 of 40"), def("practices.on"));
  assert.equal(big.mark.kind, "parts");
  const svg = hybridParadigm.present("practices", synth("practices", [num("practices.on", 30, "30 of 40")]), ctxOf("practices")) as string;
  assert.doesNotMatch(svg, /hyb-seg/, "too many parts to count: drawn as one bar");
  assert.match(svg, /<rect class="hyb-mk" x="0" y="7" width="150" height="6"\/>/);
  assert.doesNotMatch(render("setup"), /class="hyb-mark"[^>]*aria-label="Hook runs/, "a bare count has no scale: its trend says it");
});

// @req UX-8 UX-2 UI-9 UI-13
test("the level dial: four steps, the current one marked; 3 closes an open Why? (a number opens it), 4 toggles details", () => {
  const two = render("flow");
  assert.match(two, /<div class="hyb-dial" role="group" aria-label="Reading level, 2 of 4">/);
  assert.match(two, /<li><span class="hyb-step" aria-current="step"><b>2<\/b> Numbers<\/span><\/li>/);
  assert.match(two, /<li><span class="hyb-step"><b>3<\/b> Why\?<span class="sr">: choose a key number<\/span><\/span><\/li>/, "only the numbers open Why?: one Why? control per number");
  assert.equal((two.match(/data-act="why"/g) ?? []).length, 4);
  assert.match(two, /<button type="button" class="hyb-step" id="hyb-dial4-flow" data-act="details" aria-expanded="false" aria-controls="det-flow"><b>4<\/b> Details<\/button>/);
  const three = render("flow", { metric: "dora.leadTime" });
  assert.match(three, /aria-label="Reading level, 3 of 4"/);
  assert.match(three, /id="hyb-dial3-flow" data-act="close-why" aria-current="step"><b>3<\/b> Why\?<span class="sr">: close Lead time for changes<\/span>/);
  assert.match(three, /id="why-panel"/);
  assert.match(render("flow", { metric: "dora.timeToRestore" }), /<span class="sr">: close Time to restore<\/span>/, "a related metric's Why? is named from the registry");
  assert.match(hybridParadigm.present("flow", synth("flow", [num("x.y", 1, "1")]), ctxOf("flow", { metric: "q.z" })) as string, /: close q\.z</);
  const four = render("flow", { details: true });
  assert.match(four, /id="hyb-dial4-flow" data-act="details" aria-expanded="true" aria-controls="det-flow" aria-current="step">/);
  assert.match(four, /<button type="button" class="btn more hyb-more" id="hyb-more-flow" data-act="details" aria-expanded="true" aria-controls="det-flow">Hide details<\/button>/);
  const pr = render("practices");
  assert.match(pr, /<li><span class="hyb-step"><b>4<\/b> Details below<\/span><\/li>/, "Practices always shows its cards: no toggle");
  assert.doesNotMatch(pr, /data-act="details"/);
  assert.match(hybridParadigm.frame("flow", "<p>x</p>", ctxOf("flow", { details: true })), /^<div class="hyb" data-hyb-level="4"><p>x<\/p><\/div>$/);
  assert.match(hybridParadigm.frame("flow", "", ctxOf("flow", { metric: "a" })), /data-hyb-level="3"/);
  assert.match(hybridParadigm.frame("flow", "", ctxOf("flow")), /data-hyb-level="2"/);
});

// @req UX-8 UX-2 UI-9 UI-13
test("the Pulse: only on Overview, a radial of the numbers on a 0–100 scale, labelled, and twinned by the ranked list beside it", () => {
  const html = render("overview");
  assert.match(html, /<figure class="hyb-pulse"><svg viewBox="0 0 200 200" role="img" aria-label="Pulse: 2 of 4 key numbers on a 0 to 100 scale\. Health score 62 of 100, good from 80; Targets met 3 of 4\." aria-describedby="hyb-rank-overview">/);
  assert.match(html, /<ol class="hyb-tiles hyb-rank" id="hyb-rank-overview" aria-labelledby="hyb-n-overview">/);
  assert.match(html, /<h2 class="hyb-lh" id="hyb-n-overview">Key numbers, most urgent first<\/h2>/);
  const order = tags(html).filter((t) => t.name === "li" && attr(t, "data-metric")).map((t) => attr(t, "data-metric"));
  assert.deepEqual(order, ["health.score", "status.waiting", "status.running", "targets.met"], "needs a look, then read in context, in registry order");
  assert.equal((html.match(/class="hyb-ps on"/g) ?? []).length, 3, "three of four target segments filled");
  assert.match(html, /<text class="hyb-pc" x="100" y="104" text-anchor="middle">62<\/text>/);
  for (const v of SUMMARY_VIEWS.filter((x) => x !== "overview")) assert.doesNotMatch(render(v), /hyb-pulse/, v);
  assert.match(render("flow"), /<ul class="hyb-tiles" aria-labelledby="hyb-n-flow">/, "elsewhere tiles keep the registry order");
  const none = hybridParadigm.present("overview", synth("overview", [num("status.waiting", 2, "2"), num("status.running", 1, "1"), num("hooks.p95", 4, "4 ms")]), ctxOf("overview")) as string;
  assert.doesNotMatch(none, /hyb-pulse/, "nothing on a bounded scale: no radial, the list stands alone");
  const full = hybridParadigm.present("overview", synth("overview", [num("health.score", 100, "100", "good"), num("hints.followed", 0, "0%"), num("practices.adherence", 0.5, "50%")]), ctxOf("overview")) as string;
  assert.match(full, /Hints followed 0 of 100; Practice adherence 50 of 100; Health score 100 of 100, good from 80\./, "rings run most urgent first, outermost");
});

// @req UX-2 UI-9 UI-13
test("level 4: a table twin and the method, written from the same rows as the marks", () => {
  assert.doesNotMatch(render("flow"), /hyb-twin/, "not before level 4");
  const html = render("flow", { details: true });
  assert.match(html, /<section class="hyb-twin" aria-labelledby="hyb-tw-flow"><h2 id="hyb-tw-flow">Table and method<\/h2>/);
  assert.match(html, /<div class="hyb-tbl" role="region" aria-labelledby="hyb-tw-flow" tabindex="0"><table><caption>Flow: the key numbers above, as a table<\/caption>/);
  assert.match(html, /<tr><th scope="row">Change failure rate<\/th><td>20%<\/td><td>Bad<\/td><td>at or below 10%<\/td><td>down 100%<\/td><td>Measured<\/td><\/tr>/);
  assert.match(html, /<dt>Lead time for changes<\/dt><dd>[^<]+<span>Formula: <code>[^<]+<\/code><\/span><span>Source: [^<]+<\/span><\/dd>/);
  // Every mark's text and the table say the same values: one describe() over one row each.
  for (const n of model("flow").keyNumbers) assert.ok(html.includes(`<td>${n.display}</td>`), n.id);
  assert.doesNotMatch(render("practices"), /hyb-twin/, "Practices leads with its cards: the twin would only push its switches down");
  const bare = hybridParadigm.present("flow", synth("flow", [num("x.y", 1, "1")], { details: { open: true, toggle: true, sections: [] } }), { ...ctxOf("flow"), defs: [] }) as string;
  assert.match(bare, /<th scope="row">x\.y<\/th><td>1<\/td><td>Read in context<\/td><td>–<\/td><td>–<\/td>/, "no definition: dashes, never a crash");
  assert.doesNotMatch(bare, /<dt>/);
});

// @req UX-2 UI-9
test("level 3: a key number with an interval gets a 20-dot quantile dotplot, its range in words first", () => {
  const n = num("discover.value", 12, "≈$12.00/mo", "unknown", { open: true, interval: { lo: 4, hi: 20 } });
  const html = hybridParadigm.present("discover", synth("discover", [n], { why: { metric: "discover.value", html: '<section id="why-panel"></section>' } }), ctxOf("discover", { metric: "discover.value" })) as string;
  assert.match(html, /<figure class="hyb-dots"><figcaption>Probably between \$4\.00 and \$20\.00 \(about 80%\)\. The range describes the average, not any one session\.<\/figcaption><svg viewBox="0 0 200 \d+" role="img" aria-label="Quantile dotplot: 20 dots, each one in twenty of the likely values; about 80% of them lie between \$4\.00 and \$20\.00\.">/);
  assert.equal((html.match(/<circle class="hyb-dot"/g) ?? []).length, 20);
  assert.ok(html.indexOf("hyb-dots") < html.indexOf('id="why-panel"'), "range first, then the drivers");
  const q = { ...n, interval: { lo: 1, hi: 1, level: 0.9, quantiles: Array(20).fill(1) } };
  const same = hybridParadigm.present("discover", synth("discover", [q], { why: { metric: "discover.value", html: "" } }), ctxOf("discover", { metric: "discover.value" })) as string;
  assert.match(same, /\(about 90%\)/);
  assert.match(same, /viewBox="0 0 200 264"/, "twenty equal values stack in one column");
  assert.doesNotMatch(render("discover", { metric: "discover.value" }), /hyb-dots/, "the model gives no interval today: nothing invented");
});

// @req UX-2 UI-13
test("loading is a static skeleton sized like the page; the nav is one tab per view with an icon; text is escaped", () => {
  const sk = render("flow").length && (presentView(P, "flow", {}, DEFS, ctxOf("flow")) as string);
  assert.match(sk, /<div class="hyb-skel" aria-busy="true">/);
  assert.match(sk, /Reading your history/);
  const nav = P.nav(VIEWS, { view: "overview", defs: DEFS });
  assert.equal((nav.match(/role="tab"/g) ?? []).length, VIEWS.length);
  assert.match(nav, /<a href="#cost" role="tab" id="tab-cost" data-view="cost" aria-controls="panel-cost"><svg class="hyb-ico" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"[^>]*>.+?<\/svg><span>Cost<\/span><\/a>/);
  const evil = '<img src=x onerror=alert(1)>"';
  const out = hybridParadigm.present("flow", synth("flow", [num("dora.leadTime", 1, evil, "good", { label: evil }), num("x.y", null, "–", "unknown", { label: evil })], { headline: evil }), ctxOf("flow", { details: true })) as string;
  assert.doesNotMatch(out, /<img/);
  assert.ok(out.includes("&lt;img src=x onerror=alert(1)&gt;&quot;"));
});
