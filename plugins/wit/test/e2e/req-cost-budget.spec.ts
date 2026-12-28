/**
 * Wit's own spend and its budget (BUD-2..5, BUD-9), in headless Chrome on a frozen store whose spend
 * log (in Wit's data home) has the Coach's judge, the SOLID judge, a benchmark run, unpriced scans
 * and a hook injection, some on the edges of the rolling windows and one in the future. The Cost
 * card by part, setting and clearing the budget on Wit's own page, its warning and its block on
 * benchmark runs, the improvement it raises, the snapshot that only names `wit budget`, and
 * `wit_overhead` over the local HTTP API. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-budget
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, request } from "@playwright/test";
import { slug } from "../../src/core/paths.ts";
import { fmtMoney, fmtNum, fmtPct, fmtTok } from "../../web/src/format.js";
import { DAY, HOUR } from "../sim/time.ts";
import { answersFor, apiQuiet, NOW, settle, uiTest } from "./fixtures.ts";
import { answers, squash, view } from "./req-cost-helpers.ts";

type Line = { at: number; part: string; usd: number | null; count: number; tokens: number; est: boolean };
/** Wit's spend log, before the server starts: the edges of the hour, day and 30 days, and a line from the future. */
const SPEND: Line[] = [
  { at: NOW - HOUR, part: "judge", usd: 0.004, count: 1, tokens: 1500, est: true },
  { at: NOW - HOUR - 1, part: "judge", usd: 0.006, count: 1, tokens: 2000, est: true },
  { at: NOW - 3 * HOUR, part: "solid", usd: 0.02, count: 1, tokens: 5000, est: true },
  { at: NOW - 2 * DAY, part: "bench", usd: 0.5, count: 1, tokens: 150_000, est: false },
  { at: NOW - 3 * DAY, part: "scan", usd: null, count: 3, tokens: 0, est: false },
  { at: NOW - 30 * DAY, part: "inject", usd: null, count: 1, tokens: 1000, est: true },
  { at: NOW - 30 * DAY - 1, part: "judge", usd: 0.01, count: 1, tokens: 3000, est: true },
  { at: NOW + 60_000, part: "bench", usd: 0.3, count: 1, tokens: 90_000, est: false },
];
const test = uiTest("wit-req-budget", {
  bench: true,
  extra: (root, tmp) => {
    mkdirSync(join(tmp, "data"), { recursive: true });
    // Each line tagged with this project, as Wit writes them from 2.16 (BUD-16).
    writeFileSync(join(tmp, "data", "spend.jsonl"), SPEND.map((l) => `${JSON.stringify({ ...l, project: slug(root) })}\n`).join(""));
  },
});

type Budget = { days: number; cost: number; parts: { id: string; label: string; unit: string; count: number; cost: number; unpriced: number }[]; budget: { amount: number; period: string; spent: number; left: number; share: number; warn: boolean; over: boolean } | null };
const inWeek = SPEND.filter((l) => l.at >= NOW - 7 * DAY && l.at <= NOW);
const weekCost = inWeek.reduce((s, l) => s + (l.usd ?? 0), 0);

