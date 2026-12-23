/**
 * The shell's own handlers that no feature spec reaches, end to end: Setup's timeline (hover, click,
 * Enter, the list, its ranges), coverage rows, the agent chips, the live sessions and feed, the drawer's
 * branch, the scope chip, the improvements' "see" and "explain", the hover tips, a ⌘K result clicked,
 * the folder dialog and its toast, error answers that aren't JSON, Setup's 5-second resource sample,
 * the page as a desktop-app (claude.ai) host page, a snapshot switching project with no server, and an
 * item's switch and an action's Copy that succeed (their toasts).
 * Each is checked against the tools' own answers where it shows a number. Seed: req-shell-ui-seed.ts,
 * plus a session busy in the last few minutes. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test shell-handlers
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { answersFor, apiQuiet, NOW, openPage, ready, settle, uiTest, watch, type Page, type Suite } from "./fixtures.ts";
import { claudeDir, claudeSession, MIN } from "./req-shell-seed.ts";
import { slug } from "../../src/core/paths.ts";
import { uiSeed } from "./req-shell-ui-seed.ts";

/** A session that ran in the last ten minutes, so the live panel lists it; its checker agent ends on a verdict. */
const BUSY = { id: "busy", branch: "feature/busy" };
/** A hook that once took 90 s and once over an hour, so times read in minutes and hours. */
const SLOW_MS = [90_000, 4_000_000];
function busySeed(root: string, tmp: string) {
  claudeSession(tmp, root, { id: BUSY.id, at: NOW - 3 * MIN, branch: BUSY.branch, usage: { input: 100, output: 50, read: 0, write: 0 }, prompts: ["tidy the parser", "review it"], calls: [{ name: "Skill", input: { skill: "ship-it" } }, { name: "Task", input: { subagent_type: "checker", description: "check", prompt: "review it" } }] });
  const sub = join(claudeDir(tmp, root), BUSY.id, "subagents");
  mkdirSync(sub, { recursive: true });
  const t = (s: number) => new Date(NOW - 2 * MIN + s * 1000).toISOString();
  writeFileSync(join(sub, "agent-b1.jsonl"), [
    { isSidechain: true, sessionId: BUSY.id, agentId: "b1", cwd: root, type: "user", timestamp: t(1), message: { role: "user", content: "review it" } },
    { isSidechain: true, sessionId: BUSY.id, agentId: "b1", cwd: root, type: "assistant", timestamp: t(9), message: { id: "b1-m", model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 300, output_tokens: 80 }, content: [{ type: "text", text: "Looks right.\nVERDICT: approve" }] } },
  ].map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(join(sub, "agent-b1.meta.json"), JSON.stringify({ agentType: "checker", description: "check", toolUseId: `${BUSY.id}-t1`, spawnDepth: 1, finished: true }));
  // Enough prompts that the router's table of every prompt pages them.
  claudeSession(tmp, root, { id: "many", at: NOW - 5 * 60 * MIN, usage: { input: 100, output: 20, read: 0, write: 0 }, prompts: Array.from({ length: 14 }, (_, i) => `rename helper ${i} in src/util.ts`) });
  appendFileSync(join(tmp, "data", "logs", slug(root), "runs.jsonl"), SLOW_MS.map((ms, i) => JSON.stringify({ ts: new Date(NOW - (90 - i * 10) * MIN).toISOString(), script: "slow", ms, exit: 0, event: "Stop", tool_use_id: `tu-slow-${i}`, session: "s1" })).join("\n") + "\n");
}
const test = uiTest("wit-handlers", { extra: (root, tmp) => { uiSeed(root, tmp); busySeed(root, tmp); } });

type Item = { summary: { runs: number } };
/** A failed read is the browser's own console line; the page's own errors are what count. */
const pageErrors = (errors: string[]) => errors.filter((e) => !/Failed to load resource/.test(e));

/** Waits for the drawer to show `name` (a `kind`) with its numbers loaded; the runs it shows. */
async function drawerFor(page: Page, kind: string, name: string): Promise<string> {
  await page.waitForFunction(([k, n]) => {
    const d = document.getElementById("drawer")!;
    return !d.hidden && document.getElementById("d-title")?.textContent === n && d.querySelector(".eyebrow")?.textContent?.startsWith(`${k} ·`) && !!d.querySelector(".stats");
  }, [kind, name] as const, { timeout: 20_000 });
  return page.$eval("#drawer .stats > div:first-child b", (b) => b.textContent!);
}
async function closeDrawer(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("drawer")!.hidden);
}
const hashParam = (page: Page, k: string) => page.evaluate((key) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(key), k);

