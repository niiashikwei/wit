// The timeline strip and History's panel (ARCH-28, UX-26, UX-28; web/src/history/timeline.js): the strip
// collapsed on Now and open on History with its histogram by section, tags, marks, horizon and overview; the
// A/B brush, an APG multi-thumb slider, and the playhead, each naming its commit; their keys; the From/To
// pickers; and the side panel or bottom sheet with the teaser, the range's label, readiness and headline.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvRenderMap, cvRenderSymbols } from "../web/src/code/map.js";
import { STRIP_SECTIONS } from "../src/analyze/history/strip.ts";
import { TL_SECTIONS, tlDay, tlExtendOf, tlInRange, tlIndexOf, tlKey, tlParts, tlPlayCtx, tlRefAt, tlTeaserOf, tlValueText } from "../web/src/history/timeline.js";
import { PB_IDLE, PB_RANK, pbEntityRank } from "../web/src/history/playback.js";

const DAY = 86_400;
const T0 = Date.UTC(2026, 4, 30) / 1000;
const SHA = (i: number) => `${String(i).padStart(2, "0")}${"ab".repeat(19)}`;
/** A strip over commits 10–24, one column each (sections code, tests, api, data, infra), with tags at 11, 17 and 21 and a failed CI run at 19. */
const strip = {
  domain: { from: 10, to: 24 },
  bucket: 1,
  cols: {
    pos: Array.from({ length: 15 }, (_, i) => 10 + i),
    sha: Array.from({ length: 15 }, (_, i) => SHA(10 + i).slice(0, 12)),
    t: Array.from({ length: 15 }, (_, i) => T0 + i * DAY),
    subject: Array.from({ length: 15 }, (_, i) => (i === 3 ? "feat: tax <reads> invoices" : `chore: work ${10 + i}`)),
    code: Array.from({ length: 15 }, (_, i) => i % 3),
    tests: Array.from({ length: 15 }, () => 1),
    api: Array.from({ length: 15 }, (_, i) => (i === 3 ? 2 : 0)),
    data: Array.from({ length: 15 }, () => 0),
    infra: Array.from({ length: 15 }, () => 0),
  },
  overview: { bucket: 1, pos: Array.from({ length: 25 }, (_, i) => i), n: Array.from({ length: 25 }, () => 2) },
  horizon: { first: 0, b0: 24 },
  tags: [{ name: "v2.0.0", pos: 2 }, { name: "v2.10.1", pos: 11 }, { name: "v2.11.0", pos: 17 }, { name: "v2.11.1", pos: 21 }],
  marks: [{ kind: "deploy", pos: 11 }, { kind: "ci", pos: 19 }],
};
const echo = (a: number, b: number, label = `${a} → ${b}`) => ({ from: { sha: SHA(a).padEnd(40, "c"), tag: null }, to: { sha: SHA(b).padEnd(40, "c"), tag: null }, at: SHA(b), rule: null, n: b - a, label, notice: null });
const frames = (a = 11, b = 21) => ({ ready: true, reason: null, readiness: "complete", head: { sha: SHA(24) }, range: echo(a, b), frames: { pos: [a + 1, b], sha: [SHA(a + 1).slice(0, 12), SHA(b).slice(0, 12)] }, strip });
const ctx = {
  nowHref: "#code",
  href: (focus: string | null, to: { only?: string | null; sel?: string | null } = {}) => `#code?focus=${focus ?? ""}&sel=${to.sel ?? ""}`,
  rangeHref: (a: string | null, b: string | null, at: string | null = null) => `#code?${[a && `from=${a}`, b && `to=${b}`, at && `at=${at}`].filter(Boolean).join("&")}`,
};
const attr = (html: string, id: string, name: string) => html.match(new RegExp(`id="${id}"[^>]*?\\s${name}="([^"]*)"`))?.[1] ?? html.match(new RegExp(`\\s${name}="([^"]*)"[^>]*?id="${id}"`))?.[1] ?? null;

