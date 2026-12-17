/**
 * Improvements and Actions end to end (IMPR-1, IMPR-2, IMPR-3, IMPR-4, IMPR-6, ACT-2, ACT-6,
 * ACT-7, ACT-8, ACT-10): the backlog, its scores and ties, experiments, the hook on every call and
 * its lever, the Actions with their Apply, Undo and Dismiss, and the Coach's "This verdict is wrong",
 * against wit_improvements, wit_actions and wit_quality computed apart under the same frozen clock
 * and store. Seed: req-shell-improve-seed.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-shell-improve
 */
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { range } from "../../src/analyze/modelFit.ts";
import { checkSmallBatch, scoreOf } from "../../src/improve/backlog.ts";
import { slug } from "../../src/core/paths.ts";
import { fmtMoney, fmtMs, fmtNum } from "../../web/src/format.js";
import { answersFor, openPage, ready, uiTest, type Page, type Suite } from "./fixtures.ts";
import { improveSeed } from "./req-shell-improve-seed.ts";
import { claudeSession } from "./req-shell-seed.ts";

const test = uiTest("wit-req-improve", { extra: improveSeed, otherProject: true });

type Item = { id: string; title: string; evidence: string; how: string; area: string; score: number; minutesPerWeek: number; risk: number; effortHours: number; confidence?: number; changeRisk?: number };
type Improvements = { backlog: { ranked: Item[]; held: unknown[] }; experiments: { name: string; verdict: { kind: string; reasons: string[] } }[] };
type Action = { id: string; kind: string; what: string; why: string; principle: string; glossary: string; impact: { unit: string; low: number; high: number; text: string }; confidence: number; score: number; do: string; status: string; snippet: string | null; change: { file: string; diff: string } | null };
type Actions = { actions: Action[]; next: string[] };

const improvements = (S: Suite, input: Record<string, unknown> = {}) => answersFor(S, [["wit_improvements", input]])[0] as Improvements;
const rows = (page: Page) => page.$$eval("#v-improvements table:has(caption) tbody tr", (r) => r.map((x) => [...x.children].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, " ").trim())));
const api = async (S: Suite, tool: string, input: Record<string, unknown> = {}) => (await fetch(`${S.base}api/${tool}?${new URLSearchParams(input as Record<string, string>)}`)).json();
const post = async (S: Suite, tool: string, body: Record<string, unknown>) => {
  const r = await fetch(`${S.base}api/${tool}`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const toast = async (page: Page, re: RegExp) => {
  await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("toast")?.textContent ?? ""), re.source, { timeout: 20_000 });
  return page.$eval("#toast", (t) => t.textContent ?? "");
};

