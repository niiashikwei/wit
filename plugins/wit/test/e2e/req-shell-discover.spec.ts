/**
 * Discover (Improvements › Next, Trials and Catalogue since 2.16), its Recommendations and trials end to end (DISC-1, DISC-3, DISC-9, DISC-11, DISC-12,
 * TRIAL-1, TRIAL-3, TRIAL-4), and the insight rules and product chips the same seed drives (IMPR-8,
 * UI-23, UI-25): the page against wit_discover and wit_products computed apart under the same
 * frozen clock and store. Seed: req-shell-discover-seed.ts. Skips with a message when no Chrome.
 *
 * Run: npm run build && npx playwright test req-shell-discover
 */
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEEDED, NEEDED_SESSIONS } from "../../src/analyze/practices.ts";
import { MEASURED_SESSIONS, MEASURED_TASKS } from "../../src/improve/discover/recommend.ts";
import { trustOf } from "../../src/improve/discover/judge.ts";
import { marketplaceListings } from "../../src/collect/scan/sources.ts";
import { EXAMPLE_SUITE } from "../../src/improve/bench/suite.ts";
import { slug } from "../../src/hooks/checkout.ts";
import { answersFor, NOW, openPage, ready, uiTest, type Page, type Suite } from "./fixtures.ts";
import { discoverSeed } from "./req-shell-discover-seed.ts";
import { DAY } from "./req-shell-seed.ts";

const test = uiTest("wit-req-discover", { extra: discoverSeed });

type Rec = { id: string; rank: number; kind: string; title: string; why: string; evidence: { grade: string; label: string; basis: string }; value: { monthly: number | null; low: number | null; high: number | null; basis: string }; trust: { score: number; known: number; checks: { id: string; label: string; status: string }[] } | null; switching: { label: string; steps: string[]; undo: string[] }; trial: number | null; listing: { id: string } | null };
type Trial = { id: number; name: string; status: string; sessions: { before: number; since: number }; verdict: { advice: string; label: string; headline: string } | null; decision: string | null };
type Discover = { recommendations: Rec[]; trials: Trial[]; needs: { id: string; label: string; candidates: number; trial: number | null }[] };
/** Catalogue's headline names the needs first. */
const needsLead = (d: Discover) => (d.needs.length ? `${d.needs.length} need${d.needs.length === 1 ? "" : "s"} (${d.needs.map((n) => n.label).join(", ")}); ` : "");
type Products = { products: { family: string; label: string; sessions: number; prompts: number; tokens: number | null; cost: number | null }[]; found: { family: string; label: string; scope: string; standingTokens: number }[] };

const discover = (S: Suite) => answersFor(S, [["wit_discover", { days: 7 }]])[0] as Discover;
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());
/**
 * Every recommendation's decision card on Improvements › Next (Discover's home since 2.16), each row
 * opened as a user does it (Details), in the briefing's order, keyed by the row's item id.
 */
