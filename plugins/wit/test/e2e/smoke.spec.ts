/**
 * Headless browser smoke and accessibility test for the dashboard's shell. Starts Wit's web server
 * on a temporary store seeded with fixture transcripts and a small git repository (fixtures.ts)
 * and checks, in the system's Chrome, the levels opened from a URL, ⌘K, the theme, Coach, Apply,
 * the product lens, Compare, Discover, the project switcher, the scope bar by keyboard, Practices
 * and the design switcher, each with axe-core finding no serious or critical violation. Every view
 * in every design (Classic included), at 1440 and 360 px, is checked in paradigms.spec.ts.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run test:ui (WIT_UI_SHOTS=<dir> also saves screenshots).
 */
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { axe, media, NOW, openPage, ready, shots, uiTest, watch, type OpenOptions, type Page, type Suite } from "./fixtures.ts";

// A benchmark suite (the Bench confirm), a busier newer project the picker must not open on, and a
// Codex session for the product lens.
const test = uiTest("wit-ui", { bench: true, otherProject: true, codex: true });
/** Opens a hash (in Classic unless the link names a design), waits for the view's summary (or glossary) to fill. */
const open = (S: Suite, hash: string, opts: OpenOptions = {}) => openPage(S, hash, { width: 1280, ...opts });

