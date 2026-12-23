/**
 * Wit's speed and responsiveness on a simulated project (PERF-7): `npm run bench:sim -- [small|large|xl] [dir]`.
 * Builds the project (or reuses `dir` if it already holds one), then measures under the frozen clock:
 * - each answer the views read, cold (computed) and warm (kept, as `wit serve` keeps them), and its size;
 * - in the browser, as `wit serve` runs (cache and warm-up on): each view's first content, each tab's
 *   click to content once prefetched, opening a "Why?", opening details, changing the range, ⌘K search,
 *   and the page's JavaScript heap;
 * - PERF-8 (2.12): the Map's SVG redraw by file count (which sets SVG_MAX_NODES), the Code tab's click to content in
 *   frames, the layout of 10,000 files, the frame time per renderer (reported, with the machine), the `limits`
 *   defaults and wit_codebase's answer as MCP sends it.
 * Prints a table and writes build/bench-sim.json; `budgets` (exported) are the PERF-7 limits it checks.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { cpus, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { envFor, seedProject } from "../e2e/fixtures.ts";
import { LAUNCH } from "../e2e/launch.ts";
import { VIEWS } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { HX_LIMITS, SVG_MAX_NODES } from "../../web/src/history/lod.js";
import { MAX_FILES } from "../../src/collect/codescan.ts";
import { handle } from "../../src/surfaces/mcp.ts";
import { parseSize, simulate, type Size } from "./project.ts";

/** PERF-7's limits, for the large project (a year: ~3,000 sessions, ~5,000 commits, 700 modules). */
export const budgets = {
  /** The first answer ever, reading a year of history into an empty store. */
  firstOpenMs: 30_000,
  /** The first answer after a restart. */
  restartMs: 3000,
  /** A computed (cold) answer, worst over the views' answers. */
  coldMs: 3000,
  /** A kept (warm) answer. */
  warmMs: 50,
  /** An answer's size: long lists are capped (the router's 1,000 prompts, 200 tasks). */
  bytes: 400_000,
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
};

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
  over: string[];
};

type Budgets = typeof budgets;
/** Each measure a report holds: its label, value, unit and limit, one line per measurement. */
const MEASURES: ((r: Omit<Report, "over">, b: Budgets) => { what: string; value: number; limit: number; unit: string }[])[] = [
  (r, b) => [{ what: "first open", value: r.firstOpenMs, limit: b.firstOpenMs, unit: "ms" }, { what: "after a restart", value: r.restartMs, limit: b.restartMs, unit: "ms" }],
  (r, b) => r.api.flatMap((a) => [
    { what: `${a.tool} cold`, value: a.coldMs, limit: b.coldMs, unit: "ms" },
    { what: `${a.tool} warm`, value: a.warmMs, limit: b.warmMs, unit: "ms" },
    { what: `${a.tool} size`, value: a.bytes, limit: b.bytes, unit: "B" },
  ]),
  (r, b) => r.views.flatMap((v) => [
    { what: `${v.view} first content`, value: v.firstMs, limit: b.firstViewMs, unit: "ms" },
    { what: `${v.view} tab`, value: v.tabMs, limit: b.tabMs, unit: "ms" },
  ]),
  (r, b) => r.interactions.map((i) => ({ what: i.what, value: i.ms, limit: b.interactionMs, unit: "ms" })),
  (r, b) => [{ what: "heap", value: r.heapMb, limit: b.heapMb, unit: "MB" }],
  // PERF-8: SVG redraws up to the limit fit the tab click's budget, and the limit is no more than the bench measures.
  (r, b) => (r.svg ?? []).filter((s) => s.nodes <= SVG_MAX_NODES).map((s) => ({ what: `Map SVG redraw at ${s.nodes} files`, value: s.ms, limit: b.svgRedrawMs, unit: "ms" })),
  (r) => (r.svgMaxNodes == null ? [] : [{ what: "SVG_MAX_NODES above what the bench measured", value: SVG_MAX_NODES, limit: r.svgMaxNodes, unit: "files" }]),
  (r, b) => (r.codeTab ? [{ what: "Code tab click", value: r.codeTab.frames, limit: b.codeTabFrames, unit: "frames" }] : []),
  (r, b) => (r.layoutMs == null ? [] : [{ what: "layout of 10,000 files", value: r.layoutMs, limit: b.layoutMs, unit: "ms" }]),
];
/** PERF-8's answers as MCP sends them, each within PERF-7's size. */
const MCP_MEASURE: (typeof MEASURES)[number] = (r, b) => (r.mcp ?? []).map((m) => ({ what: `${m.tool} over MCP`, value: m.bytes, limit: b.bytes, unit: "B" }));

