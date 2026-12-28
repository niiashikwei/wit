// The parity gate every paradigm must keep green: for every paradigm and every view, in every
// pinned state, it offers everything Classic offers — each metric Classic shows (data-metric, not
// hidden by default), 3–4 key numbers each with a "Why?" control, the headline, details, actions,
// every control and link — and its nav reaches every view, the Glossary included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { esc } from "../web/src/format.js";
import { renderSummary, VIEWS } from "../web/src/nav.js";
import { cssFor, PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { renderCodeAnalysis } from "../web/src/views.js";
import { CODEBASE, DATA as DATA_FOR_GATE, DEFS, NOW, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { matrixReset } from "../web/src/paradigms/matrix.js";
import { samForget } from "../web/src/paradigms/samsara.js";
import { attr, tags } from "./helpers/htmlReach.ts";

/** What a user can do on a page: each control (data-act with what it acts on) and each in-page link. */
function offers(html: string): string[] {
  const out = new Set<string>();
  for (const t of tags(html)) {
    if (t.hidden) continue;
    const act = attr(t, "data-act");
    if (act) out.add(`act:${act}${["data-metric", "data-id", "data-product", "data-listing", "data-decision", "data-at"].map((a) => (attr(t, a) == null ? "" : ` ${a}=${attr(t, a)}`)).join("")}`);
    const href = attr(t, "href");
    if (href?.startsWith("#")) out.add(`href:${href}`);
  }
  return [...out].sort();
}
const shownMetrics = (html: string) => new Set(tags(html).filter((t) => !t.hidden && attr(t, "data-metric")).map((t) => attr(t, "data-metric")!));
const whyMetrics = (html: string) => new Set(tags(html).filter((t) => !t.hidden && attr(t, "data-act") === "why").map((t) => attr(t, "data-metric")!));

/** Everything a paradigm misses against Classic, over every view and pinned state. */
function parityProblems(p: any): string[] {
  const problems: string[] = [];
  for (const v of SUMMARY_VIEWS) {
    for (const { key, s, data } of states(v)) {
      const classic = renderSummary(v, data, DEFS, s);
      const out = presentView(p, v, data, DEFS, s);
      const at = `${p.id} ${key}`;
      const model = viewModel(v, data, { ...s, defs: DEFS });
      const shown = shownMetrics(out);
      for (const id of shownMetrics(classic)) if (!shown.has(id)) problems.push(`${at}: metric ${id} missing or hidden`);
      const have = new Set(offers(out));
      // Ask the briefing is Classic's own (2.16 §4: Hybrid's Ask moved into Classic; Samsara and Matrix keep their placements).
      for (const o of offers(classic)) if (!have.has(o) && !o.startsWith("act:brief-try")) problems.push(`${at}: Classic offers ${o}`);
      if (model.loading) continue;
      const why = whyMetrics(out);
      if (why.size < 3 || why.size > 4) problems.push(`${at}: ${why.size} key numbers with a Why? control (3–4 needed)`);
      if (!out.includes(esc(model.headline))) problems.push(`${at}: no headline`);
      if (s.metric && classic.includes('id="why-panel"') && !out.includes('id="why-panel"')) problems.push(`${at}: the open Why? is missing`);
      if (model.details.toggle && !have.has("act:details")) problems.push(`${at}: no details control`);
    }
  }
  return problems;
}

/** The designs Wit keeps from 2.12 (Bleach, Stormlight and Hybrid are cut in 2.16 and not updated for its pages). */
const KEPT = (PARADIGMS as any[]).filter((p) => ["classic", "samsara", "matrix"].includes(p.id));

// @req UI-9 UI-8 UI-14 UX-2
test("parity: every paradigm, every view, every state offers what Classic offers", () => {
  for (const p of KEPT) assert.deepEqual(parityProblems(p), [], p.id);
});

// @req UI-9
test("the parity gate catches a paradigm that drops or hides what Classic shows", () => {
  const classic = PARADIGMS[0] as any;
  const bare = { ...classic, id: "bare", present: (_v: string, m: any) => (m.loading ? null : `<p>${esc(m.headline)}</p>`) };
  const found = parityProblems(bare).join("\n");
  for (const want of ["bare overview: metric briefing.critical missing or hidden", "bare overview: Classic offers act:info data-metric=briefing.critical", "0 key numbers with a Why? control", "bare code?pic=delivery&metric=dora.leadTime: the open Why? is missing", "bare cost: no details control", "Classic offers href:#improvements"]) assert.ok(found.includes(want), want);
  const hidden = { ...classic, id: "hidden", frame: (_v: string, html: string) => `<div hidden>${html}</div>` };
  assert.ok(parityProblems(hidden).some((x) => x.includes("missing or hidden")), "hidden by an ancestor counts as missing");
  const headless = { ...classic, id: "headless", present: (_v: string, m: any) => (m.loading ? null : renderSummary(m.view, DATA_FOR_GATE, DEFS, {}).replace(/<p class="headline"[^>]*>[^<]*<\/p>/, "")) };
  assert.ok(parityProblems(headless).some((x) => x.endsWith("no headline")));
});

/**
 * Code › Tests (what the Quality tab was) with its details open as the page shows it in a design:
 * the design's summary, then the Code analysis section the page draws under it for every design
 * (shell.html DETAIL_RENDER), and what is wrong with it: the section missing, or the page's Why?
 * controls outside 3–4.
 */
function qualityDetailsProblems(p: any, section = (code: any) => renderCodeAnalysis(code, { defs: DEFS, now: NOW })): string[] {
  const problems: string[] = [];
  for (const { key, s, data } of states("code").filter((x) => x.s.details && x.s.pic === "tests")) {
    const model = viewModel("code", data, { ...s, defs: DEFS });
    const page = presentView(p, "code", data, DEFS, s) + (model.details.sections.some((x: any) => x.key === "code") ? section(data.wit_quality.code) : "");
    const at = `${p.id} ${key}`;
    if (!page.includes('id="code-analysis"')) problems.push(`${at}: no Code analysis section`);
    for (const t of ["hotspots", "complexity", "pyramid", "coverage"]) if (!page.includes(`data-tile="${t}"`)) problems.push(`${at}: no ${t} tile`);
    const why = whyMetrics(page);
    if (why.size < 3 || why.size > 4) problems.push(`${at}: ${why.size} Why? controls on the page (3–4 allowed)`);
  }
  return problems;
}

// @req CODE-10 UI-9 UI-34
test("parity: in every design, Code › Tests' details show the Code analysis section's four tiles, and the page keeps 3–4 Why? controls", () => {
  for (const p of KEPT) assert.deepEqual(qualityDetailsProblems(p), [], p.id);
  const matrix = (PARADIGMS as any[]).find((p) => p.id === "matrix");
  assert.ok(presentView(matrix, "code", DATA_FOR_GATE, DEFS, { pic: "tests", details: true }).includes('data-mx-jump="v-code"'), "Matrix's Code level lists the section");
});

// @req CODE-10 UI-9
test("the Code › Tests details gate catches a section that adds its own Why? controls, or a page without the section", () => {
  const classic = PARADIGMS[0] as any;
  const noisy = (code: any) => renderCodeAnalysis(code, { defs: DEFS, now: NOW }) + ["code.hotspots", "code.complexity"].map((m) => `<button type="button" data-act="why" data-metric="${m}">Why?</button>`).join("");
  assert.ok(qualityDetailsProblems(classic, noisy).some((x) => x.endsWith("6 Why? controls on the page (3–4 allowed)")));
  assert.ok(qualityDetailsProblems(classic, () => "").some((x) => x.endsWith("no Code analysis section")));
});

// @req UI-34 UI-9
test("the roll-ups count each Code View: a failing test read on Tests shows while Dependencies is open, in Matrix's Mainframe and Samsara's Code realm", () => {
  const quiet = { ...DATA_FOR_GATE, wit_codebase: CODEBASE.none };
  const byId = (id: string) => (PARADIGMS as any[]).find((p) => p.id === id);
  matrixReset();
  samForget();
  // Read Tests (its guardrail broken, its tests failing), then open Dependencies with nothing judged.
  for (const id of ["matrix", "samsara"]) presentView(byId(id), "code", DATA_FOR_GATE, DEFS, { pic: "tests" });
  const deps = viewModel("code", quiet, { pic: "deps", defs: DEFS });
  assert.ok(deps.keyNumbers.every((k: any) => k.verdict === "unknown"), "Dependencies alone judges nothing");
  // Matrix: the Code terminal is the worst View read.
  const mainframe = presentView(byId("matrix"), "code", quiet, DEFS, { pic: "deps", alt: "l1" });
  assert.match(mainframe, /data-mx-focus="code" aria-current="true"><span class="mx-go-t"><span class="mx-mark" aria-hidden="true">✕<\/span>Code <span class="mx-go-v">Bad<\/span><\/span><span class="mx-go-s">Testing: /);
  // Samsara: the Code realm tallies the View that needs a look most.
  presentView(byId("samsara"), "code", quiet, DEFS, { pic: "deps" });
  assert.match(presentView(byId("samsara"), "overview", DATA_FOR_GATE, DEFS, {}), /<a href="#code" data-sam-go="code">[^]*?<span class="sam-tally">[^<]*1 hurting[^<]*<\/span>/);
  matrixReset();
  samForget();
});

// @req UI-8 UI-14 UI-13 UX-4
test("parity: every paradigm's nav reaches every view as a tab (the Glossary included), never hidden", () => {
  for (const p of KEPT) {
    const nav = p.nav(VIEWS, { view: "overview", defs: DEFS });
    const t = tags(nav);
    for (const v of VIEWS as any[]) {
      const tab = t.find((x) => attr(x, "data-view") === v.key && x.name === "a");
      assert.ok(tab, `${p.id}: a link to ${v.key}`);
      assert.equal(attr(tab!, "href"), `#${v.key}`, `${p.id} ${v.key}`);
      assert.equal(attr(tab!, "role"), "tab", `${p.id} ${v.key}`);
      assert.equal(attr(tab!, "id"), `tab-${v.key}`, `${p.id} ${v.key}: the panels are labelled by it`);
      assert.equal(tab!.hidden, false, `${p.id} ${v.key} shown`);
    }
  }
});

// @req UI-13
test("parity: no paradigm's CSS hides a key number, a control, the headline or the nav by default", () => {
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  for (const p of KEPT) {
    for (const [, sel, body] of cssFor(p).matchAll(rule)) {
      if (!/display:\s*none|visibility:\s*hidden/.test(body!)) continue;
      assert.ok(!/data-metric|data-act|\.num\b|\.num-main|\.headline|#tabbar|role="tab"|\[data-view/.test(sel!), `${p.id}: "${sel!.trim()}" hides something parity needs`);
    }
  }
});

/** Everything in a page that would make the browser fetch something: src, srcset, <link>, @import, url() to anything but an in-page #id, or a host in CSS. */
const fetches = (s: string) => [
  ...s.matchAll(/\b(?:src|srcset|poster|data)\s*=\s*["'][^"']*["']/gi),
  ...s.matchAll(/<(?:link|script|iframe|object|embed|img|image)\b[^>]*>/gi),
  ...s.matchAll(/@import[^;]*/gi),
  ...s.matchAll(/url\(\s*["']?(?!#)[^)]*\)/gi),
].map((m) => m[0]);

// @req UX-9 PRIV-5
test("no paradigm asks another host for anything: no src, link, import or url() in its CSS, nav or any view at any state", () => {
  const problems: string[] = [];
  for (const p of KEPT) {
    for (const f of fetches(cssFor(p))) problems.push(`${p.id} css: ${f}`);
    if (/https?:\/\//.test(cssFor(p))) problems.push(`${p.id} css names a host`);
    for (const f of fetches(p.nav(VIEWS, { view: "overview", defs: DEFS }))) problems.push(`${p.id} nav: ${f}`);
    for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) for (const f of fetches(presentView(p, v, data, DEFS, s))) problems.push(`${p.id} ${key}: ${f}`);
  }
  assert.deepEqual(problems, []);
  assert.deepEqual(fetches('<img src="https://x/y.png"><style>@import "a.css";</style><p style="background:url(https://x)">'), ['src="https://x/y.png"', '<img src="https://x/y.png">', '@import "a.css"', "url(https://x)"], "the check sees what would fetch");
  assert.deepEqual(fetches('<rect fill="url(#g)"/><a href="https://example.com">a link is not a request</a>'), []);
});

/** A deep-frozen copy: any write to it throws (the modules run in strict mode). */
function frozen<T>(o: T): T {
  const c = structuredClone(o);
  const freeze = (x: any) => { if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) freeze(v); } return x; };
  return freeze(c);
}

// @req UX-10 UX-5
test("a paradigm never changes the data: the model is the same whichever paradigm shows it, and no renderer writes to the model or the data", () => {
  for (const v of SUMMARY_VIEWS) {
    for (const { key, s, data } of states(v)) {
      const input = frozen(data);
      const models: any[] = [];
      for (const p of KEPT) {
        let seen: any;
        const spy = { ...p, present: (view: string, m: any, ctx: any) => { seen = structuredClone(m); return p.present(view, frozen(m), ctx); }, frame: p.frame && ((view: string, html: string, ctx: any, m: any) => p.frame(view, html, ctx, frozen(m))) };
        assert.doesNotThrow(() => presentView(spy, v, input, DEFS, frozen(s)), `${p.id} ${key}: a renderer wrote to what it was given`);
        models.push(seen);
      }
      for (let i = 1; i < models.length; i++) assert.deepEqual(models[i], models[0], `${KEPT[i].id} ${key}: the model differs from Classic's`);
      assert.deepEqual(input, data, `${key}: the data is unchanged`);
    }
  }
  assert.throws(() => { (frozen({ m: { headline: "a" } }) as any).m.headline = "b"; }, TypeError, "a write to what a renderer is given is caught");
});