// @req IMPR-1 IMPR-6
test("the backlog names a hook on every call, a failing tool, an unused skill, a reviewer without verdicts and idle products; a project with untimed hooks gets set-up-timing first and no silent-hook alarm; an empty one, an empty list", async ({ S }) => {
  const d = improvements(S);
  for (const id of ["review-verdicts", "hot-hook-guard.sh", "unused-skills", "failing-tool-Bash", "idle-product-cursor", "idle-product-gemini-cli"]) assert.ok(d.backlog.ranked.some((i) => i.id === id), id);
  // A hook on every call replaces the slow-hook item for it.
  assert.ok(!d.backlog.ranked.some((i) => i.id === "slow-hook-guard.sh"));
  const { page, errors } = await openPage(S, "#improvements?details=1");
  await page.waitForSelector("#v-improvements table:has(caption) tbody tr", { state: "attached" });
  const shown = await rows(page);
  // Each with its evidence, the fix, minutes a week, effort and risk, in the engine's order.
  assert.deepEqual(shown.map((r) => r.slice(0, 1).concat(r.slice(2))), d.backlog.ranked.map((i, n) => [String(n + 1), i.area, String(Math.round(i.score)), fmtNum(i.minutesPerWeek), `${fmtNum(i.effortHours)} h`, `${Math.round(i.risk * 100)}%`]));
  for (const [n, i] of d.backlog.ranked.entries()) assert.equal(shown[n]![1], `${i.title} ${i.evidence} ${i.how}`, i.id);
  const hot = d.backlog.ranked.find((i) => i.id === "hot-hook-guard.sh")!;
  // 500 runs at 1 s, 900 ms of each above what a fast hook takes.
  assert.equal(hot.evidence, "It runs on PreToolUse and adds 1.0 s to each of 500 calls (p50): 0.1 h of waiting above what a fast hook takes.");
  assert.match(shown.find((r) => r[1]!.startsWith("Project skill"))![1]!, /^Project skill release-notes was never loaded Never loaded in range: release-notes\./);
  assert.match(shown.find((r) => r[1]!.startsWith("Bash fails"))![1]!, /^Bash fails 100% of the time 20 of 20 calls came back as an error or were refused\./);
  await page.close();
  // Hooks wired, never timed: set up timing first, and no "silent hook" alarm.
  const other = improvements(S, { project: join(S.tmp, "work", "other") });
  assert.deepEqual(other.backlog.ranked.map((i) => i.id), ["setup-timing"]);
  const o = await openPage(S, `#improvements?details=1&project=${encodeURIComponent(join(S.tmp, "work", "other"))}`);
  await o.page.waitForSelector("#v-improvements table:has(caption) tbody tr", { state: "attached" });
  const oRows = await rows(o.page);
  assert.equal(oRows.length, 1);
  assert.equal(oRows[0]![1], `${other.backlog.ranked[0]!.title} ${other.backlog.ranked[0]!.evidence} ${other.backlog.ranked[0]!.how}`);
  assert.doesNotMatch(await o.page.$eval("#v-improvements", (v) => v.textContent ?? ""), /silent/i);
  await o.page.close();
  // Nothing wrong: the list is empty, and says how suggestions appear.
  const e = await openPage(S, `#improvements?details=1&project=${encodeURIComponent(join(S.tmp, "work", "empty"))}`);
  await e.page.waitForSelector("#v-improvements .empty", { state: "attached" });
  assert.equal(improvements(S, { project: join(S.tmp, "work", "empty") }).backlog.ranked.length, 0);
  assert.match(await e.page.$eval("#v-improvements", (v) => (v as HTMLElement).innerText), /Nothing to improve right now\s+Suggestions appear as Wit sees slow hooks, unused skills, costly agents or CI bottlenecks\./);
  assert.deepEqual([...errors, ...o.errors, ...e.errors], []);
  await e.page.close();
});