/** Every limit a report breaks, as "what: measured > limit", each `limits` value that is not PERF-8's default, then each MCP size over PERF-7's. The frame time is reported, never checked. */
export function overBudget(r: Omit<Report, "over">, b: Budgets = budgets): string[] {
  const over = (ms: (typeof MEASURES)[number][]) => ms.flatMap((m) => m(r, b)).filter((m) => m.value > m.limit).map((m) => `${m.what}: ${m.value} ${m.unit} > ${m.limit} ${m.unit}`);
  const limits = Object.entries(r.limits ?? {}).filter(([k, v]) => LIMIT_DEFAULTS[k as keyof typeof LIMIT_DEFAULTS] !== v).map(([k, v]) => `limits ${k}: ${v} is not PERF-8's default ${LIMIT_DEFAULTS[k as keyof typeof LIMIT_DEFAULTS]}`);
  return [...over(MEASURES), ...limits, ...over([MCP_MEASURE])];
}

const HERE = import.meta.dirname;
const VIEW_KEYS = (VIEWS as { key: string }[]).map((v) => v.key);
const TOOLS = [...new Set((VIEWS as { tools: string[] }[]).flatMap((v) => v.tools))].sort();

/** Starts the server under the frozen clock, as `wit serve` runs it (cache and warm-up), or with neither. */
function start(tmp: string, root: string, real: boolean, db: string): Promise<{ base: string; stop: () => void }> {
  // The store on disk, as `wit serve` keeps it, so a restart reads only what is new.
  const env = { ...envFor(tmp, root), WIT_DB: db, PATH: `${join(tmp, "bin")}:${process.env.PATH}`, WIT_BENCH_REAL: real ? "1" : "" };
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
  for (const tool of TOOLS) {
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
 * PERF-8: the layout of 10,000 files (the median of 3, main-thread ms), and one frame per renderer: the Map drawn by
 * the page's own renderer at SVG_MAX_NODES files in SVG, and at 10,000 on the canvas in 2D and 2.5D (its scene drawn
 * in the design's tokens), from setting it on the page to the frame after next.
 */
async function measureMapFrames(page: Page): Promise<{ layoutMs: number; frameTime: { renderer: string; files: number; ms: number }[] }> {
  return page.evaluate(async ([make, svgMax]) => {
    const W = new Function("return W")() as Record<string, (...a: unknown[]) => unknown>;
    const files = (new Function(`return ${make}`)() as (n: number) => { path: string; group: string; bytes: number }[]);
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
    for (const [renderer, n, d3] of [["svg", svgMax, null], ["canvas", 10_000, null], ["canvas 2.5D", 10_000, "0"]] as const) {
      const map = { files: files(n), other: 0, capped: 0 };
      const opts = { level: "system", focus: "", colour: "flags", href: () => "#code", tableHref: "#code", label: "bench", d3 };
      const runs: number[] = [];
      for (let k = 0; k < 3; k++) {
        host.innerHTML = "";
        await frame();
        const t0 = performance.now();
        host.innerHTML = W.cvRenderMap!(map, opts) as string;
        const canvas = host.querySelector<HTMLCanvasElement>("canvas.hx-canvas");
        if (canvas) {
          const css = getComputedStyle(canvas);
          W.scDraw!(canvas.getContext("2d"), JSON.parse(canvas.dataset.scene!), W.scPalette!((t: string) => css.getPropertyValue(t)), { w: canvas.width, h: canvas.height });
        }
        await frame();
        runs.push(performance.now() - t0);
      }
      out.push({ renderer, files: n, ms: median(runs) });
    }
    host.remove();
    return { layoutMs: median(lay), frameTime: out };
  }, [benchFiles, SVG_MAX_NODES] as const);
}

/** wit_codebase's answers as MCP sends them, at the system level. */
async function measureMcp(base: string): Promise<{ tool: string; bytes: number }[]> {
  const out: { tool: string; bytes: number }[] = [];
  for (const tool of MCP_TOOLS) out.push({ tool, bytes: mcpBytes(tool, await (await fetch(`${base}/api/${tool}`)).json()) });
  return out;
}

/** The page's JavaScript heap after a garbage collection, in MB. */
async function measureHeap(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number };
  return Math.round((heap.usedSize / 1e6) * 10) / 10;
}

async function measureBrowser(base: string) {
  // The installed Chrome, as the browser tests use (nothing downloaded).
  const browser = await chromium.launch(LAUNCH);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const views = await measureViews(page, base);
    const interactions = await measureInteractions(page, base);
    const heapMb = await measureHeap(page);
    const svg = await measureSvg(page);
    const codeTab = await measureCodeTab(page, base);
    const map = await measureMapFrames(page);
    return { views, interactions, heapMb, svg, svgMaxNodes: svgMaxNodes(svg, budgets.svgRedrawMs), codeTab, ...map };
  } finally {
    await browser.close();
  }
}

