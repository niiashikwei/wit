// The Map's legend (ARCH-22; web/src/history/legend.js), its glyphs (web/src/scene/svg.js) and what shows at small
// sizes (web/src/history/lod.js). One entry table, each entry with the release it comes from; the legend-channel
// test and the nodeName word test run over the entries from 2.13 and before: every entry has its own channel and
// value, a cell in that state is drawn with that value, the legend shows the same, and the cell's name says the
// entry's word.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HX_CHANGES, HX_COLOURS, HX_FAMILIES, HX_FAMILY_WORDS, HX_GROUPS, HX_KINDS, HX_LEGEND, HX_RAMPS, hxEntries, hxKeyline, hxFlagWords, hxMark, hxNodeName, hxSeverity, hxChangeWords, hxStrip, hxStripWords, hxStroke, hxTone } from "../web/src/history/legend.js";
import { HX_LIMITS, HX_LOD, hxLod, hxStripRoom, hxStripShown, SVG_MAX_NODES } from "../web/src/history/lod.js";
import { SC_GLYPHS, scGlyph } from "../web/src/scene/svg.js";
import { cvRenderMap, cvRenderSymbols } from "../web/src/code/map.js";
import { COLOURS, MAP_FAMILIES as WEB_FAMILIES, MAP_ONLY } from "../web/src/code/pics.js";
import { COMPLEX } from "../src/analyze/codeMetrics.ts";
import { RISK_LIMIT } from "../src/analyze/code/risk.ts";
import { LARGE_FILE } from "../src/analyze/design.ts";
import { MAP_FAMILIES } from "../src/analyze/architecture.ts";

const RELEASE = "2.13";
type Flag = { family: string; observed: boolean; new?: boolean; muted?: boolean };
type File = { path: string; group: string; bytes: number; scanned: boolean; nloc: number | null; complexity: number | null; churn: number; coverage: number | null; who: string | null; flags: Flag[]; change?: string | null; from?: string; to?: string; fixed?: number; touched?: boolean };
const file = (path: string, more: Partial<File> = {}): File => ({ path, group: "src", bytes: 4000, scanned: true, nloc: 100, complexity: 4, churn: 10, coverage: 0.9, who: null, flags: [], ...more });
const href = (focus: string, to: { only?: string | null } = {}) => `#code?focus=${encodeURIComponent(focus)}${to.only ? `&only=${to.only}` : ""}`;
/** A legend entry (web/src/history/legend.js HX_LEGEND). */
type Entry = { id: string; channel: string; colour?: string; value: string; word: string; from: string; dash?: string; label?: string };
const ENTRIES = hxEntries(RELEASE) as Entry[];
const GLYPHS = SC_GLYPHS as Record<string, { letter?: string; d: string[] }>;

/** A cell that shows `e`, rendered as the Map draws it, with its file (History's states with `hist`, and any other file it needs). */
function cellFor(e: Entry): { f: File; colour: string; sel?: string; only?: string; hist?: boolean; reduced?: boolean; others?: File[] } {
  const big = { bytes: 100_000 };
  // History's channels (2.13): the outer stroke's change, the rename's arrow from the old path's ghost, the "+" pip and the check of a flag fixed there.
  const CHANGE: Record<string, string> = { "hx-chg": "modified", "hx-gone": "removed", "hx-later": "later" };
  if (e.channel === "outline") return { f: file("src/x.ts", { ...big, change: CHANGE[e.value]! }), colour: "flags", hist: true };
  if (e.channel === "arrow") return { f: file("src/x.ts", { ...big, change: "renamed", from: "src/y.ts" }), colour: "flags", hist: true, others: [file("src/y.ts", { ...big, change: "moved", to: "src/x.ts", scanned: false })] };
  if (e.channel === "pip") return { f: file("src/x.ts", { ...big, flags: [{ family: "cycles", observed: true, new: true }] }), colour: "flags", hist: true };
  // A file the last step touched, under reduced motion: its static corner tick (with motion, a pulse instead).
  if (e.channel === "tick") return { f: file("src/x.ts", { ...big, change: "modified", touched: true }), colour: "flags", hist: true, reduced: true };
  if (e.channel === "check") return { f: file("src/x.ts", { ...big, fixed: 1 }), colour: "flags", hist: true };
  // A muted flag (ARCH-31): its glyph slashed.
  if (e.channel === "slash") return { f: file("src/x.ts", { ...big, flags: [{ family: "cycles", observed: true, muted: true }] }), colour: "flags", hist: true };
  if (e.channel === "fill" && e.colour === "flags") {
    const sev = Number(e.value.slice(-1));
    const flags: Flag[] = [[], [{ family: "solid", observed: false }], [{ family: "cycles", observed: true }], [{ family: "cycles", observed: true }, { family: "complexity", observed: true }], [{ family: "cycles", observed: true }, { family: "hotspot", observed: true }, { family: "coupling", observed: true }]][sev]!;
    return { f: file("src/x.ts", { ...big, flags }), colour: "flags" };
  }
  if (e.channel === "glyph") return { f: file("src/x.ts", { ...big, flags: [{ family: e.value, observed: true }] }), colour: "flags" };
  if (e.channel === "glyph-fill") return { f: file("src/x.ts", { ...big, flags: [{ family: "solid", observed: e.value === "sc-obs" }] }), colour: "flags" };
  if (e.channel === "hatch") return { f: file("src/x.sql", { ...big, scanned: false, nloc: null, complexity: null, coverage: null }), colour: "flags" };
  if (e.channel === "ring") return { f: file("src/x.ts", big), colour: "flags", sel: "src/x.ts" };
  if (e.channel === "opacity") return { f: file("src/x.ts", big), colour: "flags", only: "cycles" };
  throw new Error(`no cell for ${e.id}`);
}

