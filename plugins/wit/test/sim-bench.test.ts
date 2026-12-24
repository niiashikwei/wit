// PERF-7's budget check: which measurements of a bench report break their limits.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { budgets, budgetsFor, HISTORY_ANSWERS, HISTORY_BYTES, LIMIT_DEFAULTS, limitsNow, mcpBytes, overBudget, p95, projectOf, SVG_COUNTS, svgMaxNodes } from "./sim/bench.ts";
import { COMPACT_MAX, PAGE_MAX } from "../src/analyze/history/evolution.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { HX_LIMITS } from "../web/src/history/lod.js";
import { MAX_FILES } from "../src/collect/codescan.ts";
import { SVG_MAX_NODES } from "../web/src/history/lod.js";

const fine = {
  size: "large",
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
test("the bench's History answers: wit_evolution compact (cold on a focus, as the default range's was read while filling), teaser, the page, its Markdown and its Map, and the frames; p95 of a list of timings", () => {
  assert.deepEqual(HISTORY_ANSWERS.map((a) => a.what), ["wit_evolution", "wit_evolution teaser", "wit_evolution_page", "wit_evolution_page markdown", "wit_evolution_page map", "wit_evolution_frames"]);
  assert.deepEqual(HISTORY_ANSWERS[0]!.query, { focus: "src" });
  assert.equal(p95([5, 1, 3, 2, 4, 100, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]), 19);
  assert.equal(p95([7]), 7);
  assert.equal(p95([]), 0);
});

// @req PERF-8
test("xl is judged by PERF-8's xl column where it differs from large's: the metadata pass over 20,000 commits within 10 s, Tier 2 within about 30 s, and the full fill reported, not checked; small and large keep large's", () => {
  assert.deepEqual(budgetsFor("large"), budgets);
  assert.deepEqual(budgetsFor("small"), budgets);
  for (const size of ["xl", "xl/4"] as const) assert.deepEqual(budgetsFor(size), { ...budgets, metaMs: 10_000, tier2Ms: 30_000, fillMs: Infinity }, size);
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
