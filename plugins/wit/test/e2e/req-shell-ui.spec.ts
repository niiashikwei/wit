/**
 * The shell's Setup tables, timeline and coverage, its loading, error and empty states, the range,
 * the designs and the offline snapshot, end to end (UI-1, UI-2, UI-4, UI-12, UI-21, UX-5, SNAP-2,
 * SNAP-4), against the tools' answers computed apart under the same frozen clock and store.
 * Seed: req-shell-ui-seed.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-shell-ui
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { VIEWS as VIEW_DEFS } from "../../web/src/nav.js";
import { fmtMs } from "../../web/src/format.js";
import { answersFor, openPage, ready, settle, uiTest, watch, type Page, type Suite } from "./fixtures.ts";
import { HOOK_MS, STOP_PROMPT, uiSeed } from "./req-shell-ui-seed.ts";

const test = uiTest("wit-req-ui", { extra: uiSeed });
const COST_TOOLS: string[] = (VIEW_DEFS as { key: string; tools: string[] }[]).find((v) => v.key === "cost")!.tools;

type Overview = { kpis: { processMs: number; hookRuns: number; hookP95: number; blocks: number; workedAround: number; hints: number; hintsConverted: number; skillLoads: number; agentRuns: number; agentTokens: number; agentTokensCached: number; sessions: number; overrides: number } };
type ItemRow = { name: string; runs: number; p50: number; p95: number; max: number; totalMs: number; event?: string };

const kpis = (page: Page) => page.$$eval("#kpis .kpi", (k) => Object.fromEntries(k.map((x) => [x.querySelector("span")!.textContent!, x.querySelector("b")!.textContent!])));
const num = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1000)}k` : v.toLocaleString("en-US"));
const tableRows = (page: Page) => page.$$eval("#tbl tbody tr[data-name]", (r) => r.map((x) => [...x.children].map((c) => c.textContent!.trim())));
const setupKpisFor = (o: Overview) => ({
  "Hook runs": num(o.kpis.hookRuns),
  Blocks: num(o.kpis.blocks),
  "Skill hints followed": o.kpis.hints ? `${Math.round((100 * o.kpis.hintsConverted) / o.kpis.hints)}%` : "–",
  "Agent runs": num(o.kpis.agentRuns),
  Sessions: num(o.kpis.sessions),
});
const pick = (k: Record<string, string>) => Object.fromEntries(["Hook runs", "Blocks", "Skill hints followed", "Agent runs", "Sessions"].map((n) => [n, k[n]]));

// @req UI-1
test("Setup shows sessions, hints followed, blocks, agent runs and tokens, and p50/p95/max per hook and per MCP server; ranges from 1 hour to all time, narrowed to a branch or a session", async ({ S }) => {
  const [o7, hooks, tools, o1h, oAll, oBranch, oSession] = answersFor(S, [["wit_overview", {}], ["wit_items", { kind: "hook" }], ["wit_items", { kind: "tool" }], ["wit_overview", { range: "1h" }], ["wit_overview", { range: "all" }], ["wit_overview", { branch: "feature/nest" }], ["wit_overview", { session: "nest" }]]) as [Overview, ItemRow[], ItemRow[], Overview, Overview, Overview, Overview];
  // The timed hook: 21 runs, p50 220 ms, p95 400 ms, max 3 s, as seeded.
  const fmt = hooks.find((h) => h.name === "fmt")!;
  const sorted = [...HOOK_MS].sort((a, b) => a - b);
  assert.deepEqual([fmt.runs, fmt.max, fmt.totalMs], [HOOK_MS.length, Math.max(...HOOK_MS), HOOK_MS.reduce((a, b) => a + b, 0)]);
  assert.ok(fmt.p50 >= sorted[9]! && fmt.p50 <= sorted[11]! && fmt.p95 <= fmt.max);
  // MCP tools grouped by their server.
  assert.deepEqual(tools.filter((t) => t.name.startsWith("mcp__")).map((t) => [t.name, t.runs]), [["mcp__github__*", 2]]);
  const { page, errors } = await openPage(S, "#setup?details=1");
  await page.waitForSelector("#kpis .kpi", { state: "attached" });
  // The first answer may predate the server's last read of the seeded logs; the live refresh brings it to the tool's answer.
  await expect.poll(async () => pick(await kpis(page)), { timeout: 30_000 }).toEqual(setupKpisFor(o7));
  assert.equal((await page.$eval("#kpis .kpi:nth-child(5) small", (s) => s.textContent)), `${num(o7.kpis.agentTokens)} new tokens · ${num(o7.kpis.agentTokensCached)} cached reads`);
  assert.match(await page.$eval("#kpis .kpi:nth-child(4) small", (s) => s.textContent ?? ""), new RegExp(`^${o7.kpis.hintsConverted} of ${o7.kpis.hints} hints, loaded then or earlier in the session · ${o7.kpis.skillLoads} loads$`));
  // Hooks: runs, p50, p95, max, total.
  await page.waitForSelector("#tbl tbody tr[data-name]", { state: "attached" });
  await expect.poll(async () => (await tableRows(page)).map((r) => r.slice(0, 6)), { timeout: 30_000 }).toEqual(hooks.map((h) => [h.name, String(h.runs), fmtMs(h.p50), fmtMs(h.p95), fmtMs(h.max), fmtMs(h.totalMs)]));
  // Tools: the MCP server as one row.
  await page.click("#ttabs [data-k=tool]");
  await page.waitForSelector("#tbl tbody tr[data-name='mcp__github__*']", { state: "attached" });
  assert.deepEqual((await tableRows(page)).find((r) => r[0] === "mcp__github__*")!.slice(0, 5), ["mcp__github__*", "2", fmtMs(tools[0]!.p50), fmtMs(tools[0]!.p95), fmtMs(tools[0]!.max)]);
  // Every range on offer; 1 hour and all time change the numbers to their own.
  assert.deepEqual(await page.$$eval("#ranges button", (b) => b.map((x) => (x as HTMLElement).dataset.r)), ["1h", "today", "7d", "30d", "90d", "all"]);
  for (const [r, o] of [["1h", o1h], ["all", oAll]] as const) {
    const asked = page.waitForRequest((q) => q.url().includes("/api/wit_overview") && new URL(q.url()).searchParams.get("range") === r, { timeout: 20_000 });
    await page.click(`#ranges button[data-r='${r}']`);
    await asked;
    await page.waitForFunction((want) => [...document.querySelectorAll("#kpis .kpi")].find((k) => k.querySelector("span")!.textContent === "Sessions")?.querySelector("b")!.textContent === want, num(o.kpis.sessions), { timeout: 20_000 });
    assert.deepEqual(pick(await kpis(page)), setupKpisFor(o), r);
  }
  assert.notEqual(o1h.kpis.sessions, oAll.kpis.sessions);
  await page.click("#ranges button[data-r='7d']");
  // A branch: only its session.
  await page.selectOption("#branch", "feature/nest");
  await page.waitForFunction((want) => [...document.querySelectorAll("#kpis .kpi")].find((k) => k.querySelector("span")!.textContent === "Sessions")?.querySelector("b")!.textContent === want, num(oBranch.kpis.sessions), { timeout: 20_000 });
  assert.equal(oBranch.kpis.sessions, 1);
  assert.deepEqual(pick(await kpis(page)), setupKpisFor(oBranch));
  await page.selectOption("#branch", "");
  // A session, from the tokens' "by session" list.
  await page.waitForSelector("#tok-sessions button", { state: "attached" });
  const narrowed = page.waitForRequest((q) => q.url().includes("/api/wit_overview") && new URL(q.url()).searchParams.get("session") === "nest", { timeout: 20_000 });
  await page.locator("#tok-sessions button", { hasText: "nest" }).first().click();
  await narrowed;
  await page.waitForFunction((want) => [...document.querySelectorAll("#kpis .kpi")].some((k) => k.querySelector("span")!.textContent === "Sessions" && k.querySelector("b")!.textContent === want), num(oSession.kpis.sessions), { timeout: 20_000 });
  assert.deepEqual(pick(await kpis(page)), setupKpisFor(oSession));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-2
test("the timeline lists one session's hooks, skills and agents in order with the agent an agent started indented under it; coverage lists the project's, the user folder's and a plugin's items as active or idle", async ({ S }) => {
  const [tl, cov] = answersFor(S, [["wit_timeline", { range: "1h", session: "nest" }], ["wit_coverage", {}]]) as [{ events: { kind: string; name: string; depth: number; start: number }[] }, { rows: { kind: string; name: string; scope: string; status: string; used: number }[] }];
  const agents = tl.events.filter((e) => e.kind === "agent").map((e) => [e.name, e.depth]);
  assert.deepEqual(agents.sort(), [["reviewer", 0], ["scout", 1]]);
  const { page, errors } = await openPage(S, "#setup?details=1");
  await page.waitForSelector("#tl-session option[value=nest]", { state: "attached" });
  await page.selectOption("#tl-session", "nest");
  await page.waitForFunction(() => /scout/.test(document.getElementById("tl-list")?.textContent ?? ""), undefined, { timeout: 20_000 });
  const list = await page.$$eval("#tl-list li", (l) => l.map((x) => [x.querySelector(".k")!.textContent, x.querySelector(".what")!.textContent!.replace(/\s+/g, " ").trim()]));
  const nonHook = list.filter(([k]) => k !== "hook");
  // In the order they fired (by start), the scout one level in under the reviewer that started it.
  const want = tl.events.filter((e) => e.kind !== "hook").sort((a, b) => a.start - b.start);
  assert.equal(nonHook.length, want.length);
  want.forEach((e, n) => {
    assert.equal(nonHook[n]![0], e.kind);
    assert.ok(nonHook[n]![1]!.startsWith(`${"↳ ".repeat(e.depth)}${e.name}`), `${nonHook[n]![1]} for ${e.name} at depth ${e.depth}`);
  });
  assert.ok(nonHook.some(([k, w]) => k === "agent" && !!w?.startsWith("↳ scout")), "the scout is indented");
  assert.ok(nonHook.some(([k, w]) => k === "agent" && !!w?.startsWith("reviewer")), "the reviewer is not");
  // The timeline's lanes include agents started by agents.
  assert.match(await page.$eval("#tl", (t) => t.textContent ?? ""), /Agents in agents/);
  // Coverage: every defined item, with where it comes from and its status.
  const rows = await page.$$eval("#cov tbody tr", (r) => r.map((x) => [...x.children].slice(0, 4).map((c) => c.textContent!.replace(/\s+/g, " ").trim())));
  const byName = Object.fromEntries(rows.map((r) => [r[1]!, r]));
  assert.deepEqual(byName["ship-it"], ["skill", "ship-it", "active", "1"]);
  assert.deepEqual(byName["my-notes Home folder · all projects"], ["skill", "my-notes Home folder · all projects", "idle", "0"]);
  assert.deepEqual(byName["helper:tidy A plugin"], ["skill", "helper:tidy A plugin", "idle", "0"]);
  assert.deepEqual(byName["stop-checks"], ["hook", "stop-checks", "active", "1"]);
  assert.deepEqual(byName.reviewer, ["agent", "reviewer", "active", String(cov.rows.find((r) => r.name === "reviewer")!.used)]);
  assert.equal(rows.length, cov.rows.length);
  assert.deepEqual(cov.rows.map((r) => [r.name, r.scope]).filter(([n]) => ["ship-it", "my-notes", "helper:tidy"].includes(n!)).sort(), [["helper:tidy", "plugin"], ["my-notes", "user"], ["ship-it", "project"]]);
  // The status filter shows only that status.
  await page.locator("#cov-sum button", { hasText: "Idle" }).click();
  const idle = await page.$$eval("#cov tbody tr", (r) => r.map((x) => x.children[2]!.textContent));
  assert.deepEqual(idle, Array(cov.rows.filter((r) => r.status === "idle").length).fill("idle"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-4
test("a prompt hook in a Stop summary is its own row, “prompt hook”, beside the script hook, never a second “Stop”", async ({ S }) => {
  const [hooks] = answersFor(S, [["wit_items", { kind: "hook" }]]) as [ItemRow[]];
  assert.deepEqual(hooks.filter((h) => h.event === "Stop").map((h) => [h.name, h.runs, h.max]), [["prompt hook", 1, 5000], ["stop-checks", 1, 800]]);
  const { page, errors } = await openPage(S, "#setup?details=1");
  await page.waitForSelector("#tbl tbody tr[data-name='prompt hook']", { state: "attached" });
  const names = (await tableRows(page)).map((r) => r[0]);
  assert.ok(names.includes("prompt hook") && names.includes("stop-checks"));
  assert.ok(!names.includes("Stop"), "the event name is not a hook");
  assert.ok(!names.some((n) => n!.includes(STOP_PROMPT.slice(0, 20))), "nor is the prompt's text");
  // The same in the most-used list and the timeline.
  assert.match(await page.$eval("main", (m) => m.textContent ?? ""), /prompt hook/);
  await page.selectOption("#tl-session", "nest");
  await page.waitForFunction(() => /prompt hook/.test(document.getElementById("tl-list")?.textContent ?? ""), undefined, { timeout: 20_000 });
  assert.doesNotMatch(await page.$eval("#tl-list", (l) => l.textContent ?? ""), /\bStop\b(?!:)/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-12
test("a view shows skeletons while its numbers load, the server's error in place (keeping the page), and an empty state that says how to get the data", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  // Every answer held back until the skeleton has been seen.
  await page.route(/\/api\/wit_(?!dora)[a-z_]+(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.route(/\/api\/wit_dora(\?|$)/, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "the store is busy" }) }));
  await page.goto(`${S.base}#cost`, { waitUntil: "domcontentloaded" });
  // Loading: a skeleton marked busy, not zeros.
  await page.waitForSelector("#sum-cost .skel[aria-busy=true]", { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval("#sum-cost .skel", (s) => s.getAttribute("aria-label")), "Loading");
  release();
  await page.waitForSelector("#sum-cost .num", { state: "attached", timeout: 20_000 });
  assert.equal(await page.$("#sum-cost .skel"), null);
  // An error: in place under the view, with the server's words; the rest of the page still works.
  await page.goto(`${S.base}#flow`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !(document.getElementById("err-sum-flow") as HTMLElement).hidden, undefined, { timeout: 20_000 });
  assert.equal(await page.$eval("#err-sum-flow", (e) => e.textContent), "The server answered with an error: the store is busy");
  assert.equal(await page.$eval("#err-sum-flow", (e) => e.getAttribute("role")), "alert");
  // An empty state: no CI read yet, and how to turn it on.
  await page.goto(`${S.base}#flow?details=1`, { waitUntil: "domcontentloaded" });
  await page.unroute(/\/api\/wit_dora(\?|$)/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page, "flow");
  await page.waitForFunction(() => /No CI jobs read yet/.test(document.getElementById("det-flow")?.textContent ?? ""), undefined, { timeout: 20_000 });
  assert.equal((await page.locator("#det-flow .notice", { hasText: "No CI jobs" }).textContent())!.replace(/\s+/g, " ").trim(), `No CI jobs read yet. With "gh": true in .claude/wit.json, each finished run's jobs are read once with the gh CLI.`);
  assert.deepEqual(w.errors.filter((e) => !/status of 500/.test(e)), []);
  await page.close();
});

// @req UI-21
test("Overview's numbers and the Coach's prompt list follow the range picked: 7, 30 and 90 days each ask for their own and show them", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await ready(page, "overview");
  const health = () => page.$eval("#sum-overview .num[data-metric='health.score'] .num-val", (v) => v.textContent);
  const scores: Record<string, string> = {};
  // From 7 days (the default) to 30 and 90, and back: each click asks for its own range.
  for (const r of ["30d", "90d", "7d"]) {
    const asked = page.waitForRequest((q) => q.url().includes("/api/wit_health"), { timeout: 20_000 });
    await page.click(`#ranges button[data-r='${r}']`);
    const input = Object.fromEntries(new URL((await asked).url()).searchParams);
    assert.equal(input.range ?? `${input.days}d`, r);
    const [h] = answersFor(S, [["wit_health", input]]) as [{ score: number }];
    await page.waitForFunction((want) => document.querySelector("#sum-overview .num[data-metric='health.score'] .num-val")?.textContent === want, String(h.score), { timeout: 20_000 });
    scores[r] = (await health())!;
  }
  // The 20-day-old session counts in 30 and 90 days only.
  assert.notEqual(scores["7d"], scores["30d"]);
  // The Coach's list: the old prompts appear at 30 days, not at 7.
  await page.goto(`${S.base}#coach?details=1`, { waitUntil: "domcontentloaded" });
  await ready(page, "coach");
  for (const [r, shows] of [["30d", true], ["7d", false]] as const) {
    const asked = page.waitForRequest((q) => q.url().includes("/api/wit_prompts") && !new URL(q.url()).searchParams.has("session"), { timeout: 20_000 });
    await page.click(`#ranges button[data-r='${r}']`);
    const input = Object.fromEntries(new URL((await asked).url()).searchParams);
    const [p] = answersFor(S, [["wit_prompts", input]]) as [{ prompts: { excerpt: string }[] }];
    const listed = p.prompts.some((x) => x.excerpt.startsWith("fix the failing test in f1"));
    assert.equal(listed, shows, r);
    await page.waitForFunction((want) => /fix the failing test in f1/.test(document.getElementById("v-coach")?.textContent ?? "") === want, shows, { timeout: 20_000 });
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-5
test("every design shows the same numbers from the same answers, and its CSS reaches only the page in that design", async ({ S }) => {
  const nums = async (paradigm: string) => {
    const o = await openPage(S, "#cost", { paradigm });
    await ready(o.page, "cost", paradigm);
    await o.page.waitForFunction(() => document.querySelectorAll("#sum-cost .num[data-metric] .num-val").length > 0 || document.querySelector("#sum-cost")?.textContent);
    const asked = [...new Set(o.requests.filter((r) => r.includes("/api/wit_") && !r.includes("stream")).map((r) => { const u = new URL(r); return `${u.pathname}?${[...u.searchParams].sort().map(([k, v]) => `${k}=${v}`).join("&")}`; }))].sort();
    const text = await o.page.$eval("#sum-cost", (s) => s.textContent ?? "");
    const css = await o.page.evaluate((id) => {
      const el = document.getElementById("paradigm-style") as HTMLStyleElement;
      const out: string[] = [];
      const walk = (rules: CSSRuleList) => {
        for (const r of rules) {
          if (r instanceof CSSStyleRule) for (const sel of r.selectorText.split(",")) if (!sel.includes(`[data-paradigm="${id}"]`)) out.push(sel.trim());
          if ("cssRules" in r && !(r instanceof CSSStyleRule)) walk((r as CSSGroupingRule).cssRules);
        }
      };
      if (el.sheet) walk(el.sheet.cssRules);
      return { unscoped: out, rules: el.sheet?.cssRules.length ?? 0, attr: document.documentElement.dataset.paradigm };
    }, paradigm);
    assert.deepEqual(o.errors, [], paradigm);
    await o.page.close();
    return { asked, text, css };
  };
  const classic = await nums("classic");
  const values = await (async () => {
    const o = await openPage(S, "#cost");
    await ready(o.page, "cost");
    // The value itself, without the trend arrow and its words.
    const v = await o.page.$$eval("#sum-cost .num[data-metric] .num-val", (n) => n.map((x) => x.textContent!.split(/[↑↓]/)[0]!.trim()).filter((t) => t && t !== "–"));
    await o.page.close();
    return v;
  })();
  assert.ok(values.length >= 3);
  assert.equal(classic.css.rules, 0, "Classic adds no CSS of its own");
  for (const p of (PARADIGMS as { id: string }[]).filter((x) => x.id !== "classic")) {
    const got = await nums(p.id);
    assert.equal(got.css.attr, p.id);
    assert.ok(got.css.rules > 0, `${p.id} has its CSS`);
    assert.deepEqual(got.css.unscoped, [], `${p.id}'s CSS is scoped to data-paradigm`);
    // The same questions to the server, the same answers on screen.
    // The Cost view's own tools, asked the same way (neighbouring views are read ahead on their own schedule).
    const own = (list: string[]) => list.filter((a) => COST_TOOLS.some((t) => a.startsWith(`/api/${t}?`)));
    assert.deepEqual(own(got.asked), own(classic.asked), `${p.id} asks for the same data`);
    assert.ok(own(classic.asked).length > 0);
    for (const v of values) assert.ok(got.text.includes(v), `${p.id} shows ${v}`);
  }
});

/** `wit export` for the seeded project under the frozen clock, with prompt text; the file's path. */
function exportSnapshot(S: Suite): string {
  const out = join(S.tmp, "snap.html");
  execFileSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "clock.ts"), join(import.meta.dirname, "..", "..", "src", "surfaces", "cli.ts"), "export", "--out", out, "--with-prompts", "--project", S.root], { env: S.env, cwd: S.root });
  return out;
}

