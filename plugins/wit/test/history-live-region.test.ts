// The one live region on Code in History (UX-26): the stage's polite status region, mounted once inside
// [data-keep], is the only one; History's headline, the teaser and all progress text render without aria-live.
// viewModel says headlineLive: false there, and every design leaves aria-live off its headline. Checked with
// presentView for every PARADIGM over every pinned Code state (each View and level, details, a product lens, no
// scan, a focus being read, still loading) moved into a range, the Tests View under a range included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { matrixReset } from "../web/src/paradigms/matrix.js";
import { samForget } from "../web/src/paradigms/samsara.js";
import { renderCodeAnalysis } from "../web/src/views.js";
import { CODEBASE, DEFS, states } from "./helpers/paradigmFixture.ts";

const SHA = (c: string) => c.repeat(40);
const range = { from: { sha: SHA("1"), tag: "v2.10.1" }, to: { sha: SHA("2"), tag: "v2.11.1" }, at: SHA("2"), rule: null, n: 2, label: "v2.10.1 → v2.11.1 (2 commits)", notice: null };
const strip = {
  domain: { from: 1, to: 3 },
  bucket: 1,
  cols: { pos: [1, 2, 3], sha: ["1", "9", "2"].map((c) => SHA(c).slice(0, 12)), t: [0, 86_400, 172_800], subject: ["a", "b", "c"], code: [1, 1, 1], tests: [0, 0, 0], api: [0, 0, 0], data: [0, 0, 0], infra: [0, 0, 0] },
  overview: { bucket: 1, pos: [1, 2, 3], n: [1, 1, 1] },
  horizon: { first: 1, b0: 3 },
  tags: [{ name: "v2.10.1", pos: 1 }],
  marks: [],
};
const frames = { ready: true, reason: null, readiness: "complete", head: { sha: SHA("3") }, range, frames: { pos: [2, 3], sha: [SHA("9").slice(0, 12), SHA("2").slice(0, 12)] }, strip };
const page = {
  ready: true,
  readiness: "complete",
  range,
  headline: "v2.10.1 → v2.11.1: no flags added or fixed",
  summary: { range, sections: [{ id: "architecture", title: "Architecture", a: 0, b: 0, muted: { a: 0, b: 0 }, change: "No change", byFile: false, items: [], events: 0 }] },
};
/** The stage's time in History: the range read, its summary drilled open, a status said. */
const TIME = { history: true, teaser: { ready: false, reason: null, range: { from: null } }, frames, last: frames, page, at: null, draft: null, sheet: "side", sel: null, drill: ["s:architecture"], status: "Copied as Markdown." };
const LIVE = /\saria-live="(?!off")|\srole="(status|alert|log)"|\saria-busy="true"/;
const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "use", "stop"]);

/** The live markers in a page: each opening tag that is one, and whether it sits inside [data-keep]. Hidden ones are left out. */
function lives(html: string) {
  const out: { tag: string; kept: boolean }[] = [];
  const stack: { name: string; kept: boolean; hidden: boolean }[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g)) {
    const [whole, close, raw, attrs] = m as unknown as [string, string, string, string];
    const name = raw.toLowerCase();
    if (close) {
      const i = stack.map((s) => s.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
      continue;
    }
    const kept = (stack.at(-1)?.kept ?? false) || /\sdata-keep="/.test(attrs);
    const hidden = (stack.at(-1)?.hidden ?? false) || /(^|\s)hidden(\s|=|$)/.test(attrs);
    if (LIVE.test(attrs) && !hidden) out.push({ tag: whole.slice(0, 100), kept });
    if (!VOID.has(name) && !attrs.trimEnd().endsWith("/")) stack.push({ name, kept, hidden });
  }
  return out;
}

/** Every pinned Code state, in the range v2.10.1 → v2.11.1. */
const inHistory = () => {
  const pinned = states("code");
  // The legend's filter (its "k of n shown" line) and a selection, as Show me leaves them.
  const shown = { key: "code?focus=src/analyze&only=cycles&sel=src/analyze/pyramid.ts", s: { ...pinned[0]!.s, focus: "src/analyze", only: "cycles", sel: "src/analyze/pyramid.ts" }, data: { ...pinned[0]!.data, wit_codebase: CODEBASE.module } };
  return [...pinned, shown].map(({ key, s, data }) => ({ key: `${key} in History`, s: { ...s, from: "v2.10.1", to: "v2.11.1", time: TIME }, data }));
};

