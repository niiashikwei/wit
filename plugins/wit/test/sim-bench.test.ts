// PERF-7's budget check: which measurements of a bench report break their limits.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { budgets, budgetsFor, HISTORY_ANSWERS, HISTORY_BYTES, LIMIT_DEFAULTS, limitsNow, mcpBytes, overBudget, p95, projectOf, SVG_COUNTS, svgMaxNodes, FRAME_ROWS, benchDraw, BENCH_TOOLS, fillerRssKb, peakRss, softwareGpu, gpuRenderer, alone, gpuLine, onItsOwn } from "./sim/bench.ts";
import { COMPACT_MAX, PAGE_MAX } from "../src/analyze/history/evolution.ts";
import { rendererFor, SC_RELEASE, SC_RENDERERS } from "../web/src/scene/stage.js";
import { SC_MAP_SCENE, scHold, scSceneOf } from "../web/src/scene/model.js";
import { MAX_BYTES } from "../src/analyze/briefing.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { HX_LIMITS } from "../web/src/history/lod.js";
import { MAX_FILES } from "../src/collect/codescan.ts";
import { SVG_MAX_NODES } from "../web/src/history/lod.js";

/** The renderer a page row on a hardware GPU reports (the bench's Chrome on an Apple M4). */
const M4 = "ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)";
const SWIFT = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)";

const fine = {
  size: "large",
  gpu: M4,
  firstOpenMs: budgets.firstOpenMs,
  restartMs: budgets.restartMs,
  api: [{ tool: "wit_overview", coldMs: budgets.coldMs, warmMs: budgets.warmMs, bytes: budgets.bytes }],
  views: [{ view: "flow", firstMs: budgets.firstViewMs, tabMs: budgets.tabMs }],
  interactions: [{ what: "open a Why?", ms: budgets.interactionMs }],
  heapMb: budgets.heapMb,
};

// @req PERF-7
test("a report at every limit is within budget; each measurement over its limit is named with both numbers", () => {
  assert.deepEqual(overBudget(fine), []);
  const slow = {
    ...fine,
    firstOpenMs: budgets.firstOpenMs + 1,
    restartMs: budgets.restartMs + 1,
    api: [{ tool: "wit_tasks", coldMs: budgets.coldMs + 1, warmMs: budgets.warmMs + 1, bytes: budgets.bytes + 1 }],
    views: [{ view: "flow", firstMs: budgets.firstViewMs + 1, tabMs: budgets.tabMs + 1 }],
    interactions: [{ what: "open a Why?", ms: budgets.interactionMs + 1 }],
    heapMb: budgets.heapMb + 1,
  };
  assert.deepEqual(overBudget(slow), [
    `first open: ${budgets.firstOpenMs + 1} ms > ${budgets.firstOpenMs} ms`,
    `after a restart: ${budgets.restartMs + 1} ms > ${budgets.restartMs} ms`,
    `wit_tasks cold: ${budgets.coldMs + 1} ms > ${budgets.coldMs} ms`,
    `wit_tasks warm: ${budgets.warmMs + 1} ms > ${budgets.warmMs} ms`,
    `wit_tasks size: ${budgets.bytes + 1} B > ${budgets.bytes} B`,
    `flow first content: ${budgets.firstViewMs + 1} ms > ${budgets.firstViewMs} ms`,
    `flow tab: ${budgets.tabMs + 1} ms > ${budgets.tabMs} ms`,
    `open a Why?: ${budgets.interactionMs + 1} ms > ${budgets.interactionMs} ms`,
    `heap: ${budgets.heapMb + 1} MB > ${budgets.heapMb} MB`,
  ]);
  // Other limits can be given.
  assert.equal(overBudget(fine, { ...budgets, heapMb: 1 }).length, 1);
});

// @req PERF-8
test("SVG_MAX_NODES from the bench: the most files whose SVG redraw fits the budget, counting up until the first that doesn't; the fewest counted when none fits", () => {
  const rows = [{ nodes: 500, ms: 20 }, { nodes: 1000, ms: 45 }, { nodes: 2000, ms: 90 }, { nodes: 4000, ms: 180 }, { nodes: 8000, ms: 99 }];
  assert.equal(svgMaxNodes(rows, 100), 2000, "a later count under the budget (noise) doesn't count");
  assert.equal(svgMaxNodes(rows, 100), svgMaxNodes([...rows].reverse(), 100), "in any order");
  assert.equal(svgMaxNodes(rows, 10), 500);
  assert.equal(svgMaxNodes(rows, 1000), 8000);
  assert.equal(budgets.svgRedrawMs, budgets.tabMs, "a redraw fits the tab click's budget (PERF-6)");
  assert.ok(SVG_COUNTS.every((n, i) => i === 0 || n > SVG_COUNTS[i - 1]!), "counts rising");
});

