// PERF-7's budget check: which measurements of a bench report break their limits.
import assert from "node:assert/strict";
import test from "node:test";
import { budgets, LIMIT_DEFAULTS, limitsNow, mcpBytes, overBudget, SVG_COUNTS, svgMaxNodes } from "./sim/bench.ts";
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