// @req UX-26
test("the one live region: on Code in History, in every design and every pinned state, nothing outside [data-keep] is live (aria-live, status, alert, log or aria-busy); the stage's status region is the one inside it", () => {
  assert.deepEqual(lives('<p aria-live="polite">a</p><div data-keep="k"><p role="status">b</p></div><p hidden><b role="alert">c</b></p><p aria-live="off">d</p>').map((l) => l.kept), [false, true], "the check sees what is live and where");
  const problems: string[] = [];
  let staged = 0;
  for (const p of PARADIGMS as any[]) {
    matrixReset();
    samForget();
    for (const { key, s, data } of inHistory()) {
      const found = lives(presentView(p, "code", data, DEFS, s));
      for (const l of found.filter((x) => !x.kept)) problems.push(`${p.id} ${key}: ${l.tag}`);
      const inside = found.filter((x) => x.kept).map((x) => x.tag);
      if (inside.length) {
        staged++;
        if (inside.length !== 1 || !/id="hx-status"/.test(inside[0]!)) problems.push(`${p.id} ${key}: the stage's live regions are ${inside.join(", ")}`);
      }
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(staged >= PARADIGMS.length * 5, `the stage was drawn in ${staged} of the states`);
});

// @req UX-26
test("viewModel: headlineLive is false on Code in History (any View), true everywhere else; Now's Code headline stays live", () => {
  const data = states("code")[0]!.data;
  const live = (view: string, s: Record<string, unknown>) => viewModel(view, data, { ...s, defs: DEFS }).headlineLive;
  assert.deepEqual([live("code", { from: "v2.10.1" }), live("code", { to: "HEAD" }), live("code", { pic: "tests", from: "a", to: "b" }), live("code", {}), live("overview", { from: "v2.10.1" })], [false, false, false, true, true]);
  assert.equal(viewModel("code", {}, { from: "a", defs: DEFS }).headlineLive, false, "loading too");
  // Now keeps its live headline in Classic and Samsara (Matrix's headline was never live).
  const shownNow = presentView((PARADIGMS as any[])[0], "code", { ...data, wit_codebase: CODEBASE.module }, DEFS, { ...states("code")[0]!.s, focus: "src/analyze", only: "cycles" });
  assert.match(shownNow, /<p class="meta hx-shown" role="status">/, "in Now the filter's line stays a status line");
  for (const id of ["classic", "samsara"]) assert.match(presentView((PARADIGMS as any[]).find((p) => p.id === id), "code", data, DEFS, states("code")[0]!.s), /class="headline" aria-live="polite"/, id);
});

// @req UX-26
test("the one live region at Matrix's Wire: on Code in History the Wire's loading, error and empty lines are plain text (no status, no aria-busy); in Now they stay live", async () => {
  const matrix = (PARADIGMS as any[]).find((p) => p.id === "matrix");
  const base = { ...states("code")[0]!.s, alt: "l5", details: true };
  const data = states("code")[0]!.data;
  const shown = (s: Record<string, unknown>) => presentView(matrix, "code", data, DEFS, s);
  const outside = (html: string) => lives(html).filter((l) => !l.kept).map((l) => l.tag);
  const cases: [string, Record<string, unknown>][] = [
    ["loading", { items: () => new Promise(() => {}) }],
    ["error", {}],
    ["empty", { items: () => Promise.resolve({ title: "Flags", columns: [], rows: [], more: 0 }) }],
  ];
  for (const [name, extra] of cases) {
    for (const history of [true, false]) {
      matrixReset();
      const s = { ...base, ...extra, ...(history ? { from: "v2.10.1", to: "v2.11.1", time: TIME } : {}) };
      shown(s);
      // The items' answer lands after a microtask; the Wire then draws what came.
      await new Promise((ok) => setTimeout(ok, 0));
      const html = shown(s);
      assert.match(html, name === "loading" ? /Reading the items/ : name === "error" ? /can't reach it/ : /Nothing here in this range/, `${name}: the Wire's ${name} line is drawn`);
      if (history) assert.deepEqual(outside(html), [], `${name} in History: nothing live outside the stage`);
      else assert.ok(outside(html).some((t) => /role="status"/.test(t)), `${name} in Now: the Wire's line stays a status line`);
    }
  }
});

// @req UX-26
test("the one live region in the Tests View's details: renderCodeAnalysis's reading, pending and nothing-scanned lines are plain text with live false (Code in History), and status lines by default", () => {
  const scanning = { scannedAt: null, filesScanned: 0, pending: 3, notes: [] };
  for (const code of [undefined, scanning]) {
    assert.ok(lives(renderCodeAnalysis(code, {})).length > 0, "in Now they are live");
    assert.deepEqual(lives(renderCodeAnalysis(code, { live: false })), [], "in History they are not");
  }
  assert.match(renderCodeAnalysis(scanning, { live: false }), /Still scanning: 3 files pending[^]*Nothing scanned yet/, "the words stay");
});
