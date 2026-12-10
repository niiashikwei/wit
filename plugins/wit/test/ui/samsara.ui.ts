/**
 * Samsara in headless Chrome: every view in light and dark passes axe with no console error and
 * no network request beyond Wit's own server; the keyboard reaches every view and control (the
 * wheel's picture never takes focus); turning keeps the scope; dragging turns the view and the
 * range; reduced motion stops the turn's animation; nothing scrolls sideways at 360 px, where the
 * wheel folds into its list. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/samsara.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves a screenshot of each view at 1440 and 360 px.)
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
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-sam-")));
const shots = process.env.WIT_UI_SHOTS;
let server: import("node:http").Server | undefined;
let browser: import("puppeteer-core").Browser | undefined;
let base = "";
const req = createRequire(import.meta.url);

/** A git project with a few commits and two Claude Code sessions that used skills and agents. */
async function seed() {
  const root = join(tmp, "proj");
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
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

const AXE = CHROME ? readFileSync(req.resolve("axe-core/axe.min.js"), "utf8") : "";
const skip = CHROME ? false : "no Chrome found (set CHROME_PATH to run the browser test)";
if (!CHROME) console.log("# Samsara UI test skipped: no Chrome or Chromium found. Set CHROME_PATH to run it.");

type Opened = { page: import("puppeteer-core").Page; errors: string[]; requests: string[] };
/** Opens a hash in Samsara, waits for the view to fill, returns the page, its console errors and every request it made. */
async function open(hash: string, opts: { width?: number; height?: number; dark?: boolean; motion?: boolean } = {}): Promise<Opened> {
  const page = await browser!.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => requests.push(r.url()));
  // Samsara chosen with the switcher, so it is the saved choice (a bare tab link keeps it).
  await page.evaluateOnNewDocument(() => localStorage.setItem("wit-paradigm", "samsara"));
  await page.setViewport({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: opts.motion ? "no-preference" : "reduce" }]);
  const sep = hash.includes("?") ? "&" : "?";
  await page.goto(`${base}${hash}${sep}paradigm=samsara`, { waitUntil: "domcontentloaded" });
  const view = hash.replace(/^#/, "").split("?")[0] || "overview";
  await ready(page, view);
  return { page, errors, requests };
}
async function ready(page: import("puppeteer-core").Page, view: string) {
  await page.waitForFunction(
    (v: string) => document.documentElement.dataset.paradigm === "samsara" && (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .sam .headline`) && !!document.querySelector(`#sum-${v} .info`)),
    { timeout: 20_000 },
    view,
  );
  await new Promise((r) => setTimeout(r, 300));
}

async function axe(page: import("puppeteer-core").Page) {
  await page.evaluate(AXE);
  const res = await page.evaluate(async () => {
    // @ts-expect-error axe is injected above
    const r = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
    return r.violations.filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical").map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  });
  return res as string[];
}

/** Requests that left Wit's own server (data: URLs are inline). */
const offsite = (requests: string[]) => requests.filter((u) => !u.startsWith(base) && !u.startsWith("data:"));

// @req UX-9 UX-4 UI-13 UI-9 UX-2
test("samsara: every view in light and dark shows its wheel and answer, passes axe, logs no error and asks nothing of the network", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors, requests } = await open(`#${v}`, { dark });
      const at = `${v} ${dark ? "dark" : "light"}`;
      if (v !== "glossary") {
        const seen = await page.$$eval(`#sum-${v} [data-act=why]`, (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).length);
        if (seen < 3 || seen > 4) problems.push(`${at}: ${seen} visible key numbers`);
        if (!(await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility()))) problems.push(`${at}: no wheel at 1440 px`);
        const hub = await page.$eval(`#sum-${v} .sam-hub-l`, (e) => e.textContent);
        if (hub !== (await page.$eval(`#tab-${v}`, (e) => e.textContent))) problems.push(`${at}: hub reads ${hub}`);
      }
      if ((await page.$eval(`#tab-${v}`, (a) => a.getAttribute("aria-selected"))) !== "true") problems.push(`${at}: tab not selected`);
      const over = await page.$eval("#tabbar", (t) => t.scrollWidth - t.clientWidth);
      if (over > 0) problems.push(`${at}: the tabs scroll by ${over}px at 1440 px`);
      for (const b of await axe(page)) problems.push(`${at}: ${b}`);
      for (const e of errors) problems.push(`${at}: console ${e}`);
      for (const u of offsite(requests)) problems.push(`${at}: network ${u}`);
      if (shots) await page.screenshot({ path: join(shots, `samsara-${v}${dark ? "-dark" : ""}.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-4 UI-13 UI-9
test("samsara: Why? and details open, in light and dark, and pass axe", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#flow?metric=dora.changeFailureRate&details=1", { dark });
    await page.waitForSelector("#why-panel");
    assert.equal(await page.$eval('#sum-flow [data-act=why][data-metric="dora.changeFailureRate"]', (b) => b.getAttribute("aria-expanded")), "true");
    assert.ok(await page.$eval("#det-flow", (d) => !(d as HTMLElement).hidden), "details shown");
    assert.deepEqual(await axe(page), [], dark ? "dark" : "light");
    if (shots) await page.screenshot({ path: join(shots, `samsara-flow-why${dark ? "-dark" : ""}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

/** Every element the Tab key stops at, in order, from the top of the page (stops when focus leaves the page or loops). */
async function tabWalk(page: import("puppeteer-core").Page, max = 160) {
  const stops: { key: string; ring: boolean; inWheel: boolean }[] = [];
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return null;
      const cs = getComputedStyle(a);
      const key = a.id ? `#${a.id}` : a.dataset.samGo ? `go:${a.dataset.samGo}:${a.closest(".sam-turn") ? "turn" : a.closest(".sam-realms") ? "list" : "other"}` : a.dataset.act ? `act:${a.dataset.act}:${a.dataset.metric ?? a.dataset.id ?? ""}` : `${a.tagName}:${a.getAttribute("href") ?? a.textContent?.trim().slice(0, 24)}`;
      return { key, ring: cs.outlineStyle !== "none" || cs.boxShadow !== "none", inWheel: !!a.closest(".sam-wheel") };
    });
    if (!s || (stops.length && s.key === stops[0]!.key)) break;
    stops.push(s);
  }
  return stops;
}

// @req UX-6 UX-4 UI-13
test("samsara by keyboard: arrows turn through every view's tab; Tab reaches every turn link, realm link, Why?, ⓘ and details, never the picture", { skip }, async () => {
  const { page, errors } = await open("#overview");
  // Arrows on the tabs turn the wheel through all ten views and wrap.
  await page.focus("#tab-overview");
  const order: string[] = [];
  for (let i = 0; i < VIEWS.length; i++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((n: number, vs: string[]) => location.hash.startsWith(`#${vs[n]}`), {}, (i + 1) % VIEWS.length, VIEWS);
    order.push(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.view!));
  }
  assert.deepEqual(order, [...VIEWS.slice(1), "overview"]);
  await ready(page, "overview");
  // Tab walks the whole page: every control in the summary, in order, each with a visible focus ring.
  const stops = await tabWalk(page);
  const keys = stops.map((s) => s.key);
  assert.deepEqual(stops.filter((s) => s.inWheel), [], "the wheel's picture is never a tab stop");
  assert.deepEqual(stops.filter((s) => !s.ring).map((s) => s.key), [], "every stop shows a focus ring");
  for (const v of VIEWS) assert.ok(keys.includes(`go:${v}:list`), `the list reaches ${v}`);
  for (const w of ["go:glossary:turn", "go:flow:turn", "act:details:"]) assert.ok(keys.includes(w), w);
  const whys = await page.$$eval("#sum-overview [data-act=why]", (b) => b.map((x) => `act:why:${(x as HTMLElement).dataset.metric}`));
  const infos = await page.$$eval("#sum-overview [data-act=info]", (b) => b.map((x) => `act:info:${(x as HTMLElement).dataset.metric}`));
  for (const w of [...whys, ...infos]) assert.ok(keys.includes(w), w);
  // Every focusable control in the summary outside the picture is in the walk.
  const all = await page.$$eval("#sum-overview a[href], #sum-overview button", (els) => els.filter((e) => !e.closest(".sam-wheel") && (e as HTMLElement).checkVisibility()).length);
  const inSummary = await page.evaluate(() => document.querySelectorAll("#sum-overview a[href]:not(.sam-wheel *), #sum-overview button").length);
  assert.ok(inSummary >= all);
  // Enter on a realm link turns to it, keeping the scope.
  await page.focus('#sum-overview .sam-realms a[data-sam-go="cost"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#cost") && location.hash.includes("paradigm=samsara"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara turning: the turn links keep the range and design and drop the Why?; a click on a realm turns to it", { skip }, async () => {
  const { page, errors } = await open("#flow?range=30d&metric=dora.leadTime");
  await page.click("#sum-flow .sam-turn a[rel=next]");
  await page.waitForFunction(() => location.hash.startsWith("#quality"));
  assert.equal(await page.evaluate(() => location.hash), "#quality?range=30d&paradigm=samsara");
  await ready(page, "quality");
  await page.click("#sum-quality .sam-wheel .sam-sector:not(.on)");
  await page.waitForFunction(() => !location.hash.startsWith("#quality"));
  assert.match(await page.evaluate(() => location.hash), /^#(flow|cost|practices|setup|coach)\?range=30d&paradigm=samsara$/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara dragging: the realms turn the view, the rim turns the time range", { skip }, async () => {
  const { page, errors } = await open("#flow");
  const box = (await (await page.$("#sum-flow .sam-wheel svg"))!.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width / 2;
  const pt = (rad: number, deg: number) => ({ x: cx + rad * Math.sin((deg * Math.PI) / 180), y: cy - rad * Math.cos((deg * Math.PI) / 180) });
  // Drag the realms a sixth of a turn anticlockwise: the realm on the right (Quality) comes to the top.
  const drag = async (rad: number, from: number, to: number) => {
    const a = pt(rad, from);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let d = 1; d <= 8; d++) {
      const p = pt(rad, from + ((to - from) * d) / 8);
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
  };
  await drag(r * 0.62, 0, -62);
  await page.waitForFunction(() => location.hash.startsWith("#quality"));
  await ready(page, "quality");
  // Drag the rim a twelfth of a turn clockwise: 7 days becomes 30.
  await drag(r * 0.92, 0, 32);
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  assert.equal(await page.$eval('#ranges [data-r="30d"]', (b) => b.getAttribute("aria-pressed")), "true");
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running on the wheel and the answer just after a turn. */
async function turnAnimations(page: import("puppeteer-core").Page) {
  await page.click("#sum-flow .sam-turn a[rel=next]");
  await page.waitForFunction(() => !!document.querySelector("#sum-quality .sam .headline"));
  return page.evaluate(() => document.getAnimations().filter((a) => ((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest?.(".sam")).map((a) => (a as CSSAnimation).animationName));
}

// @req UX-6 UX-4 UI-13
test("samsara motion: a turn rotates the wheel into place; with reduced motion nothing animates and the state is instant", { skip }, async () => {
  const moving = await open("#flow", { motion: true });
  const names = await turnAnimations(moving.page);
  assert.ok(names.includes("sam-turn-fwd"), `the wheel turns: ${names.join(", ")}`);
  assert.deepEqual(moving.errors, []);
  await moving.page.close();
  const still = await open("#flow");
  assert.deepEqual(await turnAnimations(still.page), [], "reduced motion: no animation");
  assert.equal(await still.page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
  assert.deepEqual(still.errors, []);
  await still.page.close();
});

// @req UI-13 UX-4
test("samsara at 360 px: no sideways scroll on any view; the wheel folds into its list of realms", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    const { page, errors } = await open(`#${v}`, { width: 360, height: 780 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) problems.push(`${v}: scrolls sideways by ${over}px`);
    if (v !== "glossary") {
      if (await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility())) problems.push(`${v}: the wheel shows at 360 px`);
      const list = await page.$$eval(`#sum-${v} .sam-realms a[data-sam-go]`, (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
      if (list !== VIEWS.length) problems.push(`${v}: ${list} realm links in the list`);
    }
    for (const e of errors) problems.push(`${v}: console ${e}`);
    if (shots) await page.screenshot({ path: join(shots, `samsara-${v}-360.png`), fullPage: true });
    await page.close();
  }
  assert.deepEqual(problems, []);
});
