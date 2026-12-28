/**
 * Wit's speed and responsiveness on a simulated project (PERF-7): `npm run bench:sim -- [small|large|xl|xl/4] [dir]`.
 * Builds the project (or reuses `dir` if it already holds one), then measures under the frozen clock:
 * - each answer the views read, cold (computed) and warm (kept, as `wit serve` keeps them), and its size;
 * - in the browser, as `wit serve` runs (cache and warm-up on): each view's first content, each tab's
 *   click to content once prefetched, opening a "Why?", opening details, changing the range, ⌘K search,
 *   and the page's JavaScript heap;
 * - PERF-8 (2.12): the Map's SVG redraw by file count (which sets SVG_MAX_NODES), the Code tab's click to content in
 *   frames, the layout of 10,000 files, the frame time per renderer (each data-renderer, WebGL2's from 2.15;
 *   reported, with the machine), the `limits` defaults and wit_codebase's answer as MCP sends it;
 * - PERF-8 (2.13): History's Tier 0, Tier 2 and full fill by the detached filler (the server and filler are dist/'s, as
 *   they ship: bench:sim builds first), with wit_status during it and the filler's peak RSS (sampled), history.db's size, History's answers cold and kept with their own sizes, wit_evolution over MCP,
 *   blame kept, and opening, brushing, stepping and seeking History in the page; on xl, xl/4's fill beside it (the full
 *   fill's linearity);
 * - PERF-8 (2.15): the small multiples' detail of wit_evolution_page, cold and kept, with its size.
 * The page rows run in Chrome on the machine's own GPU (GPU_LAUNCH), never the browser tests' SwiftShader: the header
 * names the WebGL renderer, and on a software one no page row is judged (the run fails as not measured on a hardware GPU).
 * They run in three groups, each alone on a fresh page (onItsOwn): the views and designs, the Map's rows in the default
 * design, and History in the page.
 * Prints a table and writes build/bench-sim.json; `budgets` (exported) are the PERF-7 limits it checks, and
 * `budgetsFor(size)` them with PERF-8's xl column for xl and xl/4.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { cpus, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { envFor, seedProject } from "../e2e/fixtures.ts";
import { GPU_LAUNCH } from "../e2e/launch.ts";
import { VIEWS } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { HX_LIMITS, SVG_MAX_NODES } from "../../web/src/history/lod.js";
import { MAX_FILES } from "../../src/collect/codescan.ts";
import { COMPACT_MAX, PAGE_MAX } from "../../src/analyze/history/evolution.ts";
import { DatabaseSync } from "node:sqlite";
import { historyPath } from "../../src/core/history.ts";
import { getMeta } from "../../src/core/store.ts";
import { PASS } from "../../src/collect/history-meta.ts";
import { handle } from "../../src/surfaces/mcp.ts";
import { folderName, parseSize, simulate, type Size } from "./project.ts";
import { MAX_BYTES } from "../../src/analyze/briefing.ts";

/** PERF-7's limits, for the large project (a year: ~3,000 sessions, ~5,000 commits, 700 modules). */
export const budgets = {
  /** The first answer ever, reading a year of history into an empty store. */
  firstOpenMs: 30_000,
  /** The first answer after a restart. */
  restartMs: 3000,
  /** A computed (cold) answer, worst over the views' answers. */
  coldMs: 3000,
  /** The cost chip's answer (wit_overhead) cold, since start included: kept days plus the reads since, never the whole history (BUD-15). */
  chipColdMs: 1000,
  /** A kept (warm) answer. */
  warmMs: 50,
  /** An answer's size: long lists are capped (the router's 1,000 prompts, 200 tasks). */
  bytes: 400_000,
  /** wit_briefing's own size: its contract (OVER-1) is 8 KB on the large project. */
  briefingBytes: MAX_BYTES,
  /** A view's first content after the page opens, nothing prefetched yet. */
  firstViewMs: 5000,
  /** A tab's click to content, once prefetched. */
  tabMs: 100,
  /** A click on "Why?", details, a range or a ⌘K search, to its result. */
  interactionMs: 1000,
  /** The page's JavaScript heap after visiting every view. */
  heapMb: 150,
  /** One redraw of the Map's SVG (PERF-8): within the tab click's budget, up to SVG_MAX_NODES files. */
  svgRedrawMs: 100,
  /** The Code tab's click to content (PERF-8, PERF-6), once prefetched, in animation frames. */
  codeTabFrames: 1,
  /** The layout of 10,000 files (PERF-8), in main-thread ms. */
  layoutMs: 200,
  /**
   * PERF-8 (2.13), by the detached filler from a store already read, from the server's start: the metadata pass
   * (PERF-8's 5,000 commits ≤ 3 s), Tier 0 for the default range after it (sizes, no blobs; Tier 1 is not a tier of
   * its own), the range's flags (Tier 2: the range complete) and the full fill.
   */
  metaMs: 3000,
  tier0Ms: 1000,
  tier2Ms: 8000,
  fillMs: 60_000,
  /** wit_status during the first fill, p95. */
  statusDuringFillMs: 100,
  /** The filler's peak RSS, in MB: reported on large, PERF-8's 256 MB on xl. */
  fillerRssMb: Infinity,
  /** The full fill's growth from xl/4 to xl, 4× the history (PERF-8's linearity: under 8× the time). */
  fillGrowth: 8,
  /** history.db's size per 1,000 commits, in MB. */
  historyMbPer1000: 20,
  /** A History answer, cold and kept. */
  evolutionColdMs: 3000,
  evolutionWarmMs: 50,
  /** wit_evolution as MCP sends it (the whole handle() result), and its compact data's JSON. */
  evolutionMcpBytes: 8 * 1024,
  evolutionCompactBytes: COMPACT_MAX,
  /** A flag's blame, kept. */
  blameWarmMs: 50,
  /** In the page: opening History with its answers kept, a brush's release, a step to its frame (p95) and a seek to any commit. */
  openHistoryMs: 1000,
  brushMs: 1000,
  stepMs: 100,
  seekMs: 300,
};

/**
 * PERF-8's xl column where it differs from large's, for xl and xl/4 (the same tree): the metadata pass over 20,000
 * commits within 10 s; Tier 2 within 30 s (the plan's "(files at B + changed blobs) ÷ measured throughput + 2 s, about
 * 30 s": the bench doesn't measure throughput, so the figure); the full fill reported, not checked (its row is linearity,
 * 4× history in under 8× time, which needs xl/4's run beside xl's: `fillGrowth`); the filler's peak RSS within 256 MB, xl/4's filler too.
 * PERF-7's budgets stay large's: they are its project's.
 */
const XL_BUDGETS = { metaMs: 10_000, tier2Ms: 30_000, fillMs: Infinity, fillerRssMb: 256 };
/** The budgets a size is judged by. */
export function budgetsFor(size: Size): typeof budgets {
  return size === "xl" || size === "xl/4" ? { ...budgets, ...XL_BUDGETS } : budgets;
}

/** PERF-8's Payloads row: each History answer's own size limit; the others keep PERF-7's. */
export const HISTORY_BYTES = { wit_evolution_page: PAGE_MAX, "wit_evolution_page markdown": PAGE_MAX, wit_evolution_frames: 250 * 1024 };