// @req SNAP-2 SNAP-4
test("the snapshot shows home as ~ even in escaped text, a prompt can't close its script tag, and it keeps 7, 30 and 90 days, saying so for another range", async ({ S }) => {
  const file = exportSnapshot(S);
  const html = readFileSync(file, "utf8");
  const home = join(S.tmp, "home");
  // Home as ~, in plain and in JSON-escaped text; no raw closing script tag from the data.
  assert.ok(!html.includes(home), "the home folder is never written out");
  assert.ok(!html.includes(JSON.stringify(home).slice(1, -1)));
  const data = html.slice(html.indexOf("window.WIT_SNAPSHOT = "), html.indexOf("</script>", html.indexOf("window.WIT_SNAPSHOT = ")));
  assert.ok(data.includes("~/notes.md and fix it \\u003c/script>\\u003cscript>window.__pwned=1\\u003c/script>"), "the prompt is kept, its < escaped");
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.goto(`file://${file}#setup?details=1&range=7d`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#kpis .kpi", { state: "attached", timeout: 20_000 });
  assert.equal(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned), undefined, "nothing in the data ran");
  const snap = await page.evaluate(() => (window as unknown as { WIT_SNAPSHOT: { answers: Record<string, unknown> } }).WIT_SNAPSHOT.answers);
  assert.ok(JSON.stringify(snap).includes(`read ~/notes.md and fix it </script><script>window.__pwned=1</script>`));
  // The ranged answers for 7, 30 and 90 days, each under the page's own key.
  for (const t of ["wit_overview", "wit_tokens", "wit_tasks", "wit_prompts", "wit_discover", "wit_products", "wit_budget", "wit_compare"]) for (const k of [t, `${t}@30d`, `${t}@90d`]) assert.ok(k in snap, k);
  assert.ok(!("wit_overview@1h" in snap));
  // Each range shows its own numbers, the same as the live answers for that range.
  const [o7, o30, o90] = answersFor(S, [["wit_overview", { range: "7d", days: 7 }], ["wit_overview", { range: "30d", days: 30 }], ["wit_overview", { range: "90d", days: 90 }]]) as Overview[];
  assert.notEqual(o7!.kpis.sessions, o30!.kpis.sessions);
  for (const [r, o] of [["7d", o7], ["30d", o30], ["90d", o90]] as const) {
    await page.click(`#ranges button[data-r='${r}']`);
    await page.waitForFunction((want) => [...document.querySelectorAll("#kpis .kpi")].find((k) => k.querySelector("span")!.textContent === "Sessions")?.querySelector("b")!.textContent === want, num(o!.kpis.sessions), { timeout: 20_000 });
    assert.deepEqual(pick(await kpis(page)), setupKpisFor(o!), r);
  }
  // Another range: it says what the snapshot has, rather than another range's numbers.
  await page.click("#ranges button[data-r='1h']");
  await page.waitForFunction(() => /This snapshot has the last 7, 30 and 90 days\./.test([...document.querySelectorAll(".err")].map((e) => (e as HTMLElement).hidden ? "" : e.textContent).join(" ")), undefined, { timeout: 20_000 });
  assert.deepEqual(w.errors, []);
  assert.deepEqual(w.requests.filter((u) => !u.startsWith("file://") && !u.startsWith("data:")), [], "the snapshot asks no server");
  await page.close();
});

