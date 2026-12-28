/**
 * Practices' four Views (2.16 §1, what Setup was), on a project with every source of data
 * (test/sim/project.ts): the Views nav of links; By practice's net gain, rate line (saved only by
 * wit_rate_set's POST) and each card's own tools; a switch opening its toggle panel (overlaps, the
 * trade-off, Cancel and Escape changing nothing, Confirm switching it, focus kept, a status line, a
 * modal sheet on a phone); Tools' filters, scope tables, home items read-only and a phone's "Show all
 * n"; Machine's Pause live updates; old Setup, process, live and resources links landing with their own
 * notice, dismissed under wit-merge-notice-216; ⌘K "setup" landing on Tools.
 *
 * Run: npm run build && npx playwright test practices.spec
 */
import assert from "node:assert/strict";
import { simulate } from "../sim/project.ts";
import { axe, openPage, ready, settle, uiTest, type Page } from "./fixtures.ts";

const test = uiTest("wit-practices", { extra: (r, t) => simulate(r, t, "small") });
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());
const views = (page: Page) => page.$$eval('nav[aria-label="Practices views"] a', (l) => l.map((a) => [a.textContent!.trim(), a.getAttribute("aria-current"), a.getAttribute("href")]));

// @req PRAC-10 UI-35
test("Practices opens on By practice: a nav of four View links, the current one aria-current; the net gain names both sides; the rate line; each card's own tools and their cost", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices");
  await page.waitForSelector("#v-practices .pr-card", { state: "attached", timeout: 30_000 });
  assert.deepEqual(await views(page), [["By practice", "page", "#practices"], ["Tools", null, "#practices?pic=tools"], ["Products", null, "#practices?pic=products"], ["Machine", null, "#practices?pic=machine"]]);
  assert.equal(await page.$$eval('nav[aria-label="Practices views"] [aria-pressed]', (b) => b.length), 0, "links, not pressed buttons");
  const p = await page.evaluate(() => fetch("/api/wit_practices?range=7d").then((r) => r.json()));
  assert.equal(await page.$eval('#sum-practices [data-metric="practices.gain"] .num-label', (e) => e.textContent), "Gain in 7 days, net", "over the page's range");
  assert.match(await text(page, '#sum-practices [data-metric="practices.gain"]'), /gained ≈?\$[\d,.]+ \(task time × \$[\d,.]+\/h\), (spent ≈?\$[\d,.]+ waiting on |no waiting on their tools)/);
  assert.match(await text(page, ".pr-rate"), new RegExp(`Your time: \\$${p.rate.usdPerHour}/h${p.rate.isDefault ? " \\(default\\)" : ""} · Change`));
  assert.match(await text(page, "#v-practices .pr-card .pr-own"), /^Its own tools .*Its tools cost: /i);
  assert.equal(await page.$$eval("#v-practices .pr-group > h2", (h) => h.length) > 0, true, "groups under h2 headings");
  // Your rate, through the POST-only wit_rate_set: the page reads it back.
  await page.click(".pr-rate-d summary");
  await page.fill(".pr-rate-f input", "150");
  await page.click(".pr-rate-f button[type=submit]");
  await page.waitForFunction(() => /Your time: \$150\/h/.test(document.querySelector(".pr-rate")?.textContent ?? ""), undefined, { timeout: 20_000 });
  assert.equal((await page.evaluate(() => fetch("/api/wit_practices?range=7d").then((r) => r.json()))).rate.usdPerHour, 150, "saved, and wit_practices reads it");
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-38
test("a practice's switch opens its toggle panel first: what it overlaps with and the trade-off; Cancel and Escape change nothing and give focus back; Confirm switches it and says so", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices");
  const sw = '#v-practices .pr-card[data-id="tdd"] .pr-head .pr-sw';
  await page.waitForSelector(sw, { state: "attached", timeout: 30_000 });
  await settle(page);
  const was = await page.$eval(sw, (b) => b.getAttribute("aria-checked"));
  await page.click(sw);
  const panel = "#pr-panel-tdd";
  await page.waitForSelector(`${panel}[role=dialog][aria-modal=false]`, { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval(sw, (b) => [b.getAttribute("aria-expanded"), b.getAttribute("aria-controls")].join(" ")), "true pr-panel-tdd");
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.act), "practice-cancel", "focus starts on Cancel");
  assert.match(await text(page, panel), /It overlaps with \(\d\)[^]*Share a reviewer[^]*practice-tests/);
  assert.match(await text(page, panel), /The trade-off, if the next [^]* run like the last [^]*Waiting[^]*Task time[^]*Rework[^]*Cost[^]*Net/);
  assert.deepEqual(await axe(page), [], "the open panel");
  // Escape: nothing changed, the panel gone, focus on the switch.
  await page.keyboard.press("Escape");
  await page.waitForSelector(panel, { state: "detached" });
  assert.equal(await page.$eval(sw, (b) => b.getAttribute("aria-checked")), was);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "TDD");
  // Cancel: the same.
  await page.click(sw);
  await page.click(`${panel} [data-act=practice-cancel]`);
  await page.waitForSelector(panel, { state: "detached" });
  assert.equal(await page.$eval(sw, (b) => b.getAttribute("aria-checked")), was);
  // Confirm: switched, the status line says so, focus back on the switch.
  await page.click(sw);
  await page.click(`${panel} [data-act=practice-confirm]`);
  await page.waitForFunction(([s, w]) => document.querySelector(s!)?.getAttribute("aria-checked") !== w, [sw, was] as const, { timeout: 20_000 });
  assert.equal(await text(page, "#pr-status"), was === "true" ? "Switched off." : "Switched on.");
  assert.equal(await page.$("#pr-status[aria-live], #pr-status[role=status]") !== null, true);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-38