// @req IMPR-6
test("the AI tab's Cost levers show the hook on every call: its 900 ms above a fast hook on each of 500 runs, with context and CI checks beside it", async ({ S }) => {
  const q = answersFor(S, [["wit_quality", {}]])[0] as { levers: { hooks: { name: string; event: string; runs: number; p50: number; lostMs: number; hot: boolean }[] } };
  assert.deepEqual(q.levers.hooks, [{ name: "guard.sh", event: "PreToolUse", runs: 500, p50: 1000, totalMs: 500_000, lostMs: 450_000, hot: true }]);
  const { page, errors } = await openPage(S, "#cost?details=1");
  const levers = page.locator("#v-ai section", { hasText: "Cost levers" });
  await levers.waitFor();
  const tiles = await levers.locator(".kpis .kpi > span").allTextContents();
  assert.deepEqual(tiles, ["Context over 200k", "Watching CI and PRs", "Hooks on every call"]);
  assert.equal((await levers.locator(".kpi", { hasText: "Hooks on every call" }).innerText()).replace(/\s+/g, " ").trim(), `Hooks on every call ${fmtMs(450_000)} added by guard.sh`);
  const row = await levers.locator("tbody tr").evaluateAll((r) => r.map((x) => [...x.children].map((c) => c.textContent)));
  assert.deepEqual(row, [["guard.sh · every call", "PreToolUse", "500", fmtMs(1000), fmtMs(450_000)]]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req IMPR-2 IMPR-3
test("every score is minutes a week (plus 30 a point of risk) × confidence ÷ (effort × (1 + change risk)); the list runs by score, ties by id", async ({ S }) => {
  const d = improvements(S);
  // Minutes a week are shown whole; the score is from the unrounded figure, so it is within half a minute's worth.
  for (const i of d.backlog.ranked) assert.ok(Math.abs(i.score - scoreOf(i)) <= scoreOf({ minutesPerWeek: 0.5, risk: 0, effortHours: i.effortHours }) + 0.01, `${i.id}: ${i.score} vs ${scoreOf(i)}`);
  assert.equal(d.backlog.ranked.find((i) => i.id === "failing-tool-Bash")!.score, scoreOf(d.backlog.ranked.find((i) => i.id === "failing-tool-Bash")!));
  // The review-verdicts item: 0 min + 30 × risk 1, × 0.5 confidence ÷ (0.25 h × 1).
  assert.equal(scoreOf({ minutesPerWeek: 0, risk: 1, effortHours: 0.25 }), 60);
  const scores = d.backlog.ranked.map((i) => i.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  // Cursor and Gemini CLI score the same: Cursor first by id.
  const [c, g] = ["idle-product-cursor", "idle-product-gemini-cli"].map((id) => d.backlog.ranked.findIndex((i) => i.id === id));
  assert.equal(d.backlog.ranked[c!]!.score, d.backlog.ranked[g!]!.score);
  assert.equal(g, c! + 1);
  const { page, errors } = await openPage(S, "#improvements?details=1");
  await page.waitForSelector("#v-improvements table:has(caption) tbody tr", { state: "attached" });
  const shown = await rows(page);
  assert.deepEqual(shown.map((r) => r[3]), d.backlog.ranked.map((i) => String(Math.round(i.score))));
  assert.deepEqual([shown[c!]![1]!.slice(0, 26), shown[g!]![1]!.slice(0, 29)], ["Use Cursor here, or take o", "Use Gemini CLI here, or take "]);
  assert.match(await page.$eval("#v-improvements", (v) => v.textContent ?? ""), /Score = minutes saved a week × confidence ÷ \(effort × \(1 \+ change risk\)\)\./);
  // Nothing here is too big for one change, so nothing is held back.
  assert.deepEqual(d.backlog.held, []);
  assert.doesNotMatch(await page.$eval("#v-improvements", (v) => v.textContent ?? ""), /Held back/);
  // The headline and the top tile follow the first.
  assert.equal(await page.$eval("#sum-improvements .headline", (h) => h.textContent), `${d.backlog.ranked.length} improvements ranked; start with “${d.backlog.ranked[0]!.title}”.`);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req IMPR-3
test("an item too big for one change, or without its hypothesis or target, is held out of the ranking and listed under Held back with why", async ({ S }) => {
  // No finding today estimates more than 60 changed lines, so the server never holds one: the page's
  // own answer is extended with one, its reasons from the same small-batch rule the server uses.
  const real = improvements(S);
  const big = { ...real.backlog.ranked[0]!, id: "split-monolith", title: "Rewrite the hook runner" };
  const problems = [...checkSmallBatch({ changedLines: 480, hypothesis: big.how, targetMetric: big.area }), ...checkSmallBatch({ changedLines: 50, hypothesis: "", targetMetric: "" })];
  assert.equal(problems.length, 3, problems.join(" | "));
  const page = await S.browser.newPage();
  await page.route(/\/api\/wit_improvements(\?|$)/, async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    body.backlog.held = [{ ...big, problems }];
    await route.fulfill({ response: r, json: body });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${S.base}#improvements?details=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => /Held back/.test(document.querySelector("#v-improvements")?.textContent ?? ""), undefined, { timeout: 30_000 });
  const held = await page.$$eval("#v-improvements li", (l) => l.map((x) => x.textContent!.replace(/\s+/g, " ").trim()).filter((t) => t.startsWith("Rewrite the hook runner")));
  assert.deepEqual(held, [`Rewrite the hook runner ${problems.join("; ")}`]);
  assert.ok(!(await rows(page)).some((r) => r[1]!.startsWith("Rewrite the hook runner")), "a held item is not ranked");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req IMPR-4
test("experiments from .claude/wit.json: ten sessions a side with fewer tokens after is adopt with its interval; one with too few sessions since is inconclusive", async ({ S }) => {
  const d = improvements(S);
  assert.deepEqual(d.experiments.map((e) => [e.name, e.verdict.kind]), [["lean prompts", "adopt"], ["yesterday", "inconclusive"]]);
  const v = d.experiments[0]!.verdict as { kind: string; reasons: string[]; before: number; after: number; interval: [number, number] };
  assert.ok(v.after < v.before && v.interval[1] < 0, "fewer tokens after, the interval clear of zero");
  assert.equal(v.reasons[0], `mean ${v.before} -> ${v.after} (90% interval ${v.interval[0]} to ${v.interval[1]})`);
  assert.match(d.experiments[1]!.verdict.reasons[0]!, /^need at least 10 runs per side \(have \d+ and \d\)$/);
  const { page, errors } = await openPage(S, "#improvements?details=1");
  const exp = page.locator("#v-improvements section", { hasText: "Experiments" });
  await exp.locator("tbody tr").first().waitFor();
  const shown = await exp.locator("tbody tr").evaluateAll((r) => r.map((x) => [...x.children].map((c) => c.textContent!.replace(/^\W+/, "").trim())));
  assert.deepEqual(shown, d.experiments.map((e) => [e.name, e.verdict.kind, e.verdict.reasons.join("; ")]));
  assert.equal(await exp.locator("tbody tr").first().locator(".pill").getAttribute("class"), "pill p-good");
  assert.ok(!(await exp.innerText()).includes("[object Object]"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ACT-7 ACT-2
test("Actions: what to do, why, a principle with its glossary entry, the impact as a range and a confidence, and how (Apply, Practise), ranked by impact × confidence ÷ effort", async ({ S }) => {
  const a = answersFor(S, [["wit_actions", {}]])[0] as Actions;
  assert.deepEqual(a.actions.map((x) => [x.id, x.do]), [["success-check", "apply"], ["context-template", "practise"], ["default-model", "apply"]]);
  const scores = a.actions.map((x) => x.score);
  assert.deepEqual(scores, [...scores].sort((p, q) => q - p));
  // Avoidable spend as a range: never negative, the low end never above the high.
  const dm = a.actions.find((x) => x.id === "default-model")!;
  assert.ok(dm.impact.low >= 0 && dm.impact.low <= dm.impact.high);
  assert.equal(dm.impact.text, `saves ${range(dm.impact.low, dm.impact.high)}/week`);
  const { page, errors } = await openPage(S, "#improvements?details=1");
  await page.waitForSelector("#v-improvements li.act", { state: "attached" });
  const cards = await page.$$eval("#v-improvements li.act", (l) => l.map((x) => ({
    top: (x.querySelector(".act-top") as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
    principle: x.querySelector(".act-top + p")!.textContent!.replace(/\s+/g, " ").trim(),
    glossary: x.querySelector(".act-top + p a")!.getAttribute("href"),
    why: x.querySelector(".act-top + p + p")!.textContent!.trim(),
    buttons: [...x.querySelectorAll(".act-btns .btn")].map((b) => b.textContent),
  })));
  assert.deepEqual(cards.map((c) => c.top), a.actions.map((x) => `${x.what} – Suggested ${x.impact.text} · ${Math.round(x.confidence * 100)}% sure`));
  assert.deepEqual(cards.map((c) => c.principle), a.actions.map((x) => `${x.principle} What's this?`));
  assert.deepEqual(cards.map((c) => c.glossary), a.actions.map((x) => `#glossary?metric=${x.glossary}`));
  assert.deepEqual(cards.map((c) => c.why), a.actions.map((x) => x.why));
  assert.deepEqual(cards.map((c) => c.buttons), [["Apply…", "Dismiss…"], ["Practise in the Coach", "Dismiss…"], ["Apply…", "Dismiss…"]]);
  // The pattern names the same range, and Cost's avoidable spend is the week's high end.
  const route = improvements(S).backlog.ranked.find((i) => i.id === "model-route-questions")!;
  assert.equal(route.title, `Route questions to Haiku: saves ${range(dm.impact.low, dm.impact.high)}/week`);
  const tasks = answersFor(S, [["wit_tasks", {}]])[0] as { totals: { avoidable: number; avoidableLow: number } };
  assert.ok(tasks.totals.avoidableLow >= 0 && tasks.totals.avoidableLow <= tasks.totals.avoidable);
  await page.goto(`${S.base}#cost`, { waitUntil: "domcontentloaded" });
  await ready(page, "cost");
  assert.equal(await page.$eval("#sum-cost .num[data-metric='model.avoidable'] .num-val", (v) => v.textContent), fmtMoney(tasks.totals.avoidable));
  // Default to Sonnet: the shown diff is the project's settings.json, its hooks kept.
  await page.goto(`${S.base}#improvements?details=1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#v-improvements li.act[data-id=default-model] [data-act=action-apply]", { state: "attached" });
  await page.click("#v-improvements li.act[data-id=default-model] [data-act=action-apply]");
  await page.waitForSelector("#apply-dlg[open] .diff", { state: "attached" });
  assert.match(await page.$eval("#apply-dlg", (d) => d.textContent ?? ""), /Changes \.claude\/settings\.json \(project\)|Changes .*\/\.claude\/settings\.json \(project\)/);
  assert.match(await page.$eval("#apply-dlg .diff", (d) => d.textContent ?? ""), /\+\s+"model": "sonnet"/);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ACT-10 ACT-8
test("Apply backs up, writes and refuses a file changed since the diff; again it is a no-op; Undo refuses a file edited since, then restores; Dismiss with a reason hides it and ranks its kind ×0.8", async ({ S }) => {
  const file = join(S.root, "CLAUDE.md");
  const backups = join(S.env.WIT_HOME!, "backups", slug(S.root));
  rmSync(file, { force: true });
  const { page, errors } = await openPage(S, "#improvements?details=1");
  const apply = "#v-improvements li.act[data-id=success-check] [data-act=action-apply]";
  await page.waitForSelector(apply, { state: "attached" });
  await page.click(apply);
  await page.waitForSelector("#apply-dlg[open] .diff", { state: "attached" });
  assert.match(await page.$eval("#apply-dlg", (d) => d.textContent ?? ""), /Creates .*CLAUDE\.md \(project\)\. Wit backs it up first; Undo restores it exactly\./);
  // Someone writes the file while the diff is open: Apply refuses and leaves it.
  writeFileSync(file, "# mine\n");
  await page.click("#apply-dlg [value=apply]");
  assert.match(await toast(page, /Refused/), /^Refused: .*CLAUDE\.md changed since you saw the diff\. Look at the new diff first\.$/);
  assert.equal(readFileSync(file, "utf8"), "# mine\n");
  assert.ok(!existsSync(backups) || readdirSync(backups).length === 0, "no backup for a refused write");
  rmSync(file);
  // Apply for real: backed up first (it didn't exist), then written; the card says Applied with Undo.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(apply, { state: "attached" });
  await page.click(apply);
  await page.waitForSelector("#apply-dlg[open] .diff", { state: "attached" });
  await page.click("#apply-dlg [value=apply]");
  assert.match(await toast(page, /Applied/), /^Applied to .*CLAUDE\.md\. Undo any time from Improvements\.$/);
  const wrote = readFileSync(file, "utf8");
  assert.match(wrote, /npm run verify/);
  const saved = readdirSync(backups);
  assert.equal(saved.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(backups, saved[0]!), "utf8")), { file, existed: false, content: null, at: Date.parse(process.env.WIT_E2E_NOW ?? "2026-06-01T12:00:00Z") });
  await page.waitForSelector("#v-improvements li.act[data-id=success-check] [data-act=action-undo]", { state: "attached", timeout: 20_000 });
  assert.match(await page.$eval("#v-improvements li.act[data-id=success-check] .act-top", (t) => t.textContent ?? ""), /Applied/);
  // Applying again changes nothing: no second backup.
  const again = await post(S, "wit_action_apply", { id: "success-check" });
  assert.equal(again.body.result, "already");
  assert.equal(readdirSync(backups).length, 1);
  assert.equal(readFileSync(file, "utf8"), wrote);
  // Edited after Wit wrote it: Undo refuses.
  writeFileSync(file, `${wrote}\nmine too\n`);
  await page.click("#v-improvements li.act[data-id=success-check] [data-act=action-undo]");
  assert.match(await toast(page, /Refused/), /^Refused: .*CLAUDE\.md was edited after Wit changed it\. Undo by hand, or pass --force to restore the backup anyway\.$/);
  assert.equal(readFileSync(file, "utf8"), `${wrote}\nmine too\n`);
  // Put back as Wit wrote it: Undo removes the file Wit created.
  writeFileSync(file, wrote);
  await page.click("#v-improvements li.act[data-id=success-check] [data-act=action-undo]");
  assert.match(await toast(page, /Removed/), /^Removed .*CLAUDE\.md\.$/);
  assert.equal(existsSync(file), false);
  await page.waitForSelector("#v-improvements li.act[data-id=success-check] [data-act=action-apply]", { state: "attached", timeout: 20_000 });
  // Dismiss Practise one with a reason: hidden from Do this next, its kind ranks lower.
  const before = (await api(S, "wit_actions")) as Actions;
  const ctx = before.actions.find((x) => x.id === "context-template")!;
  await page.click("#v-improvements li.act[data-id=context-template] [data-act=action-dismiss]");
  await page.waitForSelector("#dismiss-dlg[open]", { state: "attached" });
  await page.fill("#dismiss-why", "I always paste the error");
  await page.click("#dismiss-dlg [value=dismiss]");
  assert.equal(await toast(page, /Dismissed/), "Dismissed. Actions like it rank lower now.");
  const after = (await api(S, "wit_actions")) as Actions & { weights?: Record<string, number> };
  const gone = after.actions.find((x) => x.id === "context-template")!;
  assert.equal(gone.status, "dismissed");
  assert.ok(!after.next.includes("context-template"));
  assert.equal(after.actions.at(-1)!.id, "context-template", "dismissed ones go last");
  assert.ok(Math.abs(gone.score - Math.round(ctx.score * 0.8 * 100) / 100) <= 0.02, `${gone.score} vs ${ctx.score} × 0.8`);
  await page.waitForFunction(() => /Dismissed/.test(document.querySelector("#v-improvements li.act[data-id=context-template] .act-top")?.textContent ?? ""), undefined, { timeout: 20_000 });
  await page.goto(`${S.base}#overview`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview");
  assert.equal(await page.$("#sum-overview .do-next li.act[data-id=context-template]"), null);
  // The two refusals (Apply and Undo) come back as errors the browser logs; nothing else.
  assert.deepEqual(errors, Array(2).fill("Failed to load resource: the server responded with a status of 409 (Conflict)"));
  await page.close();
});

// @req ACT-8
test("an applied action is Applied until a relevant prompt comes after it, Measuring with its count until ten have, then Worked or Didn't help, said on its card", async ({ S }) => {
  const NOW_MS = Date.parse(process.env.WIT_E2E_NOW ?? "2026-06-01T12:00:00Z");
  const file = join(S.root, "CLAUDE.md");
  rmSync(file, { force: true });
  const card = "#v-improvements li.act[data-id=success-check]";
  const one = async () => ((await api(S, "wit_actions")) as Actions).actions.find((a) => a.id === "success-check") as Action & { status: string; result: { verdict: string | null; samples: number; text: string } | null };
  const applied = await post(S, "wit_action_apply", { id: "success-check" });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal((await one()).status, "applied", "no relevant prompt since it was applied");
  const { page, errors } = await openPage(S, "#improvements?details=1");
  // Every wait below is for its condition, with no limit of its own: new sessions reach the server's
  // answers when its folder watcher (or its 15 s fallback poll) reads them, which under load can take
  // longer than any fixed wait. Only the test's own timeout bounds them.
  const onCard = async (re: RegExp) => {
    await page.waitForFunction(([sel, src]) => new RegExp(src).test(document.querySelector(sel)?.textContent ?? ""), [card, re.source] as const, { timeout: 0 });
    return page.$eval(card, (c) => c.textContent ?? "");
  };
  assert.match(await onCard(/Applied/), /Applied/);
  // With the check standing in CLAUDE.md, a relevant prompt is a fix that changed source, judged by
  // whether a passing run followed the change: before it, none did; after it, each does.
  const fix = (id: string, at: number, tested: boolean) =>
    claudeSession(S.tmp, S.root, {
      id, at, prompts: ["fix the failing test"], usage: { input: 1000, output: 300, read: 20_000, write: 1000 },
      calls: [{ name: "Edit", input: { file_path: join(S.root, "f0.ts"), old_string: "a", new_string: "b" } }],
      rows: !tested ? [] : [
        { type: "assistant", uuid: `${id}-run`, message: { id: `${id}-mrun`, model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: "tool_use", id: `${id}-trun`, name: "Bash", input: { command: "npm test" } }] } },
        { type: "user", uuid: `${id}-res`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${id}-trun`, content: "ok", is_error: false }] } },
      ],
    });
  const taskCount = async () => ((await api(S, "wit_tasks")) as { count: number }).count;
  const known = await taskCount();
  for (let i = 0; i < 3; i++) fix(`before-${i}`, NOW_MS - (i + 2) * 3_600_000, false);
  // Unchecked fixes from before it was applied are its baseline, not prompts since: once the server
  // has read them, still Applied.
  await expect.poll(taskCount, { timeout: 0, intervals: [250, 500, 1000] }).toBeGreaterThanOrEqual(known + 3);
  assert.equal((await one()).status, "applied", "fixes before the change aren't measured as after it");
  // One relevant prompt after the change: Measuring, 1 of 10.
  fix("after-0", NOW_MS, true);
  let a = await one();
  const statusUntil = (want: RegExp) => expect.poll(async () => (a = await one()).status, { timeout: 0, intervals: [250, 500, 1000] }).toMatch(want);
  await statusUntil(/^measuring$/);
  assert.equal(a.result!.text, `Measuring: ${a.result!.samples} of 10 relevant prompts since.`);
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.match(await onCard(/Measuring/), new RegExp(a.result!.text.replace(/[.]/g, "\\.")));
  // Nine more: a verdict, before against after.
  for (let i = 1; i < 10; i++) fix(`after-${i}`, NOW_MS, true);
  await statusUntil(/^(worked|didnt)$/);
  assert.match(a.result!.text, /^Since you applied it: /);
  await page.reload({ waitUntil: "domcontentloaded" });
  const text = await onCard(a.status === "worked" ? /Worked/ : /Didn't help/);
  assert.ok(text.includes(a.result!.text), text);
  // Leave the project as it was.
  await post(S, "wit_action_undo", { id: "success-check" });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ACT-6
test("“This verdict is wrong” on an overpowered one-point fix on Opus makes tasks like it read harder (Light → Moderate), and model fit's avoidable spend with them; starting fresh resets the cut-offs", async ({ S }) => {
  // What the page's model fit reads from Wit's own server (its store keeps the learned cut-offs).
  const avoidable = async () => ((await api(S, "wit_prompts", { range: "7d" })) as { modelFit: { avoidable: number } }).modelFit.avoidable;
  const before = await avoidable();
  const { page, errors } = await openPage(S, "#coach?details=1");
  const row = page.locator("#v-coach .ptl-row", { hasText: "fix the typo in the f1 comment" }).first();
  await row.waitFor({ state: "attached" });
  await row.click();
  await page.waitForSelector("#coach-card .mfit", { state: "attached" });
  const fit = () => page.$eval("#coach-card .mfit", (m) => (m as HTMLElement).innerText.replace(/\s+/g, " ").trim());
  // One point (a fix) is light by the default cut-offs (light up to 1).
  assert.match(await fit(), /^Model Opus 4\.5 Light task ! Overpowered Light task \(0 tool calls\) on Opus 4\.5: Haiku or Sonnet would do it;/);
  await page.click("#coach-card [data-act=coach-fitwrong]");
  assert.equal(await toast(page, /Thanks/), "Thanks: tasks like this one will be judged a little differently from now on.");
  // The light cut moves one point down: the same point now reads Moderate.
  await page.waitForFunction(() => /Moderate task/.test((document.querySelector("#coach-card .mfit") as HTMLElement | null)?.innerText ?? ""), undefined, { timeout: 20_000 });
  assert.match(await fit(), /^Model Opus 4\.5 Moderate task ! Overpowered Moderate task \(0 tool calls\) on Opus 4\.5: Sonnet would do it;/);
  const harder = await avoidable();
  assert.ok(harder < before, `the saving now counts Sonnet, not Haiku, for tasks like it (${harder} < ${before})`);
  // Start fresh: the scores and the Coach's tuning are deleted; nothing so far is judged again.
  await page.click("[data-act=coach-reset]");
  await page.waitForSelector("#reset-dlg[open]", { state: "attached" });
  assert.match(await page.$eval("#reset-d", (d) => d.textContent ?? ""), /deletes every prompt score for this project and the Coach's tuning/);
  await page.click("#reset-dlg [value=reset]");
  assert.equal(await toast(page, /Started fresh/), "Started fresh. Your next prompt starts the Coach again.");
  assert.equal(await avoidable(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});