// @req PERF-8
test("the bench checks the Map's SVG: a redraw at up to SVG_MAX_NODES files over the tab click's budget is named, as is a measured limit below the one limits records; counts above it and a report without them are not", () => {
  const svg = [{ nodes: 500, ms: 30 }, { nodes: SVG_MAX_NODES, ms: budgets.svgRedrawMs }, { nodes: SVG_MAX_NODES * 2, ms: 900 }];
  assert.deepEqual(overBudget({ ...fine, svg, svgMaxNodes: SVG_MAX_NODES }), [], "within: a count past the limit is the canvas's");
  assert.deepEqual(overBudget({ ...fine, svg: [{ nodes: 500, ms: 30 }, { nodes: SVG_MAX_NODES, ms: budgets.svgRedrawMs + 1 }], svgMaxNodes: 500 }), [
    `Map SVG redraw at ${SVG_MAX_NODES} files: ${budgets.svgRedrawMs + 1} ms > ${budgets.svgRedrawMs} ms`,
    `SVG_MAX_NODES above what the bench measured: ${SVG_MAX_NODES} files > 500 files`,
  ]);
});

// @req PERF-8
test("PERF-8's 2.12 rows: the Code tab's click to content within one frame, the layout of 10,000 files within 200 ms, the limits at their defaults and wit_codebase's MCP answer within PERF-7's size are checked; the frame time per renderer is reported, never checked", () => {
  const rows = {
    codeTab: { frames: budgets.codeTabFrames },
    layoutMs: budgets.layoutMs,
    frameTime: [{ renderer: "svg", files: 8000, ms: 5000 }, { renderer: "canvas", files: 10_000, ms: 5000 }],
    limits: { ...LIMIT_DEFAULTS },
    mcp: [{ tool: "wit_codebase", bytes: budgets.bytes }],
    machine: "a named machine",
  };
  assert.deepEqual(overBudget({ ...fine, ...rows }), [], "at every limit; a slow frame is reported only");
  assert.deepEqual(overBudget({ ...fine, ...rows, codeTab: { frames: 2 }, layoutMs: budgets.layoutMs + 1, limits: { ...LIMIT_DEFAULTS, d3Aggregate: 2500 }, mcp: [{ tool: "wit_codebase", bytes: budgets.bytes + 1 }] }), [
    `Code tab click: 2 frames > ${budgets.codeTabFrames} frames`,
    `layout of 10,000 files: ${budgets.layoutMs + 1} ms > ${budgets.layoutMs} ms`,
    "limits d3Aggregate: 2500 is not PERF-8's default 3000",
    `wit_codebase over MCP: ${budgets.bytes + 1} B > ${budgets.bytes} B`,
  ]);
  assert.deepEqual([budgets.codeTabFrames, budgets.layoutMs, budgets.heapMb], [1, 200, 150], "PERF-8's table");
});

// @req PERF-8
test("the limits the bench reads are the code's: SVG_MAX_NODES and the 3D aggregate from HX_LIMITS, the scope cap from the scan's MAX_FILES; PERF-8's defaults are 3,000 boxes and 20,000 files", () => {
  assert.deepEqual(limitsNow(), { SVG_MAX_NODES: HX_LIMITS.SVG_MAX_NODES, d3Aggregate: HX_LIMITS.d3Aggregate, scopeCap: MAX_FILES });
  assert.deepEqual({ d3Aggregate: LIMIT_DEFAULTS.d3Aggregate, scopeCap: LIMIT_DEFAULTS.scopeCap }, { d3Aggregate: 3000, scopeCap: 20_000 });
  assert.deepEqual(limitsNow(), LIMIT_DEFAULTS, "today's limits are the defaults");
});

