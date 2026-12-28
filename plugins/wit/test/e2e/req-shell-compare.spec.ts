/**
 * The Compare drawer end to end (CMP-2, CMP-3, CMP-5, CMP-7, CMP-9), each product's activity
 * (PROD-12), a product whose tokens Wit can't read (UI-23) and a lens with nothing in the range
 * (UI-24): what the drawer and Cost show against wit_compare and wit_products computed apart under the
 * same frozen clock and store. Seed: req-shell-compare-seed.ts. Skips with a message when no Chrome.
 *
 * Run: npm run build && npx playwright test req-shell-compare
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fmtMoney, fmtNum, fmtPct } from "../../web/src/format.js";
import { answersFor, NOW, openPage, ready, uiTest, type Page, type Suite } from "./fixtures.ts";
import { compareSeed } from "./req-shell-compare-seed.ts";
import { HOUR } from "./req-shell-seed.ts";

const test = uiTest("wit-req-compare", { extra: compareSeed });

type Metric = { id: string; name: string; unit: string; per: string; a: number | null; b: number | null; delta: number | null; lo: number | null; hi: number | null; verdict: string; label: string; unclear: boolean; threshold: number | null };
type Cmp = { labelA: string; labelB: string; unitsA: number; unitsB: number; commitsA: number | null; commitsB: number | null; verdict: string; label: string; mixed: boolean; gains: string[]; losses: string[]; confounders: string[]; metrics: Metric[]; tools?: { id: string; label: string; with: number; without: number }[]; tool?: string; a?: string; b?: string };
type Products = { products: { family: string; label: string; sessions: number; prompts: number; replies: number; tokens: number | null; cost: number | null; approx: boolean; unpriced: number }[] };

const compare = (S: Suite, input: Record<string, unknown>) => answersFor(S, [["wit_compare", { days: 7, ...input }]])[0] as Cmp;
const UNIT: Record<string, (v: number) => string> = { usd: fmtMoney, tokens: fmtNum, pct: (v) => fmtPct(v, 1), count: (v) => (v == null ? "–" : String(Math.round(v * 10) / 10)) };
const signed = (f: (v: number) => string, v: number) => (v > 0 ? `+${f(v)}` : v < 0 ? `−${f(-v)}` : f(0));
/** The rows the drawer must show for an answer: each metric's two sides, its difference with the 90% interval, and its verdict. */
const rowsOf = (c: Cmp) => c.metrics.map((m) => {
  const f = UNIT[m.unit]!;
  const diff = m.delta == null ? "–" : `${signed(f, m.delta)}${m.lo == null ? " (too few sessions for an interval)" : ` (90%: ${signed(f, m.lo)} to ${signed(f, m.hi!)})`}`;
  return [m.name, f(m.a as number), f(m.b as number), diff, m.label];
});

/** Waits for the drawer's answer, then reads it as shown. */
async function drawer(page: Page) {
  await page.waitForFunction(() => !!document.querySelector("#drawer:not([hidden]) .cmp-v") && !document.querySelector("#drawer [aria-busy=true]"), undefined, { timeout: 20_000 });
  return page.$eval("#drawer", (d) => ({
    verdict: [...d.querySelectorAll(".cmp-v .pill")].map((p) => p.textContent!.replace(/^\W+/, "").trim()),
    sentence: (d.querySelector(".cmp-v + p") as HTMLElement).innerText.trim(),
    head: [...d.querySelectorAll("thead th")].map((t) => t.textContent),
    rows: [...d.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c, i) => (i === 4 ? (c.querySelector(".pill")?.lastChild?.textContent ?? "") : c.textContent!).trim())),
    confounders: [...d.querySelectorAll("h3.sub + ul li")].map((l) => l.textContent),
    units: [...d.querySelectorAll("p.meta")].pop()!.textContent!,
  }));
}
const openDrawer = async (page: Page) => {
  await page.click("#open-cmp");
  await page.waitForSelector("#drawer:not([hidden]) .cmp-q", { state: "attached" });
};
const sentenceOf = (c: Cmp) => `${c.labelB} does ${c.verdict === "helping" ? "better" : "worse"} than ${c.labelA} on ${(c.verdict === "helping" ? c.gains : c.losses).join(", ").toLowerCase()}.`;

