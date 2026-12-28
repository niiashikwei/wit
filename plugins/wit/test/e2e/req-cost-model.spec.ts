/**
 * Model fit (MODEL-2, MODEL-4..6), in headless Chrome on a frozen store: the rich cost sessions
 * (req-cost-seed.ts) plus two questions on Haiku that were each corrected, a question on Opus after
 * them, and a one-file change on Opus 5.5. The verdicts in the task list and the Coach's cards, the
 * agents' fit in Setup, the score and the routing playbook are checked against the tools' own
 * answers, and the prices behind them against the price book. Skips with a message when no Chrome is
 * installed.
 *
 * Run: npm run build && npx playwright test req-cost-model
 */
import assert from "node:assert/strict";
import { costAt, costOf, tierOf } from "../../src/core/pricing.ts";
import { money } from "../../src/analyze/modelFit.ts";
import { fmtMoney, fmtNum, fmtPct } from "../../web/src/format.js";
import { answersFor, apiQuiet, settle, uiTest, type Page } from "./fixtures.ts";
import { answers, barsOf, rowsOf, sectionOf, squash, view } from "./req-cost-helpers.ts";
import { FAM, HAIKU, HEAVY, HK, HO, O55, O55_MODEL, OPUS, PAY1, richSessions, UNK } from "./req-cost-seed.ts";

const test = uiTest("wit-req-model", { extra: (root, tmp) => richSessions(root, tmp, [PAY1, HEAVY, FAM, UNK, HK, HO, O55]) });
test.describe.configure({ mode: "parallel" });

type Fit = { verdict: string; verdictLabel: string; modelLabel: string; demandLabel: string; why: string; tip: string | null; saving: number };
type Task = { session: string; at: number; prompt: string; cost: number; main: { cost: number; model: string | null; tokensIn: number; tokensOut: number; tokensCached: number; tokensWrite: number; tokensWrite1h: number }; fit: Fit };
type Tasks = { list: Task[]; byModel: { model: string; cost: number; rightSized: number }[] };

/** Opens a prompt's card in the Coach and returns the card's model row as text ("" when it has none). */
async function card(page: Page, t: Task): Promise<string> {
  await page.locator(`#v-coach [data-act=coach-open][data-session="${t.session}"][data-at="${t.at}"]`).click();
  await page.waitForSelector("#coach-card", { state: "attached" });
  await page.waitForFunction((txt) => document.querySelector("#coach-card .rw-src")?.textContent === txt, t.prompt);
  return (await page.locator("#coach-card .mfit").count()) ? squash(await page.locator("#coach-card .mfit").innerText()) : "";
}

const byPrompt = (t: Tasks, p: string) => t.list.find((x) => x.prompt === p)!;