// @req PERF-8
test("an answer's MCP size is the whole tools/call result handle() writes for it: the text and the structured copy", () => {
  const answer = { level: "system", map: { files: [{ path: "src/a.ts", bytes: 10 }] } };
  const whole = JSON.stringify(handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wit_codebase", arguments: {} } }, { call: () => answer }));
  assert.equal(mcpBytes("wit_codebase", answer), Buffer.byteLength(whole));
  assert.ok(mcpBytes("wit_codebase", answer) > 2 * JSON.stringify(answer).length);
});

/** PERF-8's 2.13 rows, each at its limit. */
const history = {
  commits: 5000,
  metaMs: budgets.metaMs,
  tier0Ms: budgets.metaMs + budgets.tier0Ms,
  tier2Ms: budgets.tier2Ms,
  fillMs: budgets.fillMs,
  statusP95Ms: budgets.statusDuringFillMs,
  dbMb: budgets.historyMbPer1000 * 5,
  answers: [
    { what: "wit_evolution", coldMs: budgets.evolutionColdMs, warmMs: budgets.evolutionWarmMs, bytes: budgets.bytes },
    { what: "wit_evolution_page", coldMs: budgets.evolutionColdMs, warmMs: budgets.evolutionWarmMs, bytes: HISTORY_BYTES.wit_evolution_page },
    { what: "wit_evolution_frames", coldMs: budgets.evolutionColdMs, warmMs: budgets.evolutionWarmMs, bytes: HISTORY_BYTES.wit_evolution_frames },
  ],
  mcpBytes: budgets.evolutionMcpBytes,
  compactBytes: budgets.evolutionCompactBytes,
  blameWarmMs: budgets.blameWarmMs,
  ui: { openMs: budgets.openHistoryMs, brushMs: budgets.brushMs, stepP95Ms: budgets.stepMs, seekMs: budgets.seekMs },
};

// @req PERF-8
test("PERF-8's 2.13 rows: the metadata pass, Tier 0 after it and Tier 2 for the default range, and the full fill (by the detached filler, from the server's start), wit_status during it, history.db per 1,000 commits, History's answers cold and warm with their per-tool sizes, wit_evolution over MCP and its compact data, warm blame, and opening, brushing, stepping and seeking History in the page", () => {
  assert.deepEqual(overBudget({ ...fine, history }), [], "at every limit");
  const slow = {
    ...history,
    metaMs: budgets.metaMs + 1,
    tier0Ms: budgets.metaMs + 1 + budgets.tier0Ms + 1,
    tier2Ms: budgets.tier2Ms + 1,
    fillMs: budgets.fillMs + 1,
    statusP95Ms: budgets.statusDuringFillMs + 1,
    dbMb: budgets.historyMbPer1000 * 5 + 0.5,
    answers: [
      { what: "wit_evolution", coldMs: budgets.evolutionColdMs + 1, warmMs: budgets.evolutionWarmMs + 1, bytes: budgets.bytes },
      { what: "wit_evolution_frames", coldMs: 1, warmMs: 1, bytes: HISTORY_BYTES.wit_evolution_frames + 1 },
    ],
    mcpBytes: budgets.evolutionMcpBytes + 1,
    compactBytes: budgets.evolutionCompactBytes + 1,
    blameWarmMs: budgets.blameWarmMs + 1,
    ui: { openMs: budgets.openHistoryMs + 1, brushMs: budgets.brushMs + 1, stepP95Ms: budgets.stepMs + 1, seekMs: budgets.seekMs + 1 },
  };
  assert.deepEqual(overBudget({ ...fine, history: slow }), [
    `metadata pass: ${budgets.metaMs + 1} ms > ${budgets.metaMs} ms`,
    `Tier 0 for the default range, after the metadata pass: ${budgets.tier0Ms + 1} ms > ${budgets.tier0Ms} ms`,
    `Tier 2, the default range's flags: ${budgets.tier2Ms + 1} ms > ${budgets.tier2Ms} ms`,
    `History's full fill: ${budgets.fillMs + 1} ms > ${budgets.fillMs} ms`,
    `wit_status during the fill (p95): ${budgets.statusDuringFillMs + 1} ms > ${budgets.statusDuringFillMs} ms`,
    `history.db per 1,000 commits: 20.1 MB > 20 MB`,
    `wit_evolution cold: ${budgets.evolutionColdMs + 1} ms > ${budgets.evolutionColdMs} ms`,
    `wit_evolution warm: ${budgets.evolutionWarmMs + 1} ms > ${budgets.evolutionWarmMs} ms`,
    `wit_evolution_frames size: ${HISTORY_BYTES.wit_evolution_frames + 1} B > ${HISTORY_BYTES.wit_evolution_frames} B`,
    `wit_evolution over MCP: ${budgets.evolutionMcpBytes + 1} B > ${budgets.evolutionMcpBytes} B`,
    `wit_evolution's compact data: ${budgets.evolutionCompactBytes + 1} B > ${budgets.evolutionCompactBytes} B`,
    `blame, warm: ${budgets.blameWarmMs + 1} ms > ${budgets.blameWarmMs} ms`,
    `open History, warm: ${budgets.openHistoryMs + 1} ms > ${budgets.openHistoryMs} ms`,
    `brush release: ${budgets.brushMs + 1} ms > ${budgets.brushMs} ms`,
    `step (p95): ${budgets.stepMs + 1} ms > ${budgets.stepMs} ms`,
    `seek, warm: ${budgets.seekMs + 1} ms > ${budgets.seekMs} ms`,
  ]);
  // A run with no flag to blame, or none in the page, checks the rest.
  assert.deepEqual(overBudget({ ...fine, history: { ...history, blameWarmMs: null, ui: undefined } }), []);
  // PERF-8's table, and the code's own caps agree with it.
  assert.deepEqual(
    [budgets.metaMs, budgets.tier0Ms, budgets.tier2Ms, budgets.fillMs, budgets.statusDuringFillMs, budgets.historyMbPer1000, budgets.evolutionColdMs, budgets.evolutionWarmMs, budgets.evolutionMcpBytes, budgets.blameWarmMs, budgets.openHistoryMs, budgets.brushMs, budgets.stepMs, budgets.seekMs],
    [3000, 1000, 8000, 60_000, 100, 20, 3000, 50, 8 * 1024, 50, 1000, 1000, 100, 300],
  );
  assert.deepEqual([budgets.evolutionCompactBytes, HISTORY_BYTES.wit_evolution_page, HISTORY_BYTES["wit_evolution_page markdown"], HISTORY_BYTES.wit_evolution_frames], [COMPACT_MAX, PAGE_MAX, PAGE_MAX, 250 * 1024]);
});

// @req PERF-8
test("the bench's History answers: wit_evolution compact (cold on a focus, as the default range's was read while filling), teaser, the page, its Markdown and its Map, the frames and (2.15) the small multiples' detail; p95 of a list of timings", () => {
  assert.deepEqual(HISTORY_ANSWERS.map((a) => a.what), ["wit_evolution", "wit_evolution teaser", "wit_evolution_page", "wit_evolution_page markdown", "wit_evolution_page map", "wit_evolution_frames", "wit_evolution_page multiples"]);
  assert.deepEqual(HISTORY_ANSWERS.at(-1), { what: "wit_evolution_page multiples", tool: "wit_evolution_page", query: { detail: "multiples" } }, "PERF-8's 2.15 row: the multiples' detail, which ships though its drawing is 2.17's");
  assert.deepEqual(HISTORY_ANSWERS[0]!.query, { focus: "src" });
  assert.equal(p95([5, 1, 3, 2, 4, 100, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]), 19);
  assert.equal(p95([7]), 7);
  assert.equal(p95([]), 0);
});

// @req PERF-7 PERF-8
test("xl is judged by PERF-7's budgets, and by PERF-8's xl column where it differs from large's: the metadata pass over 20,000 commits within 10 s, Tier 2 within about 30 s, the filler's RSS within 256 MB, and the full fill reported, not checked; small and large keep large's", () => {
  assert.deepEqual(budgetsFor("large"), budgets);
  assert.deepEqual(budgetsFor("small"), budgets);
  for (const size of ["xl", "xl/4"] as const) assert.deepEqual(budgetsFor(size), { ...budgets, metaMs: 10_000, tier2Ms: 30_000, fillMs: Infinity, fillerRssMb: 256 }, size);
  const xl = { ...history, commits: 20_000, metaMs: 4002, tier0Ms: 4002 + 900, tier2Ms: 29_000, fillMs: 29_000 * 10, dbMb: 78 };
  assert.deepEqual(overBudget({ ...fine, history: xl }, budgetsFor("xl")), []);
  assert.deepEqual(overBudget({ ...fine, history: xl }), [
    `metadata pass: 4002 ms > ${budgets.metaMs} ms`,
    `Tier 2, the default range's flags: 29000 ms > ${budgets.tier2Ms} ms`,
    `History's full fill: 290000 ms > ${budgets.fillMs} ms`,
  ], "large's budgets name them");
});

// @req PERF-8
test("the bench reads a project folder by its real path, as the server and the filler name it (history.db's file is named by it): a folder given through a link is the folder it links to", () => {
  const real = realpathSync(mkdtempSync(join(tmpdir(), "wit-bench-real-")));
  const holder = mkdtempSync(join(tmpdir(), "wit-bench-link-"));
  const link = join(holder, "proj-link");
  symlinkSync(real, link);
  try {
    assert.equal(projectOf(link), join(real, "work", "proj"));
    assert.equal(projectOf(real), join(real, "work", "proj"));
  } finally {
    rmSync(holder, { recursive: true });
    rmSync(real, { recursive: true });
  }
});

// @req PERF-8 ARCH-43
test("the frame time is measured for every renderer the stage's table has in this release (each data-renderer, webgl2 from 2.15): WebGL2 at the 3D aggregate, its most buildings, and above it, its modules", () => {
  const drawn = FRAME_ROWS.map((r) => rendererFor({ mode: r.d3 == null ? "2d" : "3d", boxes: r.files, caps: { ...r.caps, svgMax: SVG_MAX_NODES } }).renderer);
  const rel = (v: string) => Number(v.split(".")[1]);
  for (const r of SC_RENDERERS.filter((x) => rel(x.from) <= rel(SC_RELEASE))) assert.ok(drawn.includes(r.renderer), `${r.renderer} is measured`);
  assert.deepEqual(FRAME_ROWS.filter((_, i) => drawn[i] === "webgl2").map((r) => r.files), [HX_LIMITS.d3Aggregate, 10_000]);
  assert.deepEqual(FRAME_ROWS.filter((_, i) => drawn[i] === "canvas" && FRAME_ROWS[i]!.d3 != null).map((r) => r.files), [HX_LIMITS.d3Aggregate, 10_000], "the 2.5D canvas at the same counts, to compare");
});

// @req PERF-8 ARCH-43 ARCH-22
test("bench:sim draws each frame's canvas as the page does, by its data-renderer: the scene from the stage's model by the key the canvas names (PERF-8), the 2D canvas by scDraw, and WebGL2 by cityDraw, the city shown and its strips written on the overlay the stage lays over it (the frame timed is the frame shown)", () => {
  const calls: unknown[][] = [];
  const city = { dispose: () => {} };
  const W = {
    scDraw: (...a: unknown[]) => calls.push(["scDraw", ...a]),
    cityStage: (gl: unknown, o: { still: () => boolean }) => { calls.push(["cityStage", gl, o.still()]); return city; },
    cityDraw: (...a: unknown[]) => calls.push(["cityDraw", ...a]),
    scSceneOf,
  };
  const scene = { mode: "3d", yaw: 0, boxes: [] };
  const over = { getContext: (k: string) => `over ${k}` };
  // The canvas names its scene's key (data-scene-id); the scene itself is held in the stage's model, never in the HTML.
  const canvas = (renderer: string) => ({ width: 20, height: 10, dataset: { renderer }, getAttribute: (a: string) => (a === "data-scene-id" ? scHold(SC_MAP_SCENE, scene) : null), getContext: (k: string) => `${renderer} ${k}`, parentNode: { querySelector: (sel: string) => (sel === "canvas.hx-over" ? over : null) } });
  const pal = { line: "#fff" };
  const rgb = () => [0, 0, 0];
  const size = { w: 20, h: 10 };
  assert.equal(benchDraw(W, canvas("canvas"), pal, rgb), null, "nothing to dispose");
  assert.deepEqual(calls.splice(0), [["scDraw", "canvas 2d", scene, pal, size]]);
  assert.equal(benchDraw(W, canvas("webgl2"), pal, rgb), city, "the city, to dispose");
  assert.deepEqual(calls.splice(0), [["cityStage", "webgl2 webgl2", true], ["cityDraw", city, "over 2d", scene, pal, rgb, size]], "drawn at once (no turn) and its strips on the overlay");
  const page = new Function(`return ${benchDraw.toString()}`)();
  assert.equal(page(W, canvas("webgl2"), pal, rgb), city, "its source runs on its own, as the page runs it");
});

// @req OVER-1 PERF-7
test("on the large project, wit_briefing is measured with every view's answers and its size limit is its contract's 8 KB, not the views' 400 KB", () => {
  assert.ok(BENCH_TOOLS.includes("wit_briefing") && BENCH_TOOLS.includes("wit_overview"));
  assert.equal(budgets.briefingBytes, MAX_BYTES);
  const at = (bytes: number) => overBudget({ ...fine, api: [{ tool: "wit_briefing", coldMs: 1, warmMs: 1, bytes }] });
  assert.deepEqual([at(MAX_BYTES), at(MAX_BYTES + 1)], [[], [`wit_briefing size: ${MAX_BYTES + 1} B > ${MAX_BYTES} B`]]);
});

// @req BUD-15 PERF-7
test("on the large project the cost chip's answer, since start included, is measured and held to its own cold limit, as it reads kept days and not the whole history", () => {
  assert.ok(BENCH_TOOLS.includes("wit_overhead"), "the chip's answer is timed, though no view lists it");
  assert.ok(budgets.chipColdMs < budgets.coldMs);
  const at = (coldMs: number) => overBudget({ ...fine, api: [{ tool: "wit_overhead", coldMs, warmMs: 1, bytes: 1 }] });
  assert.deepEqual([at(budgets.chipColdMs), at(budgets.chipColdMs + 1)], [[], [`wit_overhead cold: ${budgets.chipColdMs + 1} ms > ${budgets.chipColdMs} ms`]]);
});

// @req PERF-8
test("the filler's peak RSS: reported on large (never over), within 256 MB on xl; a report without it checks the rest", () => {
  assert.equal(budgets.fillerRssMb, Infinity, "large: reported");
  const big = { ...history, fillerRssMb: 4096 };
  assert.deepEqual(overBudget({ ...fine, history: big }), [], "reported on large");
  assert.deepEqual(overBudget({ ...fine, history: { ...history, fillerRssMb: 256 } }, budgetsFor("xl")), [], "at the limit");
  assert.deepEqual(overBudget({ ...fine, history: { ...history, fillerRssMb: 257 } }, budgetsFor("xl")), ["the filler's peak RSS: 257 MB > 256 MB"]);
  assert.deepEqual(overBudget({ ...fine, history }, budgetsFor("xl")), [], "not measured: nothing to check");
});

// @req PERF-8
test("the filler's RSS from ps: the history-fill process for the project (its own line, not another project's filler, the server or git), in KB; 0 when it isn't running", () => {
  const root = "/private/var/t/wit-bench-xl-1/work/proj";
  const ps = [
    "  1200 /usr/local/bin/node --no-warnings bench-serve.ts",
    `412000 /usr/local/bin/node --disable-warning=ExperimentalWarning --max-old-space-size=384 /w/plugins/wit/src/surfaces/cli.ts history-fill --project ${root}`,
    `  9000 /usr/local/bin/node --max-old-space-size=384 /w/cli.js history-fill --project ${root}-other`,
    `  3000 git -c color.ui=never cat-file --batch`,
    "",
  ].join("\n");
  assert.equal(fillerRssKb(ps, root), 412000);
  assert.equal(fillerRssKb(ps, "/elsewhere"), 0);
  assert.equal(fillerRssKb(`${ps}\n500000 node /w/cli.js history-fill --project ${root} --take=t:3\n`, root), 500000, "two fillers (a takeover): the larger");
});

// @req PERF-8
test("peakRss samples the filler every interval until stopped and gives the most it saw, in MB (one decimal); nothing seen is 0", async () => {
  const seen = [100_000, 300_000, 250_000];
  let i = 0;
  const sampler = peakRss(async () => seen[Math.min(i++, seen.length - 1)]!, 1);
  while (i < seen.length) await new Promise((r) => setTimeout(r, 2));
  assert.equal(await sampler.stop(), 307.2);
  assert.equal(await peakRss(async () => 0, 1).stop(), 0);
});

// @req PERF-8
test("xl/4's filler RSS is judged against xl's 256 MB too (PERF-8): over it is named, at it or with no figure is not", () => {
  const xl = { ...history, commits: 20_000, fillMs: 40_000, fillerRssMb: 241 };
  const b = budgetsFor("xl");
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 10_000, fillerRssMb: 256 } } }, b), [], "at the limit");
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 10_000, fillerRssMb: 317 } } }, b), ["the filler's peak RSS on xl/4: 317 MB > 256 MB"]);
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 10_000 } } }, b), [], "no RSS figure for xl/4");
});