// @req ARCH-28 UX-26
test("a column's index for a ref (a tag at it, or its SHA or a longer one), the ref a column writes (its tag, else its 12-character SHA), and what a slider says of it", () => {
  assert.deepEqual([tlIndexOf(strip, "v2.10.1"), tlIndexOf(strip, SHA(21).padEnd(40, "c")), tlIndexOf(strip, SHA(13).slice(0, 7)), tlIndexOf(strip, "v2.0.0"), tlIndexOf(strip, "nope"), tlIndexOf(strip, null)], [1, 11, 3, -1, -1, -1]);
  assert.deepEqual([tlRefAt(strip, 1), tlRefAt(strip, 3)], ["v2.10.1", SHA(13).slice(0, 12)]);
  assert.equal(tlDay(T0), "30 May 2026");
  assert.equal(tlDay(Date.UTC(2026, 8, 3) / 1000), "3 Sep 2026", "never a locale's own month words");
  assert.equal(tlValueText(strip, 3), `${SHA(13).slice(0, 7)} 'feat: tax <reads> invoices' 2 Jun 2026`);
  const bucketed = { ...strip, bucket: 4, cols: { ...strip.cols, pos: [13, 17, 21, 24], sha: strip.cols.sha.slice(0, 4), t: strip.cols.t.slice(0, 4), subject: [null, null, null, null] } };
  assert.equal(tlValueText(bucketed, 1), `${bucketed.cols.sha[1]!.slice(0, 7)}, 31 May 2026 (4 commits)`);
  assert.equal(tlValueText(bucketed, 0), `${bucketed.cols.sha[0]!.slice(0, 7)}, 30 May 2026 (4 commits)`, "the first bucket counts from the domain's start");
  assert.equal(tlIndexOf(bucketed, "v2.11.0"), 1, "a tag inside a bucket is that bucket");
});

// @req ARCH-28 UX-26
test("a bucket's slider text counts one commit as one: (1 commit), (2 commits)", () => {
  const bucketed = { ...strip, bucket: 4, cols: { ...strip.cols, pos: [10, 12, 16, 24], sha: strip.cols.sha.slice(0, 4), t: strip.cols.t.slice(0, 4), subject: [null, null, null, null] } };
  assert.equal(tlValueText(bucketed, 0), `${bucketed.cols.sha[0]!.slice(0, 7)}, 30 May 2026 (1 commit)`, "the domain's first commit alone");
  assert.equal(tlValueText(bucketed, 1), `${bucketed.cols.sha[1]!.slice(0, 7)}, 31 May 2026 (2 commits)`);
});

// @req ARCH-28 UX-26
test("the playhead is in the range when it is after A and at or before B: one rule for the strip, the keys, the drags and the pickers", () => {
  assert.deepEqual([1, 2, 5, 11, 12].map((at) => tlInRange(at, 1, 11)), [false, true, true, true, false]);
  assert.equal(tlInRange(-1, 1, 11), false, "a playhead not on the strip");
  assert.equal(tlInRange(3, -1, 11), false, "A not on the strip: nothing is in it");
  assert.equal(tlInRange(3, 1, -1), false, "nor B");
});

// @req ARCH-28
test("the histogram stacks the sections the server's strip counts, in its order", () => {
  assert.deepEqual(TL_SECTIONS, [...STRIP_SECTIONS]);
});

