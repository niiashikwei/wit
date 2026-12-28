// The Map in History (ARCH-29, ARCH-26; web/src/history/timemap.js and code/map.js): HEAD's files and the range's
// files HEAD lacks as one union, so nothing moves as the playhead does; each file's change in (A, playhead] as its
// outer stroke (solid changed, dashed ghost removed, an arrow from a renamed file's old place, dotted not yet added);
// the flags held at the playhead in place of Now's (filled observed, hollow likely, muted left out), a "+" pip on a
// file with a flag new, worse or reintroduced there, only=new, and the legend's change rows, New · n and Fixed · n.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hmAsks, hmFiles, hmGraph, hmPanel } from "../web/src/history/timemap.js";
import { cvLayered, cvRenderDepMap } from "../web/src/code/depmap.js";
import { cvMatrixRows, cvRenderMatrix } from "../web/src/code/depmatrix.js";
import { cvRenderMap } from "../web/src/code/map.js";
import { cvStepFigure, renderCodeView } from "../web/src/code/view.js";
import { codeCtx } from "../web/src/nav.js";
import { CODEBASE } from "./helpers/paradigmFixture.ts";

type Flag = { family: string; observed: boolean; new?: boolean };
type File = { path: string; group: string; bytes: number; scanned: boolean; nloc: number | null; complexity: number | null; churn: number; coverage: number | null; who: string | null; flags: Flag[]; change?: string | null; from?: string; to?: string; fixed?: number };
const file = (path: string, group: string, more: Partial<File> = {}): File => ({ path, group, bytes: 40_000, scanned: true, nloc: 100, complexity: 4, churn: 10, coverage: 0.9, who: null, flags: [{ family: "hotspot", observed: true }], ...more });
const shown = { sha: "a".repeat(40), subject: "s", attribution: { mark: "none", label: "no AI mark", basis: null } };
const item = (cls: string, family: string, subjects: string[], more: Record<string, unknown> = {}) => ({ fid: `${family}-${subjects.join()}`, class: cls, family, rule: family, severity: 1, blame: "exact", event: false, subjects, commit: shown, source: "observed", confidence: "certain", ...more });
const href = (focus: string, to: { only?: string | null; sel?: string } = {}) => `#code?focus=${encodeURIComponent(focus)}${to.only ? `&only=${to.only}` : ""}`;

const HEAD = [file("src/api/a.ts", "src/api"), file("src/api/new.ts", "src/api"), file("src/api/d.ts", "src/api"), file("src/db/q.ts", "src/db")];
const MAP = {
  changes: [
    { path: "src/api/a.ts", change: "modified" },
    { path: "src/api/c.ts", change: "removed" },
    { path: "src/api/d.ts", change: "later" },
    { path: "src/api/new.ts", change: "renamed", from: "src/api/old.ts" },
    { path: "src/api/old.ts", change: "moved", to: "src/api/new.ts" },
    { path: "src/db/z.ts", change: "added" },
  ],
  extra: [{ path: "src/api/c.ts", bytes: 900 }, { path: "src/api/old.ts", bytes: 2000 }, { path: "src/db/z.ts", bytes: 10 }, { path: "lib/x.ts", bytes: 5 }],
  flags: [
    item("introduced", "cycles", ["src/api/a.ts", "src/api/new.ts"]),
    item("carried", "solid", ["src/api/a.ts"], { source: "proxy", confidence: "likely" }),
    item("worse", "complexity", ["src/db/q.ts"]),
    item("introduced", "tdd", ["src/api/a.ts"], { event: true, source: "proxy", confidence: "likely" }),
    item("carried", "coupling", ["src/db/q.ts"], { muted: true }),
    item("introduced", "tests", ["src/db/q.ts"], { event: true, source: "guardrail", confidence: "high" }),
  ],
  fixed: [item("fixed", "cycles", ["src/db/q.ts", "src/api/c.ts"])],
  edges: [],
  edgesCut: 0,
};

