/**
 * Headless browser checks for the Google Earth paradigm: every view in light and dark (summary and
 * street level) is axe clean with no console error; the whole page works by keyboard, the altitude
 * (+/−) and the time slider included; the fly-to is a transition that prefers-reduced-motion turns
 * off; nothing scrolls sideways at 360 px; and the page asks nothing of any host but Wit's own.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/earth.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves a screenshot of each view at 1440 and 360 px, light and dark).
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
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-earth-ui-")));
const shots = process.env.WIT_UI_SHOTS;
let server: import("node:http").Server | undefined;
let browser: import("puppeteer-core").Browser | undefined;
let base = "";

/** A git project with a few commits and a tag, and two Claude Code sessions that used skills and agents (as the smoke test seeds). */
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
const req = createRequire(import.meta.url);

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

const AXE = CHROME ? readFileSync(req.resolve("axe-core/axe.min.js"), "utf8") : "";
type Page = import("puppeteer-core").Page;

/** Opens a hash in the Earth paradigm, waits for the view to fill; returns the page, its console errors and every host it asked. */
async function open(hash: string, opts: { width?: number; dark?: boolean; motion?: boolean } = {}) {
  const page = await browser!.newPage();
  const errors: string[] = [];
  const hosts = new Set<string>();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith("data:")) hosts.add(new URL(u).host); });
  await page.setViewport({ width: opts.width ?? 1440, height: 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: opts.motion ? "no-preference" : "reduce" }]);
  const sep = hash.includes("?") ? "&" : "?";
  await page.goto(`${base}${hash}${sep}paradigm=earth`, { waitUntil: "domcontentloaded" });
  const view = hash.replace(/^#/, "").split("?")[0] || "overview";
  await page.waitForFunction(
    (v: string) => document.documentElement.dataset.paradigm === "earth" && (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .earth-view .headline`) && !!document.querySelector(`#sum-${v} .info`)),
    { timeout: 20_000 },
    view,
  );
  await new Promise((r) => setTimeout(r, 400));
  return { page, errors, hosts };
}

async function axe(page: Page) {
  await page.evaluate(AXE);
  const res = await page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
    return r.violations.filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical").map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  });
  return res as string[];
}

/** Presses Tab until the focus matches `sel`, checking it shows a focus ring; returns the path taken. */
async function tabTo(page: Page, sel: string, max = 90) {
  const path: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const here = await page.evaluate((s: string) => {
      const a = document.activeElement as HTMLElement | null;
      return { hit: !!a?.matches(s), name: `${a?.id || a?.dataset.act || a?.tagName}:${(a?.getAttribute("aria-label") ?? a?.textContent ?? "").trim().slice(0, 24)}`, outline: a ? getComputedStyle(a).outlineStyle : "none" };
    }, sel);
    path.push(here.name);
    if (here.hit) {
      assert.notEqual(here.outline, "none", `${sel} shows a focus ring`);
      return path;
    }
  }
  throw new Error(`never reached ${sel}: ${path.join(" → ")}`);
}

const skip = CHROME ? false : "no Chrome found (set CHROME_PATH to run the browser test)";
if (!CHROME) console.log("# Earth UI test skipped: no Chrome or Chromium found. Set CHROME_PATH to run it.");