// @req ARCH-22
test("the legend's entries: each from a release; from 2.13 and before no two share a channel and value; every family has a glyph and words; later ones wait for their release", () => {
  assert.ok(HX_LEGEND.every((e) => /^2\.\d+$/.test(e.from)), "each entry names its release");
  const seen = new Map<string, string>();
  for (const e of ENTRIES) {
    const k = `${e.channel}:${e.colour ?? ""}:${e.value}`;
    assert.ok(!seen.has(k), `${e.id} shares ${k} with ${seen.get(k)}`);
    seen.set(k, e.id);
  }
  const was = (hxEntries("2.12") as Entry[]).map((e) => e.id);
  assert.ok(!was.some((id) => ["tdd", "changed", "gone", "later", "renamed", "new", "fixed"].includes(id)), "History's entries wait for 2.13");
  assert.ok(ENTRIES.some((e) => e.id === "changed") && !ENTRIES.some((e) => e.id === "temporal"), "temporal coupling waits for its detector (2.14)");
  for (const e of ENTRIES.filter((x) => x.channel === "glyph")) {
    assert.ok(GLYPHS[e.value], `${e.id} has a glyph`);
    assert.equal(HX_FAMILY_WORDS[e.value], e.word);
  }
  assert.deepEqual(ENTRIES.filter((e) => e.channel === "glyph").map((e) => e.value), ["solid", "coupling", "cycles", "complexity", "hotspot", "tdd"], "the families Now gives, then History's test-first family");
  assert.deepEqual(HX_RAMPS.flags, ["No flags", "Low", "Medium", "High", "Severe"]);
});

