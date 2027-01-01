/**
 * Where tokens and money go (COST-2..10, PRICE-2, PRICE-3), in headless Chrome on a frozen store that
 * holds, beside the harness's two Sonnet sessions, an Opus session with an agent tree on a feature
 * branch, a heavy session with no branch that watches CI, and sessions on a family-priced and an
 * unpriced model (req-cost-seed.ts). Every figure is checked against the tools' own answers to what
 * the page asked, and the meaning behind it against the seed. Skips with a message when no Chrome is
 * installed.
 *
 * Run: npm run build && npx playwright test req-cost-spend
 */
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { costOf, priceOf } from "../../src/core/pricing.ts";
import { countOf, fmtMoney, fmtNum, fmtPct } from "../../web/src/format.js";
import { honestCost } from "../../web/src/lens.js";
import { apiQuiet, settle, uiTest } from "./fixtures.ts";
import { answers, barsOf, kpi, rowsOf, sectionOf, squash, view } from "./req-cost-helpers.ts";
import { FAMILY_MODEL, HEAVY_CONTEXT, HEAVY_REPLIES, HOOK_CHARS, OPUS, PAY1, PAY1_REPORTED, richSessions, UNPRICED_MODEL, WATCH_POLL, WATCH_PR, WATCH_RUN } from "./req-cost-seed.ts";

const test = uiTest("wit-req-cost", { extra: (root, tmp) => richSessions(root, tmp) });
test.describe.configure({ mode: "parallel" });

type Task = { session: string; at: number; prompt: string; category: string; cost: number; tokensNew: number; tokensCached: number; corrected: boolean; main: { cost: number }; fit: { verdict: string; verdictLabel: string } };
type Tasks = { totals: Record<string, number>; byCategory: { category: string; tasks: number; tokensNew: number; cost: number }[]; byModel: { model: string; tokensNew: number; cost: number; rightSized: number }[]; byBranch: { branch: string | null; cost: number; tokensNew: number; tokensCached: number; replies: number; sessions: number }[]; list: Task[]; count: number };

/** One Opus reply of the heavy session: 100 in, 200 out, 350k read from cache. */
const heavyReply = costOf(OPUS, { tokensIn: 100, tokensOut: 200, tokensCached: HEAVY_CONTEXT });