/** The History answers the bench times, cold then kept: the compact one on a focus (the default range's was read while filling), the teaser, the page with its Markdown and Map, the frames and (2.15) the small multiples. */
export const HISTORY_ANSWERS: { what: string; tool: string; query: Record<string, string> }[] = [
  { what: "wit_evolution", tool: "wit_evolution", query: { focus: "src" } },
  { what: "wit_evolution teaser", tool: "wit_evolution", query: { detail: "teaser" } },
  { what: "wit_evolution_page", tool: "wit_evolution_page", query: {} },
  { what: "wit_evolution_page markdown", tool: "wit_evolution_page", query: { detail: "markdown" } },
  { what: "wit_evolution_page map", tool: "wit_evolution_page", query: { detail: "map" } },
  { what: "wit_evolution_frames", tool: "wit_evolution_frames", query: {} },
  // PERF-8's 2.15 row: the small multiples' detail ships (ARCH-47) though the page draws it only from 2.17.
  { what: "wit_evolution_page multiples", tool: "wit_evolution_page", query: { detail: "multiples" } },
];

/**
 * The filler's RSS in KB from `ps -A -o rss=,command=`: the `history-fill` process for `root` (another project's
 * filler, the server and git are not it); the larger of two (a takeover); 0 when none runs.
 */
export function fillerRssKb(ps: string, root: string): number {
  let kb = 0;
  for (const line of ps.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!m || !/\shistory-fill\s/.test(m[2]!)) continue;
    const project = /\s--project\s+(\S+)/.exec(m[2]!)?.[1];
    if (project === root) kb = Math.max(kb, Number(m[1]));
  }
  return kb;
}

/** Samples an RSS (KB) every `ms` until stopped; stop() gives the most it saw, in MB (10^6 bytes, as history.db is counted) with one decimal. */
export function peakRss(sample: () => Promise<number>, ms = 100): { stop(): Promise<number> } {
  let peak = 0;
  let on = true;
  const loop = (async () => {
    while (on) {
      peak = Math.max(peak, await sample());
      await new Promise((r) => setTimeout(r, ms));
    }
  })();
  return {
    async stop() {
      on = false;
      await loop;
      return Math.round(((peak * 1024) / 1e6) * 10) / 10;
    },
  };
}

/** The filler's RSS for `root` now, in KB, from ps. */
const psFiller = (root: string) => () =>
  new Promise<number>((ok) => execFile("ps", ["-A", "-o", "rss=,command="], { maxBuffer: 64 * 1024 * 1024 }, (_e, out) => ok(fillerRssKb(String(out ?? ""), root))));

/** The 95th percentile of some timings (nearest rank; 0 for none). */
export function p95(xs: number[]): number {
  if (!xs.length) return 0;
  const up = [...xs].sort((a, b) => a - b);
  return up[Math.ceil(up.length * 0.95) - 1]!;
}

/** PERF-8's `limits` defaults that 2.12 has: SVG_MAX_NODES as the bench fixed it, the 2.5D aggregate and the scope cap (the scan's most files). The rest of the row (horizon, GC slack, frame buckets, coupling skip) come with History in 2.13. */
export const LIMIT_DEFAULTS = { SVG_MAX_NODES: 6000, d3Aggregate: 3000, scopeCap: 20_000 };
/** The limits as the code has them. */
export const limitsNow = () => ({ SVG_MAX_NODES: HX_LIMITS.SVG_MAX_NODES, d3Aggregate: HX_LIMITS.d3Aggregate, scopeCap: MAX_FILES });

/** An answer's size as MCP sends it: the whole tools/call result handle() writes (its text and its structured copy). */
export function mcpBytes(tool: string, answer: unknown): number {
  return Buffer.byteLength(JSON.stringify(handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: {} } }, { call: () => answer })));
}
/** The answers PERF-8 sizes as MCP sends them. */
const MCP_TOOLS = ["wit_codebase"];

/** PERF-8: the file counts the Map's SVG redraw is timed at, rising. */
export const SVG_COUNTS = [500, 1000, 1500, 2000, 3000, 4000, 6000, 8000];

/** SVG_MAX_NODES from the timings: the most files, counting up, before the first redraw over `budgetMs` (the fewest counted when none fits). */
export function svgMaxNodes(rows: { nodes: number; ms: number }[], budgetMs: number): number {
  const up = [...rows].sort((a, b) => a.nodes - b.nodes);
  let best = up[0]!.nodes;
  for (const r of up) {
    if (r.ms > budgetMs) break;
    best = r.nodes;
  }
  return best;
}

type Row = { tool: string; coldMs: number; warmMs: number; bytes: number };
export type Report = {
  size: string;
  /** The first answer ever: reads the whole project into an empty store. */
  firstOpenMs: number;
  /** The first answer after a restart, the store already holding the project. */
  restartMs: number;
  api: Row[];
  views: { view: string; firstMs: number; tabMs: number }[];
  interactions: { what: string; ms: number }[];
  heapMb: number;
  /** PERF-8: one SVG redraw of the Map per file count, and the SVG_MAX_NODES it gives. */
  svg?: { nodes: number; ms: number }[];
  svgMaxNodes?: number;
  /** PERF-8 (2.12): the Code tab's click to content in frames; the layout of 10,000 files; each renderer's frame (reported); the limits; MCP sizes; the machine. */
  codeTab?: { frames: number };
  layoutMs?: number;
  frameTime?: { renderer: string; files: number; ms: number }[];
  limits?: ReturnType<typeof limitsNow>;
  mcp?: { tool: string; bytes: number }[];
  machine?: string;
  /** The WebGL renderer the page rows ran on (null: no WebGL); on a software one, or none named, they are not judged. */
  gpu?: string | null;
  /** PERF-8 (2.13): History on the same project. */
  history?: HistoryReport;
  over: string[];
};
/** PERF-8's 2.13 rows: the fill, wit_status and the filler's RSS during it, xl/4's fill, history.db's size, the answers, MCP's, blame, and the page's open, brush, step and seek. */
export type HistoryReport = {
  commits: number;
  metaMs: number;
  tier0Ms: number;
  tier2Ms: number;
  fillMs: number;
  statusP95Ms: number;
  /** The filler's peak RSS while it filled, sampled (absent: not measured). */
  fillerRssMb?: number;
  /** xl/4's fill beside xl's, for the full fill's linearity (absent: not run). */
  quarter?: { commits: number; fillMs: number; fillerRssMb?: number };
  dbMb: number;
  answers: { what: string; coldMs: number; warmMs: number; bytes: number }[];
  mcpBytes: number;
  compactBytes: number;
  blameWarmMs: number | null;
  ui?: { openMs: number; brushMs: number; stepP95Ms: number; seekMs: number };
};

