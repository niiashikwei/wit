/**
 * The browser tests' shared harness (test/e2e/*.spec.ts), as Playwright fixtures: find Chrome, seed
 * one project at the frozen instant (a git repo with a tag and two Claude Code sessions that used
 * skills and agents), serve it with Wit's own server in a child process whose clock is frozen
 * (clock.ts), open pages in a paradigm and wait for them to settle on what the page does (the DOM
 * going quiet, its transitions finishing), never on a fixed sleep; axe-core for accessibility.
 *
 * Each spec file makes its own `test` with uiTest(prefix, seed): every worker that runs it gets its
 * own throwaway folder, store, home and server. Each test gets its own browser context (its own
 * storage), its clock at WIT_E2E_NOW, the time zone UTC.
 */
import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VIEWS as VIEW_DEFS } from "../../web/src/nav.js";
import { LIVE } from "../../web/src/live.js";
import { slug } from "../../src/core/paths.ts";
import { isolatedGitEnv } from "../../src/core/gitenv.ts";
import { TOOLS } from "../../src/surfaces/api.ts";
import { NOW, NOW_ISO } from "./now.ts";
import { CHROME, NO_CHROME } from "./launch.ts";
import { shellScript } from "../../build/shell-coverage.ts";
import { type FillClient, fillClient } from "./fill-ipc.ts";
import { asHost } from "./host.ts";

export type { FillClient, Page };
export { NOW };

export { CHROME, NO_CHROME };

/** Every view key, in tab order. */
export const VIEWS: string[] = (VIEW_DEFS as { key: string }[]).map((v) => v.key);
/** Where WIT_UI_SHOTS asks for screenshots, if anywhere. */
export const shots = process.env.WIT_UI_SHOTS;

export type SeedOptions = {
  /** A benchmark suite, so the Bench panel offers a round. */
  bench?: boolean;
  /** A second, busier and newer project listed before this one. */
  otherProject?: boolean;
  /** A real Codex session in this project, for the product lens. */
  codex?: boolean;
  /** More set-up before the server starts: the project's root and the throwaway folder (its Claude home is <tmp>/claude). */
  extra?: (root: string, tmp: string) => void;
  /** `held`: the server starts with History's fill held before its first step, so warm() sees no fill (S.fill moves it). */
  fill?: "held";
  /** More environment for the server and the worker, from the throwaway folder (a store on disk, History's fill off). */
  env?: (tmp: string) => Record<string, string>;
};

/** A throwaway folder's homes: where the user's, Wit's, Claude Code's and Codex's data are kept under it. They need only the folder, so a worker has them before it seeds (PRIV-7). */
export function homesFor(tmp: string): Record<string, string> {
  const home = join(tmp, "home");
  return { HOME: home, WIT_TEST_HOME: home, WIT_HOME: join(tmp, "data"), CLAUDE_CONFIG_DIR: join(tmp, "claude"), CODEX_HOME: join(home, ".codex") };
}

/**
 * The environment the server and the answers child run in (and the worker, for the tests' own reads):
 * everything in the throwaway folder, and History filled in-process to the end (WIT_HISTORY_FILL=complete).
 */
export function envFor(tmp: string, root: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(isolatedGitEnv(process.env))) if (v !== undefined && k !== "WIT_PROJECT" && k !== "NODE_OPTIONS") env[k] = v;
  return {
    ...env,
    ...homesFor(tmp),
    WIT_DB: ":memory:",
    WIT_UPDATE_CHECK: "off",
    WIT_HISTORY_FILL: "complete",
    TZ: "UTC",
    WIT_E2E_NOW: NOW_ISO,
    WIT_E2E_ROOT: root,
  };
}

/** The environment `npm run sim` serves its project in: the e2e server's, with the store (and History) in a file in its folder. */
export function simEnv(tmp: string, root: string): Record<string, string> {
  return { ...envFor(tmp, root), WIT_DB: join(tmp, "data", "wit.db"), PATH: process.env.PATH!, WIT_PORT: process.env.WIT_PORT ?? "" };
}

