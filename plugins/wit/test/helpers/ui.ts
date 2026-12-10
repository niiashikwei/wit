/**
 * The browser tests' shared harness (test/ui/*.ui.ts): find Chrome, seed one project (a git repo
 * with a tag and two Claude Code sessions that used skills and agents), serve it with Wit's own
 * server, open pages in a paradigm and wait for them to settle on what the page does (the DOM
 * going quiet, its transitions finishing), never on a fixed sleep; axe-core for accessibility.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before } from "node:test";
import { VIEWS as VIEW_DEFS } from "../../web/src/nav.js";

export type Page = import("puppeteer-core").Page;
export type Browser = import("puppeteer-core").Browser;

export const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));

/** Every view key, in tab order. */
export const VIEWS: string[] = (VIEW_DEFS as { key: string }[]).map((v) => v.key);
/** Where WIT_UI_SHOTS asks for screenshots, if anywhere. */
export const shots = process.env.WIT_UI_SHOTS;

/** The `skip` option for a browser test: false with Chrome, else why (and a note in the output). */
export function skipWithoutChrome(name: string): false | string {
  if (CHROME) return false;
  console.log(`# ${name} skipped: no Chrome or Chromium found. Set CHROME_PATH to run it.`);
  return "no Chrome found (set CHROME_PATH to run the browser test)";
}

export type SeedOptions = {
  /** A benchmark suite, so the Bench panel offers a round. */
  bench?: boolean;
  /** A second, busier and newer project listed before this one. */
  otherProject?: boolean;
  /** A real Codex session in this project, for the product lens. */
  codex?: boolean;
  /** More set-up before the server starts: the project's root and the throwaway folder (its Claude home is <tmp>/claude). */
  extra?: (root: string, tmp: string) => void;
};

/** A git project with four commits and a tag, a reviewer agent, and two Claude Code sessions that used skills and agents. */
export async function seedProject(tmp: string, opts: SeedOptions = {}): Promise<string> {
  const root = join(tmp, "proj");
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  writeFileSync(join(root, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\ndescription: reviews\n---\nReview.\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" } }));
  if (opts.bench) {
    const { EXAMPLE_SUITE } = await import("../../src/improve/bench/suite.ts");
    writeFileSync(join(root, ".claude", "wit", "bench.json"), JSON.stringify(EXAMPLE_SUITE));
  }
  const git = (...a: string[]) => execFileSync("git", a, { cwd: root, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" } });
  git("init", "-q", "-b", "main");
  for (let i = 0; i < 4; i++) {
    writeFileSync(join(root, `f${i}.ts`), `export const v${i} = ${i};\n`);
    git("add", ".");
    git("commit", "-q", "-m", `feat: change ${i}`);
  }
  git("tag", "v1.0.0");
  const { slug } = await import("../../src/core/paths.ts");
  const dir = join(tmp, "claude", "projects", slug(root));
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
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
    const other = join(tmp, "other");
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
    const rolloutDir = join(process.env.CODEX_HOME as string, "sessions", String(day.getUTCFullYear()), String(day.getUTCMonth() + 1).padStart(2, "0"), String(day.getUTCDate()).padStart(2, "0"));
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
  return root;
}

export type Suite = { tmp: string; root: string; base: string; browser: Browser };

/**
 * One file's server and browser: registers before/after hooks that seed a project in a throwaway
 * folder, serve it on a free port and launch Chrome. Read the fields inside tests (they fill in `before`).
 */
export function uiSuite(prefix: string, seed: SeedOptions = {}): Suite {
  const s = { tmp: realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`))), root: "", base: "" } as Suite;
  let server: import("node:http").Server | undefined;
  before(async () => {
    if (!CHROME) return;
    process.env.WIT_HOME = join(s.tmp, "data");
    process.env.WIT_DB = ":memory:";
    process.env.CLAUDE_CONFIG_DIR = join(s.tmp, "claude");
    process.env.WIT_UPDATE_CHECK = "off";
    delete process.env.WIT_PROJECT;
    // Codex reads this test's own (throwaway) home, never the machine's.
    process.env.CODEX_HOME = join(process.env.HOME as string, ".codex");
    s.root = await seedProject(s.tmp, seed);
    const { serveWeb } = await import("../../src/surfaces/server.ts");
    server = await serveWeb({ root: s.root, port: 0, pollMs: 60_000, beatMs: 60_000 });
    s.base = `http://localhost:${(server.address() as { port: number }).port}/`;
    const puppeteer = (await import("puppeteer-core")).default;
    s.browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--no-default-browser-check"] });
    if (shots) mkdirSync(shots, { recursive: true });
  });
  after(async () => {
    await s.browser?.close();
    server?.closeAllConnections?.();
    server?.close();
    rmSync(s.tmp, { recursive: true, force: true });
  });
  return s;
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

/** The serious and critical axe-core findings on the page, leaving out `exclude` selectors. */
const AXE = CHROME ? readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8") : "";
export async function axe(page: Page, exclude: string[] = []): Promise<string[]> {
  await page.evaluate(AXE);
  return (await page.evaluate(async (ex: string[]) => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run({ include: [["html"]], exclude: ex.map((s) => [s]) }, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
    return r.violations.filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical").map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  }, exclude)) as string[];
}

export type OpenOptions = { width?: number; height?: number; dark?: boolean; motion?: boolean; paradigm?: string };
export type Opened = { page: Page; errors: string[]; requests: string[] };

/** The view a hash names (Overview when none). */
export const viewOf = (hash: string) => hash.replace(/^#/, "").split("?")[0] || "overview";

/** Waits for a view to fill in the page's paradigm: its headline and an ⓘ (the Glossary: an entry), then for the page to settle. */
export async function ready(page: Page, view: string, paradigm?: string) {
  await page.waitForFunction(
    (v: string, p: string | null) => (!p || document.documentElement.dataset.paradigm === p) && (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .headline`) && !!document.querySelector(`#sum-${v} .info`)),
    { timeout: 20_000 },
    view,
    paradigm ?? null,
  );
  await settle(page);
}

/**
 * Opens a hash (in `paradigm` when given: it goes in the link, so it is also the saved choice),
 * motion reduced unless asked, and waits for the view to be ready. Collects console errors and every request.
 */
export async function openPage(s: Suite, hash: string, opts: OpenOptions = {}): Promise<Opened> {
  const page = await s.browser.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => requests.push(r.url()));
  await page.setViewport({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: opts.motion ? "no-preference" : "reduce" }]);
  const link = opts.paradigm ? `${hash}${hash.includes("?") ? "&" : "?"}paradigm=${opts.paradigm}` : hash;
  await page.goto(s.base + link, { waitUntil: "domcontentloaded" });
  await ready(page, viewOf(hash), opts.paradigm);
  return { page, errors, requests };
}

/** Requests that left Wit's own server (data: URLs are inline). */
export const offsite = (s: Suite, requests: string[]) => requests.filter((u) => !u.startsWith(s.base) && !u.startsWith("data:"));