// @req COST-3 COST-5
test("Cost details: each task's category, tokens, cost, time and correction, totals by category, model and day; sorting and narrowing by category", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [t] = answers<Tasks>(S, o, "wit_tasks");
  const det = page.locator("#det-cost");
  // The tiles: new and cached tokens, the estimate, per task, and corrected tasks.
  assert.deepEqual(await kpi(det, "New tokens"), { value: fmtNum(t.totals.tokensNew), sub: `${fmtNum(t.totals.tasks)} tasks`, status: "" });
  assert.equal((await kpi(det, "Estimated cost")).value, `${t.totals.approx ? "≈" : ""}${fmtMoney(t.totals.cost)}`);
  assert.equal((await kpi(det, "Corrected tasks")).sub, `${t.totals.corrected} followed by a correction`);
  // A task is a prompt and what it set off: the compaction summary is no prompt, so 12 + pay1's 4 + heavy + fam's 2 + unk.
  assert.equal(t.totals.tasks, 12 + 4 + 1 + 2 + 1);
  const byPrompt = (p: string) => t.list.find((x) => x.prompt === p)!;
  // Status and go-ahead categories; a go-ahead that edited a test file is a test task.
  assert.equal(byPrompt("where are we on the release?").category, "status");
  assert.equal(byPrompt("ok").category, "approve");
  assert.equal(byPrompt("yes go ahead").category, "test");
  // The fam session's first answer was corrected by the next prompt.
  assert.equal(byPrompt("explain how the parser caches tokens").corrected, true);
  assert.equal(t.totals.corrected, 1);
  // The refund task: its main thread and its agents, cache writes priced at the write rate, cache reads at the read rate.
  const refund = byPrompt("add a refund endpoint to the payments api");
  const main = PAY1.turns[1]!.replies.reduce((s, r) => s + costOf(OPUS, { tokensIn: (r.in ?? 0) + (r.write ?? 0), tokensOut: r.out ?? 0, tokensCached: r.read ?? 0, tokensWrite: r.write ?? 0 }), 0);
  const agents = PAY1.agents!.flatMap((a) => a.replies).reduce((s, r) => s + costOf(r.model, { tokensIn: r.in ?? 0, tokensOut: r.out ?? 0, tokensCached: r.read ?? 0 }), 0);
  assert.ok(Math.abs(refund.cost - (main + agents)) < 1e-6, `refund ${refund.cost} vs ${main + agents}`);
  // By category: tokens, cost, tasks and tokens each, for every category, status and approve among them.
  const cats = await barsOf(sectionOf(det, "By category"));
  assert.deepEqual(cats, t.byCategory.map((c) => [c.category, `${fmtNum(c.tokensNew)} · ${fmtMoney(c.cost)} · ${countOf(c.tasks, "task")} · ${fmtNum(c.tokensNew / c.tasks)} each`]));
  assert.ok(cats.some(([c]) => c === "status") && cats.some(([c]) => c === "approve"));
  // By model: every model in range with its tokens.
  const models = await barsOf(sectionOf(det, "By model"));
  assert.deepEqual(models.map(([m, sub]) => [m, sub.split(" · ")[0]]), t.byModel.map((m) => [m.model, fmtNum(m.tokensNew)]));
  // Per day: the chart has a legend entry for every category.
  const legend = await sectionOf(det, "Where the tokens go").locator(".legend2 span").allInnerTexts();
  for (const c of t.byCategory) assert.ok(legend.map((x) => x.trim()).includes(c.category), `${c.category} in the day chart's legend (${legend.join(", ")})`);
  // The task list, sorted by cost: the heavy session's prompt first, each row's category and cost.
  const tasks = sectionOf(det, "Tasks");
  await tasks.getByRole("button", { name: "Cost", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#det-cost [data-action=sort][data-path=cost]")?.getAttribute("aria-pressed") === "true");
  await apiQuiet(o);
  await settle(page);
  const [sorted] = answers<Tasks>(S, o, "wit_tasks");
  const byCost = sorted.list;
  assert.deepEqual(byCost.map((x) => x.cost), t.list.map((x) => x.cost).sort((a, b) => b - a), "most expensive first");
  const rows = await rowsOf(tasks.locator("table"));
  assert.equal(rows.length, byCost.length);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r[1], r[2], r[6]]), byCost.slice(0, 3).map((x) => [x.category, x.prompt, fmtMoney(x.cost)]));
  assert.equal(rows[0]![2], "investigate the slow build");
  // The corrected task says so.
  const fam = tasks.locator("tbody tr", { hasText: "explain how the parser caches tokens" });
  await assert.doesNotReject(fam.getByText("corrected next").waitFor({ timeout: 5000 }));
  // Narrowing to a category, then back.
  await sectionOf(det, "By category").locator(".hb-row[data-path=status]").click();
  await apiQuiet(o);
  await expect(tasks.locator(".eyebrow")).toHaveText(/^1 task in status/);
  assert.deepEqual((await rowsOf(tasks.locator("table"))).map((r) => [r[1], r[2]]), [["status", "where are we on the release?"]]);
  await tasks.locator(".scope button").click();
  await page.waitForFunction((n) => document.querySelectorAll("#det-cost .prompt").length === n, Math.min(25, t.count));
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req COST-6
test("Cost by git branch: most expensive first, agents counted with their session's branch, replies with no branch said; narrowing to a branch", async ({ S }) => {
  const o = await view(S, "#cost?details=1&range=7d");
  const { page } = o;
  const [t] = answers<Tasks>(S, o, "wit_tasks");
  const table = sectionOf(page.locator("#det-cost"), "By branch").locator("table");
  const rows = await rowsOf(table);
  assert.deepEqual(rows.map((r) => r.slice(0, 6)), t.byBranch.map((b) => [b.branch ?? "no branch", fmtMoney(b.cost), fmtNum(b.tokensNew), fmtNum(b.tokensCached), fmtNum(b.replies), String(b.sessions)]));
  const costs = t.byBranch.map((b) => b.cost);
  assert.deepEqual(costs, [...costs].sort((a, b) => b - a), "most expensive first");
  // The heavy session recorded no branch: its 60 replies are the "no branch" row.
  assert.deepEqual(rows.find((r) => r[0] === "no branch")?.slice(4, 6), [String(HEAVY_REPLIES), "1"]);
  // feature/pay is pay1's whole cost: its main thread and the agents it started (they record the branch too).
  const pay1 = t.list.filter((x) => x.session === "pay1").reduce((s, x) => s + x.cost, 0);
  const featurePay = t.byBranch.find((b) => b.branch === "feature/pay")!;
  assert.ok(Math.abs(featurePay.cost - pay1) < 1e-6, `feature/pay ${featurePay.cost} vs pay1's tasks ${pay1}`);
  assert.equal(featurePay.replies, 6 + 4, "pay1's six main replies and its agents' four");
  assert.equal(featurePay.sessions, 1, "an agent counts with the session that started it");
  // Narrow the page to feature/pay: the totals become that branch's replies alone.
  await page.locator("#branch").selectOption("feature/pay");
  await page.waitForFunction(() => /branch=feature(%2F|\/)pay/.test(location.hash));
  await page.waitForFunction((want) => document.querySelector("#det-cost .kpi b")?.textContent === want, fmtNum(featurePay.tokensNew), { timeout: 15_000 });
  const [narrowed] = answers<Tasks>(S, o, "wit_tasks");
  assert.equal(narrowed.totals.tokensNew, featurePay.tokensNew);
  assert.deepEqual(o.errors, []);
  await page.close();
});