// @req MODEL-4 MODEL-3
test("Each prompt is Right-sized, Overpowered (with the saving) or Underpowered (only with evidence), with one sentence why and one suggestion; go-aheads and prompts with no model are not judged", async ({ S }) => {
  const o = await view(S, "#cost?details=1");
  const [t] = answers<Tasks>(S, o, "wit_tasks");
  // The task list's Model fit column: each verdict, its why on hover; a dash for what isn't judged.
  const rows = await o.page.locator("#det-cost table").filter({ has: o.page.locator("th", { hasText: "Model fit" }) }).locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => { const c = tr.querySelectorAll("td"); return [(c[2]!.querySelector("summary") as HTMLElement).innerText.trim(), (c[3] as HTMLElement).innerText.replace(/\s+/g, " ").trim(), c[3]!.querySelector("[title]")?.getAttribute("title") ?? null]; }));
  // The first page of 25, as the server sorted them.
  assert.equal(rows.length, Math.min(25, t.list.length));
  t.list.slice(0, rows.length).forEach((x, i) => assert.deepEqual(rows[i], x.fit.verdict === "unknown" ? [x.prompt, "–", null] : [x.prompt, x.fit.verdict === "right" ? `✓ ${x.fit.verdictLabel}` : `${x.fit.verdict === "over" ? "!" : "✕"} ${x.fit.verdictLabel}`, x.fit.why], x.prompt));
  // What the seed sets up: an overpowered change, questions on Haiku corrected next (underpowered, with the evidence),
  // a go-ahead judged with the task before it, and a model Wit can't place.
  assert.equal(byPrompt(t, "add a verbose flag to the cli").fit.verdict, "over");
  assert.equal(byPrompt(t, "what does the retry helper do?").fit.verdict, "under");
  assert.match(byPrompt(t, "what does the retry helper do?").fit.why, /with corrected next on Haiku 4\.5; Sonnet is worth it here\./);
  assert.equal(byPrompt(t, "ok").fit.why, "A reply that continues the task before it: judged with that task.");
  assert.equal(byPrompt(t, "explain the cache layer").fit.why, "No model recorded for this prompt.");
  await o.page.close();
  // The Coach's card for each: the model, how demanding, the verdict, why, and what to try next time.
  const c = await view(S, "#coach?details=1");
  const over = byPrompt(t, "add a verbose flag to the cli").fit;
  assert.equal(await card(c.page, byPrompt(t, "add a verbose flag to the cli")), `Model ${over.modelLabel} ${over.demandLabel} task ! Overpowered ${over.why} Next time: ${over.tip}`);
  assert.match(over.why, /: Sonnet would do it; you'd have saved ~\$[\d.]+–[\d.]+ \(\$[\d.]+ → \$[\d.]+\)\.$/);
  const under = byPrompt(t, "what does the retry helper do?").fit;
  assert.equal(await card(c.page, byPrompt(t, "what does the retry helper do?")), `Model ${under.modelLabel} ${under.demandLabel} task ✕ Underpowered ${under.why} Next time: /model sonnet before tasks like this.`);
  // Not judged: no model row, and no "This verdict is wrong".
  assert.equal(await card(c.page, byPrompt(t, "explain the cache layer")), "");
  assert.equal(await c.page.locator("#coach-card [data-act=coach-fitwrong]").count(), 0);
  assert.deepEqual([...o.errors, ...c.errors], []);
  await c.page.close();
});

// @req MODEL-2
test("Models are named by family and version, sit on the tier ladder, and are priced again on the same generation's cheaper model when it has a list price", async ({ S }) => {
  const c = await view(S, "#coach?details=1");
  const [t] = answers<Tasks>(S, c, "wit_tasks");
  // Names: "Opus 5.5", "Haiku 4.5", "Sonnet 9.9" on the prompts' model dots.
  const dots = await c.page.locator("#v-coach .ptl-row .mdot").evaluateAll((ds) => ds.map((d) => d.getAttribute("title")));
  for (const name of ["Opus 5.5, overpowered", "Opus 4.5", "Haiku 4.5, underpowered", "Sonnet 9.9", "Sonnet 4.5"]) assert.ok(dots.includes(name), `${name} among ${[...new Set(dots)].join(", ")}`);
  assert.deepEqual([HAIKU, "claude-sonnet-4-5", OPUS, "claude-fable-5"].map(tierOf), [1, 2, 3, 4]);
  // The Opus 5.5 change, priced again on Sonnet 5.5 (its own generation has a list price), not on the family's default.
  const o55 = byPrompt(t, "add a verbose flag to the cli");
  const there = costAt(o55.main, 2, O55_MODEL);
  assert.equal(there, costOf("claude-sonnet-5-5", o55.main));
  assert.notEqual(money(there), money(costOf("claude-sonnet-4", o55.main)), "Sonnet 5.5's price, not Sonnet 4's");
  const row = await card(c.page, o55);
  assert.ok(row.includes(`(${money(costOf(O55_MODEL, o55.main))} → ${money(there)})`), row);
  assert.match(row, /^Model Opus 5\.5 Moderate task/);
  await c.page.close();
  // By model: each model's spend with its overpowered work moved down a tier.
  const o = await view(S, "#cost?details=1");
  const [t2] = answers<Tasks>(S, o, "wit_tasks");
  const models = Object.fromEntries(await barsOf(sectionOf(o.page.locator("#det-cost"), "By model")));
  const m = t2.byModel.find((x) => x.model === O55_MODEL)!;
  assert.ok(m.rightSized < m.cost - 0.005);
  assert.match(models[O55_MODEL]!, new RegExp(`· right-sized \\${fmtMoney(m.rightSized)}$`));
  assert.deepEqual([...c.errors, ...o.errors], []);
  await o.page.close();
});

type ModelFit = { agents: { type: string; runs: number; model: string; light: number; over: number; under: number; fits: boolean; note: string; saving: number; configured: string | null; definedIn: string | null }[]; selected: { agents: (Fit & { type: string })[] } | null };