async function cards(page: Page) {
  await page.waitForSelector("#next-list > li", { state: "attached", timeout: 30_000 });
  // Open every row: a redraw between clicks may draw the list again, so each click looks the button up anew.
  await expect(async () => {
    const closed = page.locator('#next-list [data-act="next-open"][aria-expanded="false"]');
    while ((await closed.count()) > 0) await closed.first().click({ timeout: 2000 });
    assert.equal(await closed.count(), 0);
  }).toPass({ timeout: 30_000 });
  return page.$$eval("#next-list > li", (rows) => rows.filter((li) => li.querySelector("article.dcard")).map((li) => {
    const a = li.querySelector("article.dcard")!;
    return {
      id: li.id.slice("next-".length),
      kind: a.querySelector(".rkind")!.textContent!.trim(),
      grade: (a.querySelector(".grade b") as HTMLElement).innerText.trim(),
      gradeLabel: (a.querySelector(".grade") as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
      title: (a.querySelector("h3") as HTMLElement).innerText.trim(),
      why: (a.querySelector("h3 + p") as HTMLElement).innerText.trim(),
      worth: (a.querySelector(".dc-facts div:nth-child(1) dd") as HTMLElement).innerText.trim(),
      switching: (a.querySelector(".dc-facts div:nth-child(2) dd") as HTMLElement).innerText.trim(),
      trust: a.querySelector("details.trust summary")?.textContent?.trim() ?? null,
      checks: [...a.querySelectorAll("details.trust li")].map((l) => l.textContent!.replace(/\s+/g, " ").trim()),
      basis: [...a.querySelectorAll("details:not(.trust) p.meta")].map((p) => p.textContent!.trim()).pop() ?? "",
      steps: [...a.querySelectorAll("details:not(.trust) ol")].map((o) => [...o.querySelectorAll("code")].map((c) => c.textContent)),
      trial: a.querySelector(".dc-acts .pill")?.textContent?.trim() ?? null,
      start: !!a.querySelector("[data-act=trial-start]"),
    };
  }));
}
type Card = Awaited<ReturnType<typeof cards>>[number];
const byId = (shown: Card[]) => Object.fromEntries(shown.map((c) => [c.id, c]));
const money = (n: number) => `$${n.toFixed(2)}`;

// @req DISC-1 DISC-11 DISC-7
test("Discover's recommendations are Improvements › Next's rows: a switch, two removes and two tries, each opening to its grade, why, switching cost and undo steps, and the keep apart; installs nothing", async ({ S }) => {
  const d = discover(S);
  const { page, errors, requests } = await openPage(S, "#improvements");
  const shown = byId(await cards(page));
  // Five kinds this seed makes, in the engine's rank order: A (value first, then title), B, C, D.
  assert.deepEqual(d.recommendations.map((r) => r.id), ["switch:codex", "remove:unused-skills", "remove:idle-product-gemini-cli", "keep:mcp:fmt", "try:plugin:claude-plugins-official/stripe", "try:plugin:community/stripe-tools"]);
  const changes = d.recommendations.filter((r) => r.kind !== "keep");
  assert.deepEqual(Object.keys(shown).sort(), changes.map((r) => r.id).sort(), "every change a row, the keep not");
  assert.deepEqual(changes.map((r) => [shown[r.id]!.kind, shown[r.id]!.grade, shown[r.id]!.title]), [
    ["Switch to", "A", "Move more work to Codex CLI"],
    ["Remove", "A", "Project skill never-used was never loaded"],
    ["Remove", "A", "Use Gemini CLI here, or take out its setup"],
    ["Try", "C", "Try stripe"],
    ["Try", "D", "Try stripe-tools"],
  ]);
  for (const r of changes) {
    const c = shown[r.id]!;
    assert.equal(c.why, r.why, r.id);
    assert.equal(c.gradeLabel, `${r.evidence.grade} ${r.evidence.label}`, r.id);
    assert.equal(c.switching, r.switching.label, r.id);
    assert.deepEqual(c.steps, [r.switching.steps, r.switching.undo], `${r.id}: how to do it and undo it`);
    assert.equal(c.basis, `${r.value.basis} ${r.evidence.basis}`, r.id);
  }
  // The switch is measured here (A): 14 Claude Code sessions and 10 Codex sessions, 48 and 20 prompts, past Practices' bar.
  assert.equal(MEASURED_SESSIONS, NEEDED_SESSIONS);
  assert.equal(MEASURED_TASKS, NEEDED);
  const products = answersFor(S, [["wit_products", { days: 7 }]])[0] as Products;
  const [cc, cx] = products.products;
  assert.deepEqual([cc!.family, cc!.sessions, cc!.prompts, cx!.family, cx!.sessions, cx!.prompts], ["claude-code", 14, 48, "codex", 10, 20]);
  assert.ok(Math.min(cc!.sessions, cx!.sessions) >= MEASURED_SESSIONS && Math.min(cc!.prompts, cx!.prompts) >= MEASURED_TASKS);
  assert.equal(shown["switch:codex"]!.gradeLabel, "A Measured here");
  assert.match(shown["switch:codex"]!.basis, /Compared over 24 sessions in the last 7 days: 14 in Claude Code, 10 in Codex CLI\./);
  // Before/after evidence (the keep) is never A, says it is weaker, and is shown apart: already earning, not a change.
  assert.match(await text(page, "#next-keep"), /Already earning .*Keep fmt B · weaker evidence \(before vs since\); not a change/);
  // Catalogue's headline leads with the top priced change, and Wit installs nothing: no request beyond its own server, no POST.
  await page.click('nav[aria-label="Improvements views"] a[data-pic="catalogue"]');
  await page.waitForFunction(() => document.querySelector("#sum-improvements .headline")?.textContent?.includes("recommendations"));
  assert.equal(await text(page, "#sum-improvements .headline"), `${needsLead(d)}6 recommendations; the top priced change is “Move more work to Codex CLI” (A evidence, ≈${money(d.recommendations[0]!.value.monthly!)} a month (${money(d.recommendations[0]!.value.low!)}–${money(d.recommendations[0]!.value.high!)})).`);
  assert.deepEqual(requests.filter((u) => !u.startsWith(S.base)), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-3
test("a listing's trust is the weighted share of its known checks: the reviewed, pinned, licensed plugin 50/100 (C), the bare one 0/100 (D); both fit the Stripe need", async ({ S }) => {
  const d = discover(S);
  const { page, errors } = await openPage(S, "#improvements");
  const shown = byId(await cards(page));
  const [official, community] = [shown["try:plugin:claude-plugins-official/stripe"]!, shown["try:plugin:community/stripe-tools"]!];
  const local = marketplaceListings(join(S.tmp, "claude"));
  const parseListing = (_tmp: string, market: string, name: string) => local.find((l) => l.id === `plugin:${market}/${name}`)!;
  // Recomputed from the same local listing the server read, through the same judge.
  for (const [c, file, name, r] of [[official, "claude-plugins-official", "stripe", d.recommendations[4]!], [community, "community", "stripe-tools", d.recommendations[5]!]] as const) {
    const t = trustOf(parseListing(S.tmp, file, name), NOW);
    assert.equal(t.score, r.trust!.score, name);
    assert.equal(c.trust, `Trust ${t.score}/100 · ${t.known} of 9 checks known`, name);
    assert.deepEqual(c.checks, t.checks.map((k) => `${{ pass: "✓", fail: "✕", unknown: "?" }[k.status]} ${k.label} ${{ pass: "passed", fail: "failed", unknown: "unknown" }[k.status]}`), name);
  }
  assert.equal(official.trust, "Trust 50/100 · 4 of 9 checks known");
  assert.deepEqual(official.checks.filter((c) => c.startsWith("✓")), ["✓ Reviewed before listing passed", "✓ Installs a fixed version passed", "✓ Public source code passed", "✓ Open-source licence passed"]);
  assert.equal(community.trust, "Trust 0/100 · 1 of 9 checks known");
  // What no source says is unknown, never passed.
  assert.equal(community.checks.filter((c) => c.startsWith("?")).length, 8);
  // Grade C for a reviewed listing, D for claims only; a plugin takes a minute.
  assert.deepEqual([official.gradeLabel, community.gradeLabel, official.switching, community.switching], ["C Widely used", "D Claims only", "a minute", "a minute"]);
  // Each fits the need by its name and keywords (whole words): Catalogue lists both.
  await page.click('nav[aria-label="Improvements views"] a[data-pic="catalogue"]');
  await page.waitForSelector("#sum-improvements section[aria-labelledby=need-h] li", { state: "attached" });
  assert.equal(await text(page, "#sum-improvements section[aria-labelledby=need-h] li"), "Stripe from the agent The project depends on Stripe (stripe) for payments; a Stripe tool lets the agent look at it rather than guess. · 2 listings fit");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-9 DISC-12 DISC-10
test("every value carries ≈; the switch's month is capped at what Claude Code's sessions cost a month in whole cents; nothing priced is “Not known yet”", async ({ S }) => {
  const d = discover(S);
  const products = answersFor(S, [["wit_products", { days: 7 }]])[0] as Products;
  const { page, errors } = await openPage(S, "#improvements");
  const list = await cards(page);
  const shown = byId(list);
  // Claude Code's 7 days, scaled to 30 and rounded down to the cent.
  const cap = Math.floor((products.products[0]!.cost! * 30 * 100) / 7) / 100;
  assert.equal(cap, 9.39);
  const sw = d.recommendations[0]!;
  assert.equal(sw.value.high, cap);
  assert.ok(sw.value.monthly! <= cap && sw.value.low! <= cap);
  assert.equal(shown["switch:codex"]!.worth, `≈${money(sw.value.monthly!)} a month (${money(sw.value.low!)}–${money(cap)})`);
  assert.match(shown["switch:codex"]!.basis, new RegExp(`Capped at what those sessions cost a month \\(\\${money(cap)}\\)`));
  // The keep, apart, says what it already earns from its own sessions since the MCP server arrived.
  assert.match(await text(page, "#next-keep"), /Already earning ≈\$\d+ a month in tokens: Keep fmt/);
  // Every worth is ≈ a counterfactual, whatever its grade or kind, or not known yet; never a bare figure or $0.
  assert.ok(list.every((c) => c.worth.startsWith("≈") || c.worth === "Not known yet"));
  assert.deepEqual(list.filter((c) => c.worth === "Not known yet").map((c) => c.kind).sort(), ["Remove", "Remove", "Try", "Try"]);
  await page.click('nav[aria-label="Improvements views"] a[data-pic="catalogue"]');
  await page.waitForFunction((v) => document.querySelector("#m-discover-value .num-val")?.textContent === v, `≈${money(sw.value.monthly!)}/mo`);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req TRIAL-3 TRIAL-4 TRIAL-2
test("Improvements › Trials lists trials ready, running, waiting and ended, with sessions before and since, the comparison so far, the verdict and its confounder, and keep or revert", async ({ S }) => {
  const d = discover(S);
  const { page, errors } = await openPage(S, "#improvements?pic=trials");
  await page.waitForSelector("#sum-improvements li.trial", { state: "attached" });
  const items = await page.$$eval("#sum-improvements li.trial", (l) => l.map((x) => ({ text: (x as HTMLElement).innerText.replace(/\s+/g, " ").trim(), buttons: [...x.querySelectorAll("button")].map((b) => b.textContent) })));
  assert.deepEqual(d.trials.map((t) => [t.name, t.status]), [["lint", "ready"], ["ship", "running"], ["later", "waiting"], ["old helper", "ended"]]);
  const [ready, running, waiting, ended] = d.trials;
  // Ready before 14 days: each side has 5 sessions or more, and Helping advises keep.
  assert.ok(ready!.sessions.before >= 5 && ready!.sessions.since >= 5);
  assert.deepEqual(ready!.verdict, { advice: "keep", label: "Helping", headline: "Helping since it arrived (Cost per prompt, Tokens per prompt)." });
  assert.equal(items[0]!.text, `lint ✓ Ready to decide Started 2026-05-28 · arrived 2026-05-29 · ${ready!.sessions.before} sessions before, ${ready!.sessions.since} since ✓ Keep Helping since it arrived (Cost per prompt, Tokens per prompt). Confounders: Before and since are different periods: anything else that changed then may explain some of the difference. Keep it Revert`);
  // Running: two sessions since it arrived an hour ago, so no verdict yet, but the comparison so far.
  assert.equal(running!.sessions.since, 2);
  assert.equal(items[1]!.text, `ship ! Running Started 2026-06-01 · arrived 2026-06-01 · ${running!.sessions.before} sessions before, 2 since Keep it Revert`);
  assert.match(await text(page, `#sum-improvements [data-trial="${running!.id}"]`), /day 1 of 14 · Sessions since: 2 of 5, needed on each side before a verdict The comparison so far .*Cost per prompt/i);
  assert.equal(items[2]!.text, "later – Waiting for it to show up Started 2026-06-01 · 0 sessions before, 0 since Keep it Revert");
  assert.equal(items[3]!.text, "old helper – Ended Started 2026-05-02 · 0 sessions before, 0 since · you chose to keep");
  assert.deepEqual(items.map((i) => i.buttons), [["Keep it", "Revert"], ["Keep it", "Revert"], ["Keep it", "Revert"], []]);
  assert.equal(waiting!.verdict, null);
  assert.equal(ended!.decision, "keep");
  // The summary counts the open ones; Compare anything is here.
  await page.waitForFunction(() => document.querySelector("#sum-improvements .num[data-metric='trials.open'] .num-val")?.textContent === "3");
  assert.ok(await page.$('#sum-improvements [data-act="compare-open"]'));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req TRIAL-1 TRIAL-4
test("a trial starts from a Try row's card on Wit's own page, the row then moves to Trials, and Revert there ends it, saving its verdict, and puts the row back; both kept in Wit's data home", async ({ S }) => {
  const file = join(S.env.WIT_HOME!, "trials.json");
  const before = readFileSync(file, "utf8");
  try {
    const { page, errors } = await openPage(S, "#improvements");
    await cards(page);
    const card = page.locator('#next-list > li[id="next-try:plugin:claude-plugins-official/stripe"] article.dcard');
    await card.locator("[data-act=trial-start]").click();
    // Trialled, it leaves Next for Trials: one item is one row, and a running trial is not a change to make.
    await page.locator('#next-list > li[id="next-try:plugin:claude-plugins-official/stripe"]').waitFor({ state: "detached", timeout: 20_000 });
    const saved = JSON.parse(readFileSync(file, "utf8")) as { id: number; listing: string; name: string; toolId: string; startedAt: number; endedAt: number | null }[];
    const t = saved.find((x) => x.listing === "plugin:claude-plugins-official/stripe")!;
    assert.deepEqual([t.id, t.name, t.toolId, t.startedAt, t.endedAt], [5, "stripe", "plugin:stripe", NOW, null]);
    assert.equal((discover(S).recommendations.find((r) => r.id === "try:plugin:claude-plugins-official/stripe")!).trial, 5);
    // One open trial per tool: asking again returns the same one.
    const again = await page.evaluate(async (base) => (await fetch(`${base}api/wit_trial_start`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ listing: "plugin:claude-plugins-official/stripe" }) })).json(), S.base);
    assert.equal(again.id, 5);
    // It is listed on Trials, waiting for the plugin to show up; Revert ends it.
    await page.click('nav[aria-label="Improvements views"] a[data-pic="trials"]');
    const row = page.locator("#sum-improvements li.trial", { hasText: /^stripe/ });
    await row.waitFor();
    assert.match((await row.innerText()).replace(/\s+/g, " "), /^stripe – Waiting for it to show up Started 2026-06-01 · 0 sessions before, 0 since/);
    await row.locator("[data-act=trial-end][data-decision=revert]").click();
    await page.locator("#sum-improvements li.trial", { hasText: "you chose to revert" }).waitFor({ timeout: 20_000 });
    assert.match((await page.locator("#sum-improvements li.trial", { hasText: "you chose to revert" }).innerText()).replace(/\s+/g, " "), /^stripe – Ended Started 2026-06-01 · 0 sessions before, 0 since · you chose to revert$/);
    const ended = (JSON.parse(readFileSync(file, "utf8")) as { id: number; endedAt: number; decision: string; verdict: unknown; rows: unknown[] }[]).find((x) => x.id === 5)!;
    assert.deepEqual([ended.endedAt, ended.decision, ended.verdict, ended.rows], [NOW, "revert", null, []], "a waiting trial ends with no verdict to save");
    // Ended, the row is back on Next, its card offering a trial again.
    await page.click('nav[aria-label="Improvements views"] a[data-pic="next"]');
    await page.locator('#next-list > li[id="next-try:plugin:claude-plugins-official/stripe"]').waitFor({ state: "attached", timeout: 20_000 });
    await cards(page);
    await card.locator("[data-act=trial-start]").waitFor({ state: "attached" });
    assert.deepEqual(errors, []);
    await page.close();
  } finally {
    writeFileSync(file, before);
  }
});

// @req DISC-13 IMPR-11 BENCH-7
test("Catalogue's Needs tile reads the needs found and how many are in trial; the benchmarks lead with the last round, whose Bench → goes to its results; Guardrails opened first shows the last trial's verdict", async ({ S }) => {
  const file = join(S.env.WIT_HOME!, "trials.json");
  const before = readFileSync(file, "utf8");
  const suite = join(S.root, ".claude", "wit", "bench.json");
  const rounds = join(S.env.WIT_HOME!, "bench", `${slug(S.root)}.json`);
  try {
    // A trial of one of the Stripe need's candidates is open, so that need is in trial; and one benchmark round has run.
    writeFileSync(file, JSON.stringify([...JSON.parse(before), { id: 9, root: S.root, listing: "plugin:community/stripe-tools", name: "stripe-tools", toolId: "plugin:stripe-tools", startedAt: NOW - DAY, endedAt: null, decision: null }]));
    writeFileSync(suite, JSON.stringify(EXAMPLE_SUITE));
    mkdirSync(join(S.env.WIT_HOME!, "bench"), { recursive: true });
    writeFileSync(rounds, JSON.stringify([{ id: 1, startedAt: NOW - 2 * DAY, sha: "abc1234", suite: EXAMPLE_SUITE, status: "done", note: null, runs: [] }]));
    const d = discover(S);
    const stripe = d.needs.find((n) => n.id === "service:stripe")!;
    assert.equal(stripe.trial, 9, "the need names its open trial");
    const inTrial = d.needs.filter((n) => n.trial !== null).length;
    assert.equal(inTrial, 1);
    // Guardrails first: its last trial's verdict is Discover's, read with the page's own tools (the seed's last ended trial was kept).
    const { page, errors } = await openPage(S, "#improvements?pic=guardrails");
    const verdict = page.locator('#sum-improvements .num[data-metric="trials.lastVerdict"]');
    await expect(verdict.locator(".num-val")).toHaveText("Kept", { timeout: 30_000 });
    assert.match(await verdict.locator(".num-sub").innerText(), /^old helper, /);
    await page.click('nav[aria-label="Improvements views"] a[data-pic="catalogue"]');
    const needs = page.locator('#sum-improvements .num[data-metric="discover.needs"]');
    await expect(needs.locator(".num-sub")).toHaveText(`${d.needs.length} need${d.needs.length === 1 ? "" : "s"} found · ${inTrial} in trial`, { timeout: 30_000 });
    assert.equal((await needs.locator(".num-val").innerText()).trim(), String(d.needs.length));
    // No Benchmarks tile: the section leads with the last round, its date and arms.
    assert.equal(await page.$('#sum-improvements .num[data-metric^="bench"]'), null);
    const lead = page.locator("#sum-improvements section[aria-labelledby=bench-h] .bench-last");
    await expect(lead).toHaveText("Last round: 2026-05-30, baseline against haiku (Bench →)", { timeout: 30_000 });
    assert.equal(await page.$eval("#sum-improvements section[aria-labelledby=bench-h] h2 + *", (e) => e.classList.contains("bench-last")), true, "the line leads the section");
    const hash = await page.evaluate(() => location.hash);
    await lead.locator("a").click();
    await page.waitForFunction(() => document.activeElement?.id === "bench-round-1");
    assert.equal(await page.evaluate(() => location.hash), hash, "the page stays where it is");
    assert.deepEqual(errors, []);
    await page.close();
  } finally {
    writeFileSync(file, before);
    rmSync(suite, { force: true });
    rmSync(rounds, { force: true });
  }
});

// @req DISC-7
test("a row of Next stays as the user left it when the page draws again: open after opening, closed after closing", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements");
  await page.waitForSelector("#next-list > li", { state: "attached" });
  const btn = '#next-list > li:first-child [data-act="next-open"]';
  /** Marks the drawn list, picks a range so the page draws Next again, and says whether the row is open. */
  const redrawn = async (r: string) => {
    await page.$eval("#next-list", (d) => ((d as HTMLElement & { old?: boolean }).old = true));
    await page.click(`#ranges button[data-r='${r}']`);
    await page.waitForFunction(() => { const d = document.querySelector("#next-list") as (HTMLElement & { old?: boolean }) | null; return !!d && !d.old; }, undefined, { timeout: 20_000 });
    return page.$eval(btn, (b) => b.getAttribute("aria-expanded"));
  };
  assert.equal(await page.$eval(btn, (b) => b.getAttribute("aria-expanded")), "false", "closed at first");
  await page.click(btn);
  await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-expanded") === "true", btn);
  assert.equal(await redrawn("30d"), "true", "open after opening");
  await page.click(btn);
  await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-expanded") === "false", btn);
  assert.equal(await redrawn("7d"), "false", "closed after closing");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req IMPR-8
test("an AI product set up here (GEMINI.md) with no session raises an improvement naming its rule file and standing tokens; at 80% of Wit's budget another says benchmarks block when over", async ({ S }) => {
  const products = answersFor(S, [["wit_products", { days: 7 }]])[0] as Products;
  const gemini = products.found.find((f) => f.family === "gemini-cli")!;
  // About a quarter of the rule file's characters.
  assert.equal(gemini.standingTokens, Math.round(readFileSync(join(S.root, "GEMINI.md"), "utf8").length / 4));
  const { page, errors } = await openPage(S, "#improvements?details=1");
  const row = page.locator("#v-improvements tbody tr", { hasText: "Gemini CLI" });
  await row.waitFor();
  assert.match((await row.innerText()).replace(/\s+/g, " "), new RegExp(`Gemini CLI is set up in this project \\(GEMINI\\.md\\) but had no session in the last 30 days; its rule files still add about ${gemini.standingTokens} tokens to each of its sessions\\.`));
  await page.close();
  // Wit's own spend: $0.90 of benchmarks an hour ago; a budget set as the Cost view's form does (its same-origin POST).
  const spend = join(S.env.WIT_HOME!, "spend.jsonl");
  writeFileSync(spend, `${JSON.stringify({ at: NOW - 3_600_000, part: "bench", usd: 0.9, count: 1, tokens: 150_000, est: false })}\n`);
  const setBudget = (amount: number) => fetch(`${S.base}api/wit_budget_set`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ amount, period: "week" }) });
  const witRow = async () => {
    const o = await openPage(S, "#improvements?details=1");
    const row = o.page.locator("#v-improvements tbody tr", { hasText: "Wit's own budget" });
    await row.waitFor({ timeout: 20_000 });
    const t = (await row.innerText()).replace(/\s+/g, " ");
    assert.deepEqual(o.errors, []);
    await o.page.close();
    return t;
  };
  try {
    await setBudget(1);
    const near = await witRow();
    assert.match(near, /Wit's own budget is nearly spent Wit has spent \$0\.90 of its \$1\.00 a week \(90%\) on judges, benchmarks and scans\. /);
    assert.doesNotMatch(near, /blocked/);
    await setBudget(0.75);
    assert.match(await witRow(), /Wit's own budget is spent Wit has spent \$0\.90 of its \$0\.75 a week \(120%\) on judges, benchmarks and scans; benchmark runs are blocked until it frees up\./);
  } finally {
    writeFileSync(spend, "");
    await setBudget(0);
  }
  assert.deepEqual(errors, []);
});

// @req UI-25 UI-23
test("lens chips are the products with sessions in the last 365 days and stay when the range narrows; Gemini CLI, set up only, gets no chip and Practices › Products says “set up, no sessions yet” where it is set up", async ({ S }) => {
  const products = answersFor(S, [["wit_products", { days: 365 }]])[0] as Products;
  const { page, errors } = await openPage(S, "#practices?pic=products");
  const chips = () => page.$$eval("#lens .lchip", (b) => b.map((x) => x.textContent!.trim()));
  await page.waitForSelector("#lens .lchip[data-product=codex]", { state: "attached" });
  assert.deepEqual(await chips(), ["All", ...products.products.filter((p) => p.sessions > 0).map((p) => p.label)]);
  assert.deepEqual(await chips(), ["All", "Claude Code", "Codex CLI"]);
  // One hour: no Codex session in it, the chip stays.
  await page.click("#ranges button[data-r='1h']");
  await page.waitForFunction(() => document.querySelector("#ranges button[data-r='1h']")?.getAttribute("aria-pressed") === "true");
  await ready(page, "practices");
  assert.deepEqual(await chips(), ["All", "Claude Code", "Codex CLI"]);
  await page.click("#ranges button[data-r='7d']");
  await ready(page, "practices");
  // Back at 7 days, Codex's sessions are in range again.
  await page.waitForFunction(() => [...document.querySelectorAll("#v-products section[aria-labelledby=prod-h] ul.plain li")].some((l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim() === "Codex CLI Home folder · all projects"), undefined, { timeout: 20_000 });
  // Practices › Products' "Set up here": where each is set up, in the same words as every view.
  const found = await page.$$eval("#v-products section[aria-labelledby=prod-h] ul.plain li", (l) => l.map((x) => (x as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(found, ["Claude Code This project", "Codex CLI Home folder · all projects", `Gemini CLI This project · set up, no sessions yet · about ${products.found.find((f) => f.family === "gemini-cli")!.standingTokens} tokens of rules in every session`]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-21
test("Catalogue's recommendations and their value follow the range picked: 7, 30 and 90 days each ask for their own and show them", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements?pic=catalogue");
  await ready(page, "improvements");
  const shown: Record<string, string> = {};
  // From 7 days (the default) to 30 and 90, and back: each click asks for its own range.
  for (const r of ["30d", "90d", "7d"]) {
    const asked = page.waitForRequest((q) => q.url().includes("/api/wit_discover"), { timeout: 20_000 });
    await page.click(`#ranges button[data-r='${r}']`);
    const input = Object.fromEntries(new URL((await asked).url()).searchParams);
    assert.equal(input.range ?? `${input.days}d`, r);
    const d = answersFor(S, [["wit_discover", input]])[0] as Discover;
    const top = d.recommendations.find((x) => x.kind !== "keep" && x.value.monthly != null);
    await page.waitForFunction((n) => document.querySelector("#sum-improvements .num[data-metric='discover.recommendations'] .num-val")?.textContent === n, String(d.recommendations.length), { timeout: 20_000 });
    const value = await page.$eval("#m-discover-value .num-val", (v) => v.textContent!.trim());
    if (!top) assert.equal(value, "Not priced");
    else assert.ok(value.startsWith("≈"), `${r}: ${value}`);
    // The value a month is the top priced change's (never a Keep), for this range.
    assert.ok((await text(page, "#sum-improvements .headline")).startsWith(`${needsLead(d)}${d.recommendations.length} recommendations; ${top ? `the top priced change is “${top.title}”` : "none has a value yet"}`));
    shown[r] = `${d.recommendations.length} ${value}`;
  }
  // Older sessions count in 30 and 90 days: what Discover finds is not the 7-day list.
  assert.notEqual(shown["7d"], shown["30d"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-30 UI-25
test("the AI product picked stays as you move between views, and picking All clears it for every view", async ({ S }) => {
  const { page, errors } = await openPage(S, "#cost");
  const product = () => page.evaluate(() => new URLSearchParams(location.hash.split("?")[1]).get("product"));
  const pressed = () => page.$eval("#lens .lchip[aria-pressed=true]", (b) => b.textContent!.trim());
  await page.waitForSelector("#lens .lchip[data-product=codex]", { state: "attached" });
  await page.click("#lens .lchip[data-product=codex]");
  await page.waitForFunction(() => location.hash.includes("product=codex"));
  await page.click("#tab-practices");
  await page.waitForFunction(() => location.hash.startsWith("#practices"));
  await page.waitForSelector("#lens .lchip[data-product=codex][aria-pressed=true]", { state: "attached" });
  assert.equal(await product(), "codex", "kept on Practices");
  // All: no product, here and on the next view.
  await page.click('#lens .lchip[data-product=""]');
  await page.waitForFunction(() => !location.hash.includes("product="));
  await page.waitForSelector('#lens .lchip[data-product=""][aria-pressed=true]', { state: "attached" });
  assert.equal(await pressed(), "All");
  await page.click("#tab-cost");
  await page.waitForFunction(() => location.hash.startsWith("#cost"));
  await page.waitForSelector('#lens .lchip[data-product=""][aria-pressed=true]', { state: "attached" });
  assert.equal(await product(), null, "All stays All");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-7
test("Dismiss hides a recommendation's row in this browser until asked: the next takes its place, it stays hidden after a reload, and Show dismissed brings it back", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements");
  await cards(page);
  const first = await page.$eval("#next-list > li article.dcard", (a) => a.closest("li")!.id);
  await page.locator(`#next-list > li[id="${first}"] [data-act=rec-dismiss]`).click();
  await page.waitForFunction((id) => !document.getElementById(id), first, { timeout: 20_000 });
  assert.equal(await page.$eval("#toast", (t) => t.textContent), "Dismissed. The next recommendation is shown; “Show dismissed” brings it back.");
  assert.equal(await page.evaluate(() => document.activeElement?.matches("#next-list > li h3, #next-h")), true, "focus moves to what is shown now");
  await page.reload();
  await ready(page, "improvements");
  await page.waitForSelector("#next-list > li", { state: "attached" });
  assert.equal(await page.$(`[id="${first}"]`), null, "still hidden after a reload");
  await page.click("[data-act=rec-undismiss]");
  await page.waitForSelector(`[id="${first}"]`, { state: "attached", timeout: 20_000 });
  assert.equal(await page.evaluate(() => localStorage.getItem("wit-dismissed")), "[]");
  assert.equal(await page.locator("[data-act=rec-undismiss]").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});