type Quality = {
  efficiency: { contextPerReply: number; cacheReadCost: number; cacheReadShare: number; reported: { sessions: number; cost: number; estimate: number }; heavySessions: { session: string; replies: number; contextPerReply: number; cacheReadCost: number; cost: number }[] };
  process: { apiErrors: number; silentTurns: number; prs: number };
  orchestration: { main: number; agents: number; mainShare: number; sessions: { session: string; main: number; agents: number; mainShare: number; title: string | null }[] };
  levers: { context: { replies: number; cost: number; bands: { min: number; max: number | null; replies: number; cost: number }[]; overCap: number; overCapShare: number; heavyShare: number }; ci: { calls: number; cost: number; perCall: number; kinds: { kind: string; calls: number; cost: number }[] } };
};

// @req COST-7
test("Main thread beside its agents: the share overall and a row for each session that started agents", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [q, t] = answers<any>(S, o, "wit_quality", "wit_tasks") as [Quality, Tasks];
  const det = page.locator("#det-cost");
  const o2 = q.orchestration;
  assert.deepEqual(await kpi(det, "Main session's share"), { value: fmtPct(o2.mainShare), sub: `${fmtMoney(o2.main)} main · ${fmtMoney(o2.agents)} agents`, status: o2.mainShare <= 0.6 ? "good" : "warn" });
  // Only pay1 started agents: one row, its main thread and its agents' replies (the searcher and the helper it started).
  const rows = await rowsOf(sectionOf(det, "Main session and agents").locator("table"));
  assert.deepEqual(rows, o2.sessions.map((s) => [s.title ?? s.session.slice(0, 8), fmtMoney(s.main), fmtMoney(s.agents), fmtPct(s.mainShare)]));
  assert.deepEqual(rows.map((r) => r[0]), ["pay1"]);
  const pay1 = t.list.filter((x) => x.session === "pay1");
  const mainCost = pay1.reduce((s, x) => s + x.main.cost, 0);
  const all = pay1.reduce((s, x) => s + x.cost, 0);
  assert.ok(Math.abs(o2.sessions[0]!.main - mainCost) < 1e-6 && Math.abs(o2.sessions[0]!.agents - (all - mainCost)) < 1e-6);
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req COST-8
test("Claude Code's own cost total for a session (its highest value) beside Wit's estimate for the same main thread", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [q, t] = answers<any>(S, o, "wit_quality", "wit_tasks") as [Quality, Tasks];
  const r = q.efficiency.reported;
  assert.deepEqual(await kpi(page.locator("#det-cost"), "Cost Claude Code reports"), {
    value: fmtMoney(r.cost),
    sub: `${r.sessions} session${r.sessions === 1 ? "" : "s"}, whole life · Wit estimates ${fmtMoney(r.estimate)} for their main threads`,
    status: "",
  });
  // The highest of pay1's two running totals, and Wit's estimate of pay1's main thread without its agents.
  assert.deepEqual([r.sessions, r.cost], [1, PAY1_REPORTED]);
  const main = t.list.filter((x) => x.session === "pay1").reduce((s, x) => s + x.main.cost, 0);
  assert.ok(Math.abs(r.estimate - main) < 1e-6, `estimate ${r.estimate} vs main ${main}`);
  // The compaction summary is not a prompt: not in the task list, and not counted among the products' prompts.
  assert.equal(await page.locator("#det-cost .prompt", { hasText: "continued from a previous conversation" }).count(), 0);
  const product = (await rowsOf(sectionOf(page.locator("#det-cost"), "AI products").locator("table")))[0]!;
  assert.equal(product[2], fmtNum(t.totals.tasks));
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req COST-4
test("Context carried per reply and what re-reading it costs; the heavy session listed; AI health graded on context per reply; one improvement to start fresh sooner", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [q] = answers<Quality>(S, o, "wit_quality");
  const det = page.locator("#det-cost");
  const e = q.efficiency;
  const grade = (v: number) => (v <= 150_000 ? "good" : v <= 300_000 ? "warn" : "bad");
  assert.deepEqual(await kpi(det, "Context per reply"), { value: fmtNum(e.contextPerReply), sub: "tokens re-read on every reply", status: grade(e.contextPerReply) });
  assert.deepEqual(await kpi(det, "Re-reading context"), { value: fmtMoney(e.cacheReadCost), sub: `${fmtPct(e.cacheReadShare)} of the bill`, status: e.cacheReadShare <= 0.5 ? "good" : "warn" });
  // The AI tab's neighbours: API errors, quiet turns and pull requests.
  assert.equal((await kpi(det, "API errors")).value, fmtNum(q.process.apiErrors));
  assert.equal((await kpi(det, "Gone quiet")).value, fmtNum(q.process.silentTurns));
  assert.equal((await kpi(det, "Pull requests")).value, fmtNum(q.process.prs));
  // Only the heavy session averages over 200k a reply with 50 or more replies.
  const heavy = await rowsOf(sectionOf(det, "Heavy sessions").locator("table"));
  assert.deepEqual(heavy.map((r) => r.slice(0, 5)), e.heavySessions.map((s) => [s.session.slice(0, 8), fmtNum(s.replies), fmtNum(s.contextPerReply), fmtMoney(s.cacheReadCost), fmtMoney(s.cost)]));
  assert.deepEqual(heavy.map((r) => r[0]), ["heavy"]);
  assert.equal(e.heavySessions[0]!.replies, HEAVY_REPLIES);
  assert.equal(e.heavySessions[0]!.contextPerReply, HEAVY_CONTEXT + 100);
  await page.close();
  // The health scorecard's AI stage is graded on context per reply.
  const ov = await view(S, "#overview?details=1");
  const [h] = answers<any>(S, ov, "wit_health");
  const ai = ov.page.locator(".stage", { hasText: "Are tokens well spent?" }).first();
  const line = squash(await ai.innerText());
  assert.match(line, new RegExp(`Context carried per reply ${fmtNum(e.contextPerReply).replace(/[.]/g, "\\.")} target ≤ 150k tokens`));
  const stage = h.stages.find((s: { label: string }) => s.label === "AI efficiency");
  const ctx = stage.metrics.find((m: { label: string }) => m.label === "Context carried per reply");
  assert.deepEqual([ctx.value, ctx.target], [e.contextPerReply, "≤ 150k tokens"]);
  // 258k a reply is over 150k and under 300k: needs a look, and the stage is as healthy as its worst number.
  assert.equal(grade(e.contextPerReply), "warn");
  assert.equal(stage.status, "warn");
  assert.equal(await ai.getAttribute("class"), "stage s-warn");
  await ov.page.close();
  // One improvement: start fresh sessions sooner, led by the heaviest.
  const imp = await view(S, "#improvements?details=1");
  const backlog = imp.page.locator("#det-improvements table tbody tr", { hasText: "Start fresh sessions sooner" });
  assert.equal(await backlog.count(), 1);
  assert.match(squash(await backlog.innerText()), new RegExp(`Session heavy re-reads ${fmtNum(HEAVY_CONTEXT + 100).replace(/[.]/g, "\\.")} tokens on each of ${HEAVY_REPLIES} replies`));
  assert.deepEqual([...o.errors, ...ov.errors, ...imp.errors], []);
  await imp.page.close();
});

// @req COST-9
test("Main-session replies banded by context, the cache reads above 200k priced as the saving, quoted by the heavy-context improvement", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [q] = answers<Quality>(S, o, "wit_quality");
  const levers = sectionOf(page.locator("#det-cost"), "Cost levers");
  const c = q.levers.context;
  assert.deepEqual(await kpi(levers, "Context over 200k"), { value: fmtMoney(c.overCap), sub: `${fmtPct(c.overCapShare)} of the main sessions' bill · ${fmtPct(c.heavyShare)} of replies`, status: c.overCapShare <= 0.15 ? "good" : c.overCapShare <= 0.35 ? "warn" : "bad" });
  // Each heavy reply read 350k from cache: the 150k above the line, at Opus 4.5's cache-read price.
  const above = HEAVY_REPLIES * (HEAVY_CONTEXT - 200_000) * priceOf(OPUS)!.cacheRead / 1e6;
  assert.ok(Math.abs(c.overCap - above) < 0.01, `over the cap ${c.overCap} vs ${above}`);
  // The bands with replies, each with its replies and cost; agents' replies are not among them.
  const label = (b: { min: number; max: number | null }) => (b.max == null ? `over ${fmtNum(b.min)}` : `${fmtNum(b.min)}–${fmtNum(b.max)}`);
  const bands = (await barsOf(levers)).filter(([l]) => / tokens$/.test(l));
  assert.deepEqual(bands, c.bands.filter((b) => b.replies).map((b) => [`${label(b)} tokens`, `${fmtMoney(b.cost)} · ${fmtNum(b.replies)} replies`]));
  assert.deepEqual(c.bands.find((b) => b.min === 200_000)!.replies, HEAVY_REPLIES);
  const agentReplies = PAY1.agents!.reduce((n, a) => n + a.replies.length, 0);
  const [tok] = answers<any>(S, o, "wit_tokens");
  assert.ok(agentReplies > 0 && tok.agents.length === 2);
  assert.equal(c.replies, 12 + 6 + HEAVY_REPLIES + 2 + 1, "every main-session reply, and no agent's");
  // The improvement quotes the same figure.
  await page.close();
  const imp = await view(S, "#improvements?details=1");
  const row = squash(await imp.page.locator("#det-improvements table tbody tr", { hasText: "Start fresh sessions sooner" }).innerText());
  assert.match(row, new RegExp(`Context above 200k cost \\$${Math.round(c.overCap)} \\(${fmtPct(c.overCapShare)} of the main sessions' bill\\)`));
  await imp.page.close();
});