// @req UX-26
test("the sliders' keys: arrows a step, Page Up and Down ten, Home and End the bounds; other keys none", () => {
  const b = { now: 11, min: 2, max: 14 };
  assert.deepEqual(["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "PageDown", "PageUp", "Home", "End"].map((k) => tlKey(k, b)), [10, 10, 12, 12, 2, 14, 2, 14]);
  assert.equal(tlKey("PageUp", { now: 13, min: 2, max: 14 }), 14);
  assert.equal(tlKey("Enter", b), null);
});

// @req ARCH-28 UX-26 ARCH-25
test("Now: the strip collapsed with its History link (the teaser's range, else to=HEAD) and the HEAD end; the panel holds the teaser by its rule's label, or says History is being read", () => {
  const teaser = { ready: true, reason: null, readiness: "tier0", range: { ...echo(11, 21, "What v2.11 shipped (v2.10.1 → v2.11.1, 10 commits)"), from: { sha: SHA(11), tag: "v2.10.1" }, to: { sha: SHA(21), tag: "v2.11.1" } } };
  const now = tlParts({ history: false, teaser, sheet: "side", sel: null }, ctx);
  assert.deepEqual(now.data, { time: "now", sheet: "side" });
  assert.match(now.strip, /class="tl" data-state="collapsed"/);
  assert.match(now.strip, /<a id="tl-open" href="#code\?from=v2\.10\.1&amp;to=v2\.11\.1">/);
  assert.match(now.panel, /<a class="tl-teaser" href="#code\?from=v2\.10\.1&amp;to=v2\.11\.1">What v2\.11 shipped \(v2\.10\.1 → v2\.11\.1, 10 commits\)<\/a>/);
  assert.match(now.panel, /<aside id="hx-panel" class="tl-panel" aria-label="History"/);
  const bare = tlParts({ history: false, teaser: { ready: false, reason: null, range: { from: null } }, sheet: "peek", sel: null }, ctx);
  assert.match(bare.strip, /id="tl-open" href="#code\?to=HEAD"/);
  assert.ok(!/tl-teaser"? href/.test(bare.panel), "no teaser link until it has a range");
  assert.match(bare.panel, /<p class="meta tl-teaser-wait">Reading this project's history…<\/p>/, "progress text is never a live region of its own (UX-26)");
  const none = tlParts({ history: false, teaser: { ready: false, reason: "no_history", range: { from: null } }, sheet: "peek", sel: null }, ctx);
  assert.match(none.panel, /No history to show/);
  assert.deepEqual(tlTeaserOf(teaser), { from: "v2.10.1", to: "v2.11.1", label: "What v2.11 shipped (v2.10.1 → v2.11.1, 10 commits)" });
  assert.deepEqual(tlTeaserOf({ range: { from: { sha: SHA(3), tag: null }, to: { sha: SHA(9), tag: null }, label: "Last 6 commits" } }), { from: SHA(3).slice(0, 12), to: SHA(9).slice(0, 12), label: "Last 6 commits" });
  assert.equal(tlTeaserOf(undefined), null);
});

// @req ARCH-28 UX-26
test("History: the strip open with a column per commit, the range shaded, tags, marks, horizon and overview window; the brush's two thumbs bound each other; the playhead within (A, B]; the stage's data name the ends and playhead", () => {
  const h = tlParts({ history: true, frames: frames(), at: null, draft: null, sheet: "side", sel: null }, ctx);
  assert.deepEqual(h.data, { time: "history", from: SHA(11).padEnd(40, "c"), to: SHA(21).padEnd(40, "c"), at: SHA(21).slice(0, 12), sheet: "side" });
  assert.match(h.strip, /class="tl" data-state="open"/);
  assert.equal((h.strip.match(/class="tl-col"/g) ?? []).length, 15);
  assert.deepEqual([...h.strip.matchAll(/class="tl-tag" data-name="([^"]+)"/g)].map((m) => m[1]), ["v2.10.1", "v2.11.0", "v2.11.1"], "the tags inside the domain");
  assert.deepEqual([...h.strip.matchAll(/class="tl-mark tl-mark-(\w+)"/g)].map((m) => m[1]), ["deploy", "ci"]);
  assert.match(h.strip, /class="tl-horizon"/);
  assert.match(h.strip, /class="tl-over"[\s\S]*class="tl-window"/);
  assert.match(h.strip, /<div class="tl-brush" role="group" aria-label="Range">/);
  assert.deepEqual(["aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow"].map((k) => attr(h.strip, "tl-a", k)), ["From", "0", "10", "1"]);
  assert.deepEqual(["aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow"].map((k) => attr(h.strip, "tl-b", k)), ["To", "2", "14", "11"]);
  assert.deepEqual(["aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow"].map((k) => attr(h.strip, "tl-at", k)), ["Playhead", "2", "11", "11"]);
  assert.equal(attr(h.strip, "tl-a", "aria-valuetext"), `${SHA(11).slice(0, 7)} 'chore: work 11' 31 May 2026`);
  assert.equal(attr(h.strip, "tl-a", "role"), "slider");
  assert.match(h.strip, /<a id="tl-now" href="#code"/);
  assert.match(h.strip, /<input id="tl-from"[^>]* value="v2\.10\.1" list="tl-tags"/);
  assert.match(h.strip, /<input id="tl-to"[^>]* value="v2\.11\.1" list="tl-tags"/);
  assert.match(h.strip, /<datalist id="tl-tags"><option value="v2\.11\.1"><\/option><option value="v2\.11\.0"><\/option><option value="v2\.10\.1"><\/option><option value="v2\.0\.0"><\/option><\/datalist>/, "every tag, newest first");
  assert.ok(!h.strip.includes("<reads>"), "subjects are escaped");
  // A draft (keys or a drag not yet pushed) and a playhead in the link move the thumbs.
  const d = tlParts({ history: true, frames: frames(), at: SHA(13).slice(0, 12), draft: { a: 4, b: 9 }, sheet: "side", sel: null }, ctx);
  assert.deepEqual([attr(d.strip, "tl-a", "aria-valuenow"), attr(d.strip, "tl-b", "aria-valuenow"), attr(d.strip, "tl-at", "aria-valuenow")], ["4", "9", "9"], "a playhead outside the draft range sits at B");
  const at = tlParts({ history: true, frames: frames(), at: SHA(13).slice(0, 12), draft: null, sheet: "side", sel: null }, ctx);
  assert.equal(attr(at.strip, "tl-at", "aria-valuenow"), "3");
  assert.equal(at.data.at, SHA(13).slice(0, 12));
  const drafted = tlParts({ history: true, frames: frames(), at: null, draft: { at: 5 }, sheet: "side", sel: null }, ctx);
  assert.equal(attr(drafted.strip, "tl-at", "aria-valuenow"), "5");
});

// @req ARCH-28 UX-28 ARCH-27 ARCH-38
test("History's panel: the range's label (the teaser's rule label when it is the teaser's range), its readiness and the server's summary (headline, Play at the range's first commit, sections, drilled as the shell keeps them); while the range is read, the stage says so and the strip keeps the last one drawn", () => {
  const sec = (id: string, title: string, change: string, entities = false) => ({ id, title, a: 0, b: 2, muted: { a: 0, b: 0 }, change, items: [], events: 0, ...(entities ? { files: [], entities: [] } : {}) });
  const page = { ready: true, readiness: "complete", range: echo(11, 21), headline: "v2.10.1 → v2.11.1: 2 flags added", summary: { range: echo(11, 21), sections: [sec("tests", "Tests", "No change"), sec("api", "API", "0 → 2", true)] } };
  const teaser = { range: { ...echo(11, 21, "What v2.11 shipped (v2.10.1 → v2.11.1, 10 commits)") } };
  const h = tlParts({ history: true, frames: frames(), page, teaser, at: null, draft: null, sheet: "open", sel: "src/a.ts", drill: ["s:tests"] }, ctx);
  assert.match(h.panel, /<h3 class="tl-label">What v2\.11 shipped \(v2\.10\.1 → v2\.11\.1, 10 commits\)<\/h3>/);
  assert.match(h.panel, /<p class="hs-head">v2\.10\.1 → v2\.11\.1: 2 flags added<\/p><button type="button" id="hs-play" class="btn" data-at="12ab[0-9a-f]{8}">▶ Play the story \(~5 s\)<\/button>/, "Play says how long the story plays: 9 steps of a commit at 1×");
  assert.match(h.panel, /<span class="hs-t">Tests<\/span> <span class="hs-c">No change<\/span><\/button><ul id="hs-tests" class="hs-items plain"><li class="meta">No flags in this range\.<\/li><\/ul>/, "the drill the shell keeps");
  assert.match(h.panel, /<span class="hs-t">API<\/span> <span class="hs-c">0 → 2<\/span>/);
  assert.match(h.panel, /class="tl-ready meta">Complete<\/p>/);
  assert.match(h.panel, /<p class="tl-sel">Selected: src\/a\.ts<\/p>/);
  // With the Map at the playhead read (ARCH-26), the selected file says its change and its flags' lifecycles instead.
  const map = { changes: [{ path: "src/a.ts", change: "modified" }], extra: [], flags: [], fixed: [], edges: [], edgesCut: 0 };
  const sel = tlParts({ history: true, frames: frames(), page, teaser, at: null, draft: null, sheet: "open", sel: "src/a.ts", drill: [], map: { map } }, ctx);
  assert.match(sel.panel, /<section class="hm-sel" aria-labelledby="hm-sel-h"><h4 id="hm-sel-h">src\/a\.ts<\/h4><p class="meta">changed in range<\/p>/);
  assert.ok(!sel.panel.includes("tl-sel"));
  assert.match(h.panel, /<button type="button" class="tl-grip" aria-expanded="true" aria-controls="hx-panel-more">/);
  const other = tlParts({ history: true, frames: frames(12, 21), page: { ready: false, readiness: "tier2", read: 35, summary: null }, teaser, at: null, draft: null, sheet: "peek", sel: null }, ctx);
  assert.match(other.panel, /<h3 class="tl-label">12 → 21<\/h3>/);
  assert.match(other.panel, /class="tl-ready meta">Reading the range… 35%: commits listed, flags and entities still being worked out<\/p>/);
  const old = tlParts({ history: true, frames: frames(12, 21), page: { ready: false, readiness: "tier0", summary: null }, teaser, at: null, draft: null, sheet: "peek", sel: null }, ctx);
  assert.match(old.panel, /Reading the range… 0%: commits listed/, "an answer from before 2.14 reads 0%");
  assert.ok(!other.panel.includes("hs-head"), "no headline before the page has one");
  assert.match(other.panel, /aria-expanded="false"/);
  const reading = tlParts({ history: true, frames: undefined, last: frames(), page: undefined, at: null, draft: null, sheet: "side", sel: null }, ctx);
  assert.equal(reading.data.reading, "1");
  assert.match(reading.strip, /class="tl" data-state="open"/, "the last strip stays while the new range is read");
  assert.match(reading.panel, /Reading the range/);
  const cold = tlParts({ history: true, frames: undefined, last: undefined, page: undefined, at: null, draft: null, sheet: "side", sel: null }, ctx);
  assert.deepEqual(cold.data, { time: "history", sheet: "side", reading: "1" });
  assert.match(cold.strip, /class="tl" data-state="open"/);
  assert.ok(!cold.strip.includes("tl-brush"), "no thumbs before a strip");
  const empty = tlParts({ history: true, frames: { ...frames(), ready: false, reason: "unknown_ref", range: { ...echo(11, 21), notice: "No release v2.99" }, strip: null }, page: undefined, at: null, draft: null, sheet: "side", sel: null }, ctx);
  assert.match(empty.panel, /No release v2\.99/);
  const gone = tlParts({ history: true, frames: { ...frames(), ready: false, reason: "no_history", strip: null }, page: undefined, at: null, draft: null, sheet: "side", sel: null }, ctx);
  assert.match(gone.panel, /History can't show this range \(no history\)\./);
  assert.equal(empty.data.reading, undefined);
});

// @req ARCH-28 UX-22 UX-26
test("the Map's stage carries the strip above the tree and the panel beside it, its data saying Now or History, the range, playhead and sheet; without time (another View, a test) it is as before", () => {
  const file = (path: string, bytes: number) => ({ path, group: "src", bytes, scanned: true, nloc: 10, complexity: 2, churn: 1, coverage: null, who: null, flags: [] });
  const map = { files: [file("src/a.ts", 100), file("src/b.ts", 200)], other: 0, capped: 0 };
  const o = { ...ctx, focus: "", colour: "flags", href: (f: string) => `#code?focus=${f}`, tableHref: "#code?details=1", label: "Files" };
  const plain = cvRenderMap(map, o);
  assert.ok(!plain.includes("data-time") && !plain.includes("hx-panel"), "no time, no strip");
  const html = cvRenderMap(map, { ...o, time: { history: true, frames: frames(), at: null, draft: null, sheet: "open", sel: null } });
  assert.match(html, /<div id="code-stage" data-keep="code-stage"[^>]* data-time="history" data-from="[0-9a-f]{40}" data-to="[0-9a-f]{40}" data-at="21[0-9a-f]{10}" data-sheet="open">/);
  assert.match(html, /<div class="tl" data-state="open">[\s\S]*<div class="hx-stage"><div class="hx-tree" id="hx-tree"[\s\S]*<aside id="hx-panel"/);
  const now = cvRenderMap(map, { ...o, time: { history: false, teaser: undefined, sheet: "peek", sel: "src/a.ts" } });
  assert.match(now, /data-time="now" data-sheet="peek">/);
  // The stage's one polite status region (UX-26), mounted in Now and History alike, saying what the shell last said.
  assert.match(html, /<\/aside><\/div><p id="hx-status" class="meta hx-status" role="status"><\/p><p class="meta hx-hint" id="hx-keys">/);
  assert.match(cvRenderMap(map, { ...o, time: { history: false, sheet: "peek", sel: null, status: "Copied as <Markdown>." } }), /<p id="hx-status" class="meta hx-status" role="status">Copied as &lt;Markdown&gt;\.<\/p>/);
  assert.ok(!plain.includes("hx-status"), "no time, no region");
  const sym = cvRenderSymbols({ path: "src/a.ts", functions: [{ name: "f", kind: "function", line: 1, nloc: 3, complexity: 1, cognitive: 0, flags: [] }] }, { ...o, level: "file", focus: "src/a.ts", time: { history: false, sheet: "side", sel: null } });
  assert.match(sym, /data-time="now"/, "a file's functions have the strip too");
});

const none = { label: "no AI mark", basis: null };
/** A summary with the billing cycle introduced at commit 13 and a test-first break at 14 (new), and one carried. */
const storyPage = {
  ready: true,
  readiness: "complete",
  range: echo(11, 21),
  headline: "h",
  summary: {
    range: echo(11, 21),
    sections: [
      { id: "architecture", title: "Architecture", a: 1, b: 2, muted: { a: 0, b: 0 }, change: "1 → 2", events: 0, items: [
        { rank: 1, fid: "k", class: "introduced", family: "cycles", blame: "exact", story: "a cycle between src/a.ts and src/b.ts", subjects: ["src/a.ts", "src/b.ts"], commit: { sha: SHA(13).padEnd(40, "c"), subject: "feat: tax", attribution: none } },
        { rank: 3, fid: "c", class: "carried", family: "cycles", blame: "exact", story: "an old cycle", subjects: ["src/c.ts"], commit: { sha: SHA(5).padEnd(40, "c"), subject: "old", attribution: none } },
      ] },
      { id: "tests", title: "Tests", a: 0, b: 0, muted: { a: 0, b: 0 }, change: "No change", events: 1, items: [
        { rank: 2, fid: "e", class: "introduced", family: "tdd", blame: "exact", event: true, story: "test-first broken in src/a.ts", subjects: ["src/a.ts"], commit: { sha: SHA(14).padEnd(40, "c"), subject: "fix", attribution: none } },
      ] },
      { id: "api", title: "API", a: 0, b: 0, muted: { a: 0, b: 0 }, change: "No change", items: [], files: [], entities: [] },
    ],
  },
};

// @req ARCH-28
test("the play context of History's strip, for the shell's tick: A, B and the playhead as columns (the play's own column while it plays), the tags on the strip, and the chapters: the tags inside (A, B) and the summary's new flags by rank, kept apart", () => {
  const pc = tlPlayCtx({ history: true, frames: frames(), at: SHA(12).slice(0, 12), draft: null, page: storyPage })!;
  assert.deepEqual([pc.a, pc.b, pc.at, pc.tags], [1, 11, 2, [1, 7, 11]]);
  // 9 steps play in 4.5 s, so chapters stay a quarter of that apart (2.25 commits): the cycle at 13 and the tag at 17; the break at 14 is too near the cycle.
  assert.deepEqual(pc.chapters.map((c: any) => [c.col, c.kind, c.title]), [[3, "flag", "a cycle between src/a.ts and src/b.ts"], [7, "release", "v2.11.0"]]);
  assert.equal(pc.chapters[0].words, tlValueText(strip, 3));
  assert.equal(pc.chapters[0].item.fid, "k");
  assert.equal(pc.chapters[1].name, "v2.11.0");
  assert.equal(tlPlayCtx({ history: true, frames: frames(), at: null, draft: null, page: storyPage, play: { ...PB_IDLE, col: 6 } })!.at, 6, "while it plays, the play's column");
  assert.deepEqual(tlPlayCtx({ history: true, frames: frames(), at: null, draft: null, page: undefined })!.chapters, [{ col: 7, rank: 1, kind: "release", name: "v2.11.0", title: "v2.11.0", words: tlValueText(strip, 7) }], "before the summary, the tags alone");
  assert.equal(tlPlayCtx({ history: true, frames: undefined, last: undefined, at: null, draft: null }), null, "no strip, no play");
});

// @req ARCH-28 ARCH-38
test("a new endpoint or table is a chapter (2.14), at its commit's column, ranked after a release and a new cycle or layer break and before any other flag; a column, or an endpoint changed or removed, is none", () => {
  const ent = (key: string, kind: string, cls: string, at: number) => ({ rank: 0, section: "api", key, kind, label: key, class: cls, story: `${kind} ${key} ${cls}`, commit: { sha: SHA(at).padEnd(40, "c"), subject: "s", attribution: none } });
  const sec = (id: string, more: object) => ({ id, title: id, a: 0, b: 0, muted: { a: 0, b: 0 }, change: "1 → 2", events: 0, items: [], files: [], ...more });
  const page = {
    ...storyPage,
    summary: {
      range: echo(11, 21),
      sections: [
        sec("tests", { items: [{ rank: 1, fid: "t", class: "introduced", family: "tdd", blame: "exact", story: "test-first broken", subjects: ["src/a.ts"], commit: { sha: SHA(13).padEnd(40, "c"), subject: "x", attribution: none } }], entities: undefined }),
        sec("api", { entities: [ent("api:POST /x", "endpoint", "added", 14), ent("api:GET /y", "endpoint", "removed", 19)] }),
        sec("data", { entities: [ent("db:t.c", "column", "added", 20), ent("db:t", "table", "added", 18)] }),
      ],
    },
  };
  const pc = tlPlayCtx({ history: true, frames: frames(), at: null, draft: null, page })!;
  assert.deepEqual(pc.chapters.map((c: any) => [c.col, c.kind, c.rank, c.title]), [[4, "entity", 3, "endpoint api:POST /x added"], [7, "release", 1, "v2.11.0"]], "the endpoint at 14 over the test-first break at 13; the table at 18 too near the release at 17");
  assert.equal(pc.chapters[0].item.key, "api:POST /x");
  assert.equal(pc.chapters[0].words, tlValueText(strip, 4));
  // 2.15 (ARCH-41): a new CI job, Docker stage, compose service or Terraform resource is a chapter too.
  const infra = { ...page, summary: { ...page.summary, sections: [sec("infra", { entities: [ent("ci:a.yml#build", "job", "added", 14), ent("ci:main.tf#aws_s3_bucket.x", "resource", "changed", 15)] })] } };
  const ic = tlPlayCtx({ history: true, frames: frames(), at: null, draft: null, page: infra })!;
  assert.deepEqual(ic.chapters.filter((c: any) => c.kind === "entity").map((c: any) => [c.col, c.title]), [[4, "job ci:a.yml#build added"]], "a changed one is none");
  for (const kind of ["stage", "service", "resource"]) assert.equal(pbEntityRank({ class: "added", kind }), PB_RANK.surface, kind);
});

// @req ARCH-28 UX-27 UX-24
test("the transport on History's strip: its row under the pickers, the playhead at the play's column, data-buffering while it waits on a frame, data-pulses once a pulse has started, the chapter notice at the top of the panel, its menu and ? Help when open; the motion table as the stage's style; Now has none", () => {
  const t = { history: true, frames: frames(), at: null, draft: null, sheet: "side", sel: null, page: storyPage };
  const playing = tlParts({ ...t, play: { ...PB_IDLE, playing: true, col: 5, buffering: true } }, ctx);
  assert.match(playing.strip, /<div class="tl-pick">[^]*<\/datalist><\/div><div class="pb" role="group" aria-label="Transport">/);
  assert.match(playing.strip, /data-pb="pause" aria-label="Pause"/);
  assert.equal(playing.data.at, SHA(15).slice(0, 12));
  assert.equal(attr(playing.strip, "tl-at", "aria-valuenow"), "5");
  assert.equal(playing.data.buffering, "true");
  const idle = tlParts(t, ctx);
  assert.equal(idle.data.buffering, undefined);
  // The pulses started on the stage so far (UX-27), as data-pulses once there are any.
  assert.equal(idle.data.pulses, undefined);
  assert.equal(tlParts({ ...t, pulses: 3 }, ctx).data.pulses, "3");
  assert.match(idle.strip, /data-pb="play" aria-label="Play"/);
  assert.ok(!idle.strip.includes("pb-help") && idle.strip.includes('<div id="pb-menu" class="pb-menu" hidden>'));
  assert.equal(idle.style, "--m-pulse:600ms;--m-playhead:150ms");
  assert.equal(tlParts({ ...t, reduced: true }, ctx).style, "--m-pulse:0ms;--m-playhead:0ms");
  const notice = { col: 7, rank: 1, kind: "release", name: "v2.11.0", title: "v2.11.0", words: tlValueText(strip, 7) };
  const paused = tlParts({ ...t, play: { ...PB_IDLE, notice }, menu: true, help: true }, ctx);
  assert.match(paused.panel, /<div class="tl-peek"><section id="pb-notice" class="pb-notice" tabindex="-1"[^]*Release <strong>v2\.11\.0<\/strong>[^]*<\/section><h3 class="tl-label">/);
  assert.match(paused.strip, /<div id="pb-menu" class="pb-menu">[^]*Plays in ~5 s/);
  assert.match(paused.strip, /<section id="pb-help" class="pb-help" aria-label="Keys">[^]*<li>Up, Down, Home and End move through the map<\/li>/);
  assert.match(paused.strip, /pb-chip" data-pb="inspect">Chapter: v2\.11\.0/);
  const now = tlParts({ history: false, teaser: undefined, sheet: "peek", sel: null }, ctx);
  assert.ok(!now.strip.includes('class="pb"'));
  assert.equal(now.style, "--m-pulse:600ms;--m-playhead:150ms");
  // The stage carries the style.
  const file = { path: "src/a.ts", group: "src", bytes: 100, scanned: true, nloc: 10, complexity: 2, churn: 1, coverage: null, who: null, flags: [] };
  const html = cvRenderMap({ files: [file], other: 0, capped: 0 }, { ...ctx, focus: "", colour: "flags", href: (f: string) => `#code?focus=${f}`, tableHref: "#code?details=1", label: "Files", time: { ...t, reduced: true } });
  assert.match(html, /<div id="code-stage" data-keep="code-stage" style="--m-pulse:0ms;--m-playhead:0ms"/);
});

// @req ARCH-25 UX-26
test("the extend line: when B was HEAD as the range was first read and HEAD has moved since, the panel offers \"N new commits since B: extend?\", a link to the range from A to the new HEAD; never for a range that ended before HEAD, nor before HEAD moves", () => {
  const f = frames(11, 21);
  const b = f.range.to.sha;
  assert.deepEqual(tlExtendOf(f, b), { n: 3, b: SHA(21).slice(0, 7), from: f.range.from.sha.slice(0, 12), to: SHA(24).slice(0, 12) });
  assert.equal(tlExtendOf({ ...f, head: { sha: b } }, b), null, "HEAD hasn't moved");
  assert.equal(tlExtendOf(f, SHA(24).padEnd(40, "c")), null, "B wasn't HEAD when the range was read");
  assert.equal(tlExtendOf(f, null), null);
  assert.equal(tlExtendOf({ ...f, strip: null }, b), null, "no strip yet");
  const tagged = { ...f, range: { ...f.range, from: { sha: f.range.from.sha, tag: "v2.10.1" } }, strip: { ...strip, cols: { ...strip.cols, sha: strip.cols.sha.slice(0, 13), pos: strip.cols.pos.slice(0, 13) } } };
  assert.deepEqual(tlExtendOf(tagged, b), { n: 1, b: SHA(21).slice(0, 7), from: "v2.10.1", to: SHA(22).slice(0, 12) }, "one commit; A by its tag");
  const { panel } = tlParts({ history: true, frames: f, page: undefined, sheet: "side", sel: null, openHead: b }, ctx);
  assert.match(panel, new RegExp(`<p class="tl-extend"><a id="tl-extend" href="#code\\?from=${f.range.from.sha.slice(0, 12)}&amp;to=${SHA(24).slice(0, 12)}">3 new commits since ${SHA(21).slice(0, 7)}: extend\\?</a></p>`));
  const one = tlParts({ history: true, frames: tagged, page: undefined, sheet: "side", sel: null, openHead: b }, ctx).panel;
  assert.match(one, /1 new commit since /);
  assert.ok(!tlParts({ history: true, frames: f, page: undefined, sheet: "side", sel: null, openHead: null }, ctx).panel.includes("tl-extend"));

  // Past 600 columns the strip is bucketed: N counts commits (positions) past B, not the buckets after B's column.
  const buckets = { ...strip, bucket: 10, cols: { ...strip.cols, pos: [100, 110, 120, 130, 140], sha: [0, 1, 2, 3, 4].map((i) => SHA(30 + i).slice(0, 12)), t: strip.cols.t.slice(0, 5), subject: strip.cols.subject.slice(0, 5), code: [0, 0, 0, 0, 0], tests: [0, 0, 0, 0, 0], api: [0, 0, 0, 0, 0], data: [0, 0, 0, 0, 0], infra: [0, 0, 0, 0, 0] }, tags: [] };
  const bb = SHA(31).padEnd(40, "c");
  const bucketed = { ...f, head: { sha: SHA(34).padEnd(40, "c") }, range: { ...f.range, to: { sha: bb, tag: null } }, strip: buckets };
  assert.equal(tlExtendOf(bucketed, bb)?.n, 30, "B at position 110, HEAD at 140: 30 commits, though 3 buckets");
});

// @req PRAC-31
test("Replay TDD in History's panel: where the page can change things, a section for the commit at the playhead (its strip SHA and subject) after the summary, with the run the page knows of; none in Now, without the right to change, or before the strip", () => {
  const f = frames(11, 21);
  const at = f.strip.cols.sha[3]!;
  const run = { sha: SHA(13).padEnd(40, "c"), state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 };
  const base = { history: true, frames: f, page: undefined, at: SHA(13), draft: null, sheet: "side", sel: null };
  const { panel } = tlParts({ ...base, canReplay: true, replay: run }, ctx);
  assert.match(panel, new RegExp(`<p class="tl-ready meta">Complete</p><section class="rp" aria-labelledby="rp-h"><h4 id="rp-h">Commit <code>${at.slice(0, 7)}</code></h4><p class="meta rp-subj">feat: tax &lt;reads&gt; invoices</p><button type="button" class="btn" data-replay="${at}" aria-haspopup="dialog">Replay its tests…</button><p class="rp-run">Replayed ${at.slice(0, 7)}: red-then-green`));
  assert.ok(!tlParts({ ...base, canReplay: false, replay: run }, ctx).panel.includes('class="rp"'), "a snapshot or the desktop app offers no Replay");
  assert.ok(!tlParts({ ...base, history: false, canReplay: true }, ctx).panel.includes('class="rp"'), "Now has none");
  assert.ok(!tlParts({ ...base, frames: undefined, canReplay: true }, ctx).panel.includes('class="rp"'), "none before the range's strip is read");
});