test("on a phone the toggle panel is a modal sheet", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices", { width: 360, height: 780 });
  const sw = '#v-practices .pr-card[data-id="plan"] .pr-head .pr-sw';
  await page.waitForSelector(sw, { state: "attached", timeout: 30_000 });
  await settle(page);
  await page.click(sw);
  await page.waitForSelector("#pr-panel-plan.sheet[role=dialog][aria-modal=true]", { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval("#pr-panel-plan", (e) => getComputedStyle(e).position), "fixed");
  assert.match(await text(page, "#pr-panel-plan"), /Both stop for approval[^]*Pulls against/);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#pr-panel-plan", { state: "detached" });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-39 UI-35
test("Tools: Needs a look, filters by kind and status with counts, three scope tables; a home item is read-only; on a phone selects and Show all n", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices?pic=tools");
  await page.waitForSelector(".pr-scope", { state: "attached", timeout: 30_000 });
  await settle(page);
  assert.deepEqual((await views(page)).map((v) => v[1]), [null, "page", null, null]);
  assert.deepEqual(await page.$$eval(".pr-scope > h2", (h) => h.map((x) => x.firstChild!.textContent!.trim())), ["Wit", "This project", "Home folder"]);
  assert.deepEqual(await page.$$eval('.pr-scope[data-group="wit"] thead th', (t) => t.map((x) => x.textContent)), ["On", "Name", "Kind", "Wit's usage check", "Runs", "p95", "Blocks (around)", "Skill hints", "Practice served", "Agent model fit"]);
  const kinds = await page.$$eval('.pr-filters [data-f=kind]:is(button)', (b) => b.map((x) => x.textContent!.trim()));
  assert.match(kinds.join(" | "), /^All \d+ \| Hooks \d+ \| Skills \d+ \| Agents \d+ \| Rules \d+ \| MCP & built-in \d+$/);
  // Hooks only.
  await page.click(".pr-filters button[data-f=kind][data-v=hook]");
  await page.waitForSelector(".pr-filters button[data-f=kind][data-v=hook][aria-pressed=true]", { state: "attached" });
  assert.deepEqual([...new Set(await page.$$eval(".pr-scope tbody tr", (r) => r.map((x) => x.children[2]!.textContent)))].filter((k) => k !== "hook"), []);
  // Home items: where to change them, never a switch.
  const home = await page.$$eval('.pr-scope[data-group="home"] tbody tr td:first-child', (t) => t.map((x) => x.textContent!.trim()));
  assert.ok(home.every((t) => /set in ~\/\.claude; change it there/.test(t)), home.join(" | "));
  assert.ok((await page.$$eval('.pr-scope tbody [role="switch"]', (s) => s.length)) > 0, "the switches are in the scope tables");
  assert.equal(await page.$$eval('.pr-scope[data-group="home"] [role="switch"]', (s) => s.length), 0, "a home item is never a switch");
  assert.equal(await page.$$eval('#v-prtools .it-group [role="switch"]', (s) => s.length), 0, "the list under the tables has none of its own");
  // The Timeline and the run-by-run tables moved here.
  await page.waitForSelector("#v-trace:not([hidden]) #h-tl", { state: "attached" });
  assert.deepEqual(await axe(page), []);
  // A phone: Kind and Status selects, card lists with Show all n.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.selectOption('select[data-act="pr-filter-sel"][data-f=kind]', "all");
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".pr-table")!).display === "none" && getComputedStyle(document.querySelector(".pr-cards")!).display !== "none");
  // Wit's own tools are more than three: the first three show, then "Show all n".
  const more = page.locator('[data-act=pr-show-all][data-g="wit"]');
  const id = (await more.getAttribute("aria-controls"))!;
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  assert.ok((await page.$$eval(`#${id} > li[hidden]`, (l) => l.length)) > 0);
  await more.click();
  await page.waitForFunction((i) => document.querySelector(`[aria-controls="${i}"]`)?.getAttribute("aria-expanded") === "true", id);
  assert.equal(await page.$$eval(`#${id} > li[hidden]`, (l) => l.length), 0);
  // And back to the first three.
  await page.locator('[data-act=pr-show-all][data-g="wit"]').click();
  await page.waitForFunction((i) => document.querySelector(`[aria-controls="${i}"]`)?.getAttribute("aria-expanded") === "false", id);
  assert.ok((await page.$$eval(`#${id} > li[hidden]`, (l) => l.length)) > 0);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-10 PRAC-39