// @req UI-2 UI-29
test("the timeline: hovering or focusing a bar says what ran, a click or Enter opens it, a list entry opens it, and its range buttons read that range", async ({ S }) => {
  const [reviewer, ship] = answersFor(S, [["wit_item", { kind: "agent", name: "reviewer" }], ["wit_item", { kind: "skill", name: "ship-it" }]]) as Item[];
  const { page, errors } = await openPage(S, "#setup?details=1");
  await page.waitForSelector("#tl-session option[value=nest]", { state: "attached" });
  await page.selectOption("#tl-session", "nest");
  const bar = page.locator("#tl rect.ev", { has: page.locator("title", { hasText: /^reviewer · / }) }).first();
  await bar.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  // Hover: the line under the chart names the run.
  await bar.hover();
  await expect(page.locator("#tl-tip b")).toHaveText("reviewer");
  assert.match(await page.$eval("#tl-tip", (t) => t.textContent!), /^reviewer · agent · /);
  // A click opens its drawer, with the item's own numbers.
  await bar.click();
  assert.equal(await drawerFor(page, "agent", "reviewer"), reviewer!.summary.runs.toLocaleString("en-US"));
  await closeDrawer(page);
  // Focus goes back to the bar; focused from elsewhere it says the same, and Enter opens it.
  assert.equal(await bar.evaluate((r) => r === document.activeElement), true);
  await page.locator("#refresh").focus();
  await page.locator("#tl-tip").evaluate((t) => { t.textContent = ""; });
  await bar.focus();
  await expect(page.locator("#tl-tip b")).toHaveText("reviewer");
  await page.keyboard.press("Enter");
  await drawerFor(page, "agent", "reviewer");
  await closeDrawer(page);
  // The same runs as a list: an entry opens its item.
  await page.locator("#v-setup details summary, .legacy details summary", { hasText: "The same runs as a list" }).first().click();
  await page.locator("#tl-list li", { has: page.locator(".k", { hasText: /^skill$/ }) }).filter({ hasText: "ship-it" }).first().click();
  assert.equal(await drawerFor(page, "skill", "ship-it"), ship!.summary.runs.toLocaleString("en-US"));
  await closeDrawer(page);
  // Today: read for that range, pressed, and kept for the next visit.
  const asked = page.waitForRequest((q) => q.url().includes("/api/wit_timeline") && new URL(q.url()).searchParams.get("range") === "today", { timeout: 20_000 });
  await page.click("#tl-ranges button[data-r=today]");
  await asked;
  await expect(page.locator("#tl-ranges button[data-r=today]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#tl-ranges button[data-r='1h']")).toHaveAttribute("aria-pressed", "false");
  assert.equal(await page.evaluate(() => localStorage.getItem("wit-tl-range")), "today");
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-2 UI-29
test("a coverage row opens its item by click or by Enter", async ({ S }) => {
  const [ship, stop] = answersFor(S, [["wit_item", { kind: "skill", name: "ship-it" }], ["wit_item", { kind: "hook", name: "stop-checks" }]]) as Item[];
  const { page, errors } = await openPage(S, "#setup?details=1");
  const row = (name: string) => page.locator("#cov tbody tr[data-n]", { has: page.locator("td:nth-child(2)", { hasText: new RegExp(`^${name}$`) }) });
  await row("ship-it").waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await row("ship-it").click();
  assert.equal(await drawerFor(page, "skill", "ship-it"), ship!.summary.runs.toLocaleString("en-US"));
  await closeDrawer(page);
  await row("stop-checks").focus();
  await page.keyboard.press("Enter");
  assert.equal(await drawerFor(page, "hook", "stop-checks"), stop!.summary.runs.toLocaleString("en-US"));
  await closeDrawer(page);
  // Focus goes back to the row it was opened from.
  assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /stop-checks/);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-29 UI-11 UI-1
test("an agent chip opens its runs; a run's branch narrows the page to that branch; the session chip in the scope bar clears its session; the agents table shows verdicts", async ({ S }) => {
  const [reviewer, agents] = answersFor(S, [["wit_item", { kind: "agent", name: "reviewer" }], ["wit_items", { kind: "agent" }]]) as [Item & { recent: { branch?: string }[] }, { name: string; verdicts: Record<string, number> }[]];
  const branch = reviewer.recent.find((r) => r.branch)!.branch!;
  const { page, errors } = await openPage(S, "#setup?details=1");
  const chip = page.locator("#tok-agents button", { hasText: /^reviewer$/ });
  await chip.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await chip.click();
  assert.equal(await drawerFor(page, "agent", "reviewer"), reviewer.summary.runs.toLocaleString("en-US"));
  await page.locator(`#drawer [data-branch="${branch}"]`).first().click();
  await page.waitForFunction((b) => new URLSearchParams(location.hash.split("?")[1]).get("branch") === b, branch, { timeout: 20_000 });
  assert.equal(await page.$eval("#drawer", (d) => (d as HTMLElement).hidden), true, "narrowing closes the drawer");
  await expect(page.locator("#branch")).toHaveValue(branch);
  await page.selectOption("#branch", "");
  // A session from the tokens list shows as a chip; the chip takes it away again.
  await page.locator("#tok-sessions button", { hasText: /^nest/ }).first().click();
  const sessionChip = page.locator("#scope button", { hasText: "session: nest" });
  await sessionChip.waitFor({ timeout: 20_000 });
  assert.equal(await sessionChip.getAttribute("title"), "Show every session again");
  await sessionChip.click();
  await page.waitForFunction(() => !new URLSearchParams(location.hash.split("?")[1]).get("session"), undefined, { timeout: 20_000 });
  await expect(page.locator("#scope button")).toHaveCount(0);
  // The agents table: verdicts per agent, "–" when none was counted.
  await page.click("#ttabs [data-k=agent]");
  await page.waitForSelector('#tbl tbody tr[data-name="reviewer"]', { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval("#tbl thead tr th:last-child", (th) => th.textContent), "Verdicts");
  assert.deepEqual(agents.find((a) => a.name === "checker")!.verdicts, { approve: 1 }, "the busy session's checker approved");
  assert.deepEqual(agents.find((a) => a.name === "reviewer")!.verdicts, {});
  await expect(page.locator('#tbl tbody tr[data-name="checker"] td:last-child')).toHaveText("approve 1");
  assert.equal(await page.$eval('#tbl tbody tr[data-name="reviewer"] td:last-child', (td) => td.textContent), "–");
  // A header sorts by its column, most first, and again the other way; Name sorts A to Z.
  await page.click("#tbl thead [data-sort=runs]");
  await expect(page.locator("#tbl thead th[aria-sort]")).toHaveText("Runs");
  const ascending = await page.$eval("#tbl thead th[aria-sort]", (t) => t.getAttribute("aria-sort"));
  const runs = await page.$$eval("#tbl tbody tr[data-name] td:nth-child(2)", (t) => t.map((x) => Number(x.textContent!.replace(/,/g, ""))));
  assert.deepEqual(runs, [...runs].sort((a, b) => (ascending === "ascending" ? a - b : b - a)));
  await page.click("#tbl thead [data-sort=name]");
  await expect(page.locator("#tbl thead th[aria-sort]")).toHaveAttribute("aria-sort", "ascending");
  const names = await page.$$eval("#tbl tbody tr[data-name]", (r) => r.map((x) => (x as HTMLElement).dataset.name!));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  // Verdicts and outcomes aren't sortable: their headers change nothing.
  const sorted = () => page.$$eval("#tbl thead th[aria-sort]", (t) => t.map((x) => [x.textContent, x.getAttribute("aria-sort")]));
  const order = () => page.$$eval("#tbl tbody tr[data-name]", (r) => r.map((x) => (x as HTMLElement).dataset.name));
  const [was, rows] = [await sorted(), await order()];
  await page.click("#tbl thead [data-sort=verdicts]");
  assert.deepEqual([await sorted(), await order()], [was, rows]);
  await page.click("#ttabs [data-k=hook]");
  await page.waitForSelector('#tbl tbody tr[data-name="fmt"]', { state: "attached", timeout: 20_000 });
  await settle(page);
  const [was2, rows2] = [await sorted(), await order()];
  await page.click("#tbl thead [data-sort=mix]");
  assert.deepEqual([await sorted(), await order()], [was2, rows2]);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-1 UI-29
test("the live panel: a session's name and branch each narrow the page; a feed entry opens its item by click or Enter", async ({ S }) => {
  const [live] = answersFor(S, [["wit_live", {}]]) as [{ sessions: { session: string; branch: string }[]; feed: { kind: string; name: string }[] }];
  assert.deepEqual(live.sessions.map((s) => [s.session, s.branch]), [[BUSY.id, BUSY.branch]]);
  const { page, errors } = await openPage(S, "#setup?details=1");
  const s = page.locator("#sessions button[data-s]", { hasText: BUSY.id });
  await s.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await s.click();
  await page.waitForFunction((id) => new URLSearchParams(location.hash.split("?")[1]).get("session") === id, BUSY.id, { timeout: 20_000 });
  await page.locator("#sessions button[data-b]", { hasText: BUSY.branch }).click();
  await page.waitForFunction((b) => new URLSearchParams(location.hash.split("?")[1]).get("branch") === b, BUSY.branch, { timeout: 20_000 });
  assert.equal(await hashParam(page, "session"), BUSY.id, "the branch adds to the session");
  // Back to everything: the feed lists every recent run.
  await page.goto(`${S.base}#setup?details=1`);
  await ready(page, "setup");
  const agent = page.locator("#feed li", { has: page.locator(".k", { hasText: /^agent$/ }) }).filter({ hasText: "reviewer" }).first();
  await agent.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await agent.click();
  await drawerFor(page, "agent", "reviewer");
  await closeDrawer(page);
  const skill = page.locator("#feed li", { has: page.locator(".k", { hasText: /^skill$/ }) }).filter({ hasText: "ship-it" }).first();
  await skill.focus();
  await page.keyboard.press("Enter");
  await drawerFor(page, "skill", "ship-it");
  await closeDrawer(page);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req IMPR-1 UI-29
test("an improvement's “See the data” opens the item it is about", async ({ S }) => {
  const [o] = answersFor(S, [["wit_overview", {}]]) as [{ improvements: { title: string; link?: { kind: string; name: string } }[] }];
  const imp = o.improvements.find((i) => i.link)!;
  const { page, errors } = await openPage(S, "#setup?details=1");
  const li = page.locator("#next li", { hasText: imp.title });
  await li.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await li.locator("[data-see]").click();
  await drawerFor(page, imp.link!.kind, imp.link!.name);
  // Without a desktop host there is no one to ask: no Explain.
  assert.equal(await li.locator("[data-explain]").count(), 0);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-31
test("a chart mark's tip follows the pointer and the keyboard focus, and hides off the marks", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?pic=tests&details=1");
  const mark = page.locator("#main [data-tip]").first();
  await mark.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  const text = (await mark.getAttribute("data-tip"))!;
  await mark.hover({ force: true });
  await expect(page.locator("#tip")).toBeVisible();
  await expect(page.locator("#tip")).toHaveText(text);
  // Beside the pointer, never off the screen.
  const box = (await page.locator("#tip").boundingBox())!;
  assert.ok(box.x >= 8 && box.y >= 8 && box.x + box.width <= 1440 - 8 + 0.5, JSON.stringify(box));
  await page.mouse.move(2, 2);
  await expect(page.locator("#tip")).toBeHidden();
  // A focusable mark shows its tip when it gets focus; focus elsewhere hides it.
  const focusable = page.locator("#main [data-tip][tabindex]").first();
  if (await focusable.count()) {
    await focusable.focus();
    await expect(page.locator("#tip")).toHaveText((await focusable.getAttribute("data-tip"))!);
    await page.locator("#refresh").focus();
    await expect(page.locator("#tip")).toBeHidden();
  }
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-10
test("⌘K: clicking a result goes there, a hook opening its drawer", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await apiQuiet(watch(page));
  await page.keyboard.press("Control+k");
  await expect(page.locator("#pal")).toBeVisible();
  await page.fill("#pal-q", "fmt");
  const hit = page.locator("#pal-res li[data-i]", { has: page.locator("b", { hasText: /^fmt$/ }) }).first();
  await hit.click();
  await expect(page.locator("#pal")).toBeHidden();
  await drawerFor(page, "hook", "fmt");
  assert.equal(await hashParam(page, "details"), "1");
  assert.match(await page.evaluate(() => location.hash), /^#setup/);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-19 UI-33 UI-12
test("the folder dialog: none chosen says so in a toast that goes after 6 s; a failure, JSON or not, shows in the switcher", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  const answers: { status: number; body: string }[] = [{ status: 200, body: "{}" }, { status: 500, body: "<html>proxy down</html>" }, { status: 400, body: JSON.stringify({ error: "No folder dialog on this machine." }) }];
  const posted: string[] = [];
  await page.route("**/api/wit_pick_folder", (r) => {
    posted.push(r.request().method());
    const a = answers.shift()!;
    return r.fulfill({ status: a.status, body: a.body, contentType: a.body.startsWith("{") ? "application/json" : "text/html" });
  });
  await page.click("#proj-switch");
  const pick = page.locator("#proj-dlg [data-act=proj-pick]");
  await pick.waitFor({ timeout: 20_000 });
  await pick.click();
  await expect(page.locator("#toast")).toHaveText("No folder chosen.");
  await expect(page.locator("#toast")).toBeVisible();
  const shown = Date.now();
  await expect(page.locator("#toast")).toBeHidden({ timeout: 10_000 });
  assert.ok(Date.now() - shown >= 4_500, "it stays up for about 6 s");
  // Not JSON: the status.
  if (!(await page.locator("#proj-dlg").evaluate((d) => (d as HTMLDialogElement).open))) await page.click("#proj-switch");
  await page.locator("#proj-dlg [data-act=proj-pick]").click();
  await expect(page.locator("#proj-dlg .err")).toHaveText("HTTP 500");
  // JSON: the server's own words.
  await page.locator("#proj-dlg [data-act=proj-pick]").click();
  await expect(page.locator("#proj-dlg .err")).toHaveText("No folder dialog on this machine.");
  assert.deepEqual(posted, ["POST", "POST", "POST"]);
  assert.equal(await hashParam(page, "project"), null, "nothing switched");
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req CMP-8 UI-12
test("Compare says when the server failed: its own words, or the status when the answer isn't JSON", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  const answers = [{ status: 500, body: "<html>gateway</html>" }, { status: 400, body: JSON.stringify({ error: "Unknown product: nope." }) }];
  await page.route("**/api/wit_compare?**", (r) => {
    const a = answers.length > 1 ? answers.shift()! : answers[0]!;
    return r.fulfill({ status: a.status, body: a.body, contentType: a.body.startsWith("{") ? "application/json" : "text/html" });
  });
  await page.goto(`${S.base}#overview?compare=products:`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview");
  await expect(page.locator("#drawer .err")).toHaveText("HTTP 500", { timeout: 20_000 });
  await page.click("#drawer [data-act=compare-mode][data-mode=tool]");
  await expect(page.locator("#drawer .err")).toHaveText("Unknown product: nope.", { timeout: 20_000 });
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req UI-19 UI-12
test("with the project list and inventory both failing, the page still opens and names its project from the overview", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.route(/\/api\/wit_(projects|inventory)\?/, (r) => r.fulfill({ status: 500, body: "{}", contentType: "application/json" }));
  await page.goto(`${S.base}#overview`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview");
  await expect(page.locator("#proj-switch")).toHaveAttribute("title", S.root, { timeout: 20_000 });
  assert.match(await page.title(), /^Overview · proj · Wit$/);
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req UI-27
test("Setup samples resource use every 5 s while its details are open", async ({ S }) => {
  const { page, errors, requests } = await openPage(S, "#setup?details=1");
  const reads = () => requests.filter((u) => u.includes("/api/wit_resources")).length;
  const before = reads();
  await page.waitForTimeout(11_000);
  assert.ok(reads() - before >= 2, `${reads() - before} reads in 11 s`);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

/** Makes the page a desktop-app host page: window.claude.use gives MCP (over Wit's own /api) and sampling. */
async function asHost(page: Page, o: { approval?: boolean; mcp?: boolean; sample?: boolean; fail?: string } = {}) {
  await page.addInitScript((opts) => {
    const w = window as any;
    w.__asked = [];
    w.__inputs = [];
    w.__approved = !opts.approval;
    w.__sampleMode = "ok";
    w.claude = {
      use: async (k: string) => {
        if (k === "mcp") {
          if (opts.mcp === false) return null;
          return {
            callTool: async (_server: string, tool: string, input: Record<string, unknown>) => {
              w.__asked.push(tool);
              w.__inputs.push([tool, input]);
              if (opts.fail) throw { code: opts.fail };
              if (!w.__approved) throw { code: "approval_required" };
              // The Coach's feedback is one of MCP's few write tools: Wit's own server takes it only as a POST.
              const write = tool === "wit_prompt_feedback" || tool === "wit_model_feedback";
              const qs = new URLSearchParams();
              for (const [a, b] of Object.entries(input ?? {})) if (b != null && b !== "") qs.set(a, String(b));
              const r = write
                ? await fetch(`/api/${tool}`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify(input) })
                : await fetch(`/api/${tool}?${qs}`);
              const body = await r.json();
              if (!r.ok) throw { code: "tool_error", message: body.error };
              return { payload: body };
            },
          };
        }
        if (k === "sample") {
          if (opts.sample === false) throw new Error("no sampling here");
          return async (prompt: string, { onText }: { onText: (t: { text: string }) => void }) => {
            w.__prompt = prompt;
            if (w.__sampleMode !== "ok") throw { code: w.__sampleMode };
            onText({ text: "Because…" });
            return { text: "Because Wit can count verdicts then." };
          };
        }
        return null;
      },
    };
  }, o);
}

// @req UI-32 UI-3
test("as a desktop-app page: the numbers come over MCP, Refresh reads them again, and Explain asks Claude why an improvement matters, saying why when it can't", async ({ S }) => {
  const [o] = answersFor(S, [["wit_overview", {}]]) as [{ improvements: { title: string; evidence: string }[]; kpis: { hookRuns: number } }];
  const page = await S.browser.newPage();
  const w = watch(page);
  await asHost(page);
  await page.goto(`${S.base}#setup?details=1`, { waitUntil: "domcontentloaded" });
  await ready(page, "setup");
  // Over MCP, not the page's own server stream.
  assert.ok(!w.requests.some((u) => u.includes("/api/stream")), "no live stream in the desktop app");
  assert.ok((await page.evaluate(() => (window as any).__asked as string[])).includes("wit_overview"));
  await expect(page.locator("#kpis .kpi", { hasText: "Hook runs" }).locator("b")).toHaveText(String(o.kpis.hookRuns), { timeout: 20_000 });
  // Refresh: everything read again now.
  const n = await page.evaluate(() => (window as any).__asked.length as number);
  await page.click("#refresh");
  await page.waitForFunction((k) => (window as any).__asked.length > k, n, { timeout: 20_000 });
  // Explain: the improvement, its evidence and this project's numbers go to Claude; its answer streams in.
  const imp = o.improvements[0]!;
  const li = page.locator("#next li", { hasText: imp.title });
  await li.locator("[data-explain]").click();
  await expect(li.locator(".why")).toHaveText("Because Wit can count verdicts then.");
  const prompt = await page.evaluate(() => (window as any).__prompt as string);
  assert.ok(prompt.includes(`Improvement: ${imp.title}`) && prompt.includes(`Evidence: ${imp.evidence}`), prompt);
  assert.ok(prompt.includes(`${o.kpis.hookRuns} hook runs`), prompt);
  assert.equal(await li.locator("[data-explain]").isDisabled(), false, "ready to ask again");
  for (const [mode, says] of [["not_granted", "Explanations need your OK for this page to ask Claude."], ["rate_limited", "Too many requests just now; try again in a minute."], ["overloaded", "Couldn't get an explanation this time."]]) {
    await page.evaluate((m) => { (window as any).__sampleMode = m; }, mode);
    await li.locator("[data-explain]").click();
    await expect(li.locator(".why")).toHaveText(says!);
    assert.equal(await li.locator(".why").count(), 1, "one answer box");
  }
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req UI-32 UI-12
test("as a desktop-app page: until the person allows it the page asks, and Allow loads everything; without MCP it says where to open it; without sampling there is no Explain", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await asHost(page, { approval: true, sample: false });
  await page.goto(`${S.base}#setup?details=1`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#needs-ok")).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { (window as any).__approved = true; });
  await page.click("#allow");
  await expect(page.locator("#needs-ok")).toBeHidden({ timeout: 20_000 });
  await ready(page, "setup");
  await expect(page.locator("#feed li").first()).toBeAttached({ timeout: 20_000 });
  await page.waitForSelector("#next li [data-see]", { state: "attached", timeout: 20_000 });
  assert.equal(await page.locator("#next [data-explain]").count(), 0);
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
  const none = await S.browser.newPage();
  const w2 = watch(none);
  await asHost(none, { mcp: false });
  await none.goto(`${S.base}#overview`, { waitUntil: "domcontentloaded" });
  await expect(none.locator("#nohost")).toBeVisible({ timeout: 20_000 });
  await expect(none.locator("#nohost-why")).toHaveText("This view can't reach servers on your machine here. Open the page in the Claude desktop app, or run Wit and open its own page.");
  assert.deepEqual(pageErrors(w2.errors), []);
  await none.close();
});

// @req UI-32 UI-12
test("as a desktop-app page that can't reach Wit, it says why: the server isn't connected, or servers on this Mac are out of reach here", async ({ S }) => {
  for (const [code, says] of [
    ["server_not_connected", "The wit server isn't reachable from here. Start it in your project (npx github:niiashikwei/wit) and open the address it prints, or add it to the Claude desktop app."],
    ["not_granted", "This view can't reach servers on your Mac here. Open the page in the Claude desktop app."],
    ["capability_removed", "This view can't reach servers on your Mac here. Open the page in the Claude desktop app."],
  ] as const) {
    const page = await S.browser.newPage();
    const w = watch(page);
    await asHost(page, { fail: code });
    await page.goto(`${S.base}#overview`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#nohost")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#nohost-why")).toHaveText(says);
    assert.deepEqual(pageErrors(w.errors), [], code);
    await page.close();
  }
});

// @req UI-32 COACH-11
test("as a desktop-app page, “this tip is wrong” goes over MCP, and the card shows the tip set aside", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await asHost(page);
  await page.goto(`${S.base}#coach?details=1`, { waitUntil: "domcontentloaded" });
  await ready(page, "coach");
  const opens = page.locator("#v-coach [data-act=coach-open]");
  await opens.first().waitFor({ state: "attached", timeout: 20_000 });
  // The first prompt whose card has a gap to call wrong.
  let wrong = page.locator("#coach-card [data-act=coach-wrong]");
  for (let i = 0; i < (await opens.count()) && !(await wrong.count()); i++) {
    await opens.nth(i).click();
    await page.waitForSelector("#coach-card", { timeout: 20_000 });
    await settle(page);
    wrong = page.locator("#coach-card [data-act=coach-wrong]");
  }
  assert.ok(await wrong.count(), "a card with a gap");
  const [session, at, skill] = [await wrong.getAttribute("data-session"), await wrong.getAttribute("data-at"), await wrong.getAttribute("data-skill")];
  await wrong.click();
  await page.waitForFunction(() => ((window as any).__asked as string[]).includes("wit_prompt_feedback"), undefined, { timeout: 20_000 });
  const sent = await page.evaluate(() => ((window as any).__inputs as [string, Record<string, unknown>][]).find(([t]) => t === "wit_prompt_feedback")![1]);
  assert.deepEqual(sent, { session, at: Number(at), skill });
  assert.ok(!w.requests.some((u) => u.includes("/api/stream")));
  await expect(page.locator("#coach-card [data-act=coach-wrong]")).toHaveCount(0, { timeout: 20_000 });
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

/** `wit export` for the seeded project under the frozen clock; the file's path. */
function exportSnapshot(S: Suite): string {
  const out = join(S.tmp, "handlers-snap.html");
  execFileSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "clock.ts"), join(import.meta.dirname, "..", "..", "src", "surfaces", "cli.ts"), "export", "--out", out, "--project", S.root], { env: S.env, cwd: S.root });
  return out;
}

// @req UI-19 UI-28
test("a snapshot opened on another project's link switches back to its own from Matrix's Construct, asking no server", async ({ S }) => {
  const file = exportSnapshot(S);
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.goto(`file://${file}#cost?alt=l0&paradigm=matrix&project=${encodeURIComponent("/elsewhere/other")}`, { waitUntil: "domcontentloaded" });
  const go = page.locator(`.mx-go[data-mx-project="${S.root}"]`);
  await go.waitFor({ state: "attached", timeout: 20_000 });
  await go.evaluate((b) => (b as HTMLElement).click());
  await expect(page.locator("#toast")).toHaveText("Now showing proj.", { timeout: 20_000 });
  await page.waitForFunction((root) => document.getElementById("proj-switch")?.getAttribute("title") === root, S.root);
  assert.deepEqual(w.requests.filter((u) => !u.startsWith("file://") && !u.startsWith("data:")), [], "the snapshot asks no server");
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req SNAP-1 ACT-11 PRAC-11
test("a snapshot offers no change: no Apply or Dismiss, its switches are off and say where to switch them, and no Start fresh", async ({ S }) => {
  const file = exportSnapshot(S);
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.goto(`file://${file}#improvements?details=1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#v-improvements .acts li", { state: "attached", timeout: 20_000 });
  assert.equal(await page.locator("#v-improvements [data-act=action-apply], #v-improvements [data-act=action-dismiss], #v-improvements [data-act=action-undo]").count(), 0, "nothing to apply in a snapshot");
  await page.goto(`file://${file}#practices`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#v-practices .pr-sw", { state: "attached", timeout: 20_000 });
  assert.deepEqual([...new Set(await page.$$eval("#v-practices .pr-sw", (l) => l.map((b) => (b as HTMLButtonElement).disabled)))], [true], "every switch is off");
  await expect(page.locator("#v-practices").getByText("Open the dashboard with wit serve to switch practices on or off.")).toBeVisible();
  assert.equal(await page.locator("#v-practices [data-act=practice-score]").count(), 0, "no Score SOLID now: a snapshot can't run the judge");
  await page.goto(`file://${file}#coach?details=1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#v-coach [data-act=coach-open]", { state: "attached", timeout: 20_000 });
  assert.equal(await page.locator("#v-coach [data-act=coach-reset]").count(), 0, "no Start fresh");
  await expect(page.locator("#v-coach").getByText("wit prompts reset")).toBeVisible();
  assert.deepEqual(w.requests.filter((u) => !u.startsWith("file://") && !u.startsWith("data:")), [], "the snapshot asks no server");
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req COACH-7 UI-12
test("Start fresh that the server refuses says why, and the Coach keeps its prompts", async ({ S }) => {
  const { page, errors } = await openPage(S, "#coach?details=1");
  await page.route("**/api/wit_prompts_reset", (r) => r.fulfill({ status: 409, body: JSON.stringify({ error: "The store is busy; try again." }), contentType: "application/json" }));
  const prompts = await page.locator("#v-coach [data-act=coach-open]").count();
  assert.ok(prompts > 0);
  await page.click("#v-coach [data-act=coach-reset]");
  await expect(page.locator("#reset-dlg")).toBeVisible();
  await page.click("#reset-dlg button[value=reset]");
  await expect(page.locator("#toast")).toHaveText("The store is busy; try again.", { timeout: 20_000 });
  assert.equal(await page.locator("#v-coach [data-act=coach-open]").count(), prompts, "nothing was reset");
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-1
test("a time past a minute reads in minutes, past an hour in hours to one decimal, as in every other view", async ({ S }) => {
  const [hooks] = answersFor(S, [["wit_items", { kind: "hook" }]]) as [{ name: string; runs: number; p50: number; p95: number; max: number; totalMs: number }[]];
  const slow = hooks.find((h) => h.name === "slow")!;
  assert.deepEqual([slow.runs, slow.max, slow.totalMs], [2, 4_000_000, 4_090_000]);
  const { page, errors } = await openPage(S, "#setup?details=1");
  const row = page.locator('#tbl tbody tr[data-name="slow"]');
  await row.waitFor({ state: "attached", timeout: 20_000 });
  const cells = await row.locator("td").allTextContents();
  assert.deepEqual([slow.p50, slow.p95], [90_000, 4_000_000]);
  assert.deepEqual(cells.slice(0, 6), ["slow", "2", "2 min", "1.1 h", "1.1 h", "1.1 h"]);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req UI-29 UI-12
test("a drawer whose item can't be read says why: the server's error, or that Wit can't be reached", async ({ S }) => {
  const { page, errors } = await openPage(S, "#setup?details=1");
  const row = page.locator('#tbl tbody tr[data-name="fmt"]');
  await row.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await page.route("**/api/wit_item?**", (r) => r.fulfill({ status: 404, body: JSON.stringify({ error: "No hook named fmt in this range." }), contentType: "application/json" }));
  await row.click();
  await expect(page.locator("#drawer .meta").first()).toHaveText("The server answered with an error: No hook named fmt in this range.", { timeout: 20_000 });
  assert.equal(await page.$eval("#d-title", (h) => h.textContent), "fmt");
  await closeDrawer(page);
  await page.unroute("**/api/wit_item?**");
  await page.route("**/api/wit_item?**", (r) => r.abort("connectionrefused"));
  await row.click();
  await expect(page.locator("#drawer .meta").first()).toHaveText("Couldn't load this item. Check the page is open in the Claude desktop app, or that Wit is running.", { timeout: 20_000 });
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req CMP-8
test("Compare asked the question it shows reads it again, keeping its link", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.goto(`${S.base}#overview?compare=products:`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview");
  const same = "#drawer [data-act=compare-mode][data-mode=products][aria-pressed=true]";
  await page.waitForSelector(same, { timeout: 20_000 });
  await apiQuiet(w);
  const asked = () => w.requests.filter((u) => u.includes("/api/wit_compare?")).length;
  const [n, link] = [asked(), await page.evaluate(() => location.hash)];
  // The question already asked, asked again: the link stays, the answer is read again.
  await page.click(same);
  await expect.poll(asked, { timeout: 20_000 }).toBe(n + 1);
  assert.equal(await page.evaluate(() => location.hash), link);
  await expect(page.locator("#drawer")).toBeVisible();
  assert.deepEqual(pageErrors(w.errors), []);
  await page.close();
});

// @req PRAC-26 PRAC-14 UI-12
test("Practices: a switch, the all-switch, an item's switch, the router's switch and Score now that the server refuses each say why in place", async ({ S }) => {
  const { page, errors } = await openPage(S, "#practices");
  await page.waitForSelector("#v-practices [data-act=practice-toggle]:not([disabled])", { state: "attached", timeout: 20_000 });
  await settle(page);
  const refuse = (tool: string, error: string) => page.route(`**/api/${tool}`, (r) => r.fulfill({ status: 409, body: JSON.stringify({ error }), contentType: "application/json" }));
  await refuse("wit_practice_toggle", "That practice's file changed; reload.");
  await refuse("wit_practices_all", "Settings are read-only.");
  await refuse("wit_item_toggle", "That item is locked by a rule.");
  await refuse("wit_router_toggle", "The router can't start here.");
  await refuse("wit_practice_score", "Nothing to score yet.");
  const err = page.locator("#err-practices");
  // Score now is inside the SOLID card: open it.
  await page.locator("#v-practices article:has([data-act=practice-score]) [data-act=practice-open]").first().click();
  for (const [sel, says] of [
    ["#v-practices [data-act=practice-toggle]:not([disabled])", "That practice's file changed; reload."],
    ["#v-practices [data-act=practice-all]:not([disabled])", "Settings are read-only."],
    ["#v-practices [data-act=item-toggle]:not([disabled])", "That item is locked by a rule."],
    ["#v-practices [data-act=practice-score]", "Nothing to score yet."],
  ] as const) {
    await page.locator(sel).first().click();
    await expect(err).toHaveText(`The server answered with an error: ${says}`, { timeout: 20_000 });
  }
  await page.locator("#v-practices [data-act=router-toggle]:not([disabled])").first().click();
  await expect(page.locator("#err-router")).toHaveText("The server answered with an error: The router can't start here.", { timeout: 20_000 });
  // Scoring is over: its button is back.
  await expect(page.locator("#v-practices [data-act=practice-score]")).toHaveText("Score SOLID now");
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req PRAC-23 PRAC-25
test("an item's switch that the server takes says so in a toast, that it takes effect in the next session, and switching it back undoes it", async ({ S }) => {
  const settings = join(S.root, ".claude", "settings.json");
  const bytes = readFileSync(settings, "utf8");
  const { page, errors } = await openPage(S, "#practices");
  const sw = '#v-practices .it-group[data-group=project] [data-act=item-toggle][data-id^="skill:"]:not([disabled])';
  await page.waitForSelector(sw, { state: "attached", timeout: 20_000 });
  await settle(page);
  const id = (await page.locator(sw).first().getAttribute("data-id"))!;
  const mine = page.locator(`#v-practices [data-act=item-toggle][data-id="${id}"]`);
  for (const [word, checked] of [["Off", "false"], ["On", "true"]] as const) {
    await mine.click();
    await expect(page.locator("#toast")).toHaveText(`${word} for this project; takes effect in your next session. Switch it back to undo.`, { timeout: 20_000 });
    await expect(mine).toHaveAttribute("aria-checked", checked, { timeout: 20_000 });
  }
  assert.equal(readFileSync(settings, "utf8"), bytes, "switched back, the project's settings are as they were");
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req ACT-7
test("an action's Copy puts its snippet on the clipboard and says Copied.", async ({ S, context }) => {
  // This seed's actions are all Apply or Practise: the server's own answer, with one of them made a
  // plugin agent's Copy (the shape actions.ts gives it; which findings become a Copy is unit-tested).
  const snippet = "model: haiku";
  await context.route((u) => u.pathname === "/api/wit_actions", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { actions: Record<string, unknown>[] };
    assert.ok(body.actions.length > 0, "the seed has an action to turn into a Copy");
    body.actions[0] = { ...body.actions[0], id: "agent-model-scout", kind: "agent-model", what: "Run scout on Haiku", do: "copy", change: null, snippet, tip: null };
    await route.fulfill({ response: res, json: body });
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(S.base).origin });
  const { page, errors } = await openPage(S, "#improvements?details=1");
  const btn = page.locator('#v-improvements [data-act=action-copy][data-id="agent-model-scout"]');
  await btn.waitFor({ timeout: 20_000 });
  await settle(page);
  await btn.click();
  await expect(page.locator("#toast")).toHaveText("Copied.", { timeout: 20_000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), snippet);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req BUD-5 UI-12
test("a budget the server refuses says why in a toast", async ({ S }) => {
  const { page, errors } = await openPage(S, "#cost");
  await page.waitForSelector("#bud-amt", { state: "attached", timeout: 20_000 });
  await page.route("**/api/wit_budget_set", (r) => r.fulfill({ status: 400, body: JSON.stringify({ error: "A budget is a positive number of dollars." }), contentType: "application/json" }));
  await page.fill("#bud-amt", "5");
  await page.click("[data-act=budget-set]");
  await expect(page.locator("#toast")).toHaveText("A budget is a positive number of dollars.", { timeout: 20_000 });
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req COACH-8 UI-12
test("the judge that fails says why on the prompt's card, and its button comes back", async ({ S }) => {
  const { page, errors } = await openPage(S, "#coach?details=1");
  await page.route("**/api/wit_prompt_judge", (r) => r.fulfill({ status: 500, body: JSON.stringify({ error: "claude -p isn't installed." }), contentType: "application/json" }));
  await page.locator("#v-coach [data-act=coach-open]").first().click();
  const judge = page.locator("#coach-card [data-act=coach-judge]");
  await judge.waitFor({ timeout: 20_000 });
  await judge.click();
  await expect(page.locator("#v-coach")).toContainText("claude -p isn't installed.", { timeout: 20_000 });
  await expect(page.locator("#coach-card [data-act=coach-judge]")).toBeVisible();
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req QUAL-3 FLOW-1
test("a DORA tile on Overview's scorecard opens Flow's delivery details", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview?details=1");
  const tile = page.locator("#v-health [data-action=tab]").first();
  await tile.waitFor({ state: "attached", timeout: 20_000 });
  await settle(page);
  await tile.click();
  await page.waitForFunction(() => location.hash.startsWith("#flow") && new URLSearchParams(location.hash.split("?")[1]).get("details") === "1", undefined, { timeout: 20_000 });
  await expect(page.locator("#det-flow")).toBeVisible();
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});

// @req ROUTE-10
test("the router's table of every prompt shows 25 at first and the rest on asking", async ({ S }) => {
  const [r] = answersFor(S, [["wit_router", {}]]) as [{ rows: unknown[] }];
  const { page, errors } = await openPage(S, "#practices");
  const card = page.locator('#v-practices article[data-id="router"]');
  await card.waitFor({ state: "attached", timeout: 20_000 });
  const more = card.locator("[data-action=router-more]");
  await more.waitFor({ state: "attached", timeout: 20_000 });
  // The card opens from its header.
  if (!(await more.isVisible())) await card.locator("[data-act=practice-open]").first().click();
  await more.waitFor({ timeout: 20_000 });
  const rows = card.locator(".ltbl tbody tr");
  assert.equal(await rows.count(), 25);
  const label = (await more.textContent())!;
  const m = /^Show (\d+) more \((\d+) left\)$/.exec(label)!;
  assert.ok(m, label);
  await more.click();
  await expect(rows).toHaveCount(25 + Number(m[1]));
  assert.equal(25 + Number(m[2]), r.rows.length, "every prompt the router replayed");
  await expect(more).toHaveCount(0);
  assert.deepEqual(pageErrors(errors), []);
  await page.close();
});