type Budgets = typeof budgets;
/** Each measure a report holds: its label, value, unit and limit, one line per measurement; `page` marks those timed in the page, on its GPU. */
const MEASURES: ((r: Omit<Report, "over">, b: Budgets) => { what: string; value: number; limit: number; unit: string; page?: true }[])[] = [
  (r, b) => [{ what: "first open", value: r.firstOpenMs, limit: b.firstOpenMs, unit: "ms" }, { what: "after a restart", value: r.restartMs, limit: b.restartMs, unit: "ms" }],
  (r, b) => r.api.flatMap((a) => [
    { what: `${a.tool} cold`, value: a.coldMs, limit: a.tool === "wit_overhead" ? b.chipColdMs : b.coldMs, unit: "ms" },
    { what: `${a.tool} warm`, value: a.warmMs, limit: b.warmMs, unit: "ms" },
    { what: `${a.tool} size`, value: a.bytes, limit: a.tool === "wit_briefing" ? b.briefingBytes : b.bytes, unit: "B" },
  ]),
  (r, b) => r.views.flatMap((v) => [
    { what: `${v.view} first content`, value: v.firstMs, limit: b.firstViewMs, unit: "ms", page: true },
    { what: `${v.view} tab`, value: v.tabMs, limit: b.tabMs, unit: "ms", page: true },
  ]),
  (r, b) => r.interactions.map((i) => ({ what: i.what, value: i.ms, limit: b.interactionMs, unit: "ms", page: true })),
  (r, b) => [{ what: "heap", value: r.heapMb, limit: b.heapMb, unit: "MB", page: true }],
  // PERF-8: SVG redraws up to the limit fit the tab click's budget, and the limit is no more than the bench measures.
  (r, b) => (r.svg ?? []).filter((s) => s.nodes <= SVG_MAX_NODES).map((s) => ({ what: `Map SVG redraw at ${s.nodes} files`, value: s.ms, limit: b.svgRedrawMs, unit: "ms", page: true })),
  (r) => (r.svgMaxNodes == null ? [] : [{ what: "SVG_MAX_NODES above what the bench measured", value: SVG_MAX_NODES, limit: r.svgMaxNodes, unit: "files", page: true }]),
  (r, b) => (r.codeTab ? [{ what: "Code tab click", value: r.codeTab.frames, limit: b.codeTabFrames, unit: "frames", page: true }] : []),
  (r, b) => (r.layoutMs == null ? [] : [{ what: "layout of 10,000 files", value: r.layoutMs, limit: b.layoutMs, unit: "ms", page: true }]),
];
/** PERF-8's 2.13 rows, for History. */
const HISTORY_MEASURE: (typeof MEASURES)[number] = (r, b) => {
  const h = r.history;
  if (!h) return [];
  return [
    { what: "metadata pass", value: h.metaMs, limit: b.metaMs, unit: "ms" },
    { what: "Tier 0 for the default range, after the metadata pass", value: h.tier0Ms - h.metaMs, limit: b.tier0Ms, unit: "ms" },
    { what: "Tier 2, the default range's flags", value: h.tier2Ms, limit: b.tier2Ms, unit: "ms" },
    { what: "History's full fill", value: h.fillMs, limit: b.fillMs, unit: "ms" },
    ...(h.quarter ? [{ what: "the full fill, xl over xl/4 (4× the history)", value: Math.round((h.fillMs / h.quarter.fillMs) * 100) / 100, limit: b.fillGrowth, unit: "×" }] : []),
    { what: "wit_status during the fill (p95)", value: h.statusP95Ms, limit: b.statusDuringFillMs, unit: "ms" },
    ...(h.fillerRssMb == null ? [] : [{ what: "the filler's peak RSS", value: h.fillerRssMb, limit: b.fillerRssMb, unit: "MB" }]),
    ...(h.quarter?.fillerRssMb == null ? [] : [{ what: "the filler's peak RSS on xl/4", value: h.quarter.fillerRssMb, limit: b.fillerRssMb, unit: "MB" }]),
    { what: "history.db per 1,000 commits", value: Math.round((h.dbMb / h.commits) * 1000 * 10) / 10, limit: b.historyMbPer1000, unit: "MB" },
    ...h.answers.flatMap((a) => [
      { what: `${a.what} cold`, value: a.coldMs, limit: b.evolutionColdMs, unit: "ms" },
      { what: `${a.what} warm`, value: a.warmMs, limit: b.evolutionWarmMs, unit: "ms" },
      { what: `${a.what} size`, value: a.bytes, limit: HISTORY_BYTES[a.what as keyof typeof HISTORY_BYTES] ?? b.bytes, unit: "B" },
    ]),
    { what: "wit_evolution over MCP", value: h.mcpBytes, limit: b.evolutionMcpBytes, unit: "B" },
    { what: "wit_evolution's compact data", value: h.compactBytes, limit: b.evolutionCompactBytes, unit: "B" },
    ...(h.blameWarmMs == null ? [] : [{ what: "blame, warm", value: h.blameWarmMs, limit: b.blameWarmMs, unit: "ms" }]),
    ...(h.ui
      ? [
          { what: "open History, warm", value: h.ui.openMs, limit: b.openHistoryMs, unit: "ms", page: true as const },
          { what: "brush release", value: h.ui.brushMs, limit: b.brushMs, unit: "ms", page: true as const },
          { what: "step (p95)", value: h.ui.stepP95Ms, limit: b.stepMs, unit: "ms", page: true as const },
          { what: "seek, warm", value: h.ui.seekMs, limit: b.seekMs, unit: "ms", page: true as const },
        ]
      : []),
  ];
};
/** PERF-8's answers as MCP sends them, each within PERF-7's size. */
const MCP_MEASURE: (typeof MEASURES)[number] = (r, b) => (r.mcp ?? []).map((m) => ({ what: `${m.tool} over MCP`, value: m.bytes, limit: b.bytes, unit: "B" }));

/**
 * A WebGL renderer that is not a hardware GPU: a software one (SwiftShader, llvmpipe, softpipe, Microsoft's basic
 * renderer), or none named (no renderer, or Chrome's masked "WebKit WebGL" without the debug extension).
 */
export function softwareGpu(renderer: string | null | undefined): boolean {
  return !renderer || /swiftshader|llvmpipe|softpipe|basic render|^webkit webgl$/i.test(renderer);
}

/** The header's line naming the GPU the page rows ran on, and that they are not judged when it is not a hardware one. */
export function gpuLine(renderer: string | null | undefined): string {
  return `page rows on: ${renderer || "no WebGL renderer"}${softwareGpu(renderer) ? " (not a hardware GPU: the page rows are not judged)" : ""}`;
}

/**
 * Every limit a report breaks, as "what: measured > limit", each `limits` value that is not PERF-8's default, then each
 * MCP size over PERF-7's. The frame time is reported, never checked. Page rows timed on a software GPU, or with no
 * renderer named, are not judged: one line says so first, and fails the run.
 */
export function overBudget(r: Omit<Report, "over">, b: Budgets = budgets): string[] {
  const software = softwareGpu(r.gpu);
  const rows = (ms: (typeof MEASURES)[number][]) => ms.flatMap((m) => m(r, b));
  const over = (ms: (typeof MEASURES)[number][]) => rows(ms).filter((m) => !(software && m.page) && m.value > m.limit).map((m) => `${m.what}: ${m.value} ${m.unit} > ${m.limit} ${m.unit}`);
  const limits = Object.entries(r.limits ?? {}).filter(([k, v]) => LIMIT_DEFAULTS[k as keyof typeof LIMIT_DEFAULTS] !== v).map(([k, v]) => `limits ${k}: ${v} is not PERF-8's default ${LIMIT_DEFAULTS[k as keyof typeof LIMIT_DEFAULTS]}`);
  const unjudged = rows([...MEASURES, MCP_MEASURE, HISTORY_MEASURE]).filter((m) => m.page).length;
  const gpu = software ? [`the page rows: not measured on a hardware GPU (${r.gpu || "no WebGL renderer"}), so ${unjudged} not judged`] : [];
  return [...gpu, ...over(MEASURES), ...limits, ...over([MCP_MEASURE, HISTORY_MEASURE])];
}