// @req MODEL-5
test("Agents are judged on their own replies: Practices › Tools shows each agent type's model, runs, light share and fit; an overpowered search suggests scout on Haiku", async ({ S }) => {
  const o = await view(S, "#practices?pic=tools");
  const [m] = answers<ModelFit>(S, o, "wit_model_fit");
  const rows = await rowsOf(sectionOf(o.page.locator("#det-practices"), "Agent models").locator("table"));
  assert.deepEqual(rows, m.agents.map((a) => [a.type.toUpperCase(), `${a.configured ?? "default"} ${a.definedIn ?? "built-in"}`, a.model, String(a.runs), fmtPct(a.light), `${a.under >= 2 ? "✕ Underpowered" : a.fits ? "✓ Fits" : "! Overpowered"} ${a.note}`, a.saving >= 0.005 ? fmtMoney(a.saving) : "–"]));
  // The searcher ran on Opus and only searched: light, overpowered, Haiku suggested. The helper ran on Haiku: it fits.
  const searcher = m.agents.find((a) => a.type === "searcher")!;
  assert.deepEqual([searcher.model, searcher.light, searcher.fits, searcher.note], ["Opus 4.5", 1, false, "Did 100% light tasks: consider Haiku."]);
  assert.deepEqual(m.agents.find((a) => a.type === "helper")!.note, "Fits the work it does.");
  // The refund prompt's own judgement of its searcher run: a scout run on Haiku.
  const [t] = answers<Tasks>(S, o, "wit_tasks");
  const refund = byPrompt(t, "add a refund endpoint to the payments api");
  const [sel] = answersFor(S, [["wit_model_fit", { session: refund.session, at: refund.at }]]) as ModelFit[];
  assert.equal(sel!.selected!.agents.find((a) => a.type === "searcher")!.tip, "This searcher search could have run on Haiku via `scout`.");
  assert.deepEqual(o.errors, []);
  await o.page.close();
});

// @req MODEL-6
test("The model-fit score is the cost-weighted share right-sized, shrunk toward 65; a cheaper model is held back where cheaper runs were corrected; the playbook shows each kind's model and how often you matched it", async ({ S }) => {
  const o = await view(S, "#coach?details=1");
  const [t, p] = answers<any>(S, o, "wit_tasks", "wit_prompts") as [Tasks, { modelFit: { score: number; calibrating: boolean; judged: number; playbook: { label: string; model: string; prompts: number; matched: number; held: boolean }[] } }];
  // The score from the task list's verdicts: right-sized cost share, weighted by each prompt's own cost, as if 5 average prompts had scored 65.
  const judged = t.list.filter((x) => x.fit.verdict !== "unknown");
  const w = (x: Task) => Math.max(x.main.cost, 0.001);
  const total = judged.reduce((s, x) => s + w(x), 0);
  const avg = total / judged.length;
  const score = Math.round((judged.reduce((s, x) => s + (x.fit.verdict === "right" ? 100 * w(x) : 0), 0) + 65 * 5 * avg) / (total + 5 * avg));
  assert.ok(judged.length >= 10, "past calibration");
  assert.deepEqual([p.modelFit.calibrating, p.modelFit.judged, p.modelFit.score], [false, judged.length, score]);
  assert.equal(squash(await o.page.locator('#sum-coach button[data-act=why][data-metric="model.fit"]').innerText()).match(/^Model fit (\d+)/)?.[1], String(score));
  // Held back: the question on Opus comes after two Haiku questions that were corrected, so no cheaper model is suggested.
  const ho = byPrompt(t, "what does the queue helper do?");
  assert.equal(ho.fit.verdict, "right");
  const row = await card(o.page, ho);
  assert.match(row, /on Opus 4\.5: kept, because your cheaper runs of tasks like this were corrected\./);
  // The playbook: each kind of task, its model from your own history, how many prompts and how often you matched it.
  const pb = await rowsOf(sectionOf(o.page.locator("#v-coach"), "Which model for what").locator("table"));
  assert.deepEqual(pb, p.modelFit.playbook.map((k) => [k.label, `${k.model}${k.held ? " (kept: cheaper runs were corrected)" : ""}`, fmtNum(k.prompts), fmtPct(k.matched)]));
  assert.ok(p.modelFit.playbook.find((k) => k.label === "Your questions")!.held);
  assert.deepEqual(o.errors, []);
  await o.page.close();
});