// @req COST-10
test("Calls that only watch CI or a PR, by kind, each costed as the next main-session reply; twenty or more costing $5 raise an improvement", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [q] = answers<Quality>(S, o, "wit_quality");
  const levers = sectionOf(page.locator("#det-cost"), "Cost levers");
  const ci = q.levers.ci;
  assert.deepEqual(await kpi(levers, "Watching CI and PRs"), { value: fmtMoney(ci.cost), sub: `${fmtNum(ci.calls)} checks from the main session · ${fmtMoney(ci.perCall)} each`, status: ci.cost <= 5 ? "good" : ci.cost <= 50 ? "warn" : "bad" });
  // 20 `gh run watch`, 8 `gh pr checks` and 4 poll loops, each costed as the reply after it.
  assert.equal(ci.calls, WATCH_RUN + WATCH_PR + WATCH_POLL);
  assert.ok(Math.abs(ci.cost - ci.calls * heavyReply) < 1e-6, `${ci.cost} vs ${ci.calls} × ${heavyReply}`);
  assert.deepEqual(ci.kinds.map((k) => [k.kind, k.calls]), [["gh", WATCH_RUN + WATCH_PR], ["poll loop", WATCH_POLL]]);
  const kinds = await barsOf(levers.locator("h3", { hasText: "Checks on CI and PRs, by kind" }).locator("xpath=following-sibling::ul[1]"));
  assert.deepEqual(kinds, ci.kinds.map((k) => [k.kind, `${fmtMoney(k.cost)} · ${fmtNum(k.calls)} checks`]));
  await page.close();
  // 32 calls costing over $5: the improvement to hand watching to a background command or a cheap agent.
  assert.ok(ci.calls >= 20 && ci.cost >= 5);
  const imp = await view(S, "#improvements?details=1");
  const row = squash(await imp.page.locator("#det-improvements table tbody tr", { hasText: "Let a cheap watcher follow CI and PRs" }).innerText());
  assert.match(row, new RegExp(`${ci.calls} main-session calls checked on CI or PRs \\(gh ${WATCH_RUN + WATCH_PR}, poll loop ${WATCH_POLL}\\)`));
  assert.match(row, /background command|Haiku agent/);
  await imp.page.close();
});