/** Sets every file's times under `dir` (not .git) to `at`: nothing on disk carries the time the suite ran. */
function stamp(dir: string, at: Date) {
  for (const name of readdirSync(dir)) {
    if (name === ".git") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) stamp(p, at);
    utimesSync(p, at, at);
  }
}

/** A git project with four commits and a tag, a reviewer agent, and two Claude Code sessions that used skills and agents, all at fixed times before NOW. */
export async function seedProject(tmp: string, opts: SeedOptions = {}): Promise<string> {
  // Under a fixed folder name, so the picker's "work/proj" reads the same on every run.
  const root = join(tmp, "work", "proj");
  mkdirSync(join(tmp, "home"), { recursive: true });
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  writeFileSync(join(root, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\ndescription: reviews\n---\nReview.\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" } }));
  if (opts.bench) {
    const { EXAMPLE_SUITE } = await import("../../src/improve/bench/suite.ts");
    writeFileSync(join(root, ".claude", "wit", "bench.json"), JSON.stringify(EXAMPLE_SUITE));
  }
  const gitEnv = { ...isolatedGitEnv(process.env), HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" };
  const git = (env: Record<string, string>, ...a: string[]) => execFileSync("git", a, { cwd: root, env: { ...gitEnv, ...env } });
  git({}, "init", "-q", "-b", "main");
  for (let i = 0; i < 4; i++) {
    // Each commit 10 minutes after the last, the last 10 minutes before NOW.
    const when = new Date(NOW - (40 - i * 10) * 60_000).toISOString();
    writeFileSync(join(root, `f${i}.ts`), `export const v${i} = ${i};\n`);
    git({}, "add", ".");
    git({ GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }, "commit", "-q", "-m", `feat: change ${i}`);
  }
  git({}, "tag", "v1.0.0");
  const dir = join(tmp, "claude", "projects", slug(root));
  mkdirSync(dir, { recursive: true });
  const now = NOW;
  for (const s of ["s1", "s2"]) {
    const lines: string[] = [];
    let t = now - 3_600_000;
    const at = () => new Date((t += 20_000)).toISOString();
    const b = { sessionId: s, cwd: root, gitBranch: s === "s1" ? "main" : "feature/x" };
    for (let i = 0; i < 6; i++) {
      lines.push(JSON.stringify({ ...b, type: "user", timestamp: at(), uuid: `${s}-u${i}`, message: { role: "user", content: i % 2 ? "fix the failing test" : "add a feature to the parser" } }));
      lines.push(JSON.stringify({ ...b, type: "assistant", timestamp: at(), uuid: `${s}-a${i}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1200, output_tokens: 400, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 2000 }, content: [{ type: "tool_use", id: `${s}-t${i}`, name: i % 3 ? "Skill" : "Task", input: i % 3 ? { skill: "ship" } : { subagent_type: "reviewer", prompt: "review", description: "review" } }] } }));
      lines.push(JSON.stringify({ ...b, type: "user", timestamp: at(), uuid: `${s}-r${i}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${s}-t${i}`, content: "ok" }] } }));
    }
    writeFileSync(join(dir, `${s}.jsonl`), lines.join("\n") + "\n");
  }
  if (opts.otherProject) {
    const other = join(tmp, "work", "other");
    mkdirSync(other, { recursive: true });
    const odir = join(tmp, "claude", "projects", slug(other));
    mkdirSync(odir, { recursive: true });
    const ob = { sessionId: "o1", cwd: other, gitBranch: "main" };
    writeFileSync(join(odir, "o1.jsonl"), [
      JSON.stringify({ ...ob, type: "user", timestamp: new Date(now).toISOString(), uuid: "o-u", message: { role: "user", content: "hi" } }),
      JSON.stringify({ ...ob, type: "assistant", timestamp: new Date(now + 1000).toISOString(), uuid: "o-a", message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "hello" }] } }),
    ].join("\n") + "\n");
  }
  if (opts.codex) {
    // A real Codex session (a set-up marker alone gets no chip), in this test's own throwaway CODEX_HOME.
    const day = new Date(now - 3_600_000);
    const rolloutDir = join(tmp, "home", ".codex", "sessions", String(day.getUTCFullYear()), String(day.getUTCMonth() + 1).padStart(2, "0"), String(day.getUTCDate()).padStart(2, "0"));
    mkdirSync(rolloutDir, { recursive: true });
    const cx = (dt: number, type: string, payload: object) => JSON.stringify({ timestamp: new Date(now - 3_600_000 + dt).toISOString(), type, payload });
    writeFileSync(join(rolloutDir, "rollout-ui-smoke-codex.jsonl"), [
      cx(0, "session_meta", { id: "codex-ui-1", cwd: root }),
      cx(1000, "turn_context", { model: "gpt-5", cwd: root }),
      cx(2000, "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "tidy the parser" }] }),
      cx(3000, "event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 900, output_tokens: 200 }, total_token_usage: { total_tokens: 1100 } } }),
    ].join("\n") + "\n");
  }
  opts.extra?.(root, tmp);
  stamp(tmp, new Date(now - 30 * 60_000));
  return root;
}

/** The server child's environment: the suite's, and WIT_E2E_FILL when the seed holds History's fill. */
export function serverEnv(env: Record<string, string>, seed: Pick<SeedOptions, "fill">): Record<string, string> {
  return seed.fill ? { ...env, WIT_E2E_FILL: seed.fill } : env;
}

/**
 * Starts Wit's server for `root` in a child process under the frozen clock, with an IPC channel its
 * fill controller is driven over; resolves with it, its port and S.fill once it listens.
 */
export function startServer(env: Record<string, string>): Promise<{ child: ChildProcess; port: number; fill: FillClient }> {
  const child = spawn(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "clock.ts"), join(import.meta.dirname, "serve.ts")], { env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const fill = fillClient(child);
  return new Promise((ok, fail) => {
    let out = "";
    let err = "";
    child.stdout!.on("data", (c) => {
      out += c;
      const m = out.match(/port (\d+)/);
      if (m) ok({ child, port: Number(m[1]), fill });
    });
    child.stderr!.on("data", (c) => (err += c));
    child.once("exit", (code) => fail(new Error(`the e2e server exited (${code}) before listening:\n${err}`)));
  });
}

/**
 * A worker's served project, as uiTest serves one: `seed` seeded in `tmp` and served under the suite's
 * environment (envFor, with `over` laid on it), History's fill held from the start when the seed says.
 * `env` is the suite's, which the worker reads the store under; the hold is the server child's alone.
 */
export async function serveSeed(tmp: string, seed: SeedOptions, over: Record<string, string> = {}) {
  const root = await seedProject(tmp, seed);
  const env = { ...envFor(tmp, root), ...over };
  const { child, port, fill } = await startServer(serverEnv(env, seed));
  return { root, env, child, port, fill };
}

/**
 * A worker's seed, served, with the worker's own environment made the suite's: its throwaway homes before
 * anything is seeded, so no seed can reach the account's own (PRIV-7), and the rest once the server is up,
 * since the worker reads the same store for the tests' own checks (exports, files, answers).
 */
export async function serveWorker(tmp: string, seed: SeedOptions) {
  Object.assign(process.env, homesFor(tmp));
  const served = await serveSeed(tmp, seed, seed.env?.(tmp));
  Object.assign(process.env, served.env);
  delete process.env.WIT_PROJECT;
  return served;
}

/** Who a test's pages are opened as: someone who has used Wit since before 2.12 and dismissed its merge notice, or someone on their first visit. */
export type Visitor = "returning" | "first";
/** The localStorage key holding the Code tab's merge notice (and first-visit card) dismissal. */
export const MERGE_NOTICE = "wit-merge-notice";
/** The localStorage key holding the dismissal of the notice a removed design's link or saved choice shows (UX-29). */
export const DESIGN_NOTICE = "wit-design-notice";
/** The localStorage key holding 2.16's notice: its standing ("owed", "new") or its dismissal ("1"). */
export const MERGE_NOTICE_216 = "wit-merge-notice-216";
/** The notices a returning visitor has dismissed and a first visitor has not. */
const NOTICES = [MERGE_NOTICE, DESIGN_NOTICE];
/**
 * The init script that makes a context's pages a `kind` of visitor. It runs before every document the
 * context loads, so it acts only on the first (marked under wit-e2e-visitor) and leaves the keys to the page after.
 * A returning visitor isn't owed 2.16's line (its own tests make one who is), and still sees an old link's 2.16 variant.
 */
export function visitorScript(kind: Visitor): string {
  const apply = [
    ...NOTICES.map((k) => (kind === "returning" ? `localStorage.setItem(${JSON.stringify(k)}, "1")` : `localStorage.removeItem(${JSON.stringify(k)})`)),
    kind === "returning" ? `localStorage.setItem(${JSON.stringify(MERGE_NOTICE_216)}, "new")` : `localStorage.removeItem(${JSON.stringify(MERGE_NOTICE_216)})`,
  ].join("; ");
  return `if (!localStorage.getItem("wit-e2e-visitor")) { localStorage.setItem("wit-e2e-visitor", ${JSON.stringify(kind)}); ${apply}; }`;
}

/** One worker's seeded project and server (its fields, and S.fill, its History fill), plus a browser that opens pages in the test's own context. */
export type Suite = { tmp: string; root: string; base: string; env: Record<string, string>; fill: FillClient; browser: { newPage: () => Promise<Page> } };
type Served = Omit<Suite, "browser">;
/** How a test's pages keep time: fixed at NOW (timers still run), or starting at NOW and running on. */
export type ClockMode = "fixed" | "running";

/** S.fill when no server was started (no Chrome: every test is skipped). */
const unserved: FillClient = { until: async () => {}, resume: async () => {}, reset: async () => {}, refs: async () => {} };

/**
 * The `test` for one spec file: before its first test a worker seeds a project in a throwaway folder
 * and serves it on a free port; each test gets `S` (its fields and `S.browser.newPage()` in the test's
 * own context) and `context`, whose pages are a returning visitor unless the file says
 * `test.use({ visitor: "first" })`. Tests are skipped, with a message, when no Chrome is installed.
 */
export function uiTest(prefix: string, seed: SeedOptions = {}, clock: ClockMode = "fixed") {
  return base.extend<{ noChrome: void; S: Suite; visitor: Visitor }, { served: Served }>({
    visitor: ["returning", { option: true }],
    noChrome: [async ({}, use, info) => {
      info.skip(!CHROME, NO_CHROME);
      await use();
    }, { auto: true }],
    served: [async ({ browser }, use) => {
      if (!CHROME) return use({ tmp: "", root: "", base: "", env: {}, fill: unserved });
      // Playwright names each worker in its environment: that is what makes the worker, and the server it starts, a test to Wit's data guard (PRIV-7).
      if (process.env.TEST_WORKER_INDEX === undefined) throw new Error("Playwright set no TEST_WORKER_INDEX: Wit's data guard is off in this worker");
      const tmp = realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)));
      const { root, env, child, port, fill } = await serveWorker(tmp, seed);
      if (shots) mkdirSync(shots, { recursive: true });
      const served = { tmp, root, base: `http://localhost:${port}/`, env, fill };
      await warm(browser, served, clock);
      await use(served);
      child.kill();
      rmSync(tmp, { recursive: true, force: true });
    }, { scope: "worker" }],
    context: async ({ browser, visitor }, use) => {
      const context = await newContext(browser, clock);
      await context.addInitScript(visitorScript(visitor));
      await use(context);
      await context.close();
    },
    S: async ({ served, context }, use) => {
      await use({ ...served, browser: { newPage: () => context.newPage() } });
    },
  });
}

/**
 * One page opened on Overview and left until its prefetch of every view has finished, then closed:
 * the server's first reads (cold caches, modules still compiling) are not left to a file's first
 * test, which under parallel workers could pass its waits on a half-drawn page.
 */
async function warm(browser: Browser, served: Served, clock: ClockMode) {
  const context = await newContext(browser, clock);
  const page = await context.newPage();
  const watched = watch(page);
  await page.goto(`${served.base}#overview`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview", undefined, 60_000);
  await apiQuiet(watched, 500, 60_000);
  await context.close();
}

/** A browser context as the e2e pages run in: UTC, US English, its clock at NOW (fixed, or running from there). */
export async function newContext(browser: Browser, clock: ClockMode = "fixed"): Promise<BrowserContext> {
  const context = await browser.newContext({ timezoneId: "UTC", locale: "en-US", viewport: { width: 1440, height: 900 } });
  if (clock === "fixed") await context.clock.setFixedTime(NOW);
  else await context.clock.install({ time: NOW });
  recordShellCoverage(context);
  return context;
}

/**
 * The shell's own script, measured (QUAL-11): every page records V8's block coverage from its first
 * navigation, and when it or its context closes, what covers the shell's <script> is written to
 * test-results/shell-coverage (with its source as "@shell", to keep the files small).
 * npm run coverage:shell merges it and applies the gate.
 */
const SHELL_SOURCE = shellScript(readFileSync(join(import.meta.dirname, "..", "..", "web", "src", "shell.html"), "utf8")).source;
const COVERAGE_DIR = join(import.meta.dirname, "..", "..", "..", "..", "test-results", "shell-coverage");
let covered = 0;
function recordShellCoverage(context: BrowserContext) {
  const open = new Set<Page>();
  const save = async (page: Page) => {
    if (!open.delete(page)) return;
    const entries = await page.coverage.stopJSCoverage().catch(() => []);
    const mine = entries.filter((e) => e.source === SHELL_SOURCE).map((e) => ({ url: e.url, source: "@shell", functions: e.functions }));
    if (!mine.length) return;
    mkdirSync(COVERAGE_DIR, { recursive: true });
    writeFileSync(join(COVERAGE_DIR, `${process.pid}-${++covered}.json`), JSON.stringify(mine));
  };
  const newPage = context.newPage.bind(context);
  context.newPage = async () => {
    const page = await newPage();
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    open.add(page);
    const close = page.close.bind(page);
    page.close = async (o) => { await save(page); return close(o); };
    return page;
  };
  const closeAll = context.close.bind(context);
  context.close = async (o) => { for (const p of [...open]) await save(p); return closeAll(o); };
}

/**
 * Waits until the page has settled: no change under #main for `quietMs`, then every finite
 * animation and transition finished (infinite ones, such as a loading pulse, are left running).
 */
export async function settle(page: Page, quietMs = 120) {
  await page.evaluate(
    (q: number) =>
      new Promise<void>((resolve) => {
        const target = document.getElementById("main") ?? document.body;
        let t = 0;
        const cap = setTimeout(() => { obs.disconnect(); resolve(); }, 5_000);
        const done = () => { obs.disconnect(); clearTimeout(cap); resolve(); };
        const obs = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, q) as unknown as number; });
        obs.observe(target, { subtree: true, childList: true, attributes: true, characterData: true });
        t = setTimeout(done, q) as unknown as number;
      }),
    quietMs,
  );
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
}

/** The serious and critical axe-core findings in `include` (the page by default), leaving out `exclude` selectors. */
const AXE = CHROME ? readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8") : "";
export async function axe(page: Page, exclude: string[] = [], include = "html"): Promise<string[]> {
  await page.evaluate(AXE);
  return (await page.evaluate(async ([ex, inc]: [string[], string]) => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run({ include: [[inc]], exclude: ex.map((s) => [s]) }, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
    return r.violations.filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical").map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  }, [exclude, include] as [string[], string])) as string[];
}

/** host: the page opened as a desktop-app page (UI-32; host.ts's shim, no live stream). */
export type OpenOptions = { width?: number; height?: number; dark?: boolean; motion?: boolean; paradigm?: string; host?: boolean; webgl?: boolean };

/**
 * The forced no-WebGL fixture (ARCH-43): a page whose canvases give no WebGL2 context, as a browser or
 * machine without it does (`getContext('webgl2')` is null; every other context is the browser's own).
 */
export function noWebgl(page: Page) {
  return page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type === "webgl2" ? null : (get as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    } as typeof get;
  });
}
/** A page with what it logged and asked for: console errors, every request, the API reads still in flight. */
export type Opened = { page: Page; errors: string[]; requests: string[]; inflight: Set<unknown> };

/** The view a hash names (Overview when none). */
export const viewOf = (hash: string) => hash.replace(/^#/, "").split("?")[0] || "overview";

/**
 * Waits for a view to fill in the page's paradigm: its headline and an ⓘ (the Glossary: an entry), with no part still
 * waiting for its answer (Overview's briefing placeholders, PERF-6), then for the page to settle. `timeout`: how long
 * to wait for that (the warm-up gives a fresh server's cold briefing as long as its API reads, 60 s).
 */
export async function ready(page: Page, view: string, paradigm?: string, timeout = 20_000) {
  await page.waitForFunction(
    ([v, p]) => (!p || document.documentElement.dataset.paradigm === p) && (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .headline`) && !!document.querySelector(`#sum-${v} .info`) && !document.querySelector(`#sum-${v} .pending, #sum-${v} .brief-wait`)),
    [view, paradigm ?? null] as const,
    { timeout },
  );
  await settle(page);
}

/**
 * Waits until a watched page has had no read of Wit's API in flight (the live stream aside) for
 * `quietMs`, at most `capMs`: its prefetch of every view has finished.
 */
export async function apiQuiet(w: Pick<Opened, "inflight">, quietMs = 500, capMs = 30_000) {
  const end = Date.now() + capMs;
  let since = Date.now();
  while (Date.now() < end) {
    if (w.inflight.size) since = Date.now();
    else if (Date.now() - since >= quietMs) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`still reading Wit's API after ${capMs} ms`);
}

/** Collects a page's console errors, uncaught errors and every request it makes. */
export function watch(page: Page): Omit<Opened, "page"> {
  const errors: string[] = [];
  const requests: string[] = [];
  const inflight = new Set<unknown>();
  // A tab walk passes the Code view; while wit_codebase is not registered its read is the server's 404, not the page's error.
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => {
    requests.push(r.url());
    if (r.url().includes("/api/") && !r.url().includes("/api/stream")) inflight.add(r);
  });
  page.on("requestfinished", (r) => inflight.delete(r));
  page.on("requestfailed", (r) => inflight.delete(r));
  return { errors, requests, inflight };
}

/** Sets a page's colour scheme and motion preference. */
export const media = (page: Page, opts: { dark?: boolean; motion?: boolean }) =>
  page.emulateMedia({ colorScheme: opts.dark ? "dark" : "light", reducedMotion: opts.motion ? "no-preference" : "reduce" });

/**
 * Opens a hash (in `paradigm` when given: it goes in the link, so it is also the saved choice),
 * motion reduced unless asked (and with no WebGL2 when `webgl` is false), and waits for the view to be ready. Collects console errors and every request.
 */
export async function openPage(s: Suite, hash: string, opts: OpenOptions = {}): Promise<Opened> {
  const page = await s.browser.newPage();
  const watched = watch(page);
  await page.setViewportSize({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await media(page, opts);
  if (opts.host) await asHost(page);
  if (opts.webgl === false) await noWebgl(page);
  const link = opts.paradigm ? `${hash}${hash.includes("?") ? "&" : "?"}paradigm=${opts.paradigm}` : hash;
  await page.goto(s.base + link, { waitUntil: "domcontentloaded" });
  await ready(page, viewOf(hash), opts.paradigm);
  return { page, ...watched };
}

/*
 * A paused page clock (page.clock.pauseAt, then only runFor): page timers are frozen while fetches and
 * the live stream go on in real time, so settle (page timers) can't be used. These helpers move the
 * page's time themselves and wait on what the page is doing, never on a fixed sleep.
 */

/**
 * Pauses a page's running clock a millisecond after its now. Under load the page's now can pass that instant before
 * the pause reaches it, which Playwright refuses ("Cannot fast-forward to the past"): the now is then read again.
 */
export async function pauseNow(page: Page): Promise<void> {
  for (;;) {
    try {
      return await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1);
    } catch (e) {
      if (!/fast-forward to the past/i.test(String(e))) throw e;
    }
  }
}

/** One look at a paused page: mutation records since the last look, API reads in flight, and whether the stage is buffering. */
export type Round = { records: number; inflight: number; buffering: boolean };
/** Rounds in a row with nothing happening before a paused page counts as settled. */
export const QUIET_ROUNDS = 3;
/** How long settlePaused waits, in real time, before it fails. */
export const SETTLE_CAP_MS = 10_000;
/** The time each round moves on: one frame (of page time, or of real time while an API read is in flight). */
export const FRAME_MS = 16;
/** One playback step at 1× (2 steps a second). */
export const STEP_MS = 500;
/** Page time to run after a change reaches the page: its longest debounce, and 1 ms more. */
export const NUDGE_MS = LIVE.debounce + 1;

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
/**
 * Takes rounds until QUIET_ROUNDS in a row have no mutation, no read in flight and no buffering; returns
 * how many it took. Fails, saying what was still busy, once `capMs` have passed on `now`.
 */
export async function settleRounds(round: () => Promise<Round>, now: () => number = Date.now, capMs = SETTLE_CAP_MS): Promise<number> {
  const end = now() + capMs;
  let calm = 0;
  for (let n = 1; ; n++) {
    const r = await round();
    calm = !r.records && !r.inflight && !r.buffering ? calm + 1 : 0;
    if (calm >= QUIET_ROUNDS) return n;
    if (now() >= end) throw new Error(`not settled after ${capMs} ms: ${plural(r.records, "mutation record")}, ${plural(r.inflight, "API read")} in flight${r.buffering ? ", buffering" : ""}`);
  }
}

/** A paused page's round: it counts mutation records with an observer it installs on first use, and reads #code-stage's data-buffering. */
const pageRound = () => {
  const g = window as unknown as { __witRecords?: { n: number; obs: MutationObserver } };
  if (!g.__witRecords) {
    const rec = { n: 0, obs: null as unknown as MutationObserver };
    rec.obs = new MutationObserver((rs) => { rec.n += rs.length; });
    rec.obs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    g.__witRecords = rec;
  }
  const rec = g.__witRecords;
  const records = rec.n + rec.obs.takeRecords().length;
  rec.n = 0;
  return { records, buffering: !!document.querySelector("#code-stage[data-buffering]:not([data-buffering='false'])") };
};

/** A frame of the machine's own time (the page's clock is paused). */
const realFrame = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/**
 * One round of a paused page: a frame of page time when no API read is in flight, else a frame of real time, then a
 * look. A read's answer comes in real time: page time moved on while it is in flight lets a timer fire before it (a
 * play step finding its frame not read yet, on a busy machine), so page time waits for it.
 */
export async function pausedRound(
  clock: { runFor(ms: number): Promise<void> },
  look: () => Promise<Omit<Round, "inflight">>,
  inflight: () => number,
  wait: (ms: number) => Promise<void> = realFrame,
): Promise<Round> {
  await (inflight() ? wait(FRAME_MS) : clock.runFor(FRAME_MS));
  return { ...(await look()), inflight: inflight() };
}

/** Waits until a paused page has settled: a round at a time (pausedRound), until 3 quiet rounds in a row (see settleRounds). */
export function settlePaused(page: Page, w: Pick<Opened, "inflight">, capMs = SETTLE_CAP_MS): Promise<number> {
  return settleRounds(() => pausedRound(page.clock, () => page.evaluate(pageRound), () => w.inflight.size), Date.now, capMs);
}

/** Steps `n` times, each one advance then settle then a read of where the page is; returns the reads in order. */
export async function stepsWith<T>(n: number, step: { advance: () => Promise<void>; settle: () => Promise<unknown>; at: () => Promise<T> }): Promise<T[]> {
  const seen: T[] = [];
  for (let i = 0; i < n; i++) {
    await step.advance();
    await step.settle();
    seen.push(await step.at());
  }
  return seen;
}

/**
 * Plays a paused page `n` steps (one runFor(stepMs) each, then settlePaused) and returns #code-stage's
 * data-at after each (null with no stage). Read data-at this way, never after a multi-step runFor.
 */
export function stepTo(page: Page, w: Pick<Opened, "inflight">, n: number, stepMs = STEP_MS): Promise<(string | null)[]> {
  return stepsWith(n, {
    advance: () => page.clock.runFor(stepMs),
    settle: () => settlePaused(page, w),
    at: () => page.evaluate(() => document.querySelector("#code-stage")?.getAttribute("data-at") ?? null),
  });
}

/** A transcript line for a nudge: the `n`th assistant reply in the seed's session s1, at `at`. */
export function nudgeLine(root: string, n: number, at: number): string {
  return JSON.stringify({
    sessionId: "s1", cwd: root, gitBranch: "main", type: "assistant", timestamp: new Date(at).toISOString(), uuid: `s1-nudge-${n}`,
    message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text: "ok" }] },
  });
}

/** What reaches a page on the live stream: `changed` from 2.12 (a transcript line), `history` from 2.13 (History's fill moved on). */
export type NudgeKind = "changed" | "history";
/** How many of `kind` the nudge's page-side counter has seen. */
const heard = (page: Page, kind: NudgeKind) => page.evaluate((k) => (window as unknown as { __witNudge?: Record<string, number> }).__witNudge?.[k] ?? 0, kind);

/**
 * Readies a live-stream nudge on a page whose clock still runs (call it before pauseAt): a page-side
 * counter of the stream's `changed` and `history` events on S's project and, for `changed`, a warm-up
 * that waits for the server's transcript watcher to report a change (a file that is not a transcript,
 * so nothing is read). The function it returns, called after pauseAt, makes the event (`changed`:
 * appends a transcript line; `history`: S.fill.resume(), which tells the pages even with nothing left
 * to fill), waits for it to reach the page, then runs the page past its debounce and settles it (settlePaused).
 */
export async function nudge(page: Page, S: Pick<Suite, "tmp" | "root" | "fill">, kind: NudgeKind): Promise<(w: Pick<Opened, "inflight">) => Promise<void>> {
  await page.evaluate(() => new Promise<void>((ok, fail) => {
    const g = window as unknown as { __witNudge?: Record<string, number> };
    if (g.__witNudge) return ok();
    const counts: Record<string, number> = { changed: 0, history: 0 };
    const es = new EventSource("/api/stream");
    for (const k of Object.keys(counts)) es.addEventListener(k, () => { counts[k]!++; });
    es.addEventListener("hello", () => ok(), { once: true });
    es.onerror = () => fail(new Error("the nudge's live stream failed"));
    g.__witNudge = counts;
  }));
  const dir = join(S.tmp, "claude", "projects", slug(S.root));
  /** Makes the event and waits for the page to hear one more; the making (S.fill.resume) may settle after. */
  const arrived = async (make: () => unknown) => {
    const before = await heard(page, kind);
    const made = make();
    await expect.poll(() => heard(page, kind), { timeout: 20_000, message: `a ${kind} event on the live stream` }).toBeGreaterThan(before);
    await made;
  };
  if (kind === "changed") await arrived(() => writeFileSync(join(dir, "nudge-warm-up.txt"), String(Date.now())));
  let n = 0;
  return async (w) => {
    await arrived(kind === "changed" ? () => appendFileSync(join(dir, "s1.jsonl"), `${nudgeLine(S.root, ++n, NOW)}\n`) : () => S.fill.resume());
    // The page's own stream may hear it a moment after the counter's: settle first, so its debounce has started.
    await settlePaused(page, w);
    await page.clock.runFor(NUDGE_MS);
    await settlePaused(page, w);
  };
}

/** Requests that left Wit's own server (data: URLs are inline). */
export const offsite = (s: Suite, requests: string[]) => requests.filter((u) => !u.startsWith(s.base) && !u.startsWith("data:"));

/** Tool answers computed apart from the page: a child process under the same frozen clock and store as the server, once History has filled to the end. */
export function answersFor(s: Pick<Suite, "env">, asks: [string, Record<string, unknown>][]): unknown[] {
  const env = { ...s.env, WIT_HISTORY_FILL: "complete" };
  const out = execFileSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "clock.ts"), join(import.meta.dirname, "answers.ts"), JSON.stringify(asks)], { env, maxBuffer: 64 << 20 });
  return JSON.parse(String(out));
}