// @req PERF-8
test("the full fill's linearity (PERF-8, xl): xl's fill over xl/4's, 4× the history, within 8×; a report without xl/4's fill checks the rest", () => {
  assert.equal(budgets.fillGrowth, 8);
  const xl = { ...history, commits: 20_000, fillMs: 40_000 };
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 5000 } } }), [], "8×: at the limit");
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 4000 } } }), ["the full fill, xl over xl/4 (4× the history): 10 × > 8 ×"]);
  assert.deepEqual(overBudget({ ...fine, history: { ...xl, quarter: { commits: 5000, fillMs: 30_000 } } }), [], "1.33×");
  assert.deepEqual(overBudget({ ...fine, history: xl }), [], "no xl/4 run");
});

// @req PERF-8 PERF-7
test("a software GPU's renderer (SwiftShader, llvmpipe, softpipe, Microsoft's basic renderer) or none is not a hardware GPU; the machine's own GPU is", () => {
  for (const r of [SWIFT, "Google SwiftShader", "llvmpipe (LLVM 15.0.7, 256 bits)", "Gallium 0.4 on softpipe", "Microsoft Basic Render Driver", "", null, undefined]) assert.equal(softwareGpu(r), true, String(r));
  // Without WEBGL_debug_renderer_info WebGL gives only Chrome's masked name, which names no GPU: not judged either.
  for (const r of ["WebKit WebGL", "webkit webgl"]) assert.equal(softwareGpu(r), true, r);
  for (const r of [M4, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)", "Mesa Intel(R) UHD Graphics 620 (KBL GT2)"]) assert.equal(softwareGpu(r), false, r);
});

// @req PERF-8
test("the renderer the page draws with, as WebGL names it: the unmasked renderer where the debug extension is, else WebGL's own name, from WebGL2 or else WebGL; none without a context, and its source runs on its own in the page", () => {
  const gl = (dbg: boolean, name: string) => ({ RENDERER: 7937, getExtension: (e: string) => (dbg && e === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 37446 } : null), getParameter: (p: number) => (p === 37446 ? name : p === 7937 ? "WebKit WebGL" : null) });
  const doc = (contexts: Record<string, unknown>) => ({ createElement: (t: string) => { assert.equal(t, "canvas"); return { getContext: (k: string) => contexts[k] ?? null }; } });
  assert.equal(gpuRenderer(doc({ webgl2: gl(true, M4) })), M4);
  assert.equal(gpuRenderer(doc({ webgl2: gl(false, M4) })), "WebKit WebGL", "no debug extension: WebGL's own name");
  assert.equal(gpuRenderer(doc({ webgl: gl(true, SWIFT) })), SWIFT, "WebGL when there is no WebGL2");
  assert.equal(gpuRenderer(doc({})), null, "no WebGL at all");
  const page = new Function(`return ${gpuRenderer.toString()}`)();
  assert.equal(page(doc({ webgl2: gl(true, M4) })), M4);
});

