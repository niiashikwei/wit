// Charts and tables that scroll sideways (UI-13, UX-4): while one is wider than its box it is a named
// region a keyboard can focus and scroll ("<its name>, scrolls sideways", tabindex 0); once it fits it is
// no tab stop and reads as it was drawn. The browser side (a real resize, Tab and the arrows) is in
// e2e/paradigms.spec.ts.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MODULES, bundle } from "../build/inline.ts";
import { markScroller, SCROLLERS, scrollerName, watchScrollers } from "../web/src/scrollers.js";

type Box = {
  nodeType: number; tagName: string; attrs: Record<string, string>; kids: Box[]; parent: Box | null; text: string;
  scrollWidth: number; clientWidth: number; writes: number; [k: string]: any;
};
/** A stand-in element: just the selectors the module asks for, its attributes, text and widths. */
function el(tag: string, attrs: Record<string, string> = {}, kids: Box[] = [], text = ""): Box {
  const b: Box = {
    nodeType: 1, tagName: tag.toUpperCase(), attrs: { ...attrs }, kids, parent: null, text, scrollWidth: 300, clientWidth: 300, writes: 0,
    get textContent() { return b.text + b.kids.map((k) => k.textContent).join(""); },
    get previousElementSibling() { const s = b.parent?.kids ?? []; return s[s.indexOf(b) - 1] ?? null; },
    hasAttribute: (k: string) => k in b.attrs,
    getAttribute: (k: string) => b.attrs[k] ?? null,
    setAttribute: (k: string, v: string) => { b.attrs[k] = String(v); b.writes++; },
    removeAttribute: (k: string) => { delete b.attrs[k]; b.writes++; },
    matches: (sel: string) => sel.split(",").some((s) => is(b, s.trim())),
    closest: (sel: string) => { for (let e: Box | null = b; e; e = e.parent) if (e.matches(sel)) return e; return null; },
    querySelectorAll: (sel: string) => { const out: Box[] = []; const walk = (e: Box) => { for (const k of e.kids) { if (k.matches(sel)) out.push(k); walk(k); } }; walk(b); return out; },
    querySelector: (sel: string) => b.querySelectorAll(sel)[0] ?? null,
  };
  for (const k of kids) k.parent = b;
  return b;
}
function is(b: Box, s: string): boolean {
  if (s === ":scope > svg[aria-label]") return b.tagName === "SVG" && "aria-label" in b.attrs && !!b.parent?.matches(SCROLLERS);
  if (s.startsWith(".")) return (b.attrs.class ?? "").split(" ").includes(s.slice(1));
  return b.tagName === s.toUpperCase();
}
const wide = (b: Box, by = 200) => { b.scrollWidth = b.clientWidth + by; return b; };

// @req UI-13
test("a box's region is named by what it shows: its own label, its table's caption or its chart's label, else the heading over it, else Chart or Table", () => {
  assert.equal(scrollerName(el("div", { class: "chart", "aria-label": "New tokens  per day" })), "New tokens per day");
  assert.equal(scrollerName(el("div", { class: "ltbl" }, [el("table", {}, [el("caption", {}, [], "  Every briefing\n item ")])])), "Every briefing item");
  assert.equal(scrollerName(el("div", { class: "chart" }, [el("svg", { "aria-label": "Commits per week" })])), "Commits per week");
  // A label deeper in (a sparkline in a cell, a sort button) is not the box's name.
  const deep = el("div", { class: "ltbl" }, [el("table", {}, [el("td", {}, [el("svg", { "aria-label": "trend" })])])]);
  el("section", {}, [el("h2", {}, [], "Heavy sessions"), el("h3", { class: "sub" }, [el("span", {}, [], " 3")], "Hooks that run most"), el("p", {}, [], "note"), deep]);
  assert.equal(scrollerName(deep), "Hooks that run most 3", "the nearest heading before it");
  const lone = el("div", { class: "ltbl" }, [el("table")]);
  el("section", {}, [el("div", { class: "eyebrow" }, [], "Where"), el("h2", {}, [], "By branch"), lone]);
  assert.equal(scrollerName(lone), "By branch", "its section's heading");
  assert.equal(scrollerName(el("div", { class: "ltbl" }, [el("table")])), "Table");
  const unheaded = el("div", { class: "ltbl" }, [el("table")]);
  el("section", {}, [el("p", {}, [], "no heading"), unheaded]);
  assert.equal(scrollerName(unheaded), "Table", "a section with no heading");
  assert.equal(scrollerName(el("div", { class: "chart" }, [el("svg")])), "Chart");
  // An empty caption or heading is no name.
  const blank = el("div", { class: "chart" }, [el("svg", { "aria-label": " " })]);
  el("section", {}, [el("h2", {}, [], " "), blank]);
  assert.equal(scrollerName(blank), "Chart");
});