// @req UI-9 UI-11
test("Why? and details levels open from the URL, with a breadcrumb, and pass axe", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery&metric=dora.leadTime&details=1");
  assert.ok(await page.$("#why-panel"), "Why? panel open");
  assert.equal(await page.$eval("#det-code", (d) => (d as HTMLElement).hidden), false, "details shown");
  const crumbs = await page.$$eval(".crumbs li", (l) => l.map((x) => x.textContent));
  assert.deepEqual(crumbs, ["Code", "Lead time for changes", "Details"].map((s, i) => (i === 1 ? crumbs[1] : s)));
  assert.equal(crumbs.length, 3);
  assert.deepEqual(await axe(page), []);
  if (shots) await page.screenshot({ path: join(shots, "delivery-why-details.png"), fullPage: true });
  // A related chip navigates to its metric's view.
  const chip = await page.$("#why-panel .chip");
  assert.ok(chip);
  await chip!.click();
  await page.waitForFunction(() => /metric=/.test(location.hash) && !location.hash.includes("dora.leadTime") && !!document.querySelector("#why-panel"), undefined, { timeout: 15_000 });
  // Back returns to the previous level.
  await page.goBack();
  await page.waitForFunction(() => location.hash.includes("dora.leadTime"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-10 UI-13 UI-14
test("⌘K finds an intent by keyboard and opens its view; the ⓘ popover shows the definition; the Glossary narrows to the words typed in its filter", async ({ S }) => {
  const { page, errors } = await open(S, "#overview");
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type("why is ci slow");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("CI"));
  assert.deepEqual(await axe(page), [], "palette a11y");
  if (shots) await page.screenshot({ path: join(shots, "palette.png") });
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("pic=delivery") && location.hash.includes("ci.criticalPath"));
  await page.waitForSelector("#sum-code .info", { state: "attached" });
  // Clicked in the page: the summary re-renders as each tool answers, so a handle can go stale.
  await page.$eval("#sum-code .info", (b) => (b as HTMLElement).click());
  await page.waitForSelector("#pop-wrap:not([hidden]) .pop dl", { state: "attached" });
  assert.match(await page.$eval("#pop-wrap .pop", (p) => p.textContent ?? ""), /Formula/);
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#pop-wrap", (p) => (p as HTMLElement).hidden), true);
  // The Glossary's filter, typed into: only the metrics that name the words stay, and none says so.
  await page.evaluate(() => { location.hash = "#glossary"; });
  await page.waitForSelector("#v-glossary .g-item", { state: "attached" });
  const all = await page.$$eval("#v-glossary .g-item", (l) => l.length);
  await page.fill("#g-filter", "cache");
  await page.waitForFunction((n) => { const l = document.querySelectorAll("#v-glossary .g-item"); return l.length > 0 && l.length < n; }, all);
  const kept = await page.$$eval("#v-glossary .g-item", (l) => l.map((x) => x.textContent!.toLowerCase()));
  assert.ok(kept.every((t) => t.includes("cache")), `${kept.length} of ${all} name the words`);
  await page.fill("#g-filter", "zzzzqqq");
  await page.waitForFunction(() => !document.querySelector("#v-glossary .g-item") && /No metric matches/.test(document.querySelector("#v-glossary")!.textContent!));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-11 UI-19
test("with nothing saved, the one project control names the project the server reads, and the title does too", async ({ S }) => {
  const { page, errors } = await open(S, "#overview");
  await page.waitForFunction((root) => document.getElementById("proj-switch")?.getAttribute("title") === root, S.root, { timeout: 15_000 });
  assert.equal(await page.$eval("#proj-switch", (b) => b.textContent), `Project: ${S.root.split("/").pop()} ▾`);
  assert.equal(await page.title(), `Overview · ${S.root.split("/").pop()} · Wit`);
  assert.equal(await page.$("#project"), null, "one control: no second picker");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-11
test("a link named after a built-in object member opens Overview, or its old tab's View, with no error", async ({ S }) => {
  for (const [hash, view, address] of [["#constructor", "overview", "#constructor"], ["#quality?metric=constructor", "code", "#code?metric=constructor&pic=tests"]] as const) {
    const page = await S.browser.newPage();
    const { errors } = watch(page);
    await page.goto(S.base + hash, { waitUntil: "domcontentloaded" });
    await ready(page, view);
    assert.equal(await page.evaluate(() => location.hash), address);
    assert.deepEqual(errors, [], hash);
    await page.close();
  }
});

// @req UI-13
test("the theme toggle cycles system, light and dark by keyboard, persists in wit-theme and passes axe", async ({ S }) => {
  const { page, errors } = await open(S, "#cost");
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
  await page.waitForSelector("#sum-cost .headline", { state: "attached" });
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
test("the Coach opens a prompt's card and the start-fresh dialog by keyboard, in light and dark, and passes axe", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#coach?details=1", { dark });
    await page.waitForSelector("#v-coach .ptl-row", { state: "attached" });
    await page.focus("#v-coach .ptl-row");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#coach-card", { state: "attached" });
    assert.match(await page.$eval("#coach-card", (c) => c.textContent ?? ""), /Show a better version|aren't scored|Nothing to add/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "coach-card", "focus moves to the card");
    assert.match(await page.$eval("#coach-card .mfit", (c) => c.textContent ?? ""), /Model.*Sonnet 4\.5.*task/s, "the card's model row");
    assert.deepEqual(await axe(page), [], `coach card ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `coach-card${dark ? "-dark" : ""}.png`), fullPage: true });
    await page.focus("[data-act=coach-reset]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#reset-dlg[open]", { state: "attached" });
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
test("Do this next opens the Apply dialog by keyboard with the exact diff, in light and dark; Apply writes and Undo restores", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#overview", { dark });
    await page.waitForSelector("#sum-overview .brief-cards [data-act=action-apply]", { state: "attached", timeout: 20_000 });
    await page.focus("#sum-overview .brief-cards [data-act=action-apply]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#apply-dlg[open] .diff", { state: "attached" });
    assert.match(await page.$eval("#apply-dlg", (d) => d.textContent ?? ""), /CLAUDE\.md.*Added: \+ /s);
    assert.deepEqual(await axe(page), [], `apply dialog ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `apply${dark ? "-dark" : ""}.png`) });
    if (!dark) {
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#apply-dlg[open]"));
      assert.ok(!existsSync(join(S.root, "CLAUDE.md")), "cancel writes nothing");
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "action-apply", "focus returns to the button");
    } else {
      // Keyboard only: Tab from Cancel to Apply, then Enter.
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector("#apply-dlg[open]"));
      const file = join(S.root, "CLAUDE.md");
      for (let i = 0; i < 50 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
      assert.match(readFileSync(file, "utf8"), /npm run verify/);
      const r = await page.evaluate(async (root: string) => (await fetch("/api/wit_action_undo", { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify({ id: "success-check", project: root }) })).json(), S.root);
      assert.equal(r.restored, "removed");
      assert.ok(!existsSync(file));
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

/** Presses keys until focus lands on an element matching `sel`; returns the focus path taken. */
async function tabTo(page: Page, sel: string, max = 60) {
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
test("the product lens: chips by keyboard narrow Cost, kept in the URL; a view not split by product says so; axe in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#cost", { dark });
    await page.waitForSelector("#lens .lchip[data-product=claude-code]", { state: "attached", timeout: 15_000 });
    assert.equal(await page.$eval("#lens .lchip[data-product='']", (b) => b.getAttribute("aria-pressed")), "true", "All is chosen by default");
    const swatches = await page.$$eval("#lens .lchip .sw", (s) => s.map((x) => getComputedStyle(x).backgroundColor));
    assert.equal(new Set(swatches).size, swatches.length, "each product has its own colour");
    await page.focus("#lens .lchip[data-product=claude-code]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.includes("product=claude-code"));
    await page.waitForFunction(() => document.querySelector("#lens .lchip[data-product=claude-code]")?.getAttribute("aria-pressed") === "true");
    await page.waitForSelector("#sum-cost .headline", { state: "attached" });
    assert.deepEqual(await axe(page), [], `lens ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `lens${dark ? "-dark" : ""}.png`) });
    await page.goto(S.base + "#code?pic=delivery&product=claude-code", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#sum-code .lens-note", { state: "attached" });
    assert.match(await page.$eval("#sum-code .lens-note", (n) => n.textContent ?? ""), /every product/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req CMP-8 UI-13
test("Compare opens as a drawer by keyboard from the scope bar and ⌘K, keeps its question in the URL, says too early plainly, and passes axe", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#overview", { dark });
    await tabTo(page, "#open-cmp");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#drawer:not([hidden]) .cmp-q", { state: "attached" });
    await page.waitForFunction(() => location.hash.includes("compare="));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "d-close", "focus moves into the drawer");
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]"), undefined, { timeout: 15_000 });
    assert.match(await page.$eval("#drawer", (d) => d.textContent ?? ""), /Too early|needs sessions in two|No clear difference|does (better|worse)|Mixed/);
    assert.deepEqual(await axe(page), [], `compare drawer ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `compare${dark ? "-dark" : ""}.png`) });
    // Before/after by keyboard: switch mode, pick a date, compare.
    await page.focus("#drawer [data-act=compare-mode][data-mode=at]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#drawer #cmp-at", { state: "attached" });
    await page.$eval("#cmp-at", (i) => { (i as HTMLInputElement).value = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); });
    await page.focus("#drawer [data-act=compare-run]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /compare=at%3A\d+/.test(location.hash));
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]") && /Before|before/.test(document.querySelector("#drawer")!.textContent ?? ""), undefined, { timeout: 15_000 });
    assert.match(await page.$eval("#drawer", (d) => d.textContent ?? ""), /periods differ|Before and since|Too early|before/i);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (document.getElementById("drawer") as HTMLElement).hidden && !location.hash.includes("compare="));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "open-cmp", "focus returns to Compare…");
    // ⌘K: "compare claude vs codex" opens it with two products picked.
    await page.keyboard.down("Control"); await page.keyboard.press("k"); await page.keyboard.up("Control");
    await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
    await page.keyboard.type("compare claude vs codex");
    await page.waitForFunction(() => /Compare/.test(document.querySelector("#pal li[aria-selected=true]")?.textContent ?? ""));
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.includes("compare=products%3Aclaude-code%2Ccodex"));
    await page.waitForSelector("#drawer:not([hidden]) #cmp-a", { state: "attached" });
    assert.equal(await page.$eval("#cmp-b", (s) => (s as HTMLSelectElement).value), "codex");
    // A link with the question in it opens the drawer and answers it on load.
    await page.goto(S.base + "#cost?compare=products%3A", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#drawer:not([hidden]) .cmp-q", { state: "attached" });
    await page.waitForFunction(() => !document.querySelector("#drawer [aria-busy=true]"), undefined, { timeout: 15_000 });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req DISC-7 BENCH-7 UI-13
test("Improvements › Catalogue's Scan and Bench confirms open by keyboard, name the hosts and --yes, cancel safely, and pass axe in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#improvements?pic=catalogue", { dark });
    await page.waitForSelector("#sum-improvements [data-act=scan-open]", { state: "attached" });
    await page.focus("#sum-improvements [data-act=scan-open]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#scan-dlg[open]", { state: "attached" });
    const text = await page.$eval("#scan-dlg", (d) => d.textContent ?? "");
    for (const h of ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"]) assert.ok(text.includes(h), h);
    assert.deepEqual(await axe(page), [], `scan dialog ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `scan${dark ? "-dark" : ""}.png`) });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#scan-dlg[open]"));
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "scan-open", "focus returns to Scan");
    await page.waitForSelector("#sum-improvements [data-act=bench-open]", { state: "attached", timeout: 15_000 });
    await page.focus("#sum-improvements [data-act=bench-open]");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#bench-dlg[open]", { state: "attached" });
    assert.match(await page.$eval("#bench-dlg", (d) => d.textContent ?? ""), /--yes/);
    assert.deepEqual(await axe(page), [], `bench dialog ${dark ? "dark" : "light"}`);
    await page.keyboard.press("Enter"); // Cancel has focus: nothing runs.
    await page.waitForFunction(() => !document.querySelector("#bench-dlg[open]"));
    assert.ok(!(await page.$eval("#sum-improvements", (v) => v.textContent ?? "")).includes("Running…"), "cancel runs nothing");
    assert.deepEqual(await axe(page), [], `catalogue ${dark ? "dark" : "light"}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UI-19 UI-13
test("the project switcher opens by keyboard with sibling projects and a paste box, rejects a bad path in place, and passes axe", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#practices?pic=tools", { dark });
    await tabTo(page, "#proj-switch");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#proj-dlg[open] #proj-path", { state: "attached" });
    await page.waitForFunction(() => /other/.test(document.querySelector("#proj-dlg")?.textContent ?? ""), undefined, { timeout: 15_000 });
    assert.ok(await page.$("#proj-dlg [data-act=proj-pick]"), "the folder dialog is offered on Wit's own page");
    assert.deepEqual(await axe(page), [], `switcher ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `switcher${dark ? "-dark" : ""}.png`) });
    await page.focus("#proj-path");
    await page.keyboard.type("/no/such/folder/here");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#proj-dlg [role=alert]", { state: "attached" });
    assert.equal(await page.evaluate(() => document.activeElement?.id), "proj-path", "focus stays on the path");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UI-20 UI-13
test("keyboard only: the scope bar's order is project, lens, branch, range, compare; Overview answers within 300 ms warm", async ({ S }) => {
  const { page, errors } = await open(S, "#overview");
  await page.waitForSelector("#lens .lchip", { state: "attached" });
  const path = await tabTo(page, "#open-cmp");
  const at = (re: RegExp) => path.findIndex((p) => re.test(p));
  const order = [/^proj-switch:/, /^lens:All/, /^branch:/, /^BUTTON:7 days|^BUTTON:1 h/, /^open-cmp:/].map(at);
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1]!)), `focus order: ${path.join(" → ")}`);
  await page.close();
  // Warm: the second load of Overview shows its answer (headline over real numbers) within 300 ms.
  const warm = await S.browser.newPage();
  // Timed by the document timeline (ms since the navigation began): the page's performance.now() is
  // the test clock's, which does not start again at each load. A headline in place before the timeline has a
  // time (none until the page's first frame, which comes later under SwiftShader) is timed at the first frame
  // that has one, when it is first shown.
  await warm.addInitScript(() => {
    const stamp = () => {
      const t = Number(document.timeline.currentTime);
      if (t > 0) (window as unknown as { __answered: number }).__answered = t;
      else requestAnimationFrame(stamp);
    };
    new MutationObserver((_, o) => {
      if (!document.querySelector("#sum-overview .headline")) return;
      o.disconnect();
      stamp();
    }).observe(document, { childList: true, subtree: true });
  });
  await warm.goto(S.base + "#overview", { waitUntil: "domcontentloaded" });
  await warm.waitForFunction(() => (window as unknown as { __answered?: number }).__answered, undefined, { timeout: 20_000 });
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    await warm.reload({ waitUntil: "domcontentloaded" });
    await warm.waitForFunction(() => (window as unknown as { __answered?: number }).__answered, undefined, { timeout: 20_000 });
    times.push(await warm.evaluate(() => (window as unknown as { __answered: number }).__answered));
  }
  times.sort((a, b) => a - b);
  assert.ok(times.every((t) => t > 0), `timed: ${times}`);
  assert.ok(times[1]! < 300, `Overview answered in ${times.map(Math.round).join(", ")} ms (median must be under 300)`);
  assert.deepEqual(errors, []);
  await warm.close();
});

// @req PRAC-19 UI-13
test("Practices cards in every state (too early, helping, hurting, no difference, before/after only, not scored, off, the router's replay) render expanded and pass axe in light and dark", async ({ S }) => {
  // The page's clock: the frozen instant.
  const T = NOW;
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
    const { page, errors } = await open(S, "#practices", { dark });
    const text = await page.evaluate(([d, ids]) => {
      const el = document.querySelector("#v-practices")!;
      // @ts-expect-error W is the page's module namespace
      el.innerHTML = W.renderPractices(d, { canToggle: true, open: ids, routerHtml: "" });
      return el.textContent ?? "";
    }, [data, cards.map((c) => c.id)] as const);
    for (const t of ["Needs 8 sessions without it; you have 3.", "Helping since you switched it on", "weaker evidence than the holdout", "It disagrees with the holdout", "Not scored yet", "Switch it on to start measuring", "No holdout: the router", "Reviewer (practice-tests): 3 of 4 verdicts passed"]) assert.ok(text.includes(t), t);
    assert.deepEqual(await axe(page), [], `practice states ${dark ? "dark" : "light"}`);
    if (shots) await page.screenshot({ path: join(shots, `practice-states${dark ? "-dark" : ""}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// ---------- Paradigms (Wit 2.3.0): the switcher and each paradigm's baseline ----------
/** The page's paradigm as [<html data-paradigm>, saved choice, checked radio, hash]. */
const paradigmState = (page: Page) =>
  page.evaluate(() => [document.documentElement.dataset.paradigm, localStorage.getItem("wit-paradigm"), document.querySelector("#paradigms [aria-checked=true]")?.getAttribute("data-paradigm"), location.hash]);

// @req UI-11 UI-13 UX-1 UX-11 UI-30
test("the design switcher: a labelled radiogroup in the design bar; arrows switch by keyboard; kept in the URL and wit-paradigm; view, range and Why? stay", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery&range=30d&metric=dora.leadTime");
  assert.equal(await page.$eval("#paradigms", (g) => [g.getAttribute("role"), document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent].join(" ")), "radiogroup Design");
  assert.ok(await page.$(".dbar #paradigms"), "in the design bar");
  assert.equal(await page.$(".scopebar #paradigms"), null, "no longer in the scope bar");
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
  assert.ok(hash!.startsWith("#code") && hash!.includes("pic=delivery") && hash!.includes("range=30d") && hash!.includes("metric=dora.leadTime"), `view, range and Why? kept: ${hash}`);
  assert.ok(await page.$("#why-panel"), "the open Why? survives the switch");
  assert.match(await page.$eval("#paradigm-style", (s) => s.textContent ?? ""), /:root\[data-paradigm="samsara"\]\{--bg:/);
  // A tab link has no paradigm in it: the choice stays, and the URL gets it back.
  await page.$eval("#tab-cost", (a) => (a as HTMLElement).click());
  await page.waitForFunction(() => location.hash.startsWith("#cost") && location.hash.includes("paradigm=samsara"));
  assert.ok(await page.$eval("#tab-cost", (a) => a.getAttribute("aria-selected") === "true"), "the paradigm's tabs are selected as before");
  // A bare link after a reload opens in the saved paradigm.
  await page.goto(S.base + "#overview", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => location.hash.includes("paradigm=samsara") && document.documentElement.dataset.paradigm === "samsara" && !!document.querySelector("#sum-overview [data-act=why]"));
  // End and Home jump to the ends; Classic is left out of the URL.
  await page.focus("#paradigms [aria-checked=true]");
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("paradigm=matrix"));
  await page.keyboard.press("Home");
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  // Classic is left out of the URL; the 30-day range chosen at the start stays through the bare links (UI-30).
  assert.deepEqual(await paradigmState(page), ["classic", "classic", "classic", "#overview?range=30d"]);
  // A bad value in a link is Classic.
  await page.goto(S.base + "#overview?paradigm=neon", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector("#sum-overview [data-act=why]"));
  assert.equal((await paradigmState(page))[0], "classic");
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});

// @req UX-1 UI-11
test("a link that names a design makes it the saved choice, so a bare tab click keeps it", async ({ S }) => {
  const { page, errors } = await open(S, "#cost?paradigm=matrix");
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "matrix" && !!document.querySelector("#tab-code"));
  assert.equal(await page.evaluate(() => localStorage.getItem("wit-paradigm")), "matrix", "saved from the link");
  await page.$eval("#tab-code", (a) => (a as HTMLElement).click());
  await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("paradigm=matrix"));
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});

// @req UI-13
test("paradigm tokens follow the theme toggle: system dark, forced dark over a light system, forced light over a dark system", async ({ S }) => {
  const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  const { page, errors } = await open(S, "#overview?paradigm=matrix", { dark: true });
  assert.equal(await bg(page), "#020803", "system dark");
  await media(page, { dark: false });
  assert.equal(await bg(page), "#e8efe9", "system light");
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  assert.equal(await bg(page), "#020803", "forced dark");
  await media(page, { dark: true });
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  assert.equal(await bg(page), "#e8efe9", "forced light");
  assert.deepEqual(errors, []);
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  await page.close();
});

// @req DISC-6 BENCH-7
test("Scan now and Yes, run it each send one POST once confirmed, say so in a toast and read the view again (the network and the round stand in)", async ({ S }) => {
  const { page, errors, requests } = await open(S, "#improvements?pic=catalogue");
  const posted: string[] = [];
  for (const [tool, body] of [["wit_scan", { asked: 0 }], ["wit_bench_run", { round: 1 }]] as const)
    await page.route(`**/api/${tool}`, (r) => { posted.push(`${r.request().method()} ${tool} ${r.request().headers()["x-wit"]}`); return r.fulfill({ status: 200, body: JSON.stringify(body), contentType: "application/json" }); });
  await page.waitForSelector("#sum-improvements [data-act=scan-open]", { state: "attached" });
  const reads = () => requests.filter((u) => u.includes("/api/wit_discover?")).length;
  const before = reads();
  await page.click("#sum-improvements [data-act=scan-open]");
  await page.click("#scan-dlg button[value=scan]");
  await page.waitForFunction(() => document.getElementById("toast")?.textContent === "Scanned. Catalogue now includes what the registries list.", undefined, { timeout: 20_000 });
  await expect.poll(reads, { timeout: 20_000 }).toBeGreaterThan(before);
  await page.waitForSelector("#sum-improvements [data-act=scan-open]:not([disabled])", { state: "attached" });
  await page.waitForSelector("#sum-improvements [data-act=bench-open]", { state: "attached", timeout: 15_000 });
  await page.click("#sum-improvements [data-act=bench-open]");
  await page.click("#bench-dlg button[value=run]");
  await page.waitForFunction(() => document.getElementById("toast")?.textContent === "Benchmark round finished. Its results are below.", undefined, { timeout: 20_000 });
  await page.waitForSelector("#sum-improvements [data-act=bench-open]:not([disabled])", { state: "attached", timeout: 15_000 });
  assert.deepEqual(posted, ["POST wit_scan 1", "POST wit_bench_run 1"]);
  assert.deepEqual(errors, []);
  await page.close();
});
