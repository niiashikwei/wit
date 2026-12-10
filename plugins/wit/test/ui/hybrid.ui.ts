/**
 * The Hybrid paradigm in a real browser: every view in light and dark at every level passes axe,
 * the whole summary works by keyboard with a visible focus ring, reduced motion runs no animation,
 * nothing scrolls sideways at 360 px (where the Pulse gives way to its ranked list), there is no
 * console error and no request leaves the local server. Seeds its own project (helpers copied from
 * smoke.ui.ts). Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/hybrid.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves screenshots of each view at 1440 and 360 px, light and dark.)
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));

const VIEWS = ["overview", "flow", "quality", "cost", "practices", "setup", "coach", "discover", "improvements", "glossary"];
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-hyb-")));
const shots = process.env.WIT_UI_SHOTS;
let server: import("node:http").Server | undefined;
let browser: import("puppeteer-core").Browser | undefined;
let base = "";
const req = createRequire(import.meta.url);
const AXE = CHROME ? readFileSync(req.resolve("axe-core/axe.min.js"), "utf8") : "";
type Page = import("puppeteer-core").Page;

/** A git project with a few commits and a tag, and two Claude Code sessions that used skills and agents. */
async function seed() {
  const root = join(tmp, "proj");
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  writeFileSync(join(root, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\ndescription: reviews\n---\nReview.\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" } }));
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
  return root;
}

before(async () => {
  if (!CHROME) return;
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  process.env.WIT_UPDATE_CHECK = "off";
  delete process.env.WIT_PROJECT;
  process.env.CODEX_HOME = join(process.env.HOME as string, ".codex");
  const root = await seed();
  const { serveWeb } = await import("../../src/surfaces/server.ts");
  server = await serveWeb({ root, port: 0, pollMs: 60_000, beatMs: 60_000 });
  base = `http://localhost:${(server.address() as { port: number }).port}/`;
  const puppeteer = (await import("puppeteer-core")).default;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--no-default-browser-check"] });
  if (shots) mkdirSync(shots, { recursive: true });
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections?.();
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
});

/** Opens a hash in Hybrid, waits for the view to fill; returns the page, its console errors and every request URL. */
async function open(hash: string, opts: { width?: number; dark?: boolean; motion?: "reduce" | "no-preference" } = {}) {
  const page = await browser!.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => requests.push(r.url()));
  await page.setViewport({ width: opts.width ?? 1440, height: 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: opts.motion ?? "reduce" }]);
  const [view, query] = hash.replace(/^#/, "").split("?");
  await page.goto(`${base}#${view}?${query ? `${query}&` : ""}paradigm=hybrid`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    (v: string) => document.documentElement.dataset.paradigm === "hybrid" && (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .hyb-answer`) && !!document.querySelector(`#sum-${v} .info`)),
    { timeout: 20_000 },
    view || "overview",
  );
  await new Promise((r) => setTimeout(r, 400));
  return { page, errors, requests };
}

/** Serious or critical axe findings; `exclude` leaves out regions this paradigm does not render. */
async function axe(page: Page, exclude: string[] = []) {
  await page.evaluate(AXE);
  return (await page.evaluate(async (ex: string[]) => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run({ include: [["html"]], exclude: ex.map((s) => [s]) }, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
    return r.violations.filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical").map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  }, exclude)) as string[];
}

/** The focused element: a name for it, and whether a focus ring shows (on it, or on the tile's ::after for a key number). */
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const ring = (el: Element, pseudo?: string) => { const c = getComputedStyle(el, pseudo); return c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2; };
    return { id: a.id, act: a.dataset.act ?? "", metric: a.dataset.metric ?? "", tag: a.tagName, ring: ring(a) || (a.classList.contains("hyb-num") && ring(a, "::after")) };
  });

const skip = CHROME ? false : "no Chrome found (set CHROME_PATH to run the browser smoke test)";
if (!CHROME) console.log("# Hybrid UI test skipped: no Chrome or Chromium found. Set CHROME_PATH to run it.");

// @req UX-4 UI-13 UI-9
test("hybrid: every view in light and dark passes axe at the answer, Why? and details levels, with 3–4 visible key numbers and no console error", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#${v}`, { dark });
      const tag = `${v} ${dark ? "dark" : "light"}`;
      for (const b of await axe(page)) problems.push(`${tag} (answer): ${b}`);
      if (shots) await page.screenshot({ path: join(shots, `${v}-1440${dark ? "-dark" : ""}.png`), fullPage: true });
      if (shots) await page.screenshot({ path: join(shots, `${v}-1440-first-screen${dark ? "-dark" : ""}.png`) });
      if (v !== "glossary") {
        const seen = await page.$$eval(`#sum-${v} .hyb-num`, (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).length);
        if (seen < 3 || seen > 4) problems.push(`${tag}: ${seen} visible key numbers`);
        // Level 3: the dial's Why? opens the most urgent number.
        await page.click(`#hyb-dial3-${v}`);
        await page.waitForSelector(`#sum-${v} #why-panel`);
        await new Promise((r) => setTimeout(r, 300));
        for (const b of await axe(page)) problems.push(`${tag} (why): ${b}`);
        if (shots && !dark) await page.screenshot({ path: join(shots, `${v}-why.png`), fullPage: true });
        if (v !== "practices") {
          await page.click(`#hyb-dial4-${v}`);
          await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden && !!document.querySelector(`#sum-${x} .hyb-twin`), {}, v);
          await new Promise((r) => setTimeout(r, 600));
          for (const b of await axe(page)) problems.push(`${tag} (details): ${b}`);
        }
      }
      for (const e of errors) problems.push(`${tag}: console ${e}`);
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-4 UI-13
test("hybrid by keyboard: Tab reaches the dial, every Why? and ⓘ with a visible ring; Enter opens Why? and keeps focus; arrows move along the rail", { skip }, async () => {
  const { page, errors } = await open("#flow");
  const stops: Awaited<ReturnType<typeof focused>>[] = [];
  for (let i = 0; i < 80 && !stops.some((s) => s.id === "hyb-more-flow"); i++) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
  }
  const inSummary = stops.slice(stops.findIndex((s) => s.id === "hyb-dial3-flow"));
  assert.ok(inSummary.length > 1, `reached the dial: ${stops.map((s) => s.id || s.act || s.tag).join(" ")}`);
  for (const s of inSummary) assert.ok(s.ring, `a focus ring on ${s.id || s.act}`);
  const metrics = ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"];
  for (const m of metrics) {
    assert.ok(inSummary.some((s) => s.act === "why" && s.metric === m && s.id === `hyb-why-flow-${m.replace(/\./g, "-")}`), `Why? ${m}`);
    assert.ok(inSummary.some((s) => s.act === "info" && s.metric === m), `ⓘ ${m}`);
  }
  assert.deepEqual(inSummary.slice(0, 2).map((s) => s.id), ["hyb-dial3-flow", "hyb-dial4-flow"], "the dial comes first");
  // Enter on a key number opens its Why?; the re-render keeps focus on the same number.
  await page.focus("#hyb-why-flow-dora-leadTime");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("metric=dora.leadTime") && !!document.querySelector("#sum-flow #why-panel"));
  assert.equal((await focused(page)).id, "hyb-why-flow-dora-leadTime");
  assert.equal(await page.$eval("#hyb-why-flow-dora-leadTime", (b) => b.getAttribute("aria-expanded")), "true");
  assert.equal(await page.$eval("#hyb-dial3-flow", (b) => [b.getAttribute("data-act"), b.getAttribute("aria-current")].join(" ")), "close-why step");
  // The dial's 4 by keyboard: details open, focus stays on the dial.
  await page.focus("#hyb-dial4-flow");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => !(document.getElementById("det-flow") as HTMLElement).hidden);
  assert.equal((await focused(page)).id, "hyb-dial4-flow");
  assert.ok(await page.$("#sum-flow .hyb-twin [role=region][tabindex='0'] table caption"), "the table twin, a focusable named region");
  // The rail: arrows move between views.
  await page.focus("#tab-flow");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => location.hash.startsWith("#quality") && !!document.querySelector("#sum-quality .hyb-answer"));
  assert.equal((await focused(page)).id, "tab-quality");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-13 UX-4
test("hybrid motion: reduced motion runs no animation or transition; without the preference, only short state transitions", { skip }, async () => {
  const motion = (page: Page) =>
    page.evaluate(() => {
      const els = [...document.querySelectorAll("#main *, .top *")];
      const moving = els.filter((e) => { const c = getComputedStyle(e); return c.transitionDuration.split(",").some((d) => parseFloat(d) > 0) || c.animationName !== "none"; });
      return { animations: document.getAnimations().length, moving: moving.length, longest: Math.max(0, ...els.map((e) => Math.max(...getComputedStyle(e).transitionDuration.split(",").map((d) => parseFloat(d))))) };
    });
  const { page, errors } = await open("#overview");
  await page.click("#hyb-dial3-overview");
  await page.waitForSelector("#sum-overview #why-panel");
  const reduced = await motion(page);
  assert.deepEqual([reduced.animations, reduced.moving], [0, 0], "nothing moves under prefers-reduced-motion: reduce");
  await page.close();
  const free = await open("#overview", { motion: "no-preference" });
  const m = await motion(free.page);
  assert.ok(m.moving > 0, "hover and selection transitions exist when motion is welcome");
  assert.ok(m.longest <= 0.25, `transitions stay short (${m.longest}s)`);
  assert.deepEqual([...errors, ...free.errors], []);
  await free.page.close();
});

// @req UI-13 UX-4
test("hybrid at 360 px: no sideways page scroll on any view at any level; the Pulse gives way to its ranked list", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#${v}${v === "glossary" || v === "practices" ? "" : "?details=1"}`, { width: 360, dark });
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${v}: page is ${sw}px wide in a ${w}px window`);
      // Classic's own detail charts and tables (views.js) scroll sideways without a tab stop at 360 px in every
      // paradigm, Classic included: that is the shell's to fix, so this checks what Hybrid renders.
      if (!dark) for (const b of await axe(page, [".details"])) problems.push(`${v} 360: ${b}`);
      if (v === "overview") {
        assert.equal(await page.$eval("#sum-overview .hyb-pulse", (f) => getComputedStyle(f).display), "none", "the radial hides");
        assert.equal(await page.$$eval("#sum-overview .hyb-rank > li", (ls) => ls.filter((l) => (l as HTMLElement).checkVisibility()).length), 4, "its ranked list stands alone");
      }
      if (shots) await page.screenshot({ path: join(shots, `${v}-360${dark ? "-dark" : ""}.png`), fullPage: true });
      if (shots) await page.screenshot({ path: join(shots, `${v}-360-first-screen${dark ? "-dark" : ""}.png`) });
      for (const e of errors) problems.push(`${v}: console ${e}`);
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UI-13 UX-4
test("hybrid makes no request beyond the local server, across every view and level", { skip }, async () => {
  const { page, errors, requests } = await open("#overview");
  for (const v of VIEWS.slice(1)) {
    await page.$eval(`#tab-${v}`, (a) => (a as HTMLElement).click());
    await page.waitForFunction((x: string) => (x === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${x} .hyb-answer`)), { timeout: 20_000 }, v);
    if (v !== "glossary" && v !== "practices") {
      await page.click(`#hyb-dial4-${v}`);
      await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden, {}, v);
    }
  }
  await new Promise((r) => setTimeout(r, 500));
  const away = requests.filter((u) => !u.startsWith(base) && !u.startsWith("data:"));
  assert.deepEqual(away, [], "every request stays on the local server");
  assert.ok(requests.length > 0);
  assert.deepEqual(errors, []);
  await page.close();
});