// @req PERF-8 PERF-7
test("page rows measured on a software GPU, or with no renderer named, are not judged: the run fails once as not measured on a hardware GPU, naming the renderer and how many rows it left unjudged, and the server's rows are judged as ever", () => {
  const page = { ...fine, svg: [{ nodes: 500, ms: 900 }], svgMaxNodes: 500, codeTab: { frames: 9 }, layoutMs: 9999, history: { ...history, ui: { openMs: 9e4, brushMs: 9e4, stepP95Ms: 3420, seekMs: 9e4 } } };
  // 2 view rows, 1 interaction, the heap, 1 SVG redraw, SVG_MAX_NODES, the Code tab, the layout and History's 4 in the page.
  assert.deepEqual(overBudget({ ...page, gpu: SWIFT }), [`the page rows: not measured on a hardware GPU (${SWIFT}), so 12 not judged`]);
  assert.deepEqual(overBudget({ ...page, gpu: null }), ["the page rows: not measured on a hardware GPU (no WebGL renderer), so 12 not judged"]);
  const { gpu: _gpu, ...unnamed } = page;
  assert.deepEqual(overBudget(unnamed), ["the page rows: not measured on a hardware GPU (no WebGL renderer), so 12 not judged"], "a report that names no renderer");
  assert.deepEqual(overBudget({ ...page, gpu: SWIFT, restartMs: budgets.restartMs + 1, mcp: [{ tool: "wit_codebase", bytes: budgets.bytes + 1 }] }), [
    `the page rows: not measured on a hardware GPU (${SWIFT}), so 12 not judged`,
    `after a restart: ${budgets.restartMs + 1} ms > ${budgets.restartMs} ms`,
    `wit_codebase over MCP: ${budgets.bytes + 1} B > ${budgets.bytes} B`,
  ], "the server's rows still judged");
  assert.equal(overBudget({ ...page, gpu: M4 }).length, 8, "on the GPU every page row is judged: the 8 over their limits named");
});