// @req ARCH-22
test("legend channels: a cell in each entry's state is drawn with that entry's value (fill class, glyph, glyph fill, hatch, ring, dimming; in History the change stroke, the rename's arrow, the pip and the fixed check), and the legend draws the same value for it", () => {
  for (const e of ENTRIES) {
    const { f, others = [], ...opts } = cellFor(e);
    const html = cvRenderMap({ files: [f, ...others], other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", ...opts });
    const cell = html.slice(html.indexOf('<a class="cv-node hx-cell'), html.indexOf("</a>", html.indexOf('<a class="cv-node hx-cell')));
    // A family is drawn as its glyph (sc-g-<family>), not just named in data-flags.
    const drawn = e.channel === "glyph" ? `sc-g-${e.value}` : e.value;
    assert.ok(cell.includes(drawn), `${e.id}: the cell carries ${drawn}`);
    const legend = html.slice(html.indexOf('<section class="hx-legend"'));
    assert.ok(legend.includes(drawn), `${e.id}: the legend shows ${drawn}`);
  }
});

// @req ARCH-22
test("nodeName word test: every legend entry from 2.13 and before appears as a word in the name of a cell in its state; the name gives the path, kind, its change in the range, the colour's value, each flag, what is new and fixed", () => {
  for (const e of ENTRIES) {
    const { f, colour, sel, only } = cellFor(e);
    const name = hxNodeName(f, colour, { sel, only, all: [f] });
    assert.ok(name.toLowerCase().includes(e.word.toLowerCase()), `${e.id}: "${e.word}" in "${name}"`);
  }
  const f = file("src/api/server.ts", { flags: [{ family: "cycles", observed: true }, { family: "solid", observed: false }] });
  assert.equal(hxNodeName(f, "flags", { all: [f] }), "src/api/server.ts, file: High, 2 flags: import cycle (observed), single responsibility (likely)");
  assert.equal(hxNodeName(file("a.ts"), "flags", { all: [] }), "a.ts, file: no flags");
  const all = [file("a.ts", { complexity: 13, churn: 0, coverage: null, nloc: 420, who: "codex" }), file("b.ts", { churn: 40 })];
  assert.equal(hxNodeName(all[0]!, "complexity", { all }), "a.ts, file: max complexity 13, no flags");
  assert.equal(hxNodeName(all[0]!, "churn", { all }), "a.ts, file: churn 0 lines, no flags");
  assert.equal(hxNodeName(all[0]!, "coverage", { all }), "a.ts, file: coverage not measured, no flags");
  assert.equal(hxNodeName(all[1]!, "coverage", { all }), "b.ts, file: coverage 90%, no flags");
  assert.equal(hxNodeName(all[0]!, "size", { all }), "a.ts, file: 420 code lines, no flags");
  assert.equal(hxNodeName(all[0]!, "who", { all }), "a.ts, file: last changed by Codex CLI, no flags");
  assert.equal(hxNodeName(all[1]!, "who", { all }), "b.ts, file: no AI mark on its last change, no flags");
  assert.equal(hxNodeName(file("x.sql", { scanned: false, nloc: null, complexity: null }), "complexity", { all }), "x.sql, file: max complexity not measured, no flags, not measured by the scan");
  assert.equal(hxNodeName(file("x.sql", { scanned: false, nloc: null }), "size", { all }), "x.sql, file: size not measured, no flags, not measured by the scan");
  assert.match(hxNodeName(file("a.ts"), "flags", { all, only: "cycles" }), /, filtered out: only import cycle shown$/);
  assert.match(hxNodeName(file("a.ts"), "flags", { all, sel: "a.ts" }), /, selected$/);
  // History: the change first, then the colour's value and flags, what is new and fixed in (A, playhead].
  const moved = file("src/new.ts", { change: "renamed", from: "src/old.ts", flags: [{ family: "cycles", observed: true, new: true }, { family: "tdd", observed: false, new: true }], fixed: 2 });
  assert.equal(hxNodeName(moved, "flags", { all: [moved] }), "src/new.ts, file: renamed from src/old.ts, High, 2 flags: import cycle (observed), test-first broken (likely), 2 new in range, 2 fixed in range");
  assert.equal(hxNodeName(file("src/old.ts", { change: "moved", to: "src/new.ts" }), "flags", { all }), "src/old.ts, file: removed in range, renamed to src/new.ts, no flags");
  assert.equal(hxNodeName(file("src/d.ts", { change: "later" }), "flags", { all }), "src/d.ts, file: not yet added, no flags");
  assert.equal(hxNodeName(file("src/n.ts", { change: "added" }), "flags", { all }), "src/n.ts, file: added in range, no flags");
  assert.match(hxNodeName(file("a.ts", { flags: [{ family: "cycles", observed: true }] }), "flags", { all, only: "new" }), /, filtered out: only new in range shown$/);
});

// @req UX-23
test("one name function for every node: a module says its files, how many are flagged and how many are too small to draw; a function or method its name and kind; each says filtered or selected", () => {
  assert.equal(hxNodeName({ path: "src/a", kind: "module", files: 3, flagged: 1, hidden: 2, flags: [{ family: "hotspot", observed: true }] }, "flags"), "src/a, module: 3 files, 1 flagged: hotspot 1 (observed), 2 too small to draw");
  assert.equal(hxNodeName({ path: "src/a", kind: "module", files: 1, flagged: 0, hidden: 0, flags: [] }, "flags", { sel: "src/a" }), "src/a, module: 1 file, 0 flagged, selected");
  // A module counts each family its files hold, in the legend's order, observed or likely.
  const two = [{ family: "cycles", observed: true }, { family: "solid", observed: false }, { family: "cycles", observed: true }];
  assert.equal(hxNodeName({ path: "m", kind: "module", files: 4, flagged: 3, hidden: 0, flags: two }, "size"), "m, module: 4 files, 3 flagged: single responsibility 1 (likely), import cycle 2 (observed)");
  const fn = { path: "a.ts#Reader.read", label: "Reader.read", kind: "method", flags: [], complexity: 3, nloc: 5, measures: ["flags", "complexity", "size"] };
  assert.equal(hxNodeName(fn, "complexity"), "Reader.read, method: complexity 3, no flags");
  assert.equal(hxNodeName(fn, "who"), "Reader.read, method: who wrote it not measured, no flags");
  assert.equal(hxNodeName(fn, "size", { only: "cycles" }), "Reader.read, method: 5 code lines, no flags, filtered out: only import cycle shown");
  assert.equal(hxTone("who", fn, [fn]), "hx-none");
  assert.equal(hxTone("complexity", fn, [fn]), "hx-s0");
});

// @req ARCH-22
test("severity: no flags is 0; observed counts whole and likely half, cycles, coupling and hotspots twice, up to Severe", () => {
  const sev = (...fs: [string, boolean][]) => hxSeverity(fs.map(([family, observed]) => ({ family, observed })));
  assert.deepEqual([sev(), sev(["solid", false]), sev(["complexity", true]), sev(["cycles", true]), sev(["cycles", false]), sev(["cycles", true], ["complexity", true]), sev(["cycles", true], ["hotspot", true]), sev(["cycles", true], ["hotspot", true], ["coupling", true])], [0, 1, 1, 2, 1, 3, 4, 4]);
  assert.equal(sev(["unknown", true]), 1, "a family it doesn't know weighs one");
});

// @req ARCH-11
test("tone: each colour's five steps, hatched when not measured; Who wrote it by product, one neutral for no AI mark", () => {
  const all = [file("a", { complexity: 3, churn: 0, coverage: 0.95, nloc: 10, who: "claude-code" }), file("b", { complexity: 12, churn: 50, coverage: 0.65, nloc: 1000, who: "nova" }), file("c", { complexity: 45, churn: 100, coverage: 0.3, nloc: 500 }), file("d", { scanned: false, complexity: null, coverage: null, nloc: null })];
  const t = (c: string) => all.map((f) => hxTone(c, f, all));
  assert.deepEqual(t("complexity"), ["hx-s0", "hx-s2", "hx-s4", "hx-none"]);
  assert.deepEqual(t("churn"), ["hx-s0", "hx-s2", "hx-s4", "hx-s0"]);
  assert.deepEqual(t("coverage"), ["hx-s0", "hx-s2", "hx-s4", "hx-none"]);
  assert.deepEqual(t("size"), ["hx-s0", "hx-s4", "hx-s2", "hx-none"]);
  assert.deepEqual(t("who"), ["hx-w1", "hx-wx", "hx-w0", "hx-w0"], "a product's slot, another product, no AI mark");
  assert.deepEqual(t("flags"), ["hx-s0", "hx-s0", "hx-s0", "hx-none"], "not scanned: not measured");
  assert.equal(hxTone("churn", file("z", { churn: 0 }), [file("z", { churn: 0 })]), "hx-s0", "no churn anywhere is the calmest");
  assert.equal(hxTone("pie", all[1]!, all), hxTone("flags", all[1]!, all), "an unknown colour is Flags");
});

// @req ARCH-22
test("small sizes: a cell under 4 is not drawn, a ring needs 8, a kind's keyline 12 (2.14: inset 4 px a side), a glyph 13 and a second glyph 28; a label needs room; SVG draws up to SVG_MAX_NODES files", () => {
  assert.deepEqual(hxLod(3, 100), { draw: false, ring: false, keyline: false, glyphs: 0, label: false });
  assert.deepEqual(hxLod(8, 8), { draw: true, ring: true, keyline: false, glyphs: 0, label: false });
  assert.deepEqual(hxLod(12, 40), { draw: true, ring: true, keyline: true, glyphs: 0, label: false });
  assert.deepEqual(hxLod(13, 13), { draw: true, ring: true, keyline: true, glyphs: 1, label: false });
  assert.deepEqual(hxLod(100, 27), { draw: true, ring: true, keyline: true, glyphs: 1, label: true });
  assert.deepEqual(hxLod(100, 40), { draw: true, ring: true, keyline: true, glyphs: 6, label: true });
  assert.deepEqual(hxLod(40, 30), { draw: true, ring: true, keyline: true, glyphs: 2, label: false });
  assert.ok(HX_LOD.cell < HX_LOD.ring && HX_LOD.ring < HX_LOD.keyline && HX_LOD.keyline < HX_LOD.glyph && HX_LOD.glyph < HX_LOD.stack);
  // Slice 6's bench:sim -- large run (PERF-8; docs/releases/2.12.md) redrew 6,000 files in 84 ms and 8,000 in 101 ms, over the tab click's 100 ms.
  assert.deepEqual(HX_LIMITS, { SVG_MAX_NODES: 6000, d3Aggregate: 3000 });
  assert.equal(SVG_MAX_NODES, HX_LIMITS.SVG_MAX_NODES);
});

// @req ARCH-22
test("the family count strip: each family's count in glyph order (TDD, S, L, I, D, cycles, complexity, hotspot, temporal), one segment a family with a count, so at most 9; its text reads TDD 4 · S 2 · cycles 1", () => {
  const f = (family: string, observed = true) => ({ family, observed });
  type Seg = { family: string; short: string; n: number; observed: boolean };
  const segs = hxStrip([f("cycles"), f("solid", false), f("tdd"), f("tdd"), f("solid", false), f("tdd"), f("tdd")]) as Seg[];
  assert.deepEqual(segs.map((x) => [x.family, x.n, x.observed]), [["tdd", 4, true], ["solid", 2, false], ["cycles", 1, true]], "a segment is observed when any of its flags is");
  assert.equal(hxStripShown(hxStripWords(segs), Infinity), "TDD 4 · S 2 · cycles 1");
  assert.deepEqual(hxStrip([]), []);
  const every = hxStrip(HX_LEGEND.filter((e) => e.channel === "glyph").map((e) => f(e.value))) as Seg[];
  assert.deepEqual(every.map((x) => x.short), ["TDD", "S", "L", "I", "D", "cycles", "complexity", "hotspot", "temporal"], "glyph order: the legend's headings, then each heading's families");
  assert.equal(every.length, 9);
  assert.deepEqual(hxStripWords(hxStrip(Array.from({ length: 1200 }, () => f("hotspot")))), ["hotspot 1.2k"], "as the page writes a number");
});

// @req ARCH-22
test("the strip at small sizes: the leading segments whose text fits the room, at HX_LOD.char a character, whole segments only; a module's header gives it its width less its pads and the name's least room, in SVG and on the 2D canvas alike", () => {
  const texts = ["TDD 4", "S 2", "cycles 1"];
  const width = (k: number) => texts.slice(0, k).join(" · ").length * HX_LOD.char;
  assert.equal(hxStripShown(texts, width(3)), "TDD 4 · S 2 · cycles 1");
  assert.equal(hxStripShown(texts, width(3) - 1), "TDD 4 · S 2");
  assert.equal(hxStripShown(texts, width(1)), "TDD 4");
  assert.equal(hxStripShown(texts, width(1) - 1), "");
  assert.equal(hxStripShown([], 100), "");
  assert.equal(hxStripRoom(200), 200 - 10 - HX_LOD.labelMin);
  assert.ok(hxStripRoom(10) < 0, "a header narrower than its pads and the name's room shows none");
});

// @req ARCH-22
test("glyphs: one shared SVG set, no emoji; filled when observed, hollow when likely; S, D and T drawn as letter shapes, never text, so a cell's visible text is only its name", () => {
  for (const family of Object.keys(SC_GLYPHS)) {
    const on = scGlyph(family, true, 10, 20, 12);
    const off = scGlyph(family, false, 10, 20, 12);
    assert.match(on, new RegExp(`^<g class="sc-g sc-g-${family} sc-obs" transform="translate\\(10 20\\)" aria-hidden="true">`));
    assert.match(off, / sc-lik"/);
    assert.ok(on.includes("<path") && !on.includes("<text"), family);
    assert.doesNotMatch(on, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u, "no emoji");
  }
  assert.equal(scGlyph("nope", true, 0, 0, 12), "", "an unknown family draws nothing");
  assert.match(scGlyph("cycles", true, 0, 0, 24), /scale\(2\)/);
});

// @req ARCH-22
test("each family's How to read text says the rule the server applies, with its limits: 400 lines, cyclomatic 10, CRAP 30; a cycle is a ring of files that import each other; the families are one list on the server, the link's filter and the legend", () => {
  const about = Object.fromEntries((HX_LEGEND as (Entry & { about?: string })[]).filter((e) => e.channel === "glyph").map((e) => [e.value, e.about ?? ""]));
  assert.match(about.solid!, new RegExp(`\\b${LARGE_FILE} or more code lines\\b`));
  assert.match(about.complexity!, new RegExp(`cyclomatic complexity ${COMPLEX}\\b`));
  assert.match(about.complexity!, new RegExp(`CRAP score of ${RISK_LIMIT} or more`));
  assert.match(about.cycles!, /a ring of files that import each other/);
  assert.deepEqual((HX_FAMILIES as Entry[]).map((e) => e.value), [...MAP_FAMILIES, "tdd"], "Now's families (2.14's with SOLID's L and I), and History's test-first");
  assert.match(about["solid-l"]!, /refuses or is empty/);
  assert.match(about["solid-i"]!, /stubs some of an interface's members while it implements others/);
  assert.deepEqual([...WEB_FAMILIES], [...MAP_FAMILIES], "Now's families are the server's");
  assert.deepEqual([...MAP_ONLY], ["tdd", ...MAP_FAMILIES, "new"], "only= takes every family the Map draws, and new");
  assert.match(about.tdd!, /without a test/);
});

// @req ARCH-22
test("the legend reads its words and samples from the entries: each mark (filled, hollow, not measured, faded, ringed) as its entry says it; each family's sample filled or hollow by its entry; the families under TDD, SOLID (with O: summary only) and Good design; one flag-words function for names and the table", () => {
  const x = file("db/x.sql", { bytes: 100_000, scanned: false, nloc: null, complexity: null, coverage: null });
  const y = file("src/y.ts", { bytes: 100_000, flags: [{ family: "solid", observed: false }, { family: "cycles", observed: true }] });
  const html = cvRenderMap({ files: [x, y], other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", only: "solid", sel: "src/y.ts" });
  const legend = html.slice(html.indexOf('<section class="hx-legend"'));
  for (const id of ["observed", "likely", "unmeasured", "filtered", "selected"]) {
    const mark = hxMark(id);
    assert.ok(mark && legend.includes(mark), `${id}: "${mark}" in the legend`);
    assert.ok(mark.toLowerCase().includes((HX_LEGEND as Entry[]).find((e) => e.id === id)!.word), `${id}: its mark says its word`);
  }
  const fams = HX_FAMILIES as (Entry & { observed: boolean; group: string })[];
  assert.deepEqual(fams.map((e) => [e.value, e.observed]), [["solid", false], ["solid-l", false], ["solid-i", false], ["coupling", true], ["cycles", true], ["complexity", true], ["hotspot", true], ["tdd", false]], "2.14 adds SOLID's L and I, each likely; temporal coupling waits for its detector");
  const how = legend.slice(legend.indexOf('<details class="hx-how"'));
  for (const e of fams) assert.ok(how.includes(`sc-g-${e.value} ${e.observed ? "sc-obs" : "sc-lik"}`), `${e.value}: its sample as the entry says`);
  assert.deepEqual(HX_GROUPS.map((g: { id: string; label: string }) => [g.id, g.label]), [["tdd", "TDD"], ["solid", "SOLID"], ["design", "Good design"]]);
  assert.deepEqual(fams.map((e) => e.group), ["solid", "solid", "solid", "solid", "design", "design", "design", "tdd"]);
  assert.match(legend, /<li class="hx-grp" data-group="solid"><h5[^>]*>SOLID<\/h5><ul class="plain">.*data-family="solid".*<\/ul><p class="meta hx-o">O: summary only/);
  assert.match(legend, /<li class="hx-grp" data-group="design"><h5[^>]*>Good design<\/h5><ul class="plain"><li class="hx-fam" data-family="cycles">/);
  assert.ok(!legend.includes('data-group="tdd"'), "no test-first flag here: its heading folds with its family");
  assert.equal(hxFlagWords(y.flags), "single responsibility (likely), import cycle (observed)");
  assert.equal(hxFlagWords([]), "");
  assert.ok(hxNodeName(y, "flags", { all: [y] }).endsWith(`2 flags: ${hxFlagWords(y.flags)}`));
  assert.ok(html.includes(`<td>${hxFlagWords(y.flags)}</td>`), "the table says the same words");
});

// @req ARCH-11
test("one entry per Colour by: each colour the page offers has its ramp (Who wrote it by product), tone and value in one table", () => {
  assert.deepEqual(Object.keys(HX_COLOURS), [...COLOURS]);
  for (const [k, c] of Object.entries(HX_COLOURS as Record<string, { ramp: string[] | null; tone: unknown; value: unknown }>)) {
    assert.equal(typeof c.tone, "function", k);
    assert.equal(typeof c.value, "function", k);
    if (k === "who") assert.equal(c.ramp, null);
    else assert.deepEqual(c.ramp, HX_RAMPS[k as keyof typeof HX_RAMPS], k);
  }
});

// @req ARCH-22
test("a cell's glyphs are the small-size rules' glyph size, one slot apart, from its right edge", () => {
  const f = file("src/x.ts", { bytes: 100_000, flags: [{ family: "cycles", observed: true }, { family: "hotspot", observed: true }, { family: "coupling", observed: true }] });
  const html = cvRenderMap({ files: [f], other: 0, capped: 0 }, { focus: "", href, tableHref: "#t", label: "Files", colour: "flags" });
  const cell = html.slice(html.indexOf('<a class="cv-node hx-cell'), html.indexOf("</a>", html.indexOf('<a class="cv-node hx-cell')));
  const xs = [...cell.matchAll(/class="sc-g [^"]*" transform="translate\(([\d.]+) /g)].map((m) => Number(m[1]));
  assert.equal(xs.length, 3);
  for (let i = 1; i < xs.length; i++) assert.equal(+(xs[i - 1]! - xs[i]!).toFixed(1), HX_LOD.slot);
  assert.ok(cell.includes(`scale(${+(HX_LOD.glyph / 12).toFixed(3)})`));
});

// @req UX-27 ARCH-22
test("a file the last step touched: under reduced motion it differs from a changed, untouched one only by its static corner tick, and its name says so; with motion it pulses instead, and the legend's change row explains the tick", () => {
  assert.ok(ENTRIES.some((e) => e.id === "touched" && e.channel === "tick" && e.value === "hx-tick" && e.from === "2.13"));
  const draw = (f: File, reduced: boolean) => {
    const html = cvRenderMap({ files: [f], other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true, reduced });
    const at = html.indexOf('<a class="cv-node hx-cell');
    return { cell: html.slice(at, html.indexOf("</a>", at) + 4), legend: html.slice(html.indexOf('<section class="hx-legend"')) };
  };
  const big = { bytes: 100_000, change: "modified" };
  const still = draw(file("src/x.ts", big), true).cell;
  const ticked = draw(file("src/x.ts", { ...big, touched: true }), true);
  const tick = ticked.cell.match(/<path class="hx-tick"[^>]*\/>/)?.[0];
  assert.ok(tick, "the corner tick is drawn");
  assert.equal(ticked.cell.replace(tick!, "").replace(", changed at this step", ""), still, "only the tick (and the word in its name) differ");
  assert.match(ticked.cell, /aria-label="[^"]*changed at this step"/);
  const pulsed = draw(file("src/x.ts", { ...big, touched: true }), false).cell;
  assert.ok(pulsed.includes(" hx-pulse") && !pulsed.includes("hx-tick"), "with motion: the pulse, no tick");
  assert.ok(!still.includes("hx-pulse"));
  assert.match(ticked.legend, /<li><svg class="hx-sw"[^>]*><rect[^>]*\/><path class="hx-tick"[^>]*\/><\/svg>Ticked: changed at this step<\/li>/);
});

// @req ARCH-29
test("one change table: each kind the map answer gives a file has its outline (a legend entry), an arrow only for a rename, and one wording that the cell's name and the panel both say", () => {
  assert.deepEqual(Object.keys(HX_CHANGES), ["modified", "added", "renamed", "removed", "moved", "later"], "the server's kinds (MapChange)");
  const outlines = new Set((HX_LEGEND as Entry[]).filter((e) => e.channel === "outline").map((e) => e.id));
  for (const [kind, c] of Object.entries(HX_CHANGES) as [string, { outline: string; arrow?: boolean }][]) {
    assert.ok(outlines.has(c.outline), `${kind}'s outline is a legend entry`);
    assert.equal(hxStroke(kind), (HX_LEGEND as Entry[]).find((e) => e.id === c.outline)!.value);
    assert.equal(!!c.arrow, kind === "renamed");
  }
  assert.deepEqual(Object.keys(HX_CHANGES).map((change) => hxChangeWords({ change, from: "src/a.ts", to: "src/b.ts" }).join(", ")), ["changed in range", "added in range", "renamed from src/a.ts", "removed in range", "removed in range, renamed to src/b.ts", "not yet added"]);
  assert.deepEqual(hxChangeWords({}), [], "no change, no words");
});

// @req ARCH-31 ARCH-22
test("a muted flag (ARCH-31): it still shows, its glyph outlined with a slash, but it leaves Colour by Flags (the cell's severity and fill, the family's count and the module's strip); the legend gains Muted · n, and the name says muted", () => {
  const cyc = { family: "cycles", observed: true };
  assert.equal(hxSeverity([cyc, { ...cyc, family: "coupling", muted: true }]), hxSeverity([cyc]), "a muted flag adds nothing to the severity");
  assert.equal(hxSeverity([{ ...cyc, muted: true }]), 0);
  assert.deepEqual(hxStrip([cyc, { family: "coupling", observed: true, muted: true }]).map((x) => x!.family), ["cycles"], "nor to the module's strip");
  const a = file("src/a.ts", { bytes: 100_000, flags: [{ ...cyc, muted: true }] });
  const b = file("src/b.ts", { bytes: 100_000, flags: [cyc] });
  const html = cvRenderMap({ files: [a, b], other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true });
  const cell = (path: string) => { const at = html.indexOf(`data-path="${path}"`); return html.slice(html.lastIndexOf("<a ", at), html.indexOf("</a>", at)); };
  assert.match(cell("src/a.ts"), /hx-cell hx-s0/, "a file whose only flag is muted has no flag colour");
  assert.match(cell("src/a.ts"), /<g class="sc-g sc-g-cycles sc-obs sc-muted"[^>]*>.*<path class="sc-slash" d="M1.5 10.5L10.5 1.5"\/>/);
  const legend = html.slice(html.indexOf('<section class="hx-legend"'));
  assert.match(legend, /data-family="cycles">.*?<span class="hx-n">1<\/span>/, "the family counts the files it colours");
  assert.match(legend, /<li class="hx-fam" data-family="muted">.*sc-muted.*<span>Muted<\/span><span class="hx-n">1<\/span><\/li>/, "Muted · n: the files with a muted flag");
  assert.ok(!cvRenderMap({ files: [b], other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true }).includes('data-family="muted"'), "no muted flag, no Muted row");
  assert.equal(hxNodeName(a, "flags", { all: [a] }), "src/a.ts, file: 1 flag: import cycle (observed, muted)");
  assert.equal(hxFlagWords([{ family: "solid", observed: false, muted: true }]), "single responsibility (likely, muted)");
});

/** A cell's markup in a rendered level, by its focus: from its link to its end. */
const cellOf = (html: string, focus: string) => {
  const at = html.indexOf(`data-focus="${focus}"`);
  const start = html.lastIndexOf("<a ", at);
  return html.slice(start, html.indexOf("</a>", at));
};
/** The Kinds legend's rows as they read, tags left out. */
const kindRows = (html: string) => [...html.slice(html.indexOf('class="hx-kinds"')).matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ""));

// @req ARCH-37
test("roles are Kinds (2.14): each of the six DDD roles is a keyline entry with its own word; a method whose type has a role is drawn with its keyline, inset 4 px, and its name says the role, likely when only a convention says so; the Kinds legend counts each", () => {
  const roles = ["aggregate-root", "entity", "value-object", "repository", "domain-service", "application-service"];
  const kinds = HX_KINDS as Entry[];
  assert.deepEqual(roles.map((r) => kinds.find((e) => e.id === r)?.word), ["aggregate root", "entity", "value object", "repository", "domain service", "application service"]);
  const fn = (name: string, owner: string | null, startLine: number, role: { role: string; confidence: string } | null) => ({ name, owner, startLine, cyclomatic: 1, cognitive: 0, nloc: 30, flags: [], role });
  const file = { path: "src/order.ts", functions: [fn("Order.add", "Order", 2, { role: "aggregate-root", confidence: "medium" }), fn("Repo.find", "Repo", 9, { role: "repository", confidence: "likely" }), fn("free", null, 20, null)] };
  const html = cvRenderSymbols(file, { level: "file", focus: "src/order.ts", href, tableHref: "#code?details=1", label: "Functions" });
  const add = cellOf(html, "src/order.ts#Order.add");
  const agg = kinds.find((e) => e.id === "aggregate-root")!;
  assert.match(add, /<rect class="hx-key hx-k-aggregate-root" data-kind="aggregate-root" /);
  assert.ok(add.includes(`stroke-dasharray="${agg.dash}"`), "the role's own dash");
  const box = (cls: string) => add.match(new RegExp(`<rect class="${cls}[^"]*"[^>]*? x="([\\d.]+)" y="([\\d.]+)"`))!.slice(1).map(Number);
  const outer = add.match(/<rect x="([\d.]+)" y="([\d.]+)"/)!.slice(1).map(Number);
  assert.deepEqual(box("hx-key").map((v, i) => +(v - outer[i]!).toFixed(1)), [4, 4], "inset 4 px from the cell's own rectangle");
  assert.match(add, /aria-label="Order\.add, method: aggregate root, /);
  assert.match(cellOf(html, "src/order.ts#Repo.find"), /aria-label="Repo\.find, method: repository \(likely\), /);
  assert.ok(!cellOf(html, "src/order.ts#free").includes("hx-key"), "a free function has no role");
  assert.deepEqual(kindRows(html), ["Aggregate root1", "Repository (likely)1"]);
});

// @req ARCH-36
test("the kind keyline (2.14): each kind (endpoint, table, column, then the six DDD roles) is a keyline entry from 2.14 with its own dash, word and label, apart from 2.13's channels; a node's name says its kind word, a role's after its kind, likely when a convention alone says so", () => {
  const kinds = HX_KINDS as Entry[];
  assert.deepEqual(kinds.map((e) => e.id), ["endpoint", "table", "column", "aggregate-root", "entity", "value-object", "repository", "domain-service", "application-service", "infra-file", "job", "stage", "service", "resource"]);
  assert.ok(kinds.every((e) => e.channel === "keyline" && e.from === (["infra-file", "job", "stage", "service", "resource"].includes(e.id) ? "2.15" : "2.14") && e.value === `hx-k-${e.id}` && e.label && /^[\d.]+( [\d.]+)*$/.test(e.dash!)), "each a keyline class with a dash pattern; Infra's (ARCH-41) from 2.15");
  assert.equal(hxNodeName({ path: "ci:Dockerfile#deps", label: "deps", kind: "stage", flags: [], measures: ["flags"] }, "flags", {}), "deps, Docker stage: no flags");
  assert.equal(new Set(kinds.map((e) => e.dash)).size, kinds.length, "one dash pattern per kind");
  assert.ok(!hxEntries("2.13").some((e) => e.channel === "keyline"), "kinds wait for 2.14");
  assert.ok(!kinds.some((e) => ENTRIES.some((x) => x.value === e.value)), "never a 2.13 channel's value: not the outer stroke, not the ring");
  assert.equal(hxNodeName({ path: "api:GET /users", label: "GET /users", kind: "endpoint", flags: [], measures: ["flags"] }, "flags", {}), "GET /users, endpoint: no flags");
  assert.equal(hxNodeName({ path: "db:sql:db.users", label: "users", kind: "table", flags: [], measures: ["flags"], change: "removed" }, "flags", {}), "users, table: removed in range, no flags");
  assert.equal(hxNodeName({ path: "a.ts#A.f", label: "A.f", kind: "method", flags: [], role: { role: "value-object", confidence: "high" }, measures: ["flags"] }, "flags", {}), "A.f, method: value object, no flags");
  assert.equal(hxNodeName({ path: "a.ts#A.f", label: "A.f", kind: "method", flags: [], role: { role: "entity", confidence: "likely" }, measures: ["flags"] }, "flags", {}), "A.f, method: entity (likely), no flags");
  assert.equal(hxNodeName({ path: "a.ts#A.f", label: "A.f", kind: "method", flags: [], role: { role: "repository", confidence: "set" }, measures: ["flags"] }, "flags", {}), "A.f, method: repository, no flags", "wit.json's role is plain");
  assert.equal(hxKeyline({ kind: "column" }), "column");
  assert.equal(hxKeyline({ kind: "method", role: { role: "entity", confidence: "medium" } }), "entity");
  assert.equal(hxKeyline({ kind: "method", role: { role: "no-such-role", confidence: "set" } }), null, "a role no entry has draws no keyline");
  assert.equal(hxKeyline({ kind: "file" }), null);
});