const HERE = import.meta.dirname;
const VIEW_KEYS = (VIEWS as { key: string }[]).map((v) => v.key);
/** Every answer the views read, wit_briefing, which no view reads until the Overview does (2.16 slice 2), and the cost chip's wit_overhead, read on every view (2.16 slice 3). */
export const BENCH_TOOLS = [...new Set([...(VIEWS as { tools: string[] }[]).flatMap((v) => v.tools), "wit_briefing", "wit_overhead"])].sort();

/** Starts the server under the frozen clock, as `wit serve` runs it (cache and warm-up), or with neither. */
function start(tmp: string, root: string, real: boolean, db: string, fill: "off" | "spawn" = "off"): Promise<{ base: string; stop: () => void }> {
  // The store on disk, as `wit serve` keeps it, so a restart reads only what is new. History fills only where the
  // bench times it, by the detached filler, as people run it.
  const env = { ...envFor(tmp, root), WIT_DB: db, PATH: `${join(tmp, "bin")}:${process.env.PATH}`, WIT_BENCH_REAL: real ? "1" : "", WIT_HISTORY_FILL: fill };
  const child = spawn(process.execPath, ["--no-warnings", "--import", join(HERE, "../e2e/clock.ts"), join(HERE, "bench-serve.ts")], { env, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((ok, fail) => {
    child.stdout.on("data", (d) => {
      const m = /port (\d+)/.exec(String(d));
      if (m) ok({ base: `http://127.0.0.1:${m[1]}`, stop: () => child.kill() });
    });
    child.on("exit", (c) => fail(new Error(`server exited ${c}`)));
  });
}

async function timed(url: string) {
  const t0 = performance.now();
  const r = await fetch(url);
  const body = await r.text();
  return { ms: Math.round(performance.now() - t0), bytes: Buffer.byteLength(body), ok: r.ok };
}

async function measureApi(base: string) {
  // The first answer pays for reading the project into the store: once, the first time. Another
  // range than the timed one, so the cold Overview below is computed, not the answer kept from this.
  const ingest = await timed(`${base}/api/wit_overview?range=7d`);
  const api: Row[] = [];
  for (const tool of BENCH_TOOLS) {
    const cold = await timed(`${base}/api/${tool}`);
    const warm = await timed(`${base}/api/${tool}`);
    if (!cold.ok) throw new Error(`${tool} failed`);
    api.push({ tool, coldMs: cold.ms, warmMs: warm.ms, bytes: cold.bytes });
  }
  return { firstOpenMs: ingest.ms, api };
}

/** Until the view's content shows with nothing loading (the Glossary: an entry), or 30 s. */
const shownFn = `(v) => {
  const sum = document.getElementById("sum-" + v);
  const filled = v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!sum?.querySelector(".headline");
  return filled && !sum?.querySelector('[aria-busy="true"]') && !document.querySelector("#v-" + v + ' [aria-busy="true"]');
}`;

async function quiet(page: Page, ms = 1500) {
  let last = Date.now();
  const bump = () => { last = Date.now(); };
  page.on("request", bump);
  page.on("requestfinished", bump);
  while (Date.now() - last < ms) await page.waitForTimeout(100);
  page.off("request", bump);
  page.off("requestfinished", bump);
}

/** Runs `act` in the page and times it until `until` holds, checked every frame. */
function inPage(page: Page, act: string, until: string, arg: string) {
  return page.evaluate(async ([a, u, x]) => {
    const act = new Function("x", a) as (x: string) => void;
    const until = new Function("x", `return (${u})(x)`) as (x: string) => boolean;
    const t0 = performance.now();
    act(x!);
    await new Promise((r) => requestAnimationFrame(r));
    while (!until(x!) && performance.now() - t0 < 30_000) await new Promise((r) => requestAnimationFrame(r));
    return Math.round(performance.now() - t0);
  }, [act, until, arg] as const);
}

/** Times `act` until the answers it asked for, for the view on screen, have all arrived and the view shows. */
async function settled(page: Page, act: () => Promise<unknown>, view: string) {
  const inflight = new Set<unknown>();
  // Only the answers the view on screen reads: the page goes on to prefetch the other views' meanwhile.
  const mine = new Set((VIEWS as { key: string; tools: string[] }[]).find((v) => v.key === view)!.tools);
  const add = (r: { url(): string }) => { if (mine.has(new URL(r.url()).pathname.replace("/api/", ""))) inflight.add(r); };
  const done = (r: unknown) => inflight.delete(r);
  page.on("request", add);
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  const t0 = Date.now();
  await act();
  await page.waitForTimeout(50);
  while (inflight.size && Date.now() - t0 < 30_000) await page.waitForTimeout(10);
  await page.waitForFunction(`(${shownFn})("${view}")`, undefined, { polling: "raf" });
  page.off("request", add);
  page.off("requestfinished", done);
  page.off("requestfailed", done);
  // An upper bound: it includes the 50 ms it waits for the first request to start.
  return Date.now() - t0;
}

/** Each view's first content (opened fresh, nothing prefetched), then its tab's click to content once prefetched. */
async function measureViews(page: Page, base: string): Promise<Report["views"]> {
  const first: Record<string, number> = {};
  for (const v of VIEW_KEYS) {
    // A fresh load each time: going to another hash on a loaded page would not reload it.
    await page.goto("about:blank");
    const t0 = Date.now();
    await page.goto(`${base}/#${v}`);
    await page.waitForFunction(`(${shownFn})("${v}")`, undefined, { timeout: 60_000, polling: "raf" });
    first[v] = Date.now() - t0;
  }
  await page.goto(`${base}/#overview`);
  await page.waitForFunction(`(${shownFn})("overview")`, undefined, { timeout: 60_000 });
  await quiet(page);
  const views: Report["views"] = [];
  for (const v of [...VIEW_KEYS.slice(1), VIEW_KEYS[0]!]) {
    // Its earlier content is cleared first, so only content drawn after the click counts.
    const ms = await inPage(page, `const s = document.getElementById("sum-" + x); if (s) s.innerHTML = ""; document.querySelectorAll("#v-glossary .g-item").forEach((e) => e.remove()); document.querySelector('#tabbar a[data-view="' + x + '"]').click()`, shownFn, v);
    views.push({ view: v, firstMs: first[v]!, tabMs: ms });
  }
  return views;
}

/** The interactions people use most, on Overview, each to its result; then loading the page in each design. */
async function measureInteractions(page: Page, base: string): Promise<Report["interactions"]> {
  await quiet(page);
  const out: Report["interactions"] = [];
  out.push({ what: "open a Why?", ms: await inPage(page, `document.querySelector('#sum-overview [data-act="why"]').click()`, `() => !!document.querySelector('[data-act="close-why"]')`, "") });
  out.push({ what: "open details", ms: await inPage(page, `document.querySelector('#sum-overview [data-act="details"]').click()`, `() => location.hash.includes("details=1")`, "") });
  // The range: until every answer it asked for has arrived and the view shows again (the old figures stay up meanwhile).
  out.push({ what: "change the range to 90 days", ms: await settled(page, () => page.click('#ranges [data-r="90d"]'), "overview") });
  out.push({
    what: "⌘K search",
    ms: await inPage(page, `document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, ctrlKey: true, bubbles: true })); const q = document.getElementById("pal-q"); q.value = "lead time"; q.dispatchEvent(new Event("input", { bubbles: true }));`, `() => [...document.querySelectorAll("#pal-res li")].some((l) => /lead time/i.test(l.textContent))`, ""),
  });
  for (const p of PARADIGMS as { id: string }[]) {
    const t0 = Date.now();
    await page.goto("about:blank");
    await page.goto(`${base}/#overview?paradigm=${p.id}`);
    await page.waitForFunction(`(${shownFn})("overview")`, undefined, { timeout: 60_000 });
    out.push({ what: `load the page in the ${p.id} design`, ms: Date.now() - t0 });
  }
  return out;
}

/** The bench's files: n of them, 100 to a module, every ninth in a cycle. */
const benchFiles = `(n) => Array.from({ length: n }, (_, i) => ({ path: "src/m" + Math.floor(i / 100) + "/f" + i + ".ts", group: "src/m" + Math.floor(i / 100), bytes: 200 + ((i * 37) % 900), scanned: true, nloc: 10 + (i % 50), complexity: 1 + (i % 12), churn: i % 7, coverage: 0.8, who: null, flags: i % 9 ? [] : [{ family: "cycles", observed: true }] }))`;

/**
 * PERF-8: one redraw of the Map's SVG at each of SVG_COUNTS files (the median of 3), from setting it on the page
 * to the frame after next, in main-thread ms: the page's own renderer, told to draw every file in SVG, of benchFiles as the frame
 * times are.
 */
async function measureSvg(page: Page): Promise<{ nodes: number; ms: number }[]> {
  return page.evaluate(async ([make, counts]) => {
    // The page bundle's W is a top-level const of a classic script: in the global scope, not on globalThis.
    const W = new Function("return W")() as { cvRenderMap: (m: unknown, o: unknown) => string };
    const filesOf = new Function(`return ${make}`)() as (n: number) => unknown[];
    const host = document.createElement("div");
    host.style.width = "1100px";
    document.getElementById("main")!.append(host);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out: { nodes: number; ms: number }[] = [];
    for (const n of counts) {
      const files = filesOf(n);
      const opts = { level: "system", focus: "", colour: "flags", href: () => "#code", tableHref: "#code", label: "bench", svgMax: Infinity };
      const runs: number[] = [];
      for (let k = 0; k < 3; k++) {
        host.innerHTML = "";
        await frame();
        const t0 = performance.now();
        host.innerHTML = W.cvRenderMap({ files, other: 0, capped: 0 }, opts);
        await frame();
        runs.push(performance.now() - t0);
      }
      out.push({ nodes: n, ms: Math.round(runs.sort((a, b) => a - b)[1]!) });
    }
    host.remove();
    return out;
  }, [benchFiles, SVG_COUNTS] as const);
}

/** PERF-8: the Code tab's click to content once prefetched, in animation frames (1: the next frame shows it). */
async function measureCodeTab(page: Page, base: string): Promise<{ frames: number }> {
  await page.goto(`${base}/#overview`);
  await page.waitForFunction(`(${shownFn})("overview")`, undefined, { timeout: 60_000 });
  await quiet(page);
  const frames = await page.evaluate(async (shown) => {
    const until = new Function(`return (${shown})("code")`) as () => boolean;
    const s = document.getElementById("sum-code");
    if (s) s.innerHTML = "";
    document.querySelector<HTMLElement>('#tabbar a[data-view="code"]')!.click();
    let n = 0;
    do {
      await new Promise((r) => requestAnimationFrame(r));
      n++;
    } while (!until() && n < 600);
    return n;
  }, shownFn);
  return { frames };
}

/**
 * The Map's frames PERF-8 times, one per row: in 2D or 3D (d3, the yaw) at a file count, with what the browser can
 * draw (caps). Each renderer the stage's table has (each data-renderer) is drawn by at least one: SVG at
 * SVG_MAX_NODES files, the 2D canvas above it, and in 3D the 2.5D canvas and WebGL2 (2.15, ARCH-43) at the 3D
 * aggregate, their most buildings, and at 10,000 files, their modules.
 */
export const FRAME_ROWS: { files: number; d3: string | null; caps: { webgl2?: boolean } }[] = [
  { files: SVG_MAX_NODES, d3: null, caps: {} },
  { files: 10_000, d3: null, caps: {} },
  { files: HX_LIMITS.d3Aggregate, d3: "0", caps: {} },
  { files: 10_000, d3: "0", caps: {} },
  { files: HX_LIMITS.d3Aggregate, d3: "0", caps: { webgl2: true } },
  { files: 10_000, d3: "0", caps: { webgl2: true } },
];

/** What benchDraw draws a canvas with: the page bundle's W (scene/canvas.js's, scene/city.js's and the stage's model, scene/model.js). */
type DrawW = { scDraw: (...a: any[]) => unknown; cityStage: (...a: any[]) => any; cityDraw: (...a: any[]) => unknown; scSceneOf: (canvas: DrawCanvas) => unknown };
type DrawCanvas = { width: number; height: number; dataset: { renderer?: string }; getAttribute: (name: string) => string | null; getContext: (kind: string, opts?: object) => any; parentNode: { querySelector: (sel: string) => any } | null };

/**
 * A stage's canvas drawn as the page draws it, its scene from the stage's model by the key the canvas names
 * (scSceneOf, PERF-8), by its data-renderer (the shell's MAP_DRIVERS): the 2D canvas by
 * scDraw, the WebGL2 city by cityDraw, shown at once and its strips written on the overlay the stage lays over it
 * (ARCH-43, ARCH-22), so the frame PERF-8 times is the frame the page shows. Returns the city to dispose, else
 * null. Self-contained: its source runs in the page.
 */
export function benchDraw(W: DrawW, canvas: DrawCanvas, pal: object, rgb: (c: string) => number[]): { dispose: () => void } | null {
  const scene = W.scSceneOf(canvas);
  const size = { w: canvas.width, h: canvas.height };
  const drivers: Record<string, () => { dispose: () => void } | null> = {
    canvas: () => {
      W.scDraw(canvas.getContext("2d"), scene, pal, size);
      return null;
    },
    webgl2: () => {
      const city = W.cityStage(canvas.getContext("webgl2", { preserveDrawingBuffer: true }), { frame: (f: FrameRequestCallback) => requestAnimationFrame(f), now: () => performance.now(), still: () => true });
      W.cityDraw(city, canvas.parentNode!.querySelector("canvas.hx-over").getContext("2d"), scene, pal, rgb, size);
      return city;
    },
  };
  return drivers[canvas.dataset.renderer!]!();
}

/**
 * PERF-8: the layout of 10,000 files (the median of 3, main-thread ms), and each of FRAME_ROWS' frames: the Map
 * drawn by the page's own renderer (a canvas's scene in the design's tokens, on its 2D context or as the WebGL2
 * city), from setting it on the page to the frame after next, named by the stage's data-renderer (3D's with "3D").
 */
async function measureMapFrames(page: Page): Promise<{ layoutMs: number; frameTime: { renderer: string; files: number; ms: number }[] }> {
  return page.evaluate(async ([make, rows, drawSrc]) => {
    const W = new Function("return W")() as Record<string, (...a: unknown[]) => unknown>;
    const files = (new Function(`return ${make}`)() as (n: number) => { path: string; group: string; bytes: number }[]);
    const draw = new Function(`return ${drawSrc}`)() as typeof benchDraw;
    const median = (xs: number[]) => Math.round(xs.sort((a, b) => a - b)[1]! * 10) / 10;
    const ten = files(10_000);
    const tree = { key: "", children: [...new Set(ten.map((f) => f.group))].map((g) => ({ key: g, children: ten.filter((f) => f.group === g).map((f) => ({ key: f.path, weight: f.bytes })) })) };
    const lay: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      W.hxLayout!(tree, W.HX_BOX, { header: 18, pad: 3 });
      lay.push(performance.now() - t0);
    }
    const host = document.createElement("div");
    host.style.width = "1100px";
    document.getElementById("main")!.append(host);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out: { renderer: string; files: number; ms: number }[] = [];
    // A colour as the page reads it for the WebGL2 city: a 2D context normalises it.
    const ink = document.createElement("canvas").getContext("2d")!;
    const rgb = (c: string) => { ink.fillStyle = "#888888"; ink.fillStyle = c; return W.cityRgb!(ink.fillStyle); };
    for (const { files: n, d3, caps } of rows) {
      const map = { files: files(n), other: 0, capped: 0 };
      const opts = { level: "system", focus: "", colour: "flags", href: () => "#code", tableHref: "#code", label: "bench", d3, caps };
      const runs: number[] = [];
      let renderer = "";
      for (let k = 0; k < 3; k++) {
        host.innerHTML = "";
        await frame();
        const t0 = performance.now();
        host.innerHTML = W.cvRenderMap!(map, opts) as string;
        renderer = host.querySelector<HTMLElement>("#code-stage")!.dataset.renderer!;
        const canvas = host.querySelector<HTMLCanvasElement>("canvas.hx-canvas");
        let city = null as { dispose: () => void } | null;
        if (canvas) {
          const css = getComputedStyle(canvas);
          city = draw(W as unknown as DrawW, canvas, W.scPalette!((t: string) => css.getPropertyValue(t)) as object, rgb as (c: string) => number[]);
        }
        await frame();
        runs.push(performance.now() - t0);
        city?.dispose();
      }
      out.push({ renderer: d3 == null ? renderer : `${renderer} 3D`, files: n, ms: median(runs) });
    }
    host.remove();
    return { layoutMs: median(lay), frameTime: out };
  }, [benchFiles, FRAME_ROWS, benchDraw.toString()] as const);
}

/** wit_codebase's answers as MCP sends them, at the system level. */
async function measureMcp(base: string): Promise<{ tool: string; bytes: number }[]> {
  const out: { tool: string; bytes: number }[] = [];
  for (const tool of MCP_TOOLS) out.push({ tool, bytes: mcpBytes(tool, await (await fetch(`${base}/api/${tool}`)).json()) });
  return out;
}

const query = (q: Record<string, string>) => (Object.keys(q).length ? `?${new URLSearchParams(q)}` : "");

type Compact = { ready: boolean; readiness: string | null; horizon: { filled: number; total: number }; range: { from: { sha: string } | null; to: { sha: string } | null } };

/**
 * PERF-8 (2.13)'s fill, on a server whose History the detached filler reads (as people run it), from a store already
 * read: wit_evolution once, then its version probe every 100 ms until the metadata pass is done, the default range is
 * Tier 0, then complete, and the whole horizon is filled, with wit_status asked every 250 ms and the filler's RSS
 * sampled every 100 ms meanwhile; then until the filler's last writes settle.
 */
async function measureFill(base: string, root: string, db: string) {
  const status: number[] = [];
  const rss = peakRss(psFiller(root));
  let filling = true;
  const poll = (async () => {
    while (filling) {
      status.push((await timed(`${base}/api/wit_status`)).ms);
      await new Promise((r) => setTimeout(r, 250));
    }
  })();
  const file = historyPath(root, db)!;
  let hdb: DatabaseSync | null = null;
  const passDone = () => {
    if (!hdb && existsSync(file)) hdb = new DatabaseSync(file, { readOnly: true });
    try {
      return !!hdb && getMeta(hdb, PASS) === "done";
    } catch {
      return false;
    }
  };
  const t0 = performance.now();
  const at: { meta?: number; tier0?: number; tier2?: number; fill?: number } = {};
  let compact: Compact;
  // The first read records the default range's intent (the page's first read does); then the page's own cheap probe, every 100 ms.
  for (let first = true; ; first = false) {
    compact = (await (await fetch(`${base}/api/wit_evolution${first ? "" : "?detail=version"}`)).json()) as Compact;
    const ms = Math.round(performance.now() - t0);
    if (at.meta === undefined && passDone()) at.meta = ms;
    if (compact.readiness && at.tier0 === undefined) at.tier0 = ms;
    if (compact.readiness === "complete" && at.tier2 === undefined) at.tier2 = ms;
    if (compact.ready && compact.horizon.total > 0 && compact.horizon.filled >= compact.horizon.total) {
      at.fill = ms;
      break;
    }
    if (ms > 600_000) throw new Error(`History didn't fill in 10 minutes: ${JSON.stringify(compact).slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  filling = false;
  await poll;
  (hdb as DatabaseSync | null)?.close();
  // The filler's last writes (its sweep and checkpoint) settle before the answers are timed: a write would make a kept answer stale.
  const stamp = () => [file, `${file}-wal`].map((f) => (existsSync(f) ? `${statSync(f).size}:${statSync(f).mtimeMs}` : "-")).join("|");
  for (let was = stamp(), quiet = 0; quiet < 2_000; ) {
    await new Promise((r) => setTimeout(r, 250));
    const now = stamp();
    quiet = now === was ? quiet + 250 : 0;
    was = now;
  }
  const fillerRssMb = await rss.stop();
  const size = (f: string) => (existsSync(f) ? statSync(f).size : 0);
  const dbMb = Math.round(((size(file) + size(`${file}-wal`)) / 1e6) * 10) / 10;
  const commits = Number(execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: root, encoding: "utf8" }).trim());
  return { commits, metaMs: at.meta ?? at.tier0!, tier0Ms: at.tier0!, tier2Ms: at.tier2!, fillMs: at.fill!, statusP95Ms: p95(status), fillerRssMb, dbMb };
}

/**
 * PERF-8 (2.13) on the same server: the fill (measureFill), then each of HISTORY_ANSWERS cold and kept, wit_evolution as
 * MCP sends it, and a flag's blame kept.
 */
async function measureHistory(base: string, root: string, db: string): Promise<Omit<HistoryReport, "ui"> & { range: { from: string; to: string } | null }> {
  const fill = await measureFill(base, root, db);
  const answers: HistoryReport["answers"] = [];
  for (const a of HISTORY_ANSWERS) {
    const cold = await timed(`${base}/api/${a.tool}${query(a.query)}`);
    const warm = await timed(`${base}/api/${a.tool}${query(a.query)}`);
    if (!cold.ok) throw new Error(`${a.what} failed`);
    answers.push({ what: a.what, coldMs: cold.ms, warmMs: warm.ms, bytes: cold.bytes });
  }
  const compact = (await (await fetch(`${base}/api/wit_evolution`)).json()) as Compact;
  const fid = /"fid":"([^"]+)"/.exec(JSON.stringify(compact))?.[1];
  let blameWarmMs = null;
  if (fid) {
    await timed(`${base}/api/wit_evolution${query({ flag: fid })}`);
    blameWarmMs = (await timed(`${base}/api/wit_evolution${query({ flag: fid })}`)).ms;
  }
  const range = compact.range.from && compact.range.to ? { from: compact.range.from.sha, to: compact.range.to.sha } : null;
  return { ...fill, answers, mcpBytes: mcpBytes("wit_evolution", compact), compactBytes: Buffer.byteLength(JSON.stringify(compact)), blameWarmMs, range };
}

/** Until the stage is in History with the range read, its strip drawn and nothing buffering. */
const historyShown = `() => {
  const host = document.querySelector("#code-stage");
  return host?.getAttribute("data-time") === "history" && !host.hasAttribute("data-reading") && !host.hasAttribute("data-buffering") && !!host.querySelector("#tl-b[role=slider]");
}`;

/**
 * PERF-8 (2.13), in the page with History's answers kept: opening the default range from the Code tab (a link
 * change, to the stage drawn in History), a brush's release (the range's start moved a commit by the link), ten
 * steps of the playhead by → (each to its column drawn, p95) and a seek to the range's middle commit.
 */
async function measureHistoryUi(page: Page, base: string, range: { from: string; to: string }): Promise<NonNullable<HistoryReport["ui"]>> {
  const link = (from: string, to: string, at?: string) => `#code?from=${from}&to=${to}${at ? `&at=${at}` : ""}`;
  // The strip's commits (12-character SHAs, from a little before A to HEAD), and A and B among them.
  const frames = (await (await fetch(`${base}/api/wit_evolution_frames${query({ from: range.from, to: range.to })}`)).json()) as { strip: { cols: { sha: string[] } } };
  const shas = frames.strip.cols.sha;
  const a = shas.findIndex((x) => range.from.startsWith(x));
  const b = shas.findIndex((x) => range.to.startsWith(x));
  // Once, to read and keep the range's answers.
  await page.goto(`${base}/${link(range.from, range.to)}`);
  await page.waitForFunction(historyShown, undefined, { timeout: 120_000 });
  await quiet(page);
  await page.goto(`${base}/#code`);
  await page.waitForFunction(`(${shownFn})("code")`, undefined, { timeout: 60_000 });
  await quiet(page);
  const openMs = await inPage(page, `location.hash = x`, historyShown, link(range.from, range.to));
  await quiet(page);
  // The brush: A moved one commit later, by the link as the brush's release pushes it.
  const later = shas[a + 1]!;
  const brushMs = await inPage(page, `location.hash = x.split("|")[1]`, `(x) => (document.querySelector("#code-stage")?.getAttribute("data-from") ?? "").startsWith(x.split("|")[0]) && (${historyShown})()`, `${later}|${link(later, range.to)}`);
  await quiet(page);
  await page.focus("#tl-at");
  await page.keyboard.press("Home");
  await quiet(page);
  const steps: number[] = [];
  for (let k = 0; k < Math.min(10, b - a - 2); k++) {
    const was = (await page.evaluate(() => document.querySelector("#code-stage")!.getAttribute("data-at"))) ?? "";
    steps.push(await inPage(page, `document.getElementById("tl-at").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))`, `(was) => { const h = document.querySelector("#code-stage"); return h.getAttribute("data-at") !== was && !h.hasAttribute("data-buffering"); }`, was));
  }
  await quiet(page);
  // A seek: the playhead to the range's middle commit, by the link.
  const mid = shas[Math.floor((a + 1 + b) / 2)]!;
  const seekMs = await inPage(page, `location.hash = x.split("|")[1]`, `(x) => document.querySelector("#code-stage")?.getAttribute("data-at") === x.split("|")[0] && (${historyShown})()`, `${mid}|${link(later, range.to, mid)}`);
  return { openMs, brushMs, stepP95Ms: p95(steps), seekMs };
}

type GlDoc = { createElement: (tag: "canvas") => { getContext: (kind: string) => any } };
/**
 * The renderer the page draws with, as WebGL names it: the unmasked renderer where WEBGL_debug_renderer_info is, else
 * WebGL's own name, from WebGL2 or else WebGL; null with no WebGL. Self-contained: its source runs in the page.
 */
export function gpuRenderer(doc: GlDoc): string | null {
  const canvas = doc.createElement("canvas");
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!gl) return null;
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  return gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
}

/** Stops the bench unless exactly one page is open across the browser's contexts: a row that runs alone (`what`), nothing else drawing beside it. */
export function alone(contexts: { pages: () => unknown[] }[], what: string): void {
  const open = contexts.reduce((n, c) => n + c.pages().length, 0);
  if (open !== 1) throw new Error(`${what} runs alone, but ${open} pages are open`);
}

/** The page the bench times in, as a desktop window. */
const VIEWPORT = { width: 1440, height: 900 };

/**
 * Runs a group of page rows (`what`) on its own: on a fresh page, in its own context (Playwright's browser.newPage),
 * so nothing another group left behind (a design kept in localStorage, Matrix's rain drawing every frame) reaches it;
 * the browser's only page before and after the run (alone), and closed after it, also when it stops or fails.
 */
export async function onItsOwn<P extends { close: () => Promise<void> }, T>(
  browser: { newPage: (o: { viewport: typeof VIEWPORT }) => Promise<P>; contexts: () => { pages: () => unknown[] }[] },
  what: string,
  run: (page: P) => Promise<T>,
): Promise<T> {
  const page = await browser.newPage({ viewport: VIEWPORT });
  try {
    alone(browser.contexts(), what);
    const out = await run(page);
    alone(browser.contexts(), what);
    return out;
  } finally {
    await page.close();
  }
}

/** The page's JavaScript heap after a garbage collection, in MB. */
async function measureHeap(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number };
  return Math.round((heap.usedSize / 1e6) * 10) / 10;
}

async function measureBrowser(base: string, range: { from: string; to: string } | null) {
  // The installed Chrome, as the browser tests use (nothing downloaded), on the machine's own GPU, as users have.
  const browser = await chromium.launch(GPU_LAUNCH);
  try {
    const first = await onItsOwn(browser, "the views and designs", async (page) => ({
      gpu: (await page.evaluate(`(${gpuRenderer})(document)`)) as string | null,
      views: await measureViews(page, base),
      interactions: await measureInteractions(page, base),
    }));
    // The Map's rows in the default design: the designs' loads left that page in the last one (Matrix, its rain drawing every frame).
    const drawn = await onItsOwn(browser, "the Map's rows", async (page) => {
      await page.goto(`${base}/#overview`);
      await page.waitForFunction(`(${shownFn})("overview")`, undefined, { timeout: 60_000 });
      await quiet(page);
      const heapMb = await measureHeap(page);
      const svg = await measureSvg(page);
      const codeTab = await measureCodeTab(page, base);
      return { heapMb, svg, svgMaxNodes: svgMaxNodes(svg, budgets.svgRedrawMs), codeTab, ...(await measureMapFrames(page)) };
    });
    const historyUi = range ? await onItsOwn(browser, "History in the page", (page) => measureHistoryUi(page, base, range)) : undefined;
    return { ...first, ...drawn, historyUi };
  } finally {
    await browser.close();
  }
}

/**
 * The project in a bench folder by its real path, as the server and the filler name it (history.db's file is named by
 * it): a folder given as /var/... on macOS is /private/var/..., and the bench read a history.db that wasn't there.
 */
export const projectOf = (dir: string) => join(realpathSync(dir), "work", "proj");

/** Builds the project of a size in `tmp` unless it already holds one. */
async function built(tmp: string, size: Size) {
  if (!existsSync(join(tmp, "truth.json"))) {
    mkdirSync(tmp, { recursive: true });
    await seedProject(tmp, { codex: true, otherProject: true, bench: true, extra: (r, t) => { simulate(r, t, size); } });
  }
  return projectOf(tmp);
}

/** A server under the frozen clock for as long as `use` runs: stopped after it, whatever happens. */
async function serving<T>(tmp: string, root: string, real: boolean, db: string, fill: "off" | "spawn", use: (base: string) => Promise<T>): Promise<T> {
  const s = await start(tmp, root, real, db, fill);
  try {
    return await use(s.base);
  } finally {
    s.stop();
  }
}

/**
 * xl/4's fill beside xl's, for the full fill's linearity (PERF-8): its project in `tmp` (built once), its store read,
 * then History filled by the detached filler, as xl's is.
 */
async function quarterFill(tmp: string) {
  const root = await built(tmp, "xl/4");
  const db = join(realpathSync(mkdtempSync(join(tmpdir(), "wit-bench-db-"))), "wit.db");
  await serving(tmp, root, false, db, "off", (base) => timed(`${base}/api/wit_overview?range=7d`));
  const f = await serving(tmp, root, false, db, "spawn", (base) => measureFill(base, root, db));
  return { commits: f.commits, fillMs: f.fillMs, fillerRssMb: f.fillerRssMb };
}

/** Builds (or reuses) the project and measures it; on xl, xl/4's fill too (in the folder's `xl-4`). */
export async function bench(size: Size, dir?: string): Promise<Report> {
  const tmp = dir ?? realpathSync(mkdtempSync(join(tmpdir(), `wit-bench-${folderName(size)}-`)));
  const root = await built(tmp, size);
  const db = join(realpathSync(mkdtempSync(join(tmpdir(), "wit-bench-db-"))), "wit.db");
  const api = await serving(tmp, root, false, db, "off", measureApi);
  // History, filled by the detached filler from the store just read (PERF-8, 2.13).
  const hist = { ...(await serving(tmp, root, false, db, "spawn", (base) => measureHistory(base, root, db))), ...(size === "xl" ? { quarter: await quarterFill(join(tmp, folderName("xl/4"))) } : {}) };
  const { restartMs, browser } = await serving(tmp, root, true, db, "spawn", async (base) => {
    const restartMs = (await timed(`${base}/api/wit_overview?range=7d`)).ms;
    return { restartMs, browser: { ...(await measureBrowser(base, hist.range)), mcp: await measureMcp(base) } };
  });
  const { range: _range, ...history } = hist;
  const { historyUi, ...seen } = browser;
  const r = { size, ...api, restartMs, ...seen, history: { ...history, ...(historyUi ? { ui: historyUi } : {}) }, limits: limitsNow(), machine: `${cpus()[0]?.model ?? "unknown"} (${cpus().length} cores, ${platform()})` };
  return { ...r, over: overBudget(r, budgetsFor(size)) };
}

if (import.meta.main) {
  const size = parseSize(process.argv[2], "large");
  const r = await bench(size, process.argv[3]);
  const out = join(HERE, "../../build/bench-sim.json");
  writeFileSync(out, `${JSON.stringify(r, null, 2)}\n`);
  const pad = (s: unknown, n: number) => String(s).padStart(n);
  console.log(`\nWit on the ${size} simulated project\n${gpuLine(r.gpu)}\nfirst open (reads the whole project in): ${r.firstOpenMs} ms\nafter a restart: ${r.restartMs} ms\n`);
  console.log(`${"answer".padEnd(22)}${pad("cold ms", 9)}${pad("warm ms", 9)}${pad("KB", 8)}`);
  for (const a of r.api) console.log(`${a.tool.padEnd(22)}${pad(a.coldMs, 9)}${pad(a.warmMs, 9)}${pad((a.bytes / 1024).toFixed(0), 8)}`);
  console.log(`\n${"view".padEnd(14)}${pad("first ms", 10)}${pad("tab ms", 8)}`);
  for (const v of r.views) console.log(`${v.view.padEnd(14)}${pad(v.firstMs, 10)}${pad(v.tabMs, 8)}`);
  console.log("");
  for (const i of r.interactions) console.log(`${i.what.padEnd(34)}${pad(i.ms, 7)} ms`);
  if (r.svg) console.log(`\nthe Map's SVG redraw (PERF-8): ${r.svg.map((x) => `${x.nodes} files ${x.ms} ms`).join(", ")}\nSVG_MAX_NODES at ${budgets.svgRedrawMs} ms: ${r.svgMaxNodes}`);
  console.log(`\nPERF-8 on ${r.machine}\nCode tab click: ${r.codeTab!.frames} frame(s)\nlayout of 10,000 files: ${r.layoutMs} ms\nframe time: ${r.frameTime!.map((f) => `${f.renderer} at ${f.files} files ${f.ms} ms`).join(", ")}\nlimits: ${JSON.stringify(r.limits)}\nMCP: ${r.mcp!.map((m) => `${m.tool} ${(m.bytes / 1024).toFixed(0)} KB`).join(", ")}`);
  const h = r.history!;
  console.log(`\nHistory (PERF-8, 2.13) over ${h.commits} commits\nmetadata pass ${h.metaMs} ms, Tier 0 ${h.tier0Ms} ms, the range's flags (Tier 2) ${h.tier2Ms} ms, full fill ${h.fillMs} ms (the detached filler); wit_status during it, p95: ${h.statusP95Ms} ms\nhistory.db: ${h.dbMb} MB (${((h.dbMb / h.commits) * 1000).toFixed(1)} MB per 1,000 commits)\nthe filler's peak RSS: ${h.fillerRssMb} MB`);
  if (h.quarter) console.log(`xl/4 over ${h.quarter.commits} commits: full fill ${h.quarter.fillMs} ms (the filler's peak RSS ${h.quarter.fillerRssMb} MB); xl's is ${(h.fillMs / h.quarter.fillMs).toFixed(2)}× it`);
  for (const a of h.answers) console.log(`${a.what.padEnd(30)}${pad(a.coldMs, 9)}${pad(a.warmMs, 9)}${pad((a.bytes / 1024).toFixed(0), 8)}`);
  console.log(`wit_evolution over MCP: ${h.mcpBytes} B (compact data ${h.compactBytes} B); blame, warm: ${h.blameWarmMs ?? "no flag"} ms`);
  if (h.ui) console.log(`open History ${h.ui.openMs} ms, brush release ${h.ui.brushMs} ms, step p95 ${h.ui.stepP95Ms} ms, seek ${h.ui.seekMs} ms`);
  console.log(`\npage heap: ${r.heapMb} MB\n${r.over.length ? `over budget:\n  ${r.over.join("\n  ")}` : "all within PERF-7's budgets"}`);
  // An overrun fails the command.
  process.exitCode = r.over.length ? 1 : 0;
}