test("a card's own tool that missed tasks says so and lists them, each linking to Tools narrowed to its session, keeping the page's range", async ({ S, context }) => {
  // The small sim has no miss on a practice's own tool: one is added to the server's own answer.
  await context.route((u) => u.pathname === "/api/wit_practices", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const id = body.tools.own.tdd ? "tdd" : Object.keys(body.tools.own).find((k) => body.tools.own[k].length) ?? "tdd";
    const tool = { name: "spec-runner", kind: "agent", group: "project", on: true, runs: 4, p95: null, blocks: 0, overrides: 0, matched: "name", warn: { code: "missed", reason: "missed 1 task", item: null }, misses: [{ session: "sess-miss", ts: 0 }] };
    body.tools.own[id] = [...(body.tools.own[id] ?? []), tool];
    await route.fulfill({ response: res, json: body });
  });
  const { page, errors } = await openPage(S, "#practices?range=30d");
  await page.waitForSelector("#v-practices .pr-missed summary", { state: "attached", timeout: 30_000 });
  assert.equal(await text(page, "#v-practices .pr-missed summary"), "See the 1 missed task →");
  const href = await page.$eval("#v-practices .pr-missed a", (a) => a.getAttribute("href")!);
  const q = new URLSearchParams(href.split("?")[1]);
  assert.deepEqual([href.split("?")[0], q.get("pic"), q.get("session"), q.get("range")], ["#practices", "tools", "sess-miss", "30d"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-39 UI-27
test("Machine: the resources, Test and Build command rows, and Pause live updates as a pressed toggle with no live region", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices?pic=machine");
  await page.waitForSelector(".mc-live", { state: "attached", timeout: 30_000 });
  assert.deepEqual(await page.$$eval("#mc-cmd-h ~ .ltbl tbody th", (t) => t.map((x) => x.textContent)), ["Test commands", "Build commands"]);
  assert.equal(await page.$eval("[data-act=machine-pause]", (b) => b.getAttribute("aria-pressed")), "false");
  await page.click("[data-act=machine-pause]");
  await page.waitForFunction(() => document.querySelector("[data-act=machine-pause]")?.getAttribute("aria-pressed") === "true");
  assert.match(await text(page, ".mc-live"), /paused/);
  assert.equal(await page.$$eval("#v-machine [aria-live]", (l) => l.length), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-39 UI-26
test("old #setup, #process and #live links land on Practices › Tools and #resources on Machine, each with its own notice; Dismiss writes wit-merge-notice-216 and the next old link lands without it", async ({ S }) => {
  for (const [from, pic, says] of [["setup", "tools", "You opened Setup; it's Practices › Tools now."], ["process", "tools", "You opened Setup; it's Practices › Tools now."], ["live", "tools", "You opened Setup's Running now; what's running is on Overview"], ["resources", "machine", "You opened Resources; it's Practices › Machine now."]] as const) {
    const page = await S.browser.newPage();
    await page.goto(`${S.base}#${from}`, { waitUntil: "domcontentloaded" });
    await ready(page, "practices");
    assert.match(await page.evaluate(() => location.hash), new RegExp(`^#practices\\?pic=${pic}`), from);
    await page.waitForSelector(".merge-notice", { state: "attached" });
    assert.ok((await text(page, ".merge-notice")).startsWith(says), from);
    assert.equal(await page.$eval(".merge-notice [data-act=merge-dismiss]", (b) => (b as HTMLElement).dataset.key), "wit-merge-notice-216");
    if (from === "resources") {
      await page.click(".merge-notice [data-act=merge-dismiss]");
      await page.waitForSelector(".merge-notice", { state: "detached" });
      assert.equal(await page.evaluate(() => localStorage.getItem("wit-merge-notice-216")), "1");
      await page.goto(`${S.base}#setup`, { waitUntil: "domcontentloaded" });
      await ready(page, "practices");
      await settle(page);
      assert.equal(await page.$(".merge-notice"), null, "dismissed: the next old link lands without it");
    }
    await page.close();
  }
});

// @req UI-10 UI-35
test("⌘K \"setup\" lands on Practices › Tools", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type("setup");
  await page.waitForFunction(() => /Tools/.test(document.querySelector("#pal li[aria-selected=true]")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.keyboard.press("Enter");
  // The first hit may be a Tools metric (Setup coverage): either way it lands on Practices › Tools.
  await page.waitForFunction(() => { const q = new URLSearchParams(location.hash.split("?")[1]); return location.hash.startsWith("#practices?") && q.get("pic") === "tools"; }, undefined, { timeout: 20_000 });
  assert.deepEqual(errors, []);
  await page.close();
});


// @req PRAC-10
test("Go to the card: a link naming a practice (item=<id>) scrolls to its card and focuses it; the headline's tool names link to their practice's card in every design", async ({ S, context }) => {
  // The small sim's practices net nothing: the server's own answer is given one tool whose waiting outweighs them.
  await context.route((u) => u.pathname === "/api/wit_practices", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.tools.net = { gainedUsd: 10, spentUsd: 60, netUsd: -50, spentOn: [{ name: "stop-checks", waitMs: 3_600_000, usd: 60, practices: ["coverage"] }] };
    await route.fulfill({ response: res, json: body });
  });
  const { page, errors } = await openPage(S, "#practices?item=coverage");
  await page.waitForFunction(() => document.activeElement?.id === "practice-coverage", undefined, { timeout: 30_000 });
  const box = await page.$eval("#practice-coverage", (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  assert.ok(box[0]! < box[2]! && box[1]! > 0, `the card is on screen: ${box}`);
  // The headline: "stop-checks" links to 100% coverage's card, and following it moves focus there.
  await page.goto(`${S.base}#practices?item=tdd`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.activeElement?.id === "practice-tdd", undefined, { timeout: 30_000 });
  const a = page.locator('#sum-practices .headline a', { hasText: "stop-checks" });
  const q = new URLSearchParams((await a.getAttribute("href"))!.split("?")[1]);
  assert.deepEqual([(await a.getAttribute("href"))!.split("?")[0], q.get("item")], ["#practices", "coverage"]);
  await a.click();
  await page.waitForFunction(() => document.activeElement?.id === "practice-coverage", undefined, { timeout: 20_000 });
  // Once: focus moved on and the page drawn again (the router's replay grouped by week) leaves it where it is.
  await page.click('#practice-router [data-act="practice-open"].pr-more');
  const week = page.locator('#practice-router [data-action="router-period"][data-path="week"]');
  await week.waitFor({ state: "visible", timeout: 20_000 });
  await week.click();
  await page.waitForSelector('#practice-router [data-action="router-period"][data-path="week"][aria-pressed="true"]', { state: "attached" });
  await settle(page);
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), "practice-coverage", "the jump isn't made again on the next draw");
  // Followed again after scrolling back up, the same link goes back to the card.
  await page.evaluate(() => scrollTo(0, 0));
  await a.click();
  await page.waitForFunction(() => document.activeElement?.id === "practice-coverage", undefined, { timeout: 20_000 });
  const again = await page.$eval("#practice-coverage", (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  assert.ok(again[0]! < again[2]! && again[1]! > 0, `the card is on screen again: ${again}`);
  // Left to the browser: the same link with a modifier or the middle button (a new tab or window), and a link to
  // the page's own hash that names no item. A listener on window, after the shell's, records whether the shell
  // took the click over, then cancels it so no tab opens.
  await page.evaluate(() => {
    const w = window as unknown as { prevented: boolean[] };
    w.prevented = [];
    addEventListener("click", (e) => { w.prevented.push(e.defaultPrevented); e.preventDefault(); });
    (document.activeElement as HTMLElement | null)?.blur();
  });
  for (const k of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    await a.evaluate((el, k) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...k })), k);
    await settle(page);
  }
  assert.deepEqual(await page.evaluate(() => (window as unknown as { prevented: boolean[] }).prevented), [false, false, false, false, false], "a modified or middle click is the browser's");
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), "practice-coverage", "a modified or middle click makes no jump");
  const plain = await page.$eval('nav[aria-label="Practices views"] a[aria-current]', (e) => (e as HTMLAnchorElement).hash);
  assert.ok(!new URLSearchParams(plain.split("?")[1]).get("item"), plain);
  await page.evaluate((h) => { location.hash = h; }, plain);
  await page.waitForFunction((h) => location.hash === h && [...document.querySelectorAll<HTMLAnchorElement>("a[href^='#']")].some((x) => x.hash === h), plain, { timeout: 20_000 });
  await settle(page);
  await page.evaluate(() => {
    (window as unknown as { prevented: boolean[] }).prevented = [];
    (document.activeElement as HTMLElement | null)?.blur();
    [...document.querySelectorAll<HTMLAnchorElement>("a[href^='#']")].find((x) => x.hash === location.hash)!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { prevented: boolean[] }).prevented), [false], "a link to the page's own hash naming no item is the browser's");
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), "practice-coverage", "and makes no jump");
  assert.deepEqual(errors, []);
  await page.close();
  for (const paradigm of ["samsara", "matrix"]) {
    const o = await openPage(S, "#practices", { paradigm });
    await o.page.waitForSelector('.headline a[href*="item=coverage"]', { state: "attached", timeout: 30_000 });
    assert.equal(await o.page.$eval('.headline a[href*="item=coverage"]', (e) => e.textContent), "stop-checks", paradigm);
    assert.deepEqual(o.errors, [], paradigm);
    await o.page.close();
  }
});

