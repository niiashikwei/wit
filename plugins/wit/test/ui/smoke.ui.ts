/**
 * Headless browser smoke and accessibility test for the dashboard. Starts Wit's web server on a
 * temporary store seeded with fixture transcripts and a small git repository, loads every view
 * (and the "Why?", details and ⌘K levels) in the system's Chrome, and checks that key elements
 * render, nothing logs a console error, nothing scrolls sideways at 360 px, and axe-core finds no
 * serious or critical accessibility violation. Skips with a message when no Chrome is installed.
 *
 * Run: npm run test:ui (WIT_UI_SHOTS=<dir> also saves a screenshot of each view).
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
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-ui-")));
const shots = process.env.WIT_UI_SHOTS;
let server: import("node:http").Server | undefined;
let browser: import("puppeteer-core").Browser | undefined;
let base = "";

/** A git project with a few commits and a tag, and two Claude Code sessions that used skills and agents. */
async function seed() {
  const root = join(tmp, "proj");
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  writeFileSync(join(root, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\ndescription: reviews\n---\nReview.\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" } }));
  // A benchmark suite, so the Bench panel offers a round (the test only opens and cancels its confirm).
  const { EXAMPLE_SUITE } = await import("../../src/improve/bench/suite.ts");
  writeFileSync(join(root, ".claude", "wit", "bench.json"), JSON.stringify(EXAMPLE_SUITE));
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
    const base = { sessionId: s, cwd: root, gitBranch: s === "s1" ? "main" : "feature/x" };
    for (let i = 0; i < 6; i++) {
      lines.push(JSON.stringify({ ...base, type: "user", timestamp: at(), uuid: `${s}-u${i}`, message: { role: "user", content: i % 2 ? "fix the failing test" : "add a feature to the parser" } }));
      lines.push(JSON.stringify({ ...base, type: "assistant", timestamp: at(), uuid: `${s}-a${i}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1200, output_tokens: 400, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 2000 }, content: [{ type: "tool_use", id: `${s}-t${i}`, name: i % 3 ? "Skill" : "Task", input: i % 3 ? { skill: "ship" } : { subagent_type: "reviewer", prompt: "review", description: "review" } }] } }));
      lines.push(JSON.stringify({ ...base, type: "user", timestamp: at(), uuid: `${s}-r${i}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${s}-t${i}`, content: "ok" }] } }));
    }
    writeFileSync(join(dir, `${s}.jsonl`), lines.join("\n") + "\n");
  }
  // A second, busier and newer project listed before this one: the picker must not open on it.
  const other = join(tmp, "other");
  mkdirSync(other, { recursive: true });
  const odir = join(tmp, "claude", "projects", slug(other));
  mkdirSync(odir, { recursive: true });
  const ob = { sessionId: "o1", cwd: other, gitBranch: "main" };
  writeFileSync(join(odir, "o1.jsonl"), [
    JSON.stringify({ ...ob, type: "user", timestamp: new Date(now).toISOString(), uuid: "o-u", message: { role: "user", content: "hi" } }),
    JSON.stringify({ ...ob, type: "assistant", timestamp: new Date(now + 1000).toISOString(), uuid: "o-a", message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "hello" }] } }),
  ].join("\n") + "\n");
  // A second product for the lens chips: a real Codex session in this project (a set-up marker alone gets no chip).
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
  served = root;
  return root;
}
let served = "";
const req = createRequire(import.meta.url);

before(async () => {
  if (!CHROME) return;
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  process.env.WIT_UPDATE_CHECK = "off";
  delete process.env.WIT_PROJECT;
  // Codex reads this test's own (throwaway) home, never the machine's: seed() writes a session there.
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

/** Opens a hash, waits for the view's summary (or glossary) to fill, returns page and errors. */
async function open(hash: string, opts: { width?: number; dark?: boolean } = {}) {
  const page = await browser!.newPage();
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: opts.width ?? 1280, height: 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(base + hash, { waitUntil: "domcontentloaded" });
  const view = hash.replace(/^#/, "").split("?")[0] || "overview";
  await page.waitForFunction(
    (v: string) => (v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!document.querySelector(`#sum-${v} .headline`) && !!document.querySelector(`#sum-${v} .info`)),
    { timeout: 20_000 },
    view,
  );
  await new Promise((r) => setTimeout(r, 400));
  return { page, errors };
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

const skip = CHROME ? false : "no Chrome found (set CHROME_PATH to run the browser smoke test)";
if (!CHROME) console.log("# UI smoke test skipped: no Chrome or Chromium found. Set CHROME_PATH to run it.");

// @req UI-8 UI-9 UI-13
test("every view renders its headline, key numbers and ⓘ with no console error and no serious a11y violation", { skip }, async () => {
  const problems: string[] = [];
  for (const v of VIEWS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#${v}`, { dark });
      assert.equal(await page.$eval(`#tab-${v}`, (a) => a.getAttribute("aria-selected")), "true", `${v} tab selected`);
      if (v !== "glossary") {
        const n = await page.$$eval(`#sum-${v} .num`, (els) => els.length);
        assert.ok(n >= 3 && n <= 4, `${v} shows 3–4 key numbers (got ${n})`);
        // The Practices view opens with its cards showing: its switches are what it is for.
        assert.equal(await page.$eval(`#det-${v}`, (d) => (d as HTMLElement).hidden), v === "practices" ? false : true, `${v} details ${v === "practices" ? "shown" : "hidden"} by default`);
      }
      for (const b of await axe(page)) problems.push(`${v} ${dark ? "dark" : "light"} (summary): ${b}`);
      // Details too: every chart and table is checked, not just the top levels.
      if (v !== "glossary" && v !== "practices") {
        await page.click(`#sum-${v} [data-act=details]`);
        await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden, {}, v);
        await new Promise((r) => setTimeout(r, 600));
        for (const b of await axe(page)) problems.push(`${v} ${dark ? "dark" : "light"} (details): ${b}`);
      }
      for (const e of errors) problems.push(`${v}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `${v}${dark ? "-dark" : ""}.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UI-9 UI-11
test("Why? and details levels open from the URL, with a breadcrumb, and pass axe", { skip }, async () => {
  const { page, errors } = await open("#flow?metric=dora.leadTime&details=1");
  assert.ok(await page.$("#why-panel"), "Why? panel open");
  assert.equal(await page.$eval("#det-flow", (d) => (d as HTMLElement).hidden), false, "details shown");
  const crumbs = await page.$$eval(".crumbs li", (l) => l.map((x) => x.textContent));
  assert.deepEqual(crumbs, ["Flow", "Lead time for changes", "Details"].map((s, i) => (i === 1 ? crumbs[1] : s)));
  assert.equal(crumbs.length, 3);
  assert.deepEqual(await axe(page), []);
  if (shots) await page.screenshot({ path: join(shots, "flow-why-details.png"), fullPage: true });
  // A related chip navigates to its metric's view.
  const chip = await page.$("#why-panel .chip");
  assert.ok(chip);
  await chip!.click();
  await page.waitForFunction(() => /metric=/.test(location.hash) && !location.hash.includes("dora.leadTime") && !!document.querySelector("#why-panel"), { timeout: 15_000 });
  // Back returns to the previous level.
  await page.goBack();
  await page.waitForFunction(() => location.hash.includes("dora.leadTime"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-10 UI-13
test("⌘K finds an intent by keyboard and opens its view; the ⓘ popover shows the definition", { skip }, async () => {
  const { page, errors } = await open("#overview");
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])");
  await page.keyboard.type("why is ci slow");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("CI"));
  assert.deepEqual(await axe(page), [], "palette a11y");
  if (shots) await page.screenshot({ path: join(shots, "palette.png") });
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#flow") && location.hash.includes("ci.criticalPath"));
  await page.waitForSelector("#sum-flow .info");
  // Clicked in the page: the summary re-renders as each tool answers, so a handle can go stale.
  await page.$eval("#sum-flow .info", (b) => (b as HTMLElement).click());
  await page.waitForSelector("#pop-wrap:not([hidden]) .pop dl");
  assert.match(await page.$eval("#pop-wrap .pop", (p) => p.textContent ?? ""), /Formula/);
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#pop-wrap", (p) => (p as HTMLElement).hidden), true);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-13
test("no horizontal page scroll at 360 px on any view", { skip }, async () => {
  for (const v of VIEWS) {
    const { page, errors } = await open(`#${v}?details=1`, { width: 360 });
    const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
    assert.ok(sw <= w, `${v}: page is ${sw}px wide in a ${w}px window`);
    if (shots) await page.screenshot({ path: join(shots, `${v}-360.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UI-11
test("with nothing saved, the project picker opens on the project the server reads", { skip }, async () => {
  const { page, errors } = await open("#overview");
  await page.waitForFunction(() => (document.getElementById("project") as HTMLSelectElement).options.length >= 2, { timeout: 15_000 });
  assert.equal(await page.$eval("#project", (s) => (s as HTMLSelectElement).value), served);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-13
test("the theme toggle cycles system, light and dark by keyboard, persists in wit-theme and passes axe", { skip }, async () => {
  const { page, errors } = await open("#cost");
  const theme = () => page.evaluate(() => [document.documentElement.dataset.theme ?? null, localStorage.getItem("wit-theme"), document.getElementById("theme-btn")!.textContent]);
  assert.deepEqual(await theme(), [null, null, "Theme: System"]);
  await page.focus("#theme-btn");
  await page.keyboard.press("Enter");
  assert.deepEqual(await theme(), ["light", "light", "Theme: Light"]);
  await page.keyboard.press("Space");
  assert.deepEqual(await theme(), ["dark", "dark", "Theme: Dark"]);
  assert.deepEqual(await axe(page), [], "forced dark theme a11y");
  // A reload keeps the choice, even when the system prefers light.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#sum-cost .headline");
  assert.deepEqual(await theme(), ["dark", "dark", "Theme: Dark"]);
  await page.focus("#theme-btn");
  await page.keyboard.press("Enter");
  assert.deepEqual(await theme(), [null, "system", "Theme: System"]);
  assert.match(await page.$eval("#theme-btn", (b) => b.getAttribute("aria-label") ?? ""), /switch to Light/);
  await page.evaluate(() => localStorage.removeItem("wit-theme"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-11 COACH-7 UI-13 MODEL-7
test("the Coach opens a prompt's card and the start-fresh dialog by keyboard, in light and dark, and passes axe", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#coach?details=1", { dark });
    await page.waitForSelector("#v-coach .ptl-row");
    await page.focus("#v-coach .ptl-row");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#coach-card");
    assert.match(await page.$eval("#coach-card", (c) => c.textContent ?? ""), /Show a better version|aren't scored|Nothing to add/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "coach-card", "focus moves to the card");
    assert.match(await page.$eval("#coach-card .mfit", (c) => c.textContent ?? ""), /Model.*Sonnet 4\.5.*task/s, "the card's model row");
    assert.deepEqual(await axe(page), [], `coach card ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `coach-card${dark ? "-dark" : ""}.png`), fullPage: true });
    await page.focus("[data-act=coach-reset]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#reset-dlg[open]");
    assert.match(await page.$eval("#reset-dlg", (d) => d.textContent ?? ""), /can't be undone/);
    assert.deepEqual(await axe(page), [], "reset dialog");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#reset-dlg[open]"));
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "coach-reset", "focus returns to the button");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req ACT-12 ACT-11 UI-13
test("Do this next opens the Apply dialog by keyboard with the exact diff, in light and dark; Apply writes and Undo restores", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#overview", { dark });
    await page.waitForSelector("#sum-overview .do-next [data-act=action-apply]", { timeout: 20_000 });
    await page.focus("#sum-overview .do-next [data-act=action-apply]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#apply-dlg[open] .diff");
    assert.match(await page.$eval("#apply-dlg", (d) => d.textContent ?? ""), /CLAUDE\.md.*Added: \+ /s);
    assert.deepEqual(await axe(page), [], `apply dialog ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `apply${dark ? "-dark" : ""}.png`) });
    if (!dark) {
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#apply-dlg[open]"));
      assert.ok(!existsSync(join(served, "CLAUDE.md")), "cancel writes nothing");
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "action-apply", "focus returns to the button");
    } else {
      // Keyboard only: Tab from Cancel to Apply, then Enter.
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector("#apply-dlg[open]"));
      const file = join(served, "CLAUDE.md");
      for (let i = 0; i < 50 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
      assert.match(readFileSync(file, "utf8"), /npm run verify/);
      const r = await page.evaluate(async (root: string) => (await fetch("/api/wit_action_undo", { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify({ id: "success-check", project: root }) })).json(), served);
      assert.equal(r.restored, "removed");
      assert.ok(!existsSync(file));
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

/** Presses keys until focus lands on an element matching `sel`; returns the focus path taken. */
async function tabTo(page: import("puppeteer-core").Page, sel: string, max = 60) {
  const path: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const here = await page.evaluate((s: string) => {
      const a = document.activeElement as HTMLElement | null;
      return { hit: !!a?.matches(s), name: `${a?.id || a?.dataset.act || a?.tagName}:${(a?.textContent ?? "").trim().slice(0, 20)}`, outline: a ? getComputedStyle(a).outlineStyle : "none" };
    }, sel);
    path.push(here.name);
    if (here.hit) {
      assert.notEqual(here.outline, "none", `${sel} shows a focus ring`);
      return path;
    }
  }
  throw new Error(`never reached ${sel}: ${path.join(" → ")}`);
}

// @req UI-18 PROD-13 UI-13
test("the product lens: chips by keyboard narrow Cost, kept in the URL; a view not split by product says so; axe in light and dark", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#cost", { dark });
    await page.waitForSelector("#lens .lchip[data-product=claude-code]", { timeout: 15_000 });
    assert.equal(await page.$eval("#lens .lchip[data-product='']", (b) => b.getAttribute("aria-pressed")), "true", "All is chosen by default");
    const swatches = await page.$$eval("#lens .lchip .sw", (s) => s.map((x) => getComputedStyle(x).backgroundColor));
    assert.equal(new Set(swatches).size, swatches.length, "each product has its own colour");
    await page.focus("#lens .lchip[data-product=claude-code]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.includes("product=claude-code"));
    await page.waitForFunction(() => document.querySelector("#lens .lchip[data-product=claude-code]")?.getAttribute("aria-pressed") === "true");
    await page.waitForSelector("#sum-cost .headline");
    assert.deepEqual(await axe(page), [], `lens ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `lens${dark ? "-dark" : ""}.png`) });
    await page.goto(base + "#flow?product=claude-code", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#sum-flow .lens-note");
    assert.match(await page.$eval("#sum-flow .lens-note", (n) => n.textContent ?? ""), /every product/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req CMP-8 UI-13
test("Compare opens as a drawer by keyboard from the scope bar and ⌘K, keeps its question in the URL, says too early plainly, and passes axe", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#overview", { dark });
    await tabTo(page, "#open-cmp");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#drawer:not([hidden]) .cmp-q");
    await page.waitForFunction(() => location.hash.includes("compare="));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "d-close", "focus moves into the drawer");
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]"), { timeout: 15_000 });
    assert.match(await page.$eval("#drawer", (d) => d.textContent ?? ""), /Too early|needs sessions in two|No clear difference|does (better|worse)|Mixed/);
    assert.deepEqual(await axe(page), [], `compare drawer ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `compare${dark ? "-dark" : ""}.png`) });
    // Before/after by keyboard: switch mode, pick a date, compare.
    await page.focus("#drawer [data-act=compare-mode][data-mode=at]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#drawer #cmp-at");
    await page.$eval("#cmp-at", (i) => { (i as HTMLInputElement).value = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); });
    await page.focus("#drawer [data-act=compare-run]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /compare=at%3A\d+/.test(location.hash));
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]") && /Before|before/.test(document.querySelector("#drawer")!.textContent ?? ""), { timeout: 15_000 });
    assert.match(await page.$eval("#drawer", (d) => d.textContent ?? ""), /periods differ|Before and since|Too early|before/i);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (document.getElementById("drawer") as HTMLElement).hidden && !location.hash.includes("compare="));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "open-cmp", "focus returns to Compare…");
    // ⌘K: "compare claude vs codex" opens it with two products picked.
    await page.keyboard.down("Control"); await page.keyboard.press("k"); await page.keyboard.up("Control");
    await page.waitForSelector("#pal:not([hidden])");
    await page.keyboard.type("compare claude vs codex");
    await page.waitForFunction(() => /Compare/.test(document.querySelector("#pal li[aria-selected=true]")?.textContent ?? ""));
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.includes("compare=products%3Aclaude-code%2Ccodex"));
    await page.waitForSelector("#drawer:not([hidden]) #cmp-a");
    assert.equal(await page.$eval("#cmp-b", (s) => (s as HTMLSelectElement).value), "codex");
    // A link with the question in it opens the drawer and answers it on load.
    await page.goto(base + "#cost?compare=products%3A", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#drawer:not([hidden]) .cmp-q");
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]"), { timeout: 15_000 });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req DISC-7 BENCH-7 UI-13
test("Discover's Scan and Bench confirms open by keyboard, name the hosts and --yes, cancel safely, and pass axe in light and dark", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#discover?details=1", { dark });
    await page.waitForSelector("#sum-discover [data-act=scan-open]");
    await page.focus("#sum-discover [data-act=scan-open]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#scan-dlg[open]");
    const text = await page.$eval("#scan-dlg", (d) => d.textContent ?? "");
    for (const h of ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"]) assert.ok(text.includes(h), h);
    assert.deepEqual(await axe(page), [], `scan dialog ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `scan${dark ? "-dark" : ""}.png`) });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#scan-dlg[open]"));
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "scan-open", "focus returns to Scan");
    await page.waitForSelector("#v-discover [data-act=bench-open]", { timeout: 15_000 });
    await page.focus("#v-discover [data-act=bench-open]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#bench-dlg[open]");
    assert.match(await page.$eval("#bench-dlg", (d) => d.textContent ?? ""), /--yes/);
    assert.deepEqual(await axe(page), [], `bench dialog ${dark ? "dark" : "light"}`);
    await page.keyboard.press("Enter"); // Cancel has focus: nothing runs.
    await page.waitForFunction(() => !document.querySelector("#bench-dlg[open]"));
    assert.ok(!(await page.$eval("#v-discover", (v) => v.textContent ?? "")).includes("Running…"), "cancel runs nothing");
    assert.deepEqual(await axe(page), [], `discover details ${dark ? "dark" : "light"}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UI-19 UI-13
test("the project switcher opens by keyboard with sibling projects and a paste box, rejects a bad path in place, and passes axe", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#setup", { dark });
    await tabTo(page, "#proj-switch");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#proj-dlg[open] #proj-path");
    await page.waitForFunction(() => /other/.test(document.querySelector("#proj-dlg")?.textContent ?? ""), { timeout: 15_000 });
    assert.ok(await page.$("#proj-dlg [data-act=proj-pick]"), "the folder dialog is offered on Wit's own page");
    assert.deepEqual(await axe(page), [], `switcher ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `switcher${dark ? "-dark" : ""}.png`) });
    await page.focus("#proj-path");
    await page.keyboard.type("/no/such/folder/here");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#proj-dlg [role=alert]");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "proj-path", "focus stays on the path");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UI-20 UI-13
test("keyboard only: the scope bar's order is project, switch, lens, branch, range, compare; Overview answers within 300 ms warm", { skip }, async () => {
  const { page, errors } = await open("#overview");
  await page.waitForSelector("#lens .lchip");
  const path = await tabTo(page, "#open-cmp");
  const at = (re: RegExp) => path.findIndex((p) => re.test(p));
  const order = [/^project:/, /^proj-switch:/, /^lens:All/, /^branch:/, /^BUTTON:7 days|^BUTTON:1 h/, /^open-cmp:/].map(at);
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1]!)), `focus order: ${path.join(" → ")}`);
  await page.close();
  // Warm: the second load of Overview shows its answer (headline over real numbers) within 300 ms.
  const warm = await browser!.newPage();
  await warm.evaluateOnNewDocument(() => {
    new MutationObserver((_, o) => {
      if (document.querySelector("#sum-overview .headline")) { (window as unknown as { __answered: number }).__answered = performance.now(); o.disconnect(); }
    }).observe(document, { childList: true, subtree: true });
  });
  await warm.goto(base + "#overview", { waitUntil: "domcontentloaded" });
  await warm.waitForFunction(() => (window as unknown as { __answered?: number }).__answered, { timeout: 20_000 });
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    await warm.reload({ waitUntil: "domcontentloaded" });
    await warm.waitForFunction(() => (window as unknown as { __answered?: number }).__answered, { timeout: 20_000 });
    times.push(await warm.evaluate(() => (window as unknown as { __answered: number }).__answered));
  }
  times.sort((a, b) => a - b);
  assert.ok(times[1]! < 300, `Overview answered in ${times.map(Math.round).join(", ")} ms (median must be under 300)`);
  assert.deepEqual(errors, []);
  await warm.close();
});

// @req PRAC-19 UI-13
test("Practices cards in every state (too early, helping, hurting, no difference, before/after only, not scored, off, the router's replay) render expanded and pass axe in light and dark", { skip }, async () => {
  const T = Date.now();
  const base = {
    group: "Testing", responsibility: "A practice.", rule: "A rule.", agent: "practice-tests", measure: "Tasks that did it", better: "higher", unit: "%", on: true, since: T,
    with: 70, without: 30, nWith: 40, nWithout: 12, sWith: 30, sWithout: 9, needed: 10, neededSessions: 8, typicalSessions: 16, holdoutEvery: 5,
    shared: { corrected: [9, 21], rework: [14, 6], cost: [2.1, 2.4], minutes: [10, 14] }, gain: null, history: null,
    weeks: [{ week: "2026-11-30", with: 60, without: 30 }, { week: "2026-12-07", with: 70, without: 31 }],
    tasks: [{ at: T, prompt: "a task", arm: "with", value: 100 }], needsScore: false, reviewer: { pass: 3, verdicts: 4 }, proxies: null,
  };
  const history = { label: "since you switched it on", evidence: "weaker", at: T - 9e8, nBefore: 60, nSince: 36, sBefore: 30, sSince: 18, before: 12, since: 64, verdict: "helping", confounders: ["Before and after are different periods."], disagrees: false };
  const cards = [
    { ...base, id: "router", label: "Model router", group: "Cost", agent: "hook", rule: null, state: "counterfactual", verdict: "early" },
    { ...base, id: "tdd", label: "Too early", state: "early", verdict: "early", sWithout: 3, history: { ...history, verdict: "early" } },
    { ...base, id: "coverage", label: "Helping", state: "helping", verdict: "helping", gain: { usd: [4, 9], minutes: [30, 80], avoided: { n: 2, label: "corrections" } }, history },
    { ...base, id: "pyramid", label: "Hurting", state: "hurting", verdict: "hurting" },
    { ...base, id: "requirements", label: "No difference", group: "Requirements", state: "none", verdict: "none", history: { ...history, disagrees: true } },
    { ...base, id: "plan", label: "Before/after only", group: "Process", agent: null, state: "before-after", verdict: "early", sWithout: 2, history },
    { ...base, id: "solid", label: "Not scored", group: "Design", agent: "practice-design", state: "not-scored", verdict: "early", needsScore: true, with: null, without: null, weeks: [], tasks: [] },
    { ...base, id: "parallel", label: "Off", group: "Process", agent: null, on: false, better: "lower", state: "off", verdict: "early", with: null, without: null, nWith: 0, nWithout: 0, sWith: 0, sWithout: 0, weeks: [], tasks: [] },
  ];
  const data = { now: T, on: 7, total: 8, adherence: 70, gain: { usd: 6.5, minutes: 55, rule: "each task once" }, tooEarly: 1, cards };
  for (const dark of [false, true]) {
    const { page, errors } = await open("#practices", { dark });
    const text = await page.evaluate((d: unknown, ids: string[]) => {
      const el = document.querySelector("#v-practices")!;
      // @ts-expect-error W is the page's module namespace
      el.innerHTML = W.renderPractices(d, { canToggle: true, open: ids, routerHtml: "" });
      return el.textContent ?? "";
    }, data, cards.map((c) => c.id));
    for (const t of ["Needs 8 sessions without it; you have 3.", "Helping since you switched it on", "weaker evidence than the holdout", "It disagrees with the holdout", "Not scored yet", "Switch it on to start measuring", "No holdout: the router", "Reviewer (practice-tests): 3 of 4 verdicts passed"]) assert.ok(text.includes(t), t);
    assert.deepEqual(await axe(page), [], `practice states ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `practice-states${dark ? "-dark" : ""}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// ---------- Paradigms (Wit 2.3.0): the switcher and each paradigm's baseline ----------
const PARADIGM_IDS = ["classic", "samsara", "earth", "hybrid"];
/** The page's paradigm as [<html data-paradigm>, saved choice, checked radio, hash]. */
const paradigmState = (page: import("puppeteer-core").Page) =>
  page.evaluate(() => [document.documentElement.dataset.paradigm, localStorage.getItem("wit-paradigm"), document.querySelector("#paradigms [aria-checked=true]")?.getAttribute("data-paradigm"), location.hash]);

// @req UI-11 UI-13 UX-1
test("the design switcher: a labelled radiogroup in the scope bar; arrows switch by keyboard; kept in the URL and wit-paradigm; view, range and Why? stay", { skip }, async () => {
  const { page, errors } = await open("#flow?range=30d&metric=dora.leadTime");
  assert.equal(await page.$eval("#paradigms", (g) => [g.getAttribute("role"), document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent].join(" ")), "radiogroup Design");
  assert.ok(await page.$(".scopebar #paradigms"), "in the scope bar");
  const first = await paradigmState(page);
  assert.deepEqual([first[0], first[2], [null, "classic"].includes(first[1] as string | null)], ["classic", "classic", true], "Classic by default");
  assert.equal(await page.$eval("#paradigm-style", (s) => s.textContent), "", "Classic injects nothing");
  // Tab reaches only the checked radio; arrows move the choice and the focus together.
  await tabTo(page, "#paradigms [aria-checked=true]");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => location.hash.includes("paradigm=samsara") && document.documentElement.dataset.paradigm === "samsara");
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.paradigm), "samsara", "focus follows the choice");
  const [, saved, checked, hash] = await paradigmState(page);
  assert.deepEqual([saved, checked], ["samsara", "samsara"]);
  assert.ok(hash!.startsWith("#flow") && hash!.includes("range=30d") && hash!.includes("metric=dora.leadTime"), `view, range and Why? kept: ${hash}`);
  assert.ok(await page.$("#why-panel"), "the open Why? survives the switch");
  assert.match(await page.$eval("#paradigm-style", (s) => s.textContent ?? ""), /:root\[data-paradigm="samsara"\]\{--bg:/);
  // A tab link has no paradigm in it: the choice stays, and the URL gets it back.
  await page.$eval("#tab-quality", (a) => (a as HTMLElement).click());
  await page.waitForFunction(() => location.hash.startsWith("#quality") && location.hash.includes("paradigm=samsara"));
  assert.ok(await page.$eval("#tab-quality", (a) => a.getAttribute("aria-selected") === "true"), "the paradigm's tabs are selected as before");
  // A bare link after a reload opens in the saved paradigm.
  await page.goto(base + "#overview", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => location.hash.includes("paradigm=samsara") && document.documentElement.dataset.paradigm === "samsara" && !!document.querySelector("#sum-overview [data-act=why]"));
  // End and Home jump to the ends; Classic is left out of the URL.
  await page.focus("#paradigms [aria-checked=true]");
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("paradigm=hybrid"));
  await page.keyboard.press("Home");
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  assert.deepEqual(await paradigmState(page), ["classic", "classic", "classic", "#overview"]);
  // A bad value in a link is Classic.
  await page.goto(base + "#overview?paradigm=neon", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector("#sum-overview [data-act=why]"));
  assert.equal((await paradigmState(page))[0], "classic");
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});

// @req UX-1 UI-11
test("a link that names a design makes it the saved choice, so a bare tab click keeps it", { skip }, async () => {
  const { page, errors } = await open("#flow?paradigm=earth");
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "earth" && !!document.querySelector("#tab-quality"));
  assert.equal(await page.evaluate(() => localStorage.getItem("wit-paradigm")), "earth", "saved from the link");
  await page.$eval("#tab-quality", (a) => (a as HTMLElement).click());
  await page.waitForFunction(() => location.hash.startsWith("#quality") && location.hash.includes("paradigm=earth"));
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});

// @req UI-13 UI-9 UX-4
test("each paradigm on Overview, in light and dark: 3–4 visible key numbers with Why?, every tab reachable, axe clean, no console error", { skip }, async () => {
  const problems: string[] = [];
  for (const id of PARADIGM_IDS) {
    for (const dark of [false, true]) {
      const { page, errors } = await open(`#overview?paradigm=${id}`, { dark });
      await page.waitForFunction((p: string) => document.documentElement.dataset.paradigm === p, {}, id);
      const seen = await page.$$eval("#sum-overview [data-act=why]", (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).map((e) => (e as HTMLElement).dataset.metric));
      if (seen.length < 3 || seen.length > 4) problems.push(`${id} ${dark ? "dark" : "light"}: ${seen.length} visible key numbers`);
      const tabs = await page.$$eval("#tabbar a[role=tab]", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).map((a) => (a as HTMLElement).dataset.view));
      if (tabs.length !== VIEWS.length) problems.push(`${id}: ${tabs.length} visible tabs`);
      for (const b of await axe(page)) problems.push(`${id} ${dark ? "dark" : "light"}: ${b}`);
      for (const e of errors) problems.push(`${id}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `paradigm-${id}${dark ? "-dark" : ""}.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UI-13
test("paradigm tokens follow the theme toggle: system dark, forced dark over a light system, forced light over a dark system", { skip }, async () => {
  const bg = (page: import("puppeteer-core").Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  const { page, errors } = await open("#overview?paradigm=earth", { dark: true });
  assert.equal(await bg(page), "#0d1620", "system dark");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  assert.equal(await bg(page), "#eef3f7", "system light");
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  assert.equal(await bg(page), "#0d1620", "forced dark");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  assert.equal(await bg(page), "#eef3f7", "forced light");
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});