// @req UI-29
test("a Setup row opens its item's drawer, by click or Enter: runs, p50, p95, total, the run-time histogram, its sessions and recent runs; a session narrows the scope; Close and Esc give focus back", async ({ S }) => {
  type Item = { summary: { runs: number; p50: number | null; p95: number | null; totalMs: number }; histogram: { upTo: number | null; runs: number }[]; bySession: { session: string; runs: number }[]; recent: unknown[] };
  const [x] = answersFor(S, [["wit_item", { kind: "hook", name: "fmt" }]]) as [Item];
  assert.equal(x.summary.runs, HOOK_MS.length);
  const { page, errors } = await openPage(S, "#setup?details=1");
  const row = '#tbl tbody tr[data-name="fmt"]';
  await page.waitForSelector(row, { state: "attached", timeout: 30_000 });
  // Setup draws in stages as its answers land: click once it has settled, so the click lands on the final row.
  await settle(page);
  await page.click(row);
  await page.waitForFunction(() => !!document.querySelector("#drawer:not([hidden]) .stats"), undefined, { timeout: 20_000 });
  assert.equal(await page.$eval("#d-title", (h) => h.textContent), "fmt");
  // Focus is in the drawer, on Close, once its numbers have loaded.
  assert.equal(await page.evaluate(() => document.activeElement?.id), "d-close");
  assert.deepEqual(await page.$$eval("#drawer .stats > div", (d) => d.slice(0, 4).map((x) => [x.querySelector("b")!.textContent, x.querySelector("span")!.textContent])), [
    [x.summary.runs.toLocaleString("en-US"), "runs"], [fmtMs(x.summary.p50), "p50"], [fmtMs(x.summary.p95), "p95"], [fmtMs(x.summary.totalMs), "total"],
  ]);
  // One bar per bucket, titled with its runs; together they hold every timed run.
  assert.deepEqual(await page.$$eval("#drawer .chart rect title", (t) => t.map((x) => x.textContent)), x.histogram.map((h) => `${h.runs} runs`));
  assert.equal(await page.$$eval("#drawer .runs li", (l) => l.length), Math.max(1, x.recent.length));
  assert.equal(await page.$$eval("#drawer [data-session]", (b) => b.length), Math.min(8, x.bySession.length));
  // Esc closes it and gives focus back to the row.
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#drawer", (d) => (d as HTMLElement).hidden), true);
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.name), "fmt");
  // Enter on the focused row opens it again; a session in it narrows the whole page to that session.
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!document.querySelector("#drawer:not([hidden]) [data-session]"), undefined, { timeout: 20_000 });
  // The same Enter doesn't also press the Close button it moved focus to.
  await page.waitForTimeout(300);
  assert.equal(await page.$eval("#drawer", (d) => (d as HTMLElement).hidden), false, "Enter opened it and it stayed open");
  const session = await page.$eval("#drawer [data-session]", (b) => (b as HTMLElement).dataset.session!);
  await page.click("#drawer [data-session]");
  await page.waitForFunction((s) => new URLSearchParams(location.hash.split("?")[1]).get("session") === s, session, { timeout: 20_000 });
  assert.deepEqual(errors, []);
  await page.close();
});