/** Builds (or reuses) the project and measures it. */
export async function bench(size: Size, dir?: string): Promise<Report> {
  const tmp = dir ?? realpathSync(mkdtempSync(join(tmpdir(), `wit-bench-${size}-`)));
  if (!existsSync(join(tmp, "truth.json"))) {
    mkdirSync(tmp, { recursive: true });
    await seedProject(tmp, { codex: true, otherProject: true, bench: true, extra: (r, t) => { simulate(r, t, size); } });
  }
  const root = join(tmp, "work", "proj");
  const db = join(realpathSync(mkdtempSync(join(tmpdir(), "wit-bench-db-"))), "wit.db");
  const raw = await start(tmp, root, false, db);
  let api;
  try {
    api = await measureApi(raw.base);
  } finally {
    raw.stop();
  }
  const real = await start(tmp, root, true, db);
  let browser;
  let restartMs;
  try {
    restartMs = (await timed(`${real.base}/api/wit_overview?range=7d`)).ms;
    browser = { ...(await measureBrowser(real.base)), mcp: await measureMcp(real.base) };
  } finally {
    real.stop();
  }
  const r = { size, ...api, restartMs, ...browser, limits: limitsNow(), machine: `${cpus()[0]?.model ?? "unknown"} (${cpus().length} cores, ${platform()})` };
  return { ...r, over: overBudget(r) };
}

if (import.meta.main) {
  const size = parseSize(process.argv[2], "large");
  const r = await bench(size, process.argv[3]);
  const out = join(HERE, "../../build/bench-sim.json");
  writeFileSync(out, `${JSON.stringify(r, null, 2)}\n`);
  const pad = (s: unknown, n: number) => String(s).padStart(n);
  console.log(`\nWit on the ${size} simulated project\nfirst open (reads the whole project in): ${r.firstOpenMs} ms\nafter a restart: ${r.restartMs} ms\n`);
  console.log(`${"answer".padEnd(22)}${pad("cold ms", 9)}${pad("warm ms", 9)}${pad("KB", 8)}`);
  for (const a of r.api) console.log(`${a.tool.padEnd(22)}${pad(a.coldMs, 9)}${pad(a.warmMs, 9)}${pad((a.bytes / 1024).toFixed(0), 8)}`);
  console.log(`\n${"view".padEnd(14)}${pad("first ms", 10)}${pad("tab ms", 8)}`);
  for (const v of r.views) console.log(`${v.view.padEnd(14)}${pad(v.firstMs, 10)}${pad(v.tabMs, 8)}`);
  console.log("");
  for (const i of r.interactions) console.log(`${i.what.padEnd(34)}${pad(i.ms, 7)} ms`);
  if (r.svg) console.log(`\nthe Map's SVG redraw (PERF-8): ${r.svg.map((x) => `${x.nodes} files ${x.ms} ms`).join(", ")}\nSVG_MAX_NODES at ${budgets.svgRedrawMs} ms: ${r.svgMaxNodes}`);
  console.log(`\nPERF-8 on ${r.machine}\nCode tab click: ${r.codeTab!.frames} frame(s)\nlayout of 10,000 files: ${r.layoutMs} ms\nframe time: ${r.frameTime!.map((f) => `${f.renderer} at ${f.files} files ${f.ms} ms`).join(", ")}\nlimits: ${JSON.stringify(r.limits)}\nMCP: ${r.mcp!.map((m) => `${m.tool} ${(m.bytes / 1024).toFixed(0)} KB`).join(", ")}`);
  console.log(`\npage heap: ${r.heapMb} MB\n${r.over.length ? `over budget:\n  ${r.over.join("\n  ")}` : "all within PERF-7's budgets"}`);
  // An overrun fails the command.
  process.exitCode = r.over.length ? 1 : 0;
}