// @req PRAC-39 PRAC-23
test("Tools: each idle tool says for how long, the status filter counts Missed and Idle, Rules and MCP & built-in have their own kinds and tables, a tool Discover would remove is a candidate linking to Next, and the timed tools are charted by usage, speed and state", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices?pic=tools&range=30d");
  await page.waitForSelector(".pr-scope", { state: "attached", timeout: 30_000 });
  await settle(page);
  const statuses = await page.$$eval(".pr-scope tbody tr td:nth-child(4)", (t) => t.map((x) => x.textContent));
  assert.ok(statuses.includes("idle 30 days"), statuses.join(" | "));
  assert.ok(!statuses.includes("idle"), "every idle tool says for how long");
  const status = await page.$$eval('.pr-filters [data-f=status]:is(button)', (b) => b.map((x) => x.textContent!.trim()));
  assert.match(status.join(" | "), /^Any status \| Active \| Missed \d+ \| Idle \d+$/);
  // Rules: their own table, and the scope tables give way.
  await page.click(".pr-filters button[data-f=kind][data-v=rule]");
  await page.waitForSelector(".pr-filters button[data-f=kind][data-v=rule][aria-pressed=true]", { state: "attached" });
  assert.deepEqual(await page.$$eval(".pr-rules thead th", (t) => t.map((x) => x.textContent)), ["Rule", "Blocked (around)", "Warned", "Last"]);
  assert.ok((await page.$$eval(".pr-rules tbody tr", (r) => r.length)) > 0);
  assert.equal(await page.$$eval(".pr-scope, .pr-mcp", (s) => s.length), 0, "only the rules");
  // MCP & built-in: each tool with its kind, calls, p95 and status.
  await page.click(".pr-filters button[data-f=kind][data-v=tool]");
  await page.waitForSelector(".pr-mcp", { state: "attached" });
  assert.deepEqual(await page.$$eval(".pr-mcp thead th", (t) => t.map((x) => x.textContent)), ["Tool", "Kind", "Calls", "p95", "Status"]);
  const mcp = await page.$$eval(".pr-mcp tbody tr", (r) => r.map((x) => [x.children[0]!.textContent, x.children[1]!.textContent]));
  assert.ok(mcp.some(([n, k]) => n === "Read" && k === "built-in") && mcp.some(([n, k]) => n === "github" && k === "MCP"), JSON.stringify(mcp));
  // Back to all: the never-used skill Discover would remove is a candidate, linking to its row in Improvements › Next.
  await page.click(".pr-filters button[data-f=kind][data-v=all]");
  const cand = page.locator('.pr-scope tbody tr:has(button[data-name="never-used"]) .pr-cand a');
  await cand.waitFor({ state: "attached", timeout: 30_000 });
  const href = (await cand.getAttribute("href"))!;
  assert.deepEqual([href.split("?")[0], new URLSearchParams(href.split("?")[1]).get("pic"), new URLSearchParams(href.split("?")[1]).get("item")], ["#improvements", null, "remove:unused-skills"]);
  assert.match(await text(page, '.pr-scope tbody tr:has(button[data-name="never-used"]) .pr-cand'), /^candidate to remove/);
  // Usage, speed and effect: each timed tool, its state in the svg's label, a leader line to its label, the four shapes in the legend.
  const label = await page.$eval("#pr-usage svg[role=img]", (s) => s.getAttribute("aria-label")!);
  assert.match(label, /^Each tool by runs in 30 days \(across\) and p95 time \(up\), marked by its own state: /);
  assert.match(label, /reviewer \d+ runs, p95 [\d.]+ (ms|s|min|h), (good|needs a look|too early to judge|no practice)/);
  const marks = await page.$$eval("#pr-usage svg[role=img] .pr-pt", (p) => p.length);
  assert.ok(marks > 0);
  assert.equal(await page.$$eval("#pr-usage svg[role=img] line.pr-lead", (l) => l.length), marks, "each label set apart with a leader line");
  assert.deepEqual(await page.$$eval("#pr-usage .pr-legend .sd", (l) => l.map((x) => x.getAttribute("class"))), ["sd sd-good", "sd sd-warn", "sd sd-unknown", "sd sd-none"]);
  assert.deepEqual(await axe(page), []);
  // A phone: Only candidates to remove (n), a 44 px label; each card's switch has a 44 px hit area.
  await page.setViewportSize({ width: 360, height: 780 });
  const only = page.locator("label.pr-only");
  await only.waitFor({ state: "visible" });
  assert.match((await only.textContent())!.trim(), /^Only candidates to remove \(\d+\)$/);
  assert.ok((await only.boundingBox())!.height >= 44);
  const hit = await page.$eval('.pr-scope[data-group="project"] .pr-cards [role=switch]', (b) => {
    b.scrollIntoView({ block: "center" }); // elementFromPoint sees only the viewport
    const r = b.getBoundingClientRect();
    const at = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[role=switch]") === b;
    return [r.width, r.height, at(r.left + r.width / 2, r.top + r.height / 2 - 21), at(r.left + r.width / 2, r.top + r.height / 2 + 21)];
  });
  assert.deepEqual(hit.slice(2), [true, true], `a 44 px hit area around the ${hit[0]}×${hit[1]} track`);
  await only.click();
  await page.waitForFunction(() => [...document.querySelectorAll(".pr-cards > li")].filter((l) => (l as HTMLElement).checkVisibility()).every((l) => l.querySelector(".pr-cand")));
  assert.ok((await page.$$eval(".pr-cards > li", (l) => l.filter((x) => (x as HTMLElement).checkVisibility()).length)) > 0);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-39
test("a candidate to remove links to its row in Improvements › Next: followed, the row is scrolled to and focused, whatever kind Next was filtered to", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices?pic=tools&range=30d");
  const cand = page.locator('.pr-scope tbody tr:has(button[data-name="never-used"]) .pr-cand a');
  await cand.waitFor({ state: "attached", timeout: 30_000 });
  await cand.click();
  await page.waitForFunction(() => document.activeElement?.id === "next-remove:unused-skills", undefined, { timeout: 30_000 });
  const box = await page.$eval('[id="next-remove:unused-skills"]', (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  assert.ok(box[0]! < box[2]! && box[1]! > 0, `the row is on screen: ${box}`);
  // Next filtered to another kind first: the row is shown, not left hidden.
  const kind = await page.$$eval("#next-kinds [data-act=next-kind]", (b) => b.map((x) => (x as HTMLElement).dataset.kind).find((k) => k && k !== document.querySelector('[id="next-remove:unused-skills"]')!.getAttribute("data-kind")));
  await page.click(`#next-kinds [data-act=next-kind][data-kind="${kind}"]`);
  await page.waitForSelector('[id="next-remove:unused-skills"][hidden]', { state: "attached" });
  await page.goBack();
  await cand.waitFor({ state: "attached", timeout: 30_000 });
  await cand.click();
  await page.waitForFunction(() => document.activeElement?.id === "next-remove:unused-skills", undefined, { timeout: 30_000 });
  assert.equal(await page.$eval('[id="next-remove:unused-skills"]', (e) => e.hasAttribute("hidden")), false);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-13
test("below 640 px the View nav is one row that scrolls sideways, keeps the current View in view and fades only on a side with more Views", async ({ S }) => {
  // Matrix's Views are wider than a 360 px phone, so its nav overflows and scrolls.
  const { page, errors } = await openPage(S, "#practices?pic=machine", { width: 360, height: 780, paradigm: "matrix" });
  const nav = 'nav[aria-label="Practices views"]';
  await page.waitForSelector(`${nav} a[aria-current]`, { state: "attached", timeout: 30_000 });
  await settle(page);
  const read = () => page.$eval(nav, (n) => {
    const cs = getComputedStyle(n);
    const cur = n.querySelector("a[aria-current]")!.getBoundingClientRect();
    const box = n.getBoundingClientRect();
    return { x: cs.overflowX, wrap: cs.flexWrap, pad: cs.scrollPaddingInlineStart, over: n.scrollWidth > n.clientWidth, left: n.scrollLeft, inView: cur.left >= box.left - 1 && cur.right <= box.right + 1, cls: [n.classList.contains("more-l"), n.classList.contains("more-r")] };
  });
  const r = await read();
  assert.deepEqual([r.x, r.wrap], ["auto", "nowrap"]);
  assert.notEqual(r.pad, "auto", "scroll-padding keeps the current View clear of the fade");
  assert.ok(r.over, "the Views don't fit in one row here");
  assert.ok(r.left > 0 && r.inView, `the current View, the last, is scrolled into view (scrollLeft ${r.left})`);
  assert.deepEqual(r.cls, [true, false], "a fade on the left only: nothing more to the right");
  // Scrolled back to the start, the fade moves to the right.
  await page.$eval(nav, (n) => { n.scrollLeft = 0; });
  await page.waitForFunction((sel) => document.querySelector(sel)!.classList.contains("more-r"), nav, { timeout: 10_000 });
  assert.deepEqual((await read()).cls, [false, true]);
  assert.deepEqual(errors, []);
  await page.close();
});