type Tokens = { totals: Record<"work" | "orchestration" | "replies", { new: number; cached: number }>; sessions: { session: string; branch: string | null; own: Record<string, number>; agents: Record<string, number> }[]; agents: { type: string; runs: number; own: Record<string, number>; agents: Record<string, number> }[]; hooks: { name: string; runs: number; chars: number; tokens: number }[]; skills: { name: string; loads: number; chars: number; tokens: number }[]; estimated: { hooks: number; skills: number } };

// @req COST-2
test("Practices › Tools: tokens split into work, orchestration and replies; by session (agents apart), by agent type (nested under the type that started them); hook and skill context labelled as estimates", async ({ S }) => {
  const o = await view(S, "#practices?pic=tools");
  const { page } = o;
  const [t] = answers<Tokens>(S, o, "wit_tokens");
  const fresh = (x: Record<string, number>) => (x.work ?? 0) + (x.orchestration ?? 0) + (x.replies ?? 0);
  const all = t.totals.work.new + t.totals.orchestration.new + t.totals.replies.new;
  const pct = (n: number) => `${Math.round((100 * n) / all)}%`;
  for (const [label, k] of [["Work", "work"], ["Orchestration", "orchestration"], ["Replies", "replies"]] as const) {
    const tile = page.locator("#tok-tiles .kpi", { hasText: label }).first();
    assert.equal(squash(await tile.locator("b").innerText()), pct(t.totals[k].new), label);
    assert.equal(squash(await tile.locator("small").innerText()), `${fmtNum(t.totals[k].new)} new · ${fmtNum(t.totals[k].cached)} cached reads`.replace(/,/g, ","), label);
  }
  // Hooks: the output's chars ÷ 4; skills: loads × SKILL.md's size ÷ 4. Both said to be estimates.
  const est = squash(await page.locator("#tok-tiles .kpi", { hasText: "Context from hooks and skills" }).innerText());
  assert.match(est, new RegExp(`estimated tokens added · hooks ~${t.estimated.hooks} · skills ~${t.estimated.skills.toLocaleString("en-US")}`));
  assert.deepEqual(t.hooks.map((h) => [h.name, h.tokens]), [["lint", HOOK_CHARS / 4]]);
  const skillSize = statSync(join(S.root, ".claude", "skills", "ship", "SKILL.md")).size;
  assert.deepEqual(t.skills.map((s) => [s.name, s.tokens]), [["ship", Math.round((t.skills[0]!.loads * skillSize) / 4)]]);
  assert.match(squash(await page.locator("#h-tok").locator("xpath=..").innerText()), /Context added by hooks estimate · output ÷ 4 lint ~200 · 1 run\b/);
  assert.match(squash(await page.locator("#tok-skills").innerText()), new RegExp(`ship ~${t.estimated.skills.toLocaleString("en-US")} · ${t.skills[0]!.loads} loads`));
  // By session: pay1's own tokens apart from its agents'.
  const pay1 = t.sessions.find((s) => s.session === "pay1")!;
  const pay1Row = squash(await page.locator("#tok-sessions li", { hasText: "pay1" }).innerText());
  const own = fresh(pay1.own), ag = fresh(pay1.agents);
  assert.ok(ag > 0);
  assert.match(pay1Row, new RegExp(`^pay1 · feature/pay ${fmtNum(own + ag)} · \\d+% orch\\. · agents ${Math.round((100 * ag) / (own + ag))}%$`));
  // By agent type: the searcher with the helper it started nested under it, and the helper on its own.
  const searcher = t.agents.find((a) => a.type === "searcher")!;
  assert.equal(fresh(searcher.agents), fresh(t.agents.find((a) => a.type === "helper")!.own));
  assert.match(squash(await page.locator("#tok-agents li", { hasText: "searcher" }).innerText()), new RegExp(`^searcher ${fresh(searcher.own).toLocaleString("en-US")} own \\+ ${fresh(searcher.agents).toLocaleString("en-US")} nested · 1 run ·`));
  // Per day: the chart splits each day into the three.
  assert.equal(await page.locator("#tok-chart svg").getAttribute("aria-label"), "New tokens per day, split into work, orchestration and replies");
  // Clicking a session narrows the page to it.
  await page.locator("#tok-sessions button", { hasText: "pay1" }).click();
  await page.waitForFunction(() => /session=pay1/.test(location.hash));
  await page.waitForFunction(() => /session pay1/.test(document.getElementById("tok-range")?.textContent ?? ""), undefined, { timeout: 15_000 });
  assert.deepEqual(o.errors, []);
  await page.close();
});