// @req UX-4 UI-13 UI-9
test("earth: every view in light and dark, at orbit and at street level, is axe clean, shows its globe, 3–4 placemarks and every tab, with no console error", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#${v}`, { dark });
      const tabs = await page.$$eval("#tabbar a[role=tab]", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
      if (tabs !== VIEWS.length) problems.push(`${v}: ${tabs} visible tabs`);
      if (v !== "glossary") {
        const seen = await page.$$eval(`#sum-${v} [data-act=why]`, (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).length);
        if (seen < 3 || seen > 4) problems.push(`${v}: ${seen} visible key numbers`);
        const pins = await page.$$eval(`#sum-${v} .earth-globe .earth-pin`, (els) => els.length);
        if (pins !== seen) problems.push(`${v}: ${pins} pins for ${seen} cards`);
      }
      for (const b of await axe(page)) problems.push(`${v} ${dark ? "dark" : "light"} (orbit): ${b}`);
      if (shots) await page.screenshot({ path: join(shots, `${v}${dark ? "-dark" : ""}.png`), fullPage: true });
      if (v !== "glossary" && v !== "practices") {
        await page.$eval(`#sum-${v} .earth-descend`, (b) => (b as HTMLElement).click());
        await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden && !!document.querySelector(`#sum-${x} .earth-alt-street`), {}, v);
        await new Promise((r) => setTimeout(r, 600));
        for (const b of await axe(page)) problems.push(`${v} ${dark ? "dark" : "light"} (street): ${b}`);
        if (shots && !dark) await page.screenshot({ path: join(shots, `${v}-street.png`), fullPage: true });
      }
      for (const e of errors) problems.push(`${v}: console ${e}`);
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-4 UI-13 UI-9
test("earth: a placemark's balloon (region altitude) is axe clean in light and dark, and its card and pin are marked open", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#flow?metric=dora.leadTime", { dark });
    assert.ok(await page.$("#sum-flow .earth-alt-region .earth-balloon #why-panel"), "the Why? opens as a balloon");
    assert.ok(await page.$("#sum-flow .earth-pin.earth-open"), "its pin stands out");
    assert.deepEqual(await axe(page), [], dark ? "dark" : "light");
    if (shots) await page.screenshot({ path: join(shots, `flow-region${dark ? "-dark" : ""}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-7 UI-13 UX-4
test("earth by keyboard: the rail, the time slider, every placemark and ⓘ, the altitude + and −, the details button; arrows move between places", { skip }, async () => {
  const { page, errors } = await open("#cost");
  // The rail: the selected place is the tab stop; arrows move along it and open the next place.
  await tabTo(page, "#tab-cost");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => location.hash.startsWith("#practices") && document.activeElement?.id === "tab-practices");
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => location.hash.startsWith("#cost") && !!document.querySelector("#sum-cost .earth-view .info"));
  // The time slider: each stop is a button; Enter moves the range.
  await page.focus("#tab-cost");
  await tabTo(page, '#ranges button[data-r="30d"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  await page.waitForFunction(() => !!document.querySelector("#sum-cost .earth-view .info"));
  // Every placemark and its ⓘ, then the altitude controls and the details button, all reachable.
  await page.focus('#ranges button[data-r="30d"]');
  const ids = await page.$$eval("#sum-cost [data-act=why]", (els) => els.map((e) => (e as HTMLElement).dataset.metric!));
  for (const id of ids) {
    await tabTo(page, `[data-act=why][data-metric="${id}"]`);
    await tabTo(page, `[data-act=info][data-metric="${id}"]`, 2);
  }
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-in");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("details=1") && !!document.querySelector("#sum-cost .earth-alt-street"));
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false, "+ descends to street level");
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-out");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !location.hash.includes("details=1") && !!document.querySelector("#sum-cost .earth-alt-orbit"));
  // A placemark by keyboard opens its balloon (region); − closes it again (orbit).
  await page.focus(`[data-act=why][data-metric="${ids[1]}"]`);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!document.querySelector("#sum-cost .earth-alt-region #why-panel"));
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-out");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !location.hash.includes("metric=") && !!document.querySelector("#sum-cost .earth-alt-orbit"));
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-descend");
  // ⌘K: Earth's search box opens the palette.
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])");
  await page.keyboard.type("why is ci slow");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("CI"));
  assert.deepEqual(await axe(page), [], "the search box");
  if (shots) await page.screenshot({ path: join(shots, "search.png") });
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running in the page now (CSS animations and transitions). */
const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName));

// @req UX-7 UI-13
test("earth motion: the fly-to between altitudes is a transition; under prefers-reduced-motion every level change is instant and nothing moves", { skip }, async () => {
  const moving = await open("#flow", { motion: true });
  await moving.page.$eval("#sum-flow .earth-descend", (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => !!document.querySelector("#sum-flow .earth-alt-street"));
  assert.ok((await running(moving.page)).includes("--earth-zz"), "the globe flies down");
  await moving.page.close();
  const still = await open("#flow?metric=dora.leadTime");
  assert.deepEqual(await running(still.page), [], "no pulse, no glint");
  await still.page.$eval("#sum-flow .earth-descend", (b) => (b as HTMLElement).click());
  await still.page.waitForFunction(() => !!document.querySelector("#sum-flow .earth-alt-street"));
  assert.deepEqual(await running(still.page), [], "no fly-to");
  const z = await still.page.$eval("#panel-flow", (p) => getComputedStyle(p).getPropertyValue("--earth-zz").trim());
  assert.equal(z, "3.2", "already at street level");
  assert.deepEqual([...moving.errors, ...still.errors], []);
  await still.page.close();
});

// @req UX-7 UI-13
test("earth at 360 px: no sideways scroll on any view at any altitude, the headline card and controls stay inside the screen", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#${v}${v === "glossary" || v === "practices" ? "" : "?details=1"}`, { width: 360, dark });
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${v}: page is ${sw}px wide in a ${w}px window`);
      if (v !== "glossary") {
        const out = await page.$$eval(`#sum-${v} .earth-loc, #sum-${v} .earth-ctl, #sum-${v} .earth-pm`, (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length);
        if (out) problems.push(`${v}: ${out} parts outside the screen`);
      }
      for (const b of await axe(page)) problems.push(`${v} 360 ${dark ? "dark" : "light"}: ${b}`);
      if (shots) await page.screenshot({ path: join(shots, `${v}-360${dark ? "-dark" : ""}.png`), fullPage: true });
      for (const e of errors) problems.push(`${v}: console ${e}`);
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-9 UI-13 PRIV-5
test("earth asks no other host: no map tiles, fonts or libraries, only Wit's own server", { skip }, async () => {
  const { page, errors, hosts } = await open("#overview");
  await page.$eval("#sum-overview .earth-descend", (b) => (b as HTMLElement).click());
  await page.waitForFunction(() => !!document.querySelector("#sum-overview .earth-alt-street"));
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual([...hosts], [new URL(base).host]);
  assert.deepEqual(errors, []);
  await page.close();
});