// @req UI-13 UX-4
test("a box wider than its content is no tab stop; once wider it is a named focusable region; once it fits again it reads as drawn", () => {
  const box = el("div", { class: "chart", role: "group", "aria-label": "New tokens per day" }, [el("svg", { "aria-label": "bars" })]);
  markScroller(box);
  assert.deepEqual(box.attrs, { class: "chart", role: "group", "aria-label": "New tokens per day" });
  assert.equal(box.writes, 0, "a box that fits is not written to");
  markScroller(wide(box));
  assert.deepEqual(box.attrs, { class: "chart", role: "region", "aria-label": "New tokens per day, scrolls sideways", tabindex: "0", "data-sx": JSON.stringify(["group", "New tokens per day"]) });
  const writes = box.writes;
  markScroller(box);
  assert.equal(box.writes, writes, "marked again, nothing changes");
  box.scrollWidth = box.clientWidth;
  markScroller(box);
  assert.deepEqual(box.attrs, { class: "chart", role: "group", "aria-label": "New tokens per day" }, "its own role and name back, no tab stop");
  // A box with no role or name of its own gets neither back; its name follows what it shows now.
  const t = el("div", { class: "ltbl" }, [el("table", {}, [el("caption", {}, [], "Hotspots")])]);
  markScroller(wide(t));
  assert.equal(t.attrs["aria-label"], "Hotspots, scrolls sideways");
  t.kids[0]!.kids[0]!.text = "Hotspots, 30 days";
  markScroller(t);
  assert.equal(t.attrs["aria-label"], "Hotspots, 30 days, scrolls sideways");
  t.scrollWidth = 0; t.clientWidth = 0;
  markScroller(t);
  assert.deepEqual(t.attrs, { class: "ltbl" });
});

// @req UI-13
test("a box that brings its own tab stop (Code › Delivery's, the lens tables) is left as it is", () => {
  const own = wide(el("div", { class: "ltbl", role: "region", "aria-label": "Deploys, scrolls sideways", tabindex: "0" }));
  markScroller(own);
  assert.equal(own.writes, 0);
});

/** A stand-in window: ResizeObserver and MutationObserver that record what they watch and let a test fire them. */
function fakeWin() {
  const seen = { observed: [] as Box[], unobserved: [] as Box[], disconnected: 0, mo: null as null | { target: Box; opts: unknown } };
  let ro: (entries: { target: Box }[]) => void = () => {};
  let mo: (recs: unknown[]) => void = () => {};
  const win = {
    ResizeObserver: class {
      constructor(cb: typeof ro) { ro = cb; }
      observe(b: Box) { seen.observed.push(b); }
      unobserve(b: Box) { seen.unobserved.push(b); }
      disconnect() { seen.disconnected++; }
    },
    MutationObserver: class {
      constructor(cb: typeof mo) { mo = cb; }
      observe(target: Box, opts: unknown) { seen.mo = { target, opts }; }
      disconnect() { seen.disconnected++; }
    },
  };
  return { win, seen, resize: (...bs: Box[]) => ro(bs.map((target) => ({ target }))), mutate: (recs: unknown[]) => mo(recs) };
}