// @req PERF-8
test("History's page row runs alone: with any other page open, or none, the bench stops and says how many are open", () => {
  const ctx = (n: number) => ({ pages: () => Array.from({ length: n }, (_, i) => i) });
  assert.doesNotThrow(() => alone([ctx(0), ctx(1)], "History in the page"));
  assert.throws(() => alone([ctx(1), ctx(1)], "History in the page"), /^Error: History in the page runs alone, but 2 pages are open$/);
  assert.throws(() => alone([ctx(2)], "History in the page"), /2 pages are open/);
  assert.throws(() => alone([], "History in the page"), /0 pages are open/);
});

// @req PERF-8
test("the bench's header names the GPU the page rows ran on, and says when it is not a hardware one that they are not judged", () => {
  assert.equal(gpuLine(M4), `page rows on: ${M4}`);
  assert.equal(gpuLine(SWIFT), `page rows on: ${SWIFT} (not a hardware GPU: the page rows are not judged)`);
  assert.equal(gpuLine(null), "page rows on: no WebGL renderer (not a hardware GPU: the page rows are not judged)");
  assert.equal(gpuLine("WebKit WebGL"), "page rows on: WebKit WebGL (not a hardware GPU: the page rows are not judged)");
});

/** A browser as onItsOwn sees it: its pages, each in its own context, and a log of what opened, ran and closed. */
function fakeBrowser() {
  const log: string[] = [];
  const open: { n: number }[] = [];
  let made = 0;
  const browser = {
    async newPage(o: { viewport: { width: number; height: number } }) {
      const page = { n: ++made, viewport: o.viewport, async close() { log.push(`close ${page.n}`); open.splice(open.indexOf(page), 1); } };
      open.push(page);
      log.push(`open ${page.n}`);
      return page;
    },
    contexts: () => open.map((p) => ({ pages: () => [p] })),
  };
  return { browser, log, open };
}