// @req ARCH-29 ARCH-26
test("the union: HEAD's files with the range's files HEAD lacks, each in its module (the longest HEAD group it is under), sized by its bytes and not measured; each with its change and its flags at the playhead, observed or likely, new, the muted and the unglyphed left out; a fixed count", () => {
  const u = hmFiles(HEAD, MAP, { focus: "" });
  assert.deepEqual(u.map((f) => [f.path, f.group, f.change ?? null]), [
    ["src/api/a.ts", "src/api", "modified"],
    ["src/api/new.ts", "src/api", "renamed"],
    ["src/api/d.ts", "src/api", "later"],
    ["src/db/q.ts", "src/db", null],
    ["src/api/c.ts", "src/api", "removed"],
    ["src/api/old.ts", "src/api", "moved"],
    ["src/db/z.ts", "src/db", "added"],
    ["lib/x.ts", "lib", null],
  ], "HEAD's in its order, then the range's others in theirs; a file under no HEAD group in its top folder");
  const by = new Map(u.map((f) => [f.path, f]));
  assert.deepEqual([by.get("src/api/new.ts")!.from, by.get("src/api/old.ts")!.to], ["src/api/old.ts", "src/api/new.ts"]);
  assert.deepEqual(by.get("src/api/c.ts"), { path: "src/api/c.ts", group: "src/api", bytes: 900, scanned: false, nloc: null, complexity: null, churn: 0, coverage: null, who: null, flags: [], fixed: 1, change: "removed" });
  assert.deepEqual(by.get("src/api/a.ts")!.flags, [{ family: "cycles", observed: true, new: true }, { family: "solid", observed: false, new: false }, { family: "tdd", observed: false, new: true }], "Now's hotspot gives way to the flags at the playhead");
  assert.deepEqual([by.get("src/db/q.ts")!.flags, by.get("src/db/q.ts")!.fixed], [[{ family: "complexity", observed: true, new: true }, { family: "coupling", observed: true, new: false, muted: true }], 1], "worse is new; a muted flag is kept, marked (its glyph slashed, out of the fill); a family with no glyph is left out");
  assert.deepEqual(by.get("src/api/d.ts")!.flags, []);
  // Under a focus, only the range's files below it join.
  assert.deepEqual(hmFiles(HEAD.slice(0, 3), MAP, { focus: "src/api" }).map((f) => f.path), ["src/api/a.ts", "src/api/new.ts", "src/api/d.ts", "src/api/c.ts", "src/api/old.ts"]);
  // A file under no HEAD group: in its folder, or the focus's own group when it is right under it.
  assert.deepEqual(hmFiles([], { ...MAP, extra: [{ path: "top.ts", bytes: 1 }, { path: "src/api/x.ts", bytes: 1 }] }, { focus: "src/api" }).map((f) => [f.path, f.group]), [["src/api/x.ts", "src/api"]]);
  assert.deepEqual(hmFiles([], { ...MAP, extra: [{ path: "top.ts", bytes: 1 }] }, { focus: "" }).map((f) => f.group), [""]);
  assert.deepEqual(hmFiles([], { ...MAP, extra: [{ path: "src/new/x.ts", bytes: 1 }] }, { focus: "src" }).map((f) => f.group), ["src/new"], "below the focus: its child folder");
  assert.deepEqual(hmFiles([file("src/a.ts", "src"), file("src/api/b.ts", "src/api")], { ...MAP, extra: [{ path: "src/api/deep/x.ts", bytes: 1 }] }, { focus: "" }).at(-1)!.group, "src/api", "the longest group it is under");
});