// @req BUD-2 BUD-5
test("The Cost view shows Wit's own spend by part over the range, unpriced scans said (never $0), and a budget form on Wit's own page", async ({ S }) => {
  const o = await view(S, "#cost");
  const [b] = answers<Budget>(S, o, "wit_budget");
  const card = o.page.locator("section.budget");
  // The judges, the benchmark run and the scans in the last 7 days; the 30-day-old injection and the future run left out.
  assert.equal(b.days, 7);
  assert.ok(Math.abs(b.cost - weekCost) < 1e-9, `${b.cost} vs ${weekCost}`);
  assert.equal(squash(await card.locator("p.meta").first().innerText()), `Last 7 days: ${fmtMoney(weekCost)}`);
  const items = (await card.locator("ul.plain li").allInnerTexts()).map(squash);
  assert.deepEqual(items, [
    `The Coach's judge 2 prompts · ${fmtMoney(0.01)}`,
    `The SOLID judge 1 task · ${fmtMoney(0.02)}`,
    `Benchmark runs 1 run · ${fmtMoney(0.5)}`,
    "Scans of the public registries 3 requests · 1 unpriced",
  ]);
  assert.deepEqual(b.parts.filter((p) => p.count).map((p) => [p.id, p.count, p.unpriced]), [["judge", 2, 0], ["solid", 1, 0], ["bench", 1, 0], ["scan", 3, 1]]);
  // No budget yet; the form is there because this is Wit's own page.
  assert.match(squash(await card.innerText()), /No budget set: Wit spends only when you ask/);
  await expect(card.getByRole("spinbutton", { name: "Budget, dollars" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Set budget" })).toBeVisible();
  assert.deepEqual(o.errors, []);
  await o.page.close();
});

// @req BUD-5
test("Elsewhere (an exported snapshot) the card shows the same spend but no form, and names `wit budget`; the budget is changed only by a same-origin POST", async ({ S }) => {
  const { exportPage } = await import("../../src/surfaces/export.ts");
  const [wb, defs] = answersFor(S, [["wit_budget", { days: 7 }], ["wit_definitions", {}]]);
  const file = join(S.env.WIT_HOME!, "budget-snapshot.html");
  writeFileSync(file, exportPage({ wit_budget: wb, wit_definitions: defs }, { project: S.root, at: NOW }));
  const page = await S.browser.newPage();
  await page.goto(`file://${file}#cost`);
  const card = page.locator("section.budget");
  await expect(card).toContainText("Set one with wit budget 10 month");
  assert.equal(await card.locator("#bud-amt, [data-act=budget-set]").count(), 0);
  assert.match(squash(await card.innerText()), new RegExp(`Last 7 days: \\${fmtMoney(weekCost)}`));
  await page.close();
  // Over HTTP: the setter answers only a POST with Wit's header from its own origin.
  const api = await request.newContext({ baseURL: S.base });
  assert.equal((await api.get("api/wit_budget_set?amount=5")).status(), 405);
  assert.equal((await api.post("api/wit_budget_set", { data: { amount: 5 } })).status(), 403);
  assert.equal((await api.post("api/wit_budget_set", { data: { amount: 5 }, headers: { "x-wit": "1", origin: "https://evil.example" } })).status(), 403);
  assert.equal(existsSync(join(S.env.WIT_HOME!, "budget.json")), false, "nothing was set");
  await api.dispose();
});

// @req BUD-3 BUD-4 BUD-5
test("Setting the budget on the Cost view: within budget, past 80% (a warning and an improvement), over (benchmark runs blocked), then cleared", async ({ S }) => {
  const o = await view(S, "#cost");
  const { page } = o;
  const card = page.locator("section.budget");
  const setBudget = async (amount: string, period: string) => {
    await card.getByRole("spinbutton", { name: "Budget, dollars" }).fill(amount);
    await card.getByRole("combobox", { name: "Per" }).selectOption(period);
    await card.getByRole("button", { name: "Set budget" }).click();
    await expect(page.locator("#toast")).toHaveText("Budget set.");
    await expect(card.locator("[role=meter]")).toBeAttached();
    await apiQuiet(o);
    await settle(page);
  };
  const status = async () => {
    const [b] = answers<Budget>(S, o, "wit_budget");
    const meter = card.locator("[role=meter]");
    return { b: b.budget!, text: squash(await card.locator("p", { has: page.locator(".pill, .tag, [class*=pill]") }).first().innerText()), now: await meter.getAttribute("aria-valuenow"), valuetext: await meter.getAttribute("aria-valuetext"), cls: await meter.locator("i").getAttribute("class") };
  };
  // $10 a month: well within.
  await setBudget("10", "month");
  let s = await status();
  assert.deepEqual(JSON.parse(readFileSync(join(S.env.WIT_HOME!, "budget.json"), "utf8")), { amount: 10, period: "month" });
  assert.deepEqual([s.b.amount, s.b.period, s.b.warn, s.b.over], [10, "month", false, false]);
  // The month's spend: everything from 30 days back to now, the edge line included, the future run not.
  const month = SPEND.filter((l) => l.at >= NOW - 30 * DAY && l.at <= NOW).reduce((n, l) => n + (l.usd ?? 0), 0);
  assert.ok(Math.abs(s.b.spent - month) < 1e-9, `${s.b.spent} vs ${month}`);
  assert.match(s.text, new RegExp(`Within budget \\${fmtMoney(s.b.spent)} of \\$10\\.00 a month · \\${fmtMoney(10 - s.b.spent)} left`));
  assert.deepEqual([s.now, s.valuetext, s.cls], [String(Math.round(s.b.share * 100)), `${fmtPct(s.b.share)} used`, `s-good`]);
  // $0.60 a week: the week's $0.53 is past 80%.
  await setBudget("0.6", "week");
  s = await status();
  assert.ok(s.b.share >= 0.8 && s.b.share < 1 && s.b.warn && !s.b.over);
  assert.match(s.text, /^! Past 80% of the budget/);
  assert.deepEqual([s.now, s.cls], [String(Math.round(s.b.share * 100)), "s-warn"]);
  await page.close();
  const imp = await view(S, "#improvements?details=1");
  await expect(imp.page.locator("#det-improvements table tbody tr", { hasText: "Wit's own budget is nearly spent" })).toContainText(`Wit has spent $${s.b.spent.toFixed(2)} of its $0.60 a week (${Math.round(s.b.share * 100)}%)`);
  await imp.page.close();
  // $0.50 a week: over. Benchmark runs are blocked, on the card and in Discover's Benchmarks.
  const o2 = await view(S, "#cost");
  const card2 = o2.page.locator("section.budget");
  await card2.getByRole("spinbutton", { name: "Budget, dollars" }).fill("0.5");
  await card2.getByRole("combobox", { name: "Per" }).selectOption("week");
  await card2.getByRole("button", { name: "Set budget" }).click();
  await expect(card2).toContainText("Over budget: benchmark runs are blocked");
  await apiQuiet(o2);
  const [over] = answers<Budget>(S, o2, "wit_budget");
  assert.deepEqual([over.budget!.over, over.budget!.left <= 0], [true, true]);
  assert.match(squash(await card2.innerText()), new RegExp(`\\${fmtMoney(over.budget!.spent)} of \\$0\\.50 a week · \\$0 left`));
  assert.equal(await card2.locator("[role=meter]").getAttribute("aria-valuenow"), "100");
  await o2.page.close();
  const imp2 = await view(S, "#improvements?details=1");
  await expect(imp2.page.locator("#det-improvements table tbody tr", { hasText: "Wit's own budget is spent" })).toContainText("benchmark runs are blocked until it frees up");
  await imp2.page.close();
  const disc = await view(S, "#improvements?pic=catalogue");
  const bench = disc.page.locator("section[aria-labelledby=bench-h]");
  await expect(bench).toContainText("Blocked Wit's budget ($0.50 a week) has nothing left.");
  assert.equal(await bench.locator("[data-act=bench-open]").count(), 0, "no run button");
  await disc.page.close();
  // Cleared: back to no budget, the file gone.
  const o3 = await view(S, "#cost");
  await o3.page.locator("section.budget").getByRole("button", { name: "Clear" }).click();
  await expect(o3.page.locator("#toast")).toHaveText("Budget cleared.");
  await expect(o3.page.locator("section.budget")).toContainText("No budget set");
  assert.equal(existsSync(join(S.env.WIT_HOME!, "budget.json")), false);
  assert.deepEqual([...o.errors, ...o2.errors, ...o3.errors], []);
  await o3.page.close();
});

type Window = { from: number; to: number; tokens: number; usd: number; unpriced: number; estimated: boolean; parts: { part: string; count: number; tokens: number; usd: number; unpriced: number }[] };
type Overhead = { now: number; hour: Window; day: Window; month: Window; start: Window };

// @req BUD-9 BUD-13
test("wit_overhead over the HTTP API: Wit's own tokens over the rolling hour, day and 30 days and since start, both ends in, later lines left out, by part, the same answer twice", async ({ S }) => {
  const api = await request.newContext({ baseURL: S.base });
  const res = await api.get("api/wit_overhead");
  assert.equal(res.status(), 200);
  const a = (await res.json()) as Overhead;
  assert.equal(a.now, NOW, "computed at the frozen moment");
  const span = { hour: HOUR, day: DAY, month: 30 * DAY } as const;
  for (const w of ["hour", "day", "month"] as const) {
    const lines = SPEND.filter((l) => l.at >= NOW - span[w] && l.at <= NOW);
    assert.deepEqual([a[w].from, a[w].to], [NOW - span[w], NOW], w);
    assert.equal(a[w].tokens, lines.reduce((n, l) => n + l.tokens, 0), `${w} tokens`);
    assert.equal(a[w].unpriced, lines.filter((l) => l.usd === null && l.part !== "inject").length, `${w} unpriced`);
    assert.equal(a[w].estimated, lines.some((l) => l.est), `${w} estimated`);
    for (const p of ["judge", "solid", "bench", "scan"]) {
      const mine = lines.filter((l) => l.part === p);
      const got = a[w].parts.find((x) => x.part === p)!;
      assert.deepEqual([got.count, got.tokens], [mine.reduce((n, l) => n + l.count, 0), mine.reduce((n, l) => n + l.tokens, 0)], `${w} ${p}`);
      assert.ok(Math.abs(got.usd - mine.reduce((n, l) => n + (l.usd ?? 0), 0)) < 1e-9, `${w} ${p} dollars`);
    }
  }
  // The edges: the line exactly an hour old is in the hour, the one a millisecond older only in the day; exactly 30 days old is in, older out; the future run nowhere.
  assert.equal(a.hour.tokens, 1500);
  assert.equal(a.day.tokens, 1500 + 2000 + 5000);
  assert.equal(a.month.parts.find((p) => p.part === "inject")!.tokens, 1000);
  assert.equal(a.month.parts.find((p) => p.part === "judge")!.count, 2);
  assert.ok(a.start.from <= NOW - 30 * DAY - 1 && a.start.to === NOW, "since start reaches back to the oldest line at least");
  assert.equal(a.start.parts.find((p) => p.part === "judge")!.count, 3, "since start has the judge older than 30 days");
  // Read-only and repeatable: the same data and moment give the same answer; it can't be written to.
  assert.deepEqual(await (await api.get("api/wit_overhead")).json(), a);
  assert.equal((await api.post("api/wit_overhead", { data: {}, headers: { "x-wit": "1" } })).status(), 405);
  // Offered on MCP too, as a read.
  const { TOOLS } = await import("../../src/surfaces/api.ts");
  const tool = (TOOLS as { name: string; write?: boolean; mcp?: boolean }[]).find((t) => t.name === "wit_overhead")!;
  assert.deepEqual([tool.write ?? false, tool.mcp ?? true], [false, true]);
  // The chip in the header reads the same day.
  const o = await view(S, "#overview");
  await expect(o.page.locator("#wit-used .sr")).toContainText(`about ${fmtTok(a.day.tokens, false)} (`);
  await expect(o.page.locator("#wit-used .sr")).toContainText(") in the last day");
  await o.page.close();
  await api.dispose();
});