// @req PERF-8
test("a group of page rows runs on its own: a fresh page in a fresh context (the default design, nothing kept from another group), the browser's only page while it runs, closed after", async () => {
  const { browser, log, open } = fakeBrowser();
  const seen: unknown[] = [];
  const out = await onItsOwn(browser, "the views", async (page) => {
    log.push(`run ${page.n}`);
    assert.deepEqual(page.viewport, { width: 1440, height: 900 });
    seen.push(open.length);
    return 42;
  });
  assert.equal(out, 42, "the run's result");
  await onItsOwn(browser, "History in the page", async (page) => void log.push(`run ${page.n}`));
  assert.deepEqual(log, ["open 1", "run 1", "close 1", "open 2", "run 2", "close 2"], "each group its own page, the one before closed first");
  assert.deepEqual(seen, [1]);
  assert.equal(open.length, 0);
});

// @req PERF-8
test("a group of page rows stops when another page is open before or after it, and its page is closed when it stops or its run fails", async () => {
  const left = fakeBrowser();
  await left.browser.newPage({ viewport: { width: 1, height: 1 } });
  let ran = false;
  await assert.rejects(onItsOwn(left.browser, "History in the page", async () => { ran = true; }), /^Error: History in the page runs alone, but 2 pages are open$/);
  assert.equal(ran, false, "not run beside another page");
  assert.deepEqual(left.open.map((p) => p.n), [1], "its own page closed, the other left as it was");
  const opens = fakeBrowser();
  await assert.rejects(onItsOwn(opens.browser, "History in the page", async () => void (await opens.browser.newPage({ viewport: { width: 1, height: 1 } }))), /2 pages are open/, "a page opened during the run");
  assert.deepEqual(opens.open.map((p) => p.n), [2]);
  const fails = fakeBrowser();
  await assert.rejects(onItsOwn(fails.browser, "History in the page", async () => { throw new Error("no History"); }), /no History/);
  assert.deepEqual(fails.log, ["open 1", "close 1"]);
});

// @req PERF-8
test("the bench times its page rows in three groups, each on its own page: the views and designs, then the Map's rows in the default design, then History in the page", () => {
  const src = readFileSync(join(import.meta.dirname, "sim", "bench.ts"), "utf8");
  const browser = src.slice(src.indexOf("async function measureBrowser("), src.indexOf("\n}\n", src.indexOf("async function measureBrowser(")));
  assert.equal(browser.match(/onItsOwn\(browser, /g)?.length, 3, "three groups");
  assert.match(browser, /onItsOwn\(browser, "History in the page", \(page\) => measureHistoryUi\(page, base, range\)\)/);
  assert.doesNotMatch(browser, /newPage|page\.close\(\)/, "no page opened or closed outside onItsOwn");
  assert.match(browser, /page\.evaluate\(`\(\$\{gpuRenderer\}\)\(document\)`\)/, "the renderer read in the page");
  assert.match(src, /console\.log\(`[^`]*\$\{gpuLine\(r\.gpu\)\}/, "the header prints it");
});