type Products = { products: { family: string; label: string; sessions: number; prompts: number; tokens: number | null; cost: number | null; approx: boolean; unpriced: number }[] };

// @req PRICE-2 PRICE-3
test("A model priced as its family shows ≈ on the totals that include it; a model with no price is counted apart as unpriced, never $0", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const { page } = o;
  const [p, t] = answers<any>(S, o, "wit_products", "wit_tasks") as [Products, Tasks];
  const cc = p.products.find((x) => x.family === "claude-code")!;
  // Claude Code's total includes the family-priced Sonnet 9.9 (≈) and leaves the unpriced model's 6,000 tokens apart.
  assert.equal(cc.approx, true);
  assert.equal(cc.unpriced, 5000 + 1000);
  const row = (await rowsOf(sectionOf(page.locator("#det-cost"), "AI products").locator("table")))[0]!;
  assert.equal(row[4], honestCost(cc));
  assert.equal(row[4], `≈${fmtMoney(cc.cost)} + ${fmtNum(cc.unpriced)} tokens unpriced`);
  assert.match(squash(await sectionOf(page.locator("#det-cost"), "AI products").innerText()), /≈ marks a cost partly priced by model family; unpriced tokens are never counted as \$0\./);
  // By model: the family-priced model's cost is marked ≈, the unpriced one says so instead of $0.
  const models = Object.fromEntries(await barsOf(sectionOf(page.locator("#det-cost"), "By model")));
  const fam = t.byModel.find((m) => m.model === FAMILY_MODEL)!;
  assert.equal(models[FAMILY_MODEL], `${fmtNum(fam.tokensNew)} · ≈${fmtMoney(fam.cost)}`);
  assert.equal(models[UNPRICED_MODEL], `${fmtNum(t.byModel.find((m) => m.model === UNPRICED_MODEL)!.tokensNew)} · unpriced`);
  // The totals that include the family-priced model carry ≈: the key numbers and the details tiles.
  assert.equal(t.totals.approx, true);
  assert.equal((await page.locator('.num[data-metric="cost.estimated"] .num-val').innerText()).split("\n")[0], `≈${fmtMoney(t.totals.cost)}`);
  assert.equal((await page.locator('.num[data-metric="cost.perTask"] .num-val').innerText()).split("\n")[0], `≈${fmtMoney(t.totals.costPerTask)}`);
  assert.equal((await kpi(page.locator("#det-cost"), "Estimated cost")).value, `≈${fmtMoney(t.totals.cost)}`);
  // The unpriced model's task says unpriced, not $0.
  const unk = await rowsOf(page.locator("#det-cost table").filter({ has: page.locator("th", { hasText: "Model fit" }) }));
  const r = unk.find((x) => x[2] === "explain the cache layer")!;
  assert.equal(r[6], "unpriced");
  // The Coach's cost line leaves the unpriced prompt out of its dollar figures and says so.
  await page.close();
  const coach = await view(S, "#coach?details=1");
  assert.match(squash(await coach.page.locator("#v-coach").innerText()), /· 1 unpriced left out/);
  await coach.page.close();
});