// @req CMP-5 CMP-2 CMP-3
test("product against product: the two busiest by default, per-prompt, per-call and per-commit metrics each with its verdict, Helping overall; swapped it is Hurting; confounders listed", async ({ S }) => {
  const c = compare(S, {});
  // The default pair: the two busiest products in the range (Aider's one session is third).
  assert.deepEqual([c.a, c.b, c.unitsA, c.unitsB, c.commitsA, c.commitsB], ["claude-code", "codex", 16, 10, 1, 1]);
  const { page, errors } = await openPage(S, "#cost");
  await openDrawer(page);
  const d = await drawer(page);
  assert.deepEqual(d.head, ["Metric", "Claude Code", "Codex CLI", "Difference", "Verdict"]);
  assert.deepEqual(d.rows, rowsOf(c));
  // No per-session metric: per prompt, per call and per commit only.
  assert.deepEqual(c.metrics.map((m) => [m.name, m.per]), [["Cost per prompt", "session"], ["Tokens per prompt", "session"], ["Input served from cache", "session"], ["Tool calls that fail", "session"], ["Code files per commit", "commit"], ["Commits that include tests", "commit"], ["Commits later reverted", "commit"]]);
  // Wit's labels: Helping where the interval clears zero by enough, Too early without an interval.
  assert.deepEqual(d.rows.map((r) => r[4]), ["Helping", "Helping", "Helping", "Too early", "Too early", "Too early", "Too early"]);
  // Every decided metric agrees: Helping overall, not mixed.
  assert.deepEqual(d.verdict, ["Helping"]);
  assert.equal(d.sentence, "Codex CLI does better than Claude Code on cost per prompt, tokens per prompt, input served from cache.");
  assert.equal(d.sentence, sentenceOf(c));
  assert.deepEqual(d.confounders, c.confounders);
  assert.deepEqual(d.confounders, ["The model mix differs: in Claude Code it is 100% claude-sonnet-4-5, in Codex CLI 100% gpt-5. The model changes cost and quality as much as anything compared here.", "The two products may have been used for different kinds of work."]);
  assert.match(d.units, /^Sessions per side: 16 and 10; commits: 1 and 1\. /);
  assert.match(d.units, /never per session\.$/);
  // Swapped: Codex CLI as A, Claude Code as B: the same differences, Hurting.
  const swapped = compare(S, { a: "codex", b: "claude-code" });
  await page.selectOption("#cmp-a", "codex");
  await page.selectOption("#cmp-b", "claude-code");
  await page.click("#drawer [data-act=compare-run]");
  await page.waitForFunction(() => location.hash.includes("compare=products%3Acodex%2Cclaude-code"));
  await page.waitForFunction(() => /Hurting/.test(document.querySelector("#drawer .cmp-v")?.textContent ?? ""), undefined, { timeout: 20_000 });
  const s = await drawer(page);
  assert.deepEqual(s.verdict, ["Hurting"]);
  assert.deepEqual(s.rows, rowsOf(swapped));
  assert.equal(s.sentence, "Claude Code does worse than Codex CLI on cost per prompt, tokens per prompt, input served from cache.");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CMP-2
test("No difference where the interval spans zero; the API marks it unclear when the interval reaches past small differences, by 5% of A for a figure and 2 points for a rate", async ({ S }) => {
  const c = compare(S, { mode: "tool", tool: "mcp:fmt" });
  const res = await fetch(`${S.base}api/wit_compare?days=7&mode=tool&tool=mcp%3Afmt`);
  assert.equal(res.status, 200);
  const api = (await res.json()) as Cmp;
  const m = Object.fromEntries(api.metrics.map((x) => [x.id, x]));
  // Cost per prompt: the interval spans zero and reaches past 5% of A either way: unclear.
  assert.equal(m.costPerPrompt!.threshold, 0.05 * Math.abs(m.costPerPrompt!.a!));
  assert.ok(m.costPerPrompt!.lo! < 0 && m.costPerPrompt!.hi! > 0 && Math.abs(m.costPerPrompt!.lo!) >= m.costPerPrompt!.threshold!);
  assert.deepEqual([m.costPerPrompt!.verdict, m.costPerPrompt!.label, m.costPerPrompt!.unclear], ["none", "No difference", true]);
  // Cache share: a rate, its whole interval within 2 points: no difference, and clear.
  assert.equal(m.cacheHit!.threshold, 0.02);
  assert.ok(Math.abs(m.cacheHit!.lo!) < 0.02 && Math.abs(m.cacheHit!.hi!) < 0.02);
  assert.deepEqual([m.cacheHit!.verdict, m.cacheHit!.unclear], ["none", false]);
  assert.deepEqual(api.metrics, c.metrics);
  // The drawer labels them No difference, and says so plainly.
  const { page, errors } = await openPage(S, "#cost?compare=tool%3Amcp%3Afmt");
  const d = await drawer(page);
  assert.deepEqual(d.rows, rowsOf(c));
  assert.deepEqual(d.rows.map((r) => r[4]), ["No difference", "No difference", "No difference", "No difference"]);
  assert.deepEqual(d.verdict, ["No difference"]);
  assert.equal(d.sentence, "No clear difference between Without fmt and With fmt yet.");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CMP-7 CMP-3
test("before and after a date: the same metrics and rule over the same span before it, naming that the periods differ; narrowed to one product", async ({ S }) => {
  const at = Date.parse("2026-05-29T00:00:00Z");
  const c = compare(S, { at: String(at) });
  const { page, errors } = await openPage(S, "#overview");
  await openDrawer(page);
  await page.click("#drawer [data-act=compare-mode][data-mode=at]");
  await page.fill("#cmp-at", "2026-05-29");
  assert.equal(await page.inputValue("#cmp-at"), "2026-05-29");
  await page.click("#drawer [data-act=compare-run]");
  await page.waitForFunction((t) => location.hash.includes(`compare=at%3A${t}`), at, { timeout: 20_000 }).catch(async () => {
    // Under load the first click can land before the drawer's handler is wired: run it once more.
    await page.click("#drawer [data-act=compare-run]");
    await page.waitForFunction((t) => location.hash.includes(`compare=at%3A${t}`), at, { timeout: 20_000 });
  });
  const d = await drawer(page);
  assert.deepEqual(d.head, ["Metric", "Before", "Since", "Difference", "Verdict"]);
  assert.deepEqual(d.rows, rowsOf(c));
  assert.deepEqual(d.rows.map((r) => r[0]), ["Cost per prompt", "Tokens per prompt", "Input served from cache", "Tool calls that fail", "Code files per commit", "Commits that include tests", "Commits later reverted"]);
  assert.deepEqual(d.verdict, [c.label]);
  assert.equal(d.sentence, sentenceOf(c));
  assert.deepEqual(d.confounders, ["Before and after are different periods: anything else that changed in that time (models, the work itself, other tools) may explain some of the difference."]);
  assert.match(d.units, new RegExp(`^Sessions per side: ${c.unitsA} and ${c.unitsB}; commits: ${c.commitsA} and ${c.commitsB}\\. `));
  // One product's sessions only.
  const cc = compare(S, { at: String(at), product: "codex" });
  await page.selectOption("#cmp-p", "codex");
  await page.click("#drawer [data-act=compare-run]");
  await page.waitForFunction((t) => location.hash.includes(`compare=at%3A${t}%3Acodex`), at);
  await page.waitForFunction((n) => (document.querySelector("#drawer p.meta:last-of-type")?.textContent ?? "").includes(`Sessions per side: ${n[0]} and ${n[1]}`), [cc.unitsA, cc.unitsB], { timeout: 20_000 });
  const p = await drawer(page);
  assert.deepEqual(p.rows, rowsOf(cc));
  assert.ok(cc.unitsA + cc.unitsB === 10, "Codex's ten sessions, split by the date");
  assert.deepEqual(p.confounders, d.confounders);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CMP-9 CMP-3
test("with and without a tool: the drawer lists the tools used in some sessions but not all, defaults to the most evidence, compares one picked, and names that a tool is picked for the task", async ({ S }) => {
  const c = compare(S, { mode: "tool" });
  // fmt and lint have six sessions each with them; the default is the most on the thinner side, then the most with, then the id.
  assert.deepEqual(c.tools, [{ id: "mcp:fmt", label: "fmt", with: 6, without: 21 }, { id: "mcp:lint", label: "lint", with: 6, without: 21 }, { id: "agent:reviewer", label: "reviewer", with: 2, without: 25 }, { id: "skill:ship", label: "ship", with: 2, without: 25 }]);
  assert.equal(c.tool, "mcp:fmt");
  const { page, errors } = await openPage(S, "#overview");
  await openDrawer(page);
  await page.click("#drawer [data-act=compare-mode][data-mode=tool]");
  await page.waitForFunction(() => location.hash.includes("compare=tool%3A"));
  // The drawer redraws on the hash change, a task after the URL moves: wait for the tool comparison itself.
  await page.waitForFunction(() => document.querySelectorAll("#cmp-t option").length > 1 && /With fmt/.test(document.querySelector("#drawer thead")?.textContent ?? ""), undefined, { timeout: 20_000 });
  const d = await drawer(page);
  assert.deepEqual(await page.$$eval("#cmp-t option", (o) => o.map((x) => x.textContent)), ["Most evidence", "fmt (6 with, 21 without)", "lint (6 with, 21 without)", "reviewer (2 with, 25 without)", "ship (2 with, 25 without)"]);
  assert.deepEqual(d.head, ["Metric", "Without fmt", "With fmt", "Difference", "Verdict"]);
  // Commits have no tools of their own: session metrics only.
  assert.deepEqual(d.rows, rowsOf(c));
  assert.equal(d.rows.length, 4);
  assert.deepEqual(d.confounders, ["Sessions that used fmt may have been a different kind of work from those that didn't: a tool is picked for the task."]);
  // Pick the reviewer agent.
  const r = compare(S, { mode: "tool", tool: "agent:reviewer" });
  await page.selectOption("#cmp-t", "agent:reviewer");
  await page.click("#drawer [data-act=compare-run]");
  await page.waitForFunction(() => location.hash.includes("compare=tool%3Aagent%3Areviewer"));
  await page.waitForFunction(() => /With reviewer/.test(document.querySelector("#drawer thead")?.textContent ?? ""), undefined, { timeout: 20_000 });
  const p = await drawer(page);
  assert.deepEqual(p.rows, rowsOf(r));
  assert.deepEqual(p.confounders, r.confounders);
  assert.ok(p.confounders.includes("Sessions that used reviewer may have been a different kind of work from those that didn't: a tool is picked for the task."));
  assert.match(p.units, new RegExp(`^Sessions per side: ${r.unitsA} and ${r.unitsB}\\. `));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PROD-12 UI-23
test("each product's sessions, prompts, tokens and cost, costliest first: ≈ for a family price, unpriced tokens apart, and “tokens not recorded” for Aider, under its lens too", async ({ S }) => {
  const p = answersFor(S, [["wit_products", { days: 7 }]])[0] as Products;
  assert.deepEqual(p.products.map((x) => [x.label, x.sessions, x.prompts, x.tokens, x.approx, x.unpriced]), [["Claude Code", 16, 50, 2_826_000, true, 2500], ["Codex CLI", 10, 20, 206_000, false, 0], ["Aider", 1, 1, null, false, 0]]);
  assert.ok(p.products[0]!.cost! > p.products[1]!.cost! && p.products[2]!.cost === null);
  const { page, errors } = await openPage(S, "#cost?details=1");
  await page.waitForSelector("#v-costprod tbody tr", { state: "attached" });
  const rows = await page.$$eval("#v-costprod tbody tr", (r) => r.map((x) => [...x.children].map((c) => c.textContent!.trim())));
  assert.deepEqual(rows, [
    ["Claude Code", "16", "50", fmtNum(2_826_000), `≈${fmtMoney(p.products[0]!.cost)} + ${fmtNum(2500)} tokens unpriced`],
    ["Codex CLI", "10", "20", fmtNum(206_000), fmtMoney(p.products[1]!.cost)],
    ["Aider", "1", "1", "not recorded", "tokens not recorded"],
  ]);
  assert.match(await page.$eval("#v-costprod", (s) => s.textContent ?? ""), /≈ marks a cost partly priced by model family; unpriced tokens are never counted as \$0\./);
  // Aider's lens on Cost: no $0, no healthy headline.
  await page.click("#lens .lchip[data-product=aider]");
  await page.waitForFunction(() => location.hash.includes("product=aider"));
  await page.waitForFunction(() => /Tokens not recorded for Aider/.test(document.querySelector("#sum-cost .headline")?.textContent ?? ""), undefined, { timeout: 20_000 });
  assert.equal(await page.$eval("#sum-cost .headline", (h) => h.textContent), "Tokens not recorded for Aider in this range: Wit can't read its tokens, so it shows no cost.");
  assert.deepEqual(await page.$$eval("#sum-cost .num .num-val", (v) => v.map((x) => x.textContent)), ["tokens not recorded", "tokens not recorded", "tokens not recorded", "tokens not recorded"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-24
test("Codex's lens over the last hour says “No sessions for Codex CLI in this range.” with no figures; counts read right for one (1 run, Project agent scout never ran)", async ({ S }) => {
  const { page, errors } = await openPage(S, "#cost?product=codex");
  await page.click("#ranges button[data-r='1h']");
  await page.waitForFunction(() => document.querySelector("#sum-cost .headline")?.textContent === "No sessions for Codex CLI in this range.", undefined, { timeout: 20_000 });
  assert.deepEqual(await page.$$eval("#sum-cost .num .num-val", (v) => v.map((x) => x.textContent)), ["–", "–", "–", "–"]);
  assert.doesNotMatch(await page.$eval("#sum-cost .nums", (n) => (n as HTMLElement).innerText), /\$0|healthy/i);
  await page.goto(`${S.base}#practices?pic=tools&product=codex&range=1h`, { waitUntil: "domcontentloaded" });
  await ready(page, "practices");
  await page.waitForFunction(() => document.querySelector("#sum-practices .headline")?.textContent === "No sessions for Codex CLI in this range.", undefined, { timeout: 20_000 });
  assert.deepEqual(await page.$$eval("#sum-practices .num .num-val", (v) => v.map((x) => x.textContent)), ["–", "–", "–", "–"]);
  await page.close();
  // One benchmark run of Wit's own: "1 run", not "1 runs".
  writeFileSync(join(S.env.WIT_HOME!, "spend.jsonl"), `${JSON.stringify({ at: NOW - HOUR, part: "bench", usd: 0.4, count: 1, tokens: 50_000, est: false })}\n`);
  try {
    const cost = await openPage(S, "#cost?range=7d");
    await cost.page.waitForSelector("#sum-cost section.budget li", { state: "attached", timeout: 20_000 });
    assert.equal(await cost.page.$eval("#sum-cost section.budget li", (l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim()), "Benchmark runs 1 run · $0.40");
    await cost.page.close();
  } finally {
    writeFileSync(join(S.env.WIT_HOME!, "spend.jsonl"), "");
  }
  // One project agent that never ran (scout): named, not "1 project agents".
  const imp = await openPage(S, "#improvements?details=1");
  const row = imp.page.locator("#v-improvements tbody tr", { hasText: "scout" });
  await row.waitFor();
  assert.match((await row.innerText()).replace(/\s+/g, " "), /Project agent scout never ran Never run in range: scout\./);
  assert.doesNotMatch(await imp.page.$eval("#v-improvements", (v) => v.textContent ?? ""), /\b1 project agents\b|\b1 runs\b/);
  assert.deepEqual([...errors, ...imp.errors], []);
  await imp.page.close();
});