// @req ARCH-29
test("drawn in History: the outer stroke by change, the arrow from a renamed file's ghost, the pip on a file with a new flag; only=new fades the rest; the legend's change rows, New · n (a link to only=new) and Fixed · n with its check", () => {
  const files = hmFiles(HEAD, MAP, { focus: "" });
  const html = cvRenderMap({ files, other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true });
  const cell = (path: string) => {
    const at = html.indexOf(`data-path="${path}"`);
    return html.slice(html.lastIndexOf("<a ", at), html.indexOf("</a>", at));
  };
  assert.match(cell("src/api/a.ts"), /hx-cell [^"]*hx-chg/);
  assert.match(cell("src/api/c.ts"), /hx-cell [^"]*hx-gone/);
  assert.match(cell("src/api/d.ts"), /hx-cell [^"]*hx-later/);
  assert.match(cell("src/api/new.ts"), /hx-cell [^"]*hx-chg[^"]*"/, "a renamed file is changed");
  assert.match(cell("src/api/new.ts"), /<path class="hx-ren" d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+" marker-end="url\(#hx-arw\)"\/>/, "its arrow from the old place");
  assert.ok(html.includes('<marker id="hx-arw"'));
  assert.ok(cell("src/api/a.ts").includes('class="hx-pip"') && !cell("src/api/d.ts").includes("hx-pip"));
  assert.ok(cell("src/db/q.ts").includes("sc-g-fixed"), "a flag fixed there: its check");
  assert.match(cell("src/db/q.ts"), /<g class="sc-g sc-g-coupling sc-obs sc-muted"/, "a muted flag's glyph is slashed");
  const legend = html.slice(html.indexOf('<section class="hx-legend"'));
  for (const w of ["Changed in range", "Removed in range", "Renamed from", "Not yet added"]) assert.ok(legend.includes(w), w);
  assert.match(legend, /<a href="#code\?focus=&amp;only=new"[^>]*>.*New in range<\/span>.*<span class="hx-n">3<\/span>/, "the files with a new flag: a, new and q");
  assert.match(legend, /sc-g-fixed.*Fixed<\/span><span class="hx-n">2<\/span>/, "two files with a flag fixed in range");
  const now = cvRenderMap({ files: HEAD, other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags" });
  assert.ok(!now.includes("Changed in range") && !now.includes("hx-pip"), "Now has no change rows");
  // only=new: the files with no new flag fade; the legend's link turns it off.
  const only = cvRenderMap({ files, other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true, only: "new" });
  const dimmed = (path: string) => /hx-cell [^"]*hx-dim/.test(only.slice(only.lastIndexOf("<a ", only.indexOf(`data-path="${path}"`)), only.indexOf(`data-path="${path}"`)));
  assert.deepEqual(["src/api/a.ts", "src/db/q.ts", "src/api/d.ts", "src/api/c.ts"].map(dimmed), [false, false, true, true]);
  assert.match(only, /<p class="meta hx-shown" role="status">3 of 8 files shown<\/p>/);
  assert.match(only.slice(only.indexOf('<section class="hx-legend"')), /<a href="#code\?focus=" aria-current="true">/);
  // A rename whose old place isn't drawn has no arrow.
  const lone = cvRenderMap({ files: files.filter((f) => f.path !== "src/api/old.ts"), other: 0, capped: 0 }, { focus: "", href, tableHref: "#code?details=1", label: "Files", colour: "flags", hist: true });
  assert.doesNotMatch(lone, /marker-end="url\(#hx-arw\)"/);
});

// @req ARCH-26 ARCH-29
test("the selected file in History's panel: its change, then each flag held at the playhead with its family, class, source and confidence, and when it came: introduced, reintroduced or fixed in a commit, worse since one, at or before the range's start (reading earlier history, k%; or before History's first commit; or not read yet) or blame pending, with the commit's AI mark and its basis", () => {
  const sha = (c: string) => c.repeat(40);
  const ai = { sha: sha("b"), subject: "feat: x", attribution: { mark: "ai", label: "AI (Claude Code)", basis: "trailer" } };
  const linked = { sha: sha("c"), via: sha("9"), subject: null, attribution: { mark: "ai", label: "AI (Codex CLI)", basis: "linked session", confidence: 0.82 } };
  const at = (k: string) => ({ sha: sha(k), subject: null, attribution: { mark: "none", label: "no AI mark", basis: null } });
  const m = {
    ...MAP,
    flags: [
      item("introduced", "cycles", ["src/a.ts"], { commit: ai }),
      item("reintroduced", "complexity", ["src/a.ts"], { commit: linked }),
      item("worse", "coupling", ["src/a.ts"], { commit: at("d"), worseSince: sha("e") }),
      item("carried", "solid", ["src/a.ts"], { blame: "bounded", commit: at("1"), progress: { k: 40, reading: true }, horizon: false, source: "proxy", confidence: "likely" }),
      item("carried", "hotspot", ["src/a.ts"], { blame: "bounded", commit: at("2"), progress: { k: 100, reading: false }, horizon: true }),
      item("carried", "cycles", ["src/a.ts", "src/b.ts"], { fid: "k2", blame: "bounded", commit: at("3"), progress: { k: 10, reading: false }, horizon: false }),
      item("introduced", "solid-i", ["src/a.ts"], { fid: "j1", blame: "bounded", commit: at("4"), stopped: "joins", source: "proxy", confidence: "likely" }),
      item("carried", "solid-l", ["src/a.ts"], { fid: "j2", blame: "bounded", commit: at("5"), progress: { k: 10, reading: false }, horizon: false, source: "proxy", confidence: "likely" }),
      item("introduced", "tdd", ["src/a.ts"], { blame: "pending", commit: null, event: true, source: "proxy", confidence: "likely" }),
      item("carried", "coupling", ["src/a.ts"], { fid: "m", muted: true }),
      item("introduced", "cycles", ["src/zzz.ts"]),
    ],
    fixed: [item("fixed", "complexity", ["src/a.ts"], { commit: at("f") })],
    changes: [{ path: "src/a.ts", change: "renamed", from: "src/z.ts" }],
  };
  const html = hmPanel(m, "src/a.ts");
  const lines = [...html.matchAll(/<span class="hm-line">(.*?)<\/span><span class="hm-why/g)].map((x) => x[1]!.replace(/<[^>]+>/g, ""));
  assert.deepEqual(lines, [
    "Import cycles · introduced · observed, certain: introduced in bbbbbbb “feat: x” · AI (Claude Code) (trailer)",
    "Complexity and change risk · reintroduced · observed, certain: reintroduced in ccccccc (via merge of 9999999) · AI (Codex CLI) (linked session, 82%)",
    "Coupling and layering · worse · observed, certain: introduced in ddddddd · no AI mark; worse since eeeeeee",
    "Single responsibility · carried · proxy, likely: introduced at or before 1111111 (reading earlier history, 40%)",
    "Hotspot · carried · observed, certain: introduced at or before 2222222, the first commit History reads",
    "Import cycles · carried · observed, certain: introduced at or before 3333333: the earlier history isn't read yet",
    "Interface segregation · introduced · proxy, likely: introduced at or before 4444444: the search for its commit stopped there",
    "Liskov substitution · carried · proxy, likely: introduced at or before 5555555, where the history read starts (a design proxy is looked for only in what is read)",
    "Test-first broken · introduced · proxy, likely: blame pending, History is still reading earlier commits",
    "Coupling and layering · carried, muted · observed, certain: introduced in aaaaaaa “s” · no AI mark",
    "Complexity and change risk · fixed · observed, certain: fixed in fffffff · no AI mark",
  ]);
  // A worse flag says its latest rise whatever its blame: bounded or pending too.
  const worse = hmPanel({ ...m, flags: [item("worse", "complexity", ["src/a.ts"], { blame: "bounded", commit: at("1"), progress: { k: 10, reading: false }, horizon: false, worseSince: sha("e") }), item("worse", "cycles", ["src/a.ts"], { blame: "pending", commit: null, worseSince: sha("d") })], fixed: [] }, "src/a.ts");
  assert.deepEqual([...worse.matchAll(/<span class="hm-line">(.*?)<\/span><span class="hm-why/g)].map((x) => x[1]!.replace(/<[^>]+>/g, "").replace(/^.*?: /, "")), [
    "introduced at or before 1111111: the earlier history isn't read yet; worse since eeeeeee",
    "blame pending, History is still reading earlier commits; worse since ddddddd",
  ]);
  assert.match(html, /^<section class="hm-sel" aria-labelledby="hm-sel-h"><h4 id="hm-sel-h">src\/a\.ts<\/h4><p class="meta">renamed from src\/z\.ts<\/p>/);
  assert.doesNotMatch(html, /zzz/, "another file's flag isn't listed");
  assert.equal(hmPanel({ ...m, flags: [], fixed: [], changes: [] }, "src/q.ts"), '<section class="hm-sel" aria-labelledby="hm-sel-h"><h4 id="hm-sel-h">src/q.ts</h4><p class="meta">No flags at the playhead.</p></section>');
  const said = (change: Record<string, string>) => /<p class="meta">([^<]*)<\/p><p class="meta">No flags/.exec(hmPanel({ ...m, flags: [], fixed: [], changes: [{ path: "src/q.ts", ...change }] }, "src/q.ts"))![1];
  assert.deepEqual([said({ change: "later" }), said({ change: "added" }), said({ change: "modified" }), said({ change: "removed" }), said({ change: "moved", to: "src/r.ts" })], ["not yet added", "added in range", "changed in range", "removed in range", "removed in range, renamed to src/r.ts"]);
  assert.match(hmPanel({ ...m, flags: [item("introduced", "tests", ["src/q.ts"], { source: "guardrail", confidence: "high" })], fixed: [] }, "src/q.ts"), /<b>tests<\/b> · introduced · guardrail, high/, "a family with no glyph by its own name");
  // Each flag's rule and evidence sentence (§The stage, the side panel): its rule id, what the rule finds, and the files it names.
  const why = [...html.matchAll(/<span class="hm-why meta">(.*?)<\/span>/g)].map((x) => x[1]!.replace(/<[^>]+>/g, ""));
  assert.equal(why[0], "Rule cycles: The file is in a ring of files that import each other. Seen in src/a.ts.");
  assert.equal(why[5], "Rule cycles: The file is in a ring of files that import each other. Seen in src/a.ts and src/b.ts.");
  assert.match(hmPanel({ ...m, flags: [item("introduced", "tests", ["src/q.ts", "src/r.ts", "src/s.ts"], { rule: "guardrail:no-skip", source: "guardrail", confidence: "high" })], fixed: [] }, "src/q.ts"), /<span class="hm-why meta">Rule <code>guardrail:no-skip<\/code>: Seen in src\/q\.ts, src\/r\.ts and src\/s\.ts\.<\/span>/, "a family with no sentence of its own: the rule and its files");
});

// @req ARCH-29
test("the Code tab draws the union in History once the Map at the playhead is read: a range's file HEAD lacks is a ghost cell and HEAD's changed file has its stroke; in Now, or before it is read, HEAD's files as they are", () => {
  const scope = { view: "code", from: "v2.10.1", to: "v2.11.1" };
  const ctx = (s: Record<string, unknown>) => codeCtx({ scope: { ...scope, ...s }, ...s });
  const head = CODEBASE.system.map.files[0]!.path;
  const map = { changes: [{ path: head, change: "modified" }, { path: "src/analyze/gone.ts", change: "removed" }], extra: [{ path: "src/analyze/gone.ts", bytes: 90_000 }], flags: [], fixed: [], edges: [], edgesCut: 0 };
  const html = renderCodeView(CODEBASE.system, ctx({ time: { history: true, map: { map }, sheet: "side" } }));
  assert.match(html, /<a class="cv-node hx-cell [^"]*hx-gone[^"]*" href="[^"]*" data-focus="src\/analyze\/gone\.ts"/);
  assert.match(html, new RegExp(`hx-chg[^"]*" href="[^"]*" data-focus="${head.replace(/[./]/g, "\\$&")}"`));
  assert.ok(html.includes('aria-label="Change in range"'));
  for (const time of [{ history: false, sheet: "side" }, { history: true, map: undefined, sheet: "side" }]) {
    const plain = renderCodeView(CODEBASE.system, ctx({ time }));
    assert.ok(!plain.includes("gone.ts") && !plain.includes("hx-chg"), JSON.stringify(time));
  }
});

// @req UX-27
test("hmFiles marks the files the last step touched (touched: true), and only those", () => {
  const u = hmFiles(HEAD, MAP, { focus: "", touched: ["src/api/a.ts", "src/api/new.ts"] });
  assert.deepEqual(u.filter((f) => f.touched).map((f) => f.path), ["src/api/a.ts", "src/api/new.ts"]);
  assert.ok(hmFiles(HEAD, MAP, { focus: "" }).every((f) => !("touched" in f)), "none without a step");
});

// @req ARCH-31 ARCH-26
test("Mute in the panel (ARCH-31): where a change can be made, each state flag held at the playhead has an aria-pressed toggle keyed by its fid (Mute, or Unmute when muted), so a redraw keeps the same button; an event, a fixed flag and a read-only page have none", () => {
  const m = {
    ...MAP,
    changes: [],
    flags: [item("introduced", "cycles", ["src/a.ts", "src/b.ts"], { fid: "f1" }), item("carried", "coupling", ["src/a.ts"], { fid: "f2", muted: true }), item("introduced", "tdd", ["src/a.ts"], { fid: "e1", event: true, source: "proxy", confidence: "likely" })],
    fixed: [item("fixed", "complexity", ["src/a.ts"], { fid: "x1" })],
  };
  const html = hmPanel(m, "src/a.ts", { mute: true });
  const buttons = [...html.matchAll(/<button [^>]*>[^<]*<\/button>/g)].map((x) => x[0]);
  assert.deepEqual(buttons, [
    '<button type="button" class="btn hm-mute" id="hm-mute-f1" data-mute="f1" aria-pressed="false">Mute</button>',
    '<button type="button" class="btn hm-mute" id="hm-mute-f2" data-mute="f2" aria-pressed="true">Unmute</button>',
  ], "a button in the design's own style (btn), as Copy as Markdown is: the 2.13 checklist walk found it drawn as the browser's grey button");
  assert.match(html, /<li class="hm-flag" id="hm-f-f1"><span class="hm-line">/, "each row keyed by its fid, its words in their own element (the button stays the same element when they change)");
  assert.ok(!hmPanel(m, "src/a.ts").includes("<button"), "no change can be made here (a snapshot, the desktop app): no Mute");
});

// @req ARCH-26
test("hmAsks: the fids of the selected file's flags whose blame stops at the range's start with earlier history not read yet, so opening the file asks History to read it (plan §3); none reading now, at History's first commit, or a design proxy's (its blame is bisected over the history read, never read by the filler: one whose search stopped or one at the fold's base), exact, or on another file", () => {
  const sha = "1".repeat(40);
  const at = { sha, subject: null, attribution: { mark: "none", label: "no AI mark", basis: null } };
  const m = {
    ...MAP,
    flags: [
      item("carried", "cycles", ["src/a.ts", "src/b.ts"], { fid: "b1", blame: "bounded", commit: at, progress: { k: 10, reading: false }, horizon: false }),
      item("carried", "solid", ["src/a.ts"], { fid: "b2", blame: "bounded", commit: at, progress: { k: 40, reading: true }, horizon: false }),
      item("carried", "hotspot", ["src/a.ts"], { fid: "b3", blame: "bounded", commit: at, progress: { k: 100, reading: false }, horizon: true }),
      item("introduced", "solid-i", ["src/a.ts"], { fid: "b5", blame: "bounded", commit: at, stopped: "joins", source: "proxy" }),
      item("carried", "solid-l", ["src/a.ts"], { fid: "b6", blame: "bounded", commit: at, progress: { k: 10, reading: false }, horizon: false, source: "proxy" }),
      item("introduced", "complexity", ["src/a.ts"], { fid: "e1" }),
      item("carried", "coupling", ["src/z.ts"], { fid: "b4", blame: "bounded", commit: at, progress: { k: 0, reading: false }, horizon: false }),
    ],
    fixed: [],
  };
  assert.deepEqual(hmAsks(m, "src/a.ts"), ["b1"]);
  assert.deepEqual(hmAsks(m, "src/q.ts"), []);
});

/** A map answer whose edges are the range's union, each there at the playhead or not, and a file only the range had. */
const graphMap = (there: boolean) => ({
  changes: [], flags: [], fixed: [], edgesCut: 0,
  extra: [{ path: "lib/old.ts", bytes: 10 }],
  edges: [["src/api/a.ts", "src/db/q.ts", there], ["src/api/b.ts", "src/db/q.ts", false], ["src/db/q.ts", "src/api/a.ts", true], ["lib/old.ts", "src/api/a.ts", false], ["src/api/a.ts", "src/api/b.ts", true]] as [string, string, boolean][],
});
const graphNodes = [{ path: "src/api", files: 2, nloc: 10 }, { path: "src/db", files: 1, nloc: 5 }];

// @req ARCH-29
test("Dependencies and Matrix in History draw the range's union graph (hmGraph): HEAD's nodes at the level and those only the range had, each edge the files importing across it, ghosted when none is there at the playhead; inside one node, none", () => {
  const g = hmGraph(graphNodes, graphMap(true), { focus: "" });
  assert.deepEqual(g.nodes.map((n: { path: string; ghost?: boolean }) => [n.path, !!n.ghost]), [["src/api", false], ["src/db", false], ["lib", true]]);
  assert.deepEqual(g.edges, [
    { from: "src/api", to: "src/db", weight: 2, ghost: false },
    { from: "src/db", to: "src/api", weight: 1, ghost: false },
    { from: "lib", to: "src/api", weight: 1, ghost: true },
  ]);
  assert.deepEqual(hmGraph(graphNodes, graphMap(false), { focus: "" }).edges[0], { from: "src/api", to: "src/db", weight: 2, ghost: true }, "neither file import there: ghosted");
  // Inside a module: its parts, a file of the range under it a ghost part of its own.
  const parts = [{ path: "src/api/a.ts" }, { path: "src/api/b.ts" }];
  const inside = hmGraph(parts, { ...graphMap(true), extra: [{ path: "src/api/gone.ts", bytes: 4 }, { path: "src/api/old/x.ts", bytes: 4 }], edges: [["src/api/gone.ts", "src/api/a.ts", false], ["src/api/a.ts", "src/api/b.ts", true], ["src/api/a.ts", "src/db/q.ts", true]] }, { focus: "src/api" });
  assert.deepEqual(inside.nodes.map((n: { path: string }) => n.path), ["src/api/a.ts", "src/api/b.ts", "src/api/gone.ts", "src/api/old"], "a range-only file in a folder below the focus: that folder");
  assert.deepEqual(inside.edges, [{ from: "src/api/gone.ts", to: "src/api/a.ts", weight: 1, ghost: true }, { from: "src/api/a.ts", to: "src/api/b.ts", weight: 1, ghost: false }], "an import out of the level is left out");
});

// @req ARCH-29
test("the union graph's layout and order are the same at every playhead: nodes keep their places and the matrix its rows as edges come and go", () => {
  const at = (there: boolean) => hmGraph(graphNodes, graphMap(there), { focus: "" });
  const place = (there: boolean) => { const g = at(there); return cvLayered(g.nodes.map((n: { path: string }) => n.path), g.edges, { w: 600, h: 300 }).nodes.map((n) => [n.id, n.x, n.y]); };
  assert.deepEqual(place(true), place(false));
  const ids = (there: boolean) => { const g = at(there); return cvMatrixRows(g.nodes, g.edges).ids; };
  assert.deepEqual(ids(true), ids(false));
});

// @req ARCH-29
test("a ghosted edge is drawn faded and dashed and said \"not at the playhead\", in the dependency map and the matrix; never as a cycle there", () => {
  const g = hmGraph(graphNodes, graphMap(false), { focus: "" });
  const href = (p: string) => `#code?focus=${p}`;
  const map = cvRenderDepMap(g.nodes, g.edges, { href, label: "Modules and their imports" });
  assert.match(map, /<path class="cv-edge cv-ghost"/);
  assert.ok(map.includes('aria-label="src/api: imports src/db (2, not at the playhead); imported by src/db, lib"'), map.match(/aria-label="src\/api:[^"]*"/)?.[0]);
  assert.ok(!map.includes("cv-in-cyc") && !map.includes("cv-cyc\""), "api and db import each other in the range, but not at the playhead: no cycle drawn");
  assert.match(map, /Faded dashed arrows: imports not there at the playhead\./);
  const live = cvRenderDepMap(g.nodes, hmGraph(graphNodes, graphMap(true), { focus: "" }).edges, { href });
  assert.ok(live.includes("cv-in-cyc"), "both ways there at the playhead: a cycle");
  const mx = cvRenderMatrix(g.nodes, g.edges, { href, unit: "file import" });
  assert.ok(mx.includes('class="num cv-mghost" aria-label="src/api imports src/db: 2 file imports, not at the playhead"'), mx.match(/<td class="num[^"]*" aria-label="src\/api imports src\/db[^"]*"/)?.[0]);
  assert.ok(!mx.includes("cv-mcyc"), "no cycle at the playhead");
});

// @req ARCH-29
test("the Code tab draws Dependencies and Matrix from the union once the Map at the playhead is read; in Now, HEAD's graph", () => {
  const scope = { view: "code", from: "v2.10.1", to: "v2.11.1" };
  const ctx = (s: Record<string, unknown>) => codeCtx({ scope: { ...scope, ...s }, ...s });
  const [m0, m1] = CODEBASE.system.modules.map((n: { path: string }) => n.path);
  const map = { changes: [], extra: [{ path: "zz/gone.ts", bytes: 90 }], flags: [], fixed: [], edgesCut: 0, edges: [[`${m0}/x.ts`, `${m1}/y.ts`, false], ["zz/gone.ts", `${m0}/x.ts`, false]] };
  for (const pic of ["deps", "matrix"]) {
    const html = renderCodeView(CODEBASE.system, ctx({ pic, time: { history: true, map: { map }, sheet: "side" } }));
    assert.ok(html.includes('data-focus="zz"'), `${pic}: the range's own module`);
    assert.ok(html.includes("not at the playhead"), `${pic}: the ghosted edge`);
    const now = renderCodeView(CODEBASE.system, ctx({ pic, time: { history: false, sheet: "side" } }));
    assert.ok(!now.includes('data-focus="zz"') && !now.includes("not at the playhead"), `${pic} in Now`);
  }
});

// @req ARCH-30 ARCH-31
test("a design proxy's flag in the panel (ARCH-30): its family's label, proxy and likely, and its own evidence sentence in place of the family's words; no Mute, as no span holds it; on the Map its glyph hollow", () => {
  const evidence = "Square.setWidth refuses what its base Rectangle implements";
  const m = { ...MAP, changes: [], fixed: [], flags: [item("introduced", "solid-l", ["src/a.ts"], { fid: "p1", source: "proxy", confidence: "likely", evidence }), item("introduced", "cycles", ["src/a.ts"], { fid: "f1" })] };
  const html = hmPanel(m, "src/a.ts", { mute: true });
  assert.match(html, /<li class="hm-flag" id="hm-f-p1"><span class="hm-line"><b>Liskov substitution<\/b> · introduced · proxy, likely: /);
  assert.match(html, new RegExp(`<span class="hm-why meta">Rule <code>solid-l</code>: ${evidence}\\. Seen in src/a\\.ts\\.</span></li>`));
  assert.deepEqual([...html.matchAll(/data-mute="([^"]+)"/g)].map((x) => x[1]), ["f1"], "Mute only on the flag a span holds");
  const files = hmFiles([file("src/a.ts", "src")], { ...m, extra: [] }, { focus: "" });
  assert.deepEqual(files.find((f: { path: string }) => f.path === "src/a.ts")!.flags, [{ family: "solid-l", observed: false, new: true }, { family: "cycles", observed: true, new: true }]);
});

// @req ARCH-29 UX-22 PERF-8
test("a step redraws the Map's figure alone (PERF-8's step): the figure names the key its drawing is held under, and cvStepFigure draws that figure again at a new playhead as the whole view would; a key that holds no Map's drawing gives null", () => {
  const scope = { view: "code", from: "v2.10.1", to: "v2.11.1" };
  const ctx = (s: Record<string, unknown>) => codeCtx({ scope: { ...scope, ...s }, ...s });
  const head = CODEBASE.system.map.files[0]!.path;
  const at = (change: string | null) => ({ changes: change ? [{ path: head, change }] : [], extra: [], flags: [], fixed: [], edges: [], edgesCut: 0 });
  const figure = (html: string) => /<figure class="cv-fig cv-tree hx-map"[\s\S]*?<\/figure>/.exec(html)![0];
  const fig = (html: string) => /<figure class="cv-fig cv-tree hx-map" data-fig="([^"]+)"/.exec(html)![1]!;
  const t1 = { history: true, map: { map: at(null) }, sheet: "side" };
  const t2 = { history: true, map: { map: at("modified") }, sheet: "side", status: "Step 2" };
  const before = renderCodeView(CODEBASE.system, ctx({ time: t1 }));
  const step = cvStepFigure(fig(before), t2)!;
  const whole = renderCodeView(CODEBASE.system, ctx({ time: t2 }));
  assert.equal(fig(before), "map-figure");
  assert.equal(step, figure(whole), "the figure the whole view draws at that playhead, byte for byte");
  assert.notEqual(step, figure(before), "the step's change is drawn");
  assert.match(step, /hx-chg/);
  assert.equal(cvStepFigure(fig(step), t1), figure(before), "a step's figure can be stepped again");
  assert.equal(cvStepFigure("nope", t2), null);
  const deps = renderCodeView(CODEBASE.system, ctx({ pic: "deps", time: t1 }));
  assert.ok(!deps.includes("data-fig="), "only the Map's figure is stepped");
});