// @req UI-13 UX-4
test("the page's boxes are watched: each is read when a render brings it or changes it in place and again when it resizes, and boxes that leave are let go", () => {
  const chart = wide(el("div", { class: "chart" }, [el("svg", { "aria-label": "Commits per week" })]));
  const body = el("body", {}, [el("main", {}, [chart]), el("p")]);
  const { win, seen, resize, mutate } = fakeWin();
  const stop = watchScrollers({ body }, win);
  assert.deepEqual(seen.observed, [chart], "the box already on the page");
  assert.equal(chart.attrs["aria-label"], "Commits per week, scrolls sideways", "read at once");
  assert.deepEqual(seen.mo, { target: body, opts: { childList: true, subtree: true } });
  chart.scrollWidth = chart.clientWidth;
  resize(chart);
  assert.equal(chart.attrs.tabindex, undefined, "a resize that lets it fit takes the tab stop away");
  resize(wide(chart));
  assert.equal(chart.attrs.tabindex, "0", "and one that leaves it wider gives it back");
  // A view re-renders: a new table arrives (inside what was added, and as what was added), the old chart leaves, a text node comes and goes.
  const table = wide(el("div", { class: "ltbl" }, [el("table", {}, [el("caption", {}, [], "Hotspots")])]));
  const wrap = el("div", {}, [table]);
  const bare = el("div", { class: "chart" });
  const text = { nodeType: 3 };
  seen.observed.length = 0;
  mutate([{ target: body, addedNodes: [wrap, bare, text], removedNodes: [chart, text] }]);
  assert.deepEqual(seen.unobserved, [chart], "the chart that left");
  assert.deepEqual(seen.observed, [table, bare], "each new box");
  assert.equal(table.attrs["aria-label"], "Hotspots, scrolls sideways", "a new box that is wider is a named tab stop as it arrives, before any layout reading");
  assert.equal(bare.attrs.tabindex, undefined);
  // Its content changes in place (tok-chart's bars redrawn): the box is read again; a change outside any box reads nothing.
  seen.observed.length = 0;
  const before = wrap.writes + body.writes;
  wide(bare);
  mutate([{ target: bare, addedNodes: [], removedNodes: [] }, { target: wrap, addedNodes: [], removedNodes: [] }]);
  assert.equal(bare.attrs["aria-label"], "Chart, scrolls sideways");
  assert.deepEqual(seen.observed, [], "already watched");
  assert.equal(wrap.writes + body.writes, before);
  stop();
  assert.equal(seen.disconnected, 2);
});

// @req UI-13
test("scrollers.js is in the page's bundle, and the page starts watching", () => {
  assert.ok(MODULES.includes("scrollers.js"));
  const W = new Function(`${bundle((f) => readFileSync(join(import.meta.dirname, "../web/src", f), "utf8"))}; return W;`)();
  assert.equal(typeof W.watchScrollers, "function");
  assert.ok(readFileSync(join(import.meta.dirname, "../web/src/shell.html"), "utf8").includes("W.watchScrollers(document, window)"));
});

/** Boxes the page lets scroll that are not the watcher's, each with why. */
const NOT_WATCHED: Record<string, string> = {
  ".dl-scroll": "Code › Delivery's charts bring their own tab stop and name",
  ".wo-scroll": "the cost chip's By part table brings its own tab stop and name",
  ".cv-lens": "a row of links, each its own tab stop",
  ".cv-views": "a row of links, each its own tab stop",
  ".tabs-in": "the tab bar, each tab its own stop",
  ".views": "the View nav, each View its own stop",
  ".feed": "a list that scrolls up and down, its items wrap",
  ".seq": "a list that scrolls up and down, its items wrap",
  ".pr-panel.sheet": "a sheet that scrolls up and down",
  ".pop": "a popover that scrolls up and down",
  "#pal-res": "the palette's results, scrolling up and down, each a stop",
  ".rw-src": "source text that wraps, scrolling up and down",
  ".diff": "a diff that wraps (pre-wrap), scrolling up and down",
  ".drawer": "the item drawer, a dialog that scrolls up and down (its histogram is a .chart)",
};
/** Every box any design's CSS lets scroll: the last compound of each selector whose rule says overflow or overflow-x auto or scroll. */
function scrollingBoxes(): string[] {
  const src = join(import.meta.dirname, "../web/src");
  const found = new Set<string>();
  const add = (sels: string) => { for (const s of sels.split(",")) found.add(s.trim().split(/\s+/).at(-1)!); };
  const scrolls = /overflow(?:-x)?:\s*(?:auto|scroll)/;
  for (const m of readFileSync(join(src, "shell.html"), "utf8").matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (scrolls.test(m[2]!)) add(m[1]!.replace(/\/\*[\s\S]*?\*\//g, ""));
  for (const f of readdirSync(join(src, "paradigms"))) for (const m of readFileSync(join(src, "paradigms", f), "utf8").matchAll(/\("([^"]+)",\s*"([^"]*)"\)/g)) if (scrolls.test(m[2]!)) add(m[1]!);
  return [...found].sort();
}

// @req UI-13
test("every box a design lets scroll is watched, or brings its own tab stop, or holds stops of its own, or scrolls only up and down", () => {
  const watched = SCROLLERS.split(",").map((s) => s.trim());
  assert.deepEqual(watched, [".chart", ".ltbl", ".tbl", ".why-chart", ".pr-chart", ".pr-trend", ".tl", ".mx-items-wrap"], "the boxes the watcher reads");
  assert.deepEqual(scrollingBoxes().filter((s) => !watched.includes(s) && !(s in NOT_WATCHED)), [], "a box that scrolls that no one makes a tab stop");
  assert.deepEqual([...watched, ...Object.keys(NOT_WATCHED)].filter((s) => !scrollingBoxes().includes(s)), [], "a listed box no design lets scroll");
});
