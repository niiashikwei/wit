/**
 * Code › Delivery's requirements (Flow's until 2.16) end to end (FLOW-1, FLOW-3, FLOW-5..FLOW-8, QUAL-2, QUAL-8), in headless
 * Chrome against a project seeded with a third session (req-flow-seed.ts) that asked questions and a
 * plan the person took a while to answer, ran tests and a ship script in the background (three e2e
 * runs failing, one stopped by hand), held its work up with hooks, interrupted, was turned down once,
 * compacted, and had two review agents give verdicts; and with a revert and an AI co-authored,
 * squash-merged PR landing on main. Every expected figure comes from the tools' own answers
 * (answersFor), formatted as the page formats them; the seed's own counts are checked as such.
 *
 * Run: npm run build && npx playwright test req-flow-delivery
 */
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { countOf, fmtMoney, fmtMs, fmtNum, fmtPct, fmtUnit } from "../../web/src/format.js";
import { answersFor, openPage, ready, settle, uiTest, type Page, type Suite } from "./fixtures.ts";
import { commit, HOUR, MIN, NOW, projectDir, reviewRun, Session, shaOf, writeSession } from "./req-flow-seed.ts";

/** The third session starts five hours before NOW. */
const T = NOW - 5 * HOUR;
const E2E = "npm run test:e2e -- --ci 2>&1 | tail -40";

function seed(root: string, tmp: string) {
  const dir = projectDir(root, tmp);
  const s = new Session("s3", root);
  s.prompt(T, "ship the release");
  // A prompt hook holding the prompt 12 s.
  s.hook(T + 1000, "UserPromptSubmit", "UserPromptSubmit", "bash .claude/hooks/gate.sh", 12_000, "s3-prompt");
  // Two questions and a plan, answered after 20, 18 and 20 minutes.
  s.call(T + MIN, "q1", "AskUserQuestion", { questions: [{ question: "Which version should ship?" }] });
  s.result(T + 21 * MIN, "q1", "2.0");
  s.call(T + 22 * MIN, "p1", "ExitPlanMode", { plan: "Bump, tag, push." });
  s.result(T + 40 * MIN, "p1", "Approved");
  s.call(T + 41 * MIN, "q2", "AskUserQuestion", { questions: [{ question: "Push the tag now?" }] });
  s.result(T + 61 * MIN, "q2", "Yes");
  // The local pipeline: e2e tests fail three times in four, a ship script is stopped by hand, a wait is no step.
  s.background(T + 62 * MIN, "b1", E2E, "Run e2e tests", { at: T + 64 * MIN, status: "failed" });
  s.hook(T + 62 * MIN + 500, "PreToolUse", "PreToolUse:Bash", "bash .claude/hooks/guard.sh", 9000, "b1");
  s.background(T + 65 * MIN, "b2", E2E, "Run e2e tests", { at: T + 67 * MIN, status: "failed" });
  s.background(T + 68 * MIN, "b3", E2E, "Run e2e tests", { at: T + 70 * MIN, status: "failed" });
  s.background(T + 71 * MIN, "b4", E2E, "Run e2e tests", { at: T + 72 * MIN, status: "completed" });
  s.background(T + 73 * MIN, "b5", "bash scripts/ship.sh full --fast", "Ship it", { at: T + 80 * MIN, status: "stopped" });
  s.background(T + 81 * MIN, "b6", "sleep 30 && tail -5 ship.log", "Wait for the log", { at: T + 82 * MIN, status: "completed" });
  // A Stop hook holding the turn's end 150 s.
  s.stopHooks(T + 83 * MIN, "bash .claude/hooks/stop.sh", 150_000, "s3-stop");
  // An interrupt, a call turned down, a failing tool call, a compaction.
  s.prompt(T + 84 * MIN, "[Request interrupted by user]");
  s.call(T + 85 * MIN, "rm1", "Bash", { command: "rm -rf build" });
  s.lines.push(JSON.stringify({ sessionId: "s3", cwd: root, gitBranch: "main", timestamp: new Date(T + 85 * MIN + 5000).toISOString(), uuid: "s3-deny", type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "rm1", is_error: true, content: "The user doesn't want to proceed with this tool use." }] } }));
  s.lines.push(JSON.stringify({ sessionId: "s3", cwd: root, gitBranch: "main", timestamp: new Date(T + 86 * MIN).toISOString(), uuid: "s3-compact", type: "system", subtype: "compact_boundary" }));
  // Review agents: code-reviewer asks for changes once in three verdicts (and once gives none); security-reviewer approves all ten.
  (["changes-required", "approve", "approve", null] as const).forEach((v, i) => reviewRun(dir, s, T + (90 + 5 * i) * MIN, `c${i}`, "code-reviewer", v));
  for (let i = 0; i < 10; i++) reviewRun(dir, s, T + (120 + 5 * i) * MIN, `s${i}`, "security-reviewer", "approve");
  writeSession(dir, s);
  // On main: change 3 reverted two minutes after it landed, then an AI co-authored squash-merged PR.
  const sha3 = shaOf(root, "feat: change 3");
  commit(root, tmp, NOW - 8 * MIN, `Revert "feat: change 3"\n\nThis reverts commit ${sha3}.`, () => rmSync(join(root, "f3.ts")));
  commit(root, tmp, NOW - 5 * MIN, "fix: tidy the parser (#12)\n\nCo-Authored-By: Claude <noreply@anthropic.com>", () => writeFileSync(join(root, "f1.ts"), "export const v1 = 1;\nexport const w1 = 11;\n"));
}

const test = uiTest("wit-flow-delivery", { extra: seed, otherProject: true });

type Kpi = { label: string; value: string; sub: string; cls: string };
/** The key-number tiles in a section of the details, by label. */
async function kpis(page: Page, scope: string): Promise<Record<string, Kpi>> {
  const list = await page.$$eval(`${scope} .kpi`, (ks) => ks.map((k) => ({
    label: (k.querySelector("span")?.textContent ?? "").trim(),
    value: (k.querySelector("b")?.textContent ?? "").trim(),
    sub: (k.querySelector("small")?.textContent ?? "").trim(),
    cls: k.className,
  })));
  return Object.fromEntries(list.map((k) => [k.label, k]));
}
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());
/** A section's table rows (by its heading), as cell texts. */
const tableRows = (page: Page, scope: string, heading: string) =>
  page.$$eval(`${scope} section`, (ss, h) => {
    const s = ss.find((x) => x.querySelector("h2")?.textContent === h);
    return s ? [...s.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.replace(/\s+/g, " ").trim())) : null;
  }, heading);
/** Code › Delivery, where Flow's page is since 2.16 (FLOW-14). */
const DELIVERY = "#code?pic=delivery";
/** The page's key numbers by metric: the value as shown (no trend) and the band in words. */
const tiles = (page: Page) =>
  page.$$eval("#sum-code div.num[data-metric]", (ns) => Object.fromEntries(ns.map((n) => [n.getAttribute("data-metric"), [n.querySelector(".num-val")!.firstChild!.textContent!.trim(), (n.querySelector(".num-band") as HTMLElement).innerText.trim()]]))) as Promise<Record<string, [string, string]>>;
const ask = (S: Suite, tool: string, input: Record<string, unknown> = {}) => answersFor(S, [[tool, input]])[0] as any;

/** Picks a range from the scope bar and waits for the view to fill in again. */
async function pickRange(page: Page, label: string, view: string) {
  await page.getByRole("group", { name: "Time range" }).getByRole("button", { name: label, exact: true }).click();
  await page.waitForFunction((l) => document.querySelector(`[aria-pressed="true"]`)?.textContent === l, label);
  await ready(page, view);
}

// @req FLOW-1 FLOW-14
test("Code › Delivery shows the four DORA metrics with their bands and a weekly trend; a revert fails its deploy and the range changes the figures", async ({ S }) => {
  const d = ask(S, "wit_dora", { range: "7d" });
  // The seed: six changes landed on main, the revert failing change 3 two minutes after it shipped.
  assert.deepEqual([d.deploys, d.failureRate.failed, d.restore.samples, d.restore.p50], [6, 1, 1, 2 * MIN]);
  const { page, errors } = await openPage(S, DELIVERY);
  await page.waitForSelector("#dl-recent", { state: "attached" });
  // The key numbers, each with its band in words.
  const k = await tiles(page);
  assert.deepEqual([k["dora.deployFrequency"]![0], k["dora.leadTime"]![0], k["dora.changeFailureRate"]![0]], [fmtUnit(d.frequency.perWeek, "perWeek"), fmtMs(d.leadTime.p50), fmtPct(d.failureRate.rate)]);
  for (const id of ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate"]) assert.ok(k[id]![1], `${id} has a band`);
  // Time to restore, as a median with its values; what counts as a deploy, in words.
  assert.match(await text(page, "#dl-deploys"), /Time to restore: median 2 min \(2 min\), from the deploy that needed a fix to the successful deploy that ships it/);
  assert.match(await text(page, "#dl-foot"), /^These figures are for the whole range \(7 days\), not one commit\. A deploy is each commit landed on main \(rule main/);
  // The weekly trend: one bar per week, the deploy that needed a fix hatched.
  const weekBars = await page.$$eval('#dl-deploys svg[aria-label^="Deploys per week"] rect', (rs) => rs.length);
  assert.ok(weekBars >= d.weeks.length, `a bar per week (${weekBars} for ${d.weeks.length})`);
  assert.equal(d.weeks.reduce((n: number, w: { failed: number }) => n + w.failed, 0), 1);
  // The deploy the revert failed says so, with the time it took to restore.
  const recent = await page.$$eval("#dl-recent tbody tr", (rs) => rs.map((r) => [...r.querySelectorAll("td")].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, " ").trim())));
  const failed = recent.find((r) => r[2] === "feat: change 3")!;
  assert.match(failed[7]!, /needed a fix: revert · fixed in 2 min/);
  assert.equal(recent.filter((r) => r[7] === "ok").length, 5);
  // Over 30 days the same six deploys are fewer a week.
  const d30 = ask(S, "wit_dora", { range: "30d" });
  await pickRange(page, "30 days", "code");
  await page.waitForFunction((v) => document.querySelector('#sum-code .num[data-metric="dora.deployFrequency"] .num-val')?.textContent?.startsWith(v), fmtUnit(d30.frequency.perWeek, "perWeek"));
  assert.notEqual(fmtUnit(d30.frequency.perWeek, "perWeek"), fmtUnit(d.frequency.perWeek, "perWeek"));
  assert.match(await text(page, "#dl-foot"), /whole range \(30 days\)/);
  assert.deepEqual(errors, []);
});

// @req FLOW-6
test("the local pipeline shows background runs, the share failing, time lost and each step by name, most failures first; a step failing three times raises an improvement", async ({ S }) => {
  const d = ask(S, "wit_dora", { range: "7d" });
  const pl = d.pipeline;
  // The seed: five steps' runs (the sleep is no step), three failed, one stopped by hand, 6 min lost.
  assert.deepEqual([pl.runs, pl.failed, pl.stopped, pl.lostMs], [5, 3, 1, 6 * MIN]);
  const { page, errors } = await openPage(S, DELIVERY);
  await page.waitForSelector("#dl-pipeline table");
  assert.match(await text(page, "#dl-pipeline"), new RegExp(`Background runs: 5 · failing ${fmtPct(3 / 4)} \\(runs stopped by hand count as neither\\) · time lost to failed runs: 6 min`));
  // Each step by its script or tool and subcommand, the one failing most first, then All; the waiting command is not a step.
  const rows = await page.$$eval("#dl-pipeline tbody tr", (rs) => rs.map((r) => [...r.children].map((c) => c.textContent!.replace(/\s+/g, " ").trim())));
  const row = (label: string, x: { runs: number; failed: number; stopped: number; p50?: number | null; lostMs: number }) => [label, `${x.runs} · ${x.failed} · ${x.stopped}`, x.p50 != null ? fmtMs(x.p50) : "–", x.lostMs ? fmtMs(x.lostMs) : "–"];
  assert.deepEqual(rows, [...pl.steps.map((s: { step: string; label: string; runs: number; failed: number; stopped: number; p50: number | null; lostMs: number }) => row(`${s.step} ${s.label}`, s)), row("All", pl)]);
  assert.deepEqual(pl.steps.map((s: { step: string }) => s.step), ["npm run test:e2e", "ship.sh full"]);
  // The improvement for the step that keeps failing.
  const imp = ask(S, "wit_improvements", { range: "7d" }).backlog.ranked.find((i: { id: string }) => i.id === "pipeline:npm run test:e2e");
  assert.equal(imp.title, 'Make "Run e2e tests" pass first time');
  await page.evaluate(() => { location.hash = "#improvements?details=1"; });
  await ready(page, "improvements");
  await page.waitForFunction((t) => document.querySelector("#main")!.textContent!.includes(t), imp.title);
  assert.match(await text(page, "#main"), /It failed 3 of 4 background runs: 6 minutes of runs that had to be done again\./);
  assert.deepEqual(errors, []);
});

// @req FLOW-7
test("Code › Delivery gives Claude's cost per deploy over the DORA range in deploy frequency's subtitle, marked ≈: all usage in it divided by its deploys", async ({ S }) => {
  const d = ask(S, "wit_dora", { range: "7d" });
  const q = ask(S, "wit_quality", { range: "7d" });
  // All usage in the range (the quality tool prices the same rows) over its six deploys.
  assert.ok(Math.abs(d.cost.total - q.efficiency.cost) < 1e-9);
  assert.ok(Math.abs(d.cost.perDeploy - d.cost.total / 6) < 1e-9);
  const { page, errors } = await openPage(S, DELIVERY);
  const sub = () => text(page, '#sum-code .num[data-metric="dora.deployFrequency"] .num-sub');
  assert.match(await sub(), new RegExp(`^≈${fmtMoney(d.cost.perDeploy).replace(/[$.]/g, "\\$&")} per deploy · last `));
  // Another project, which shipped nothing: nothing per deploy, never a division by zero.
  const other = join(S.tmp, "work", "other");
  const none = ask(S, "wit_dora", { range: "7d", project: other });
  assert.deepEqual([none.deploys, none.cost.perDeploy], [0, null]);
  await page.goto(`${S.base}${DELIVERY}&project=${encodeURIComponent(other)}`);
  await page.waitForFunction(() => document.querySelector('#sum-code .num[data-metric="dora.deployFrequency"] .num-sub')?.textContent === "no deploys in range");
  assert.deepEqual(errors, []);
});

// @req FLOW-3
test("time hooks hold up work (prompt, tool-call and Stop hooks) is totalled and shown per prompt, graded against 10 and 30 seconds", async ({ S }) => {
  const q = ask(S, "wit_quality", { range: "7d" });
  // The seed: a 12 s prompt hook, a 9 s PreToolUse hook and a 150 s Stop hook.
  assert.equal(q.process.hookWaitMs, 171_000);
  const per = q.process.hookWaitPerPrompt;
  assert.ok(per > 10_000 && per <= 30_000, `per prompt ${per}`);
  const { page, errors } = await openPage(S, "#cost?details=1");
  await page.waitForSelector("#v-ai .kpi");
  const k = (await kpis(page, "#v-ai"))["Hooks hold each prompt"]!;
  assert.deepEqual([k.value, k.sub], [fmtMs(per), `${fmtMs(171_000)} waiting in all: before prompts, tool calls and turn ends`]);
  // Over 10 s a prompt and up to 30 s: needs a look.
  assert.match(k.cls, /\bwarn\b/);
  assert.deepEqual(errors, []);
});

// @req FLOW-5
test("how long sessions sat stopped waiting on the person: the total, the usual and slowest answers; three slow waits raise an improvement", async ({ S }) => {
  const w = ask(S, "wit_quality", { range: "7d" }).waiting;
  // The seed: two questions and a plan, answered after 20, 18 and 20 minutes.
  assert.deepEqual([w.blocking, w.answered, w.totalMs, w.longest, w.slow], [3, 3, 58 * MIN, 20 * MIN, 3]);
  const { page, errors } = await openPage(S, "#cost?details=1");
  await page.waitForSelector("#v-ai .kpi");
  const k = await kpis(page, "#v-ai");
  assert.deepEqual([k["Sessions waited on you"]!.value, k["Sessions waited on you"]!.sub], [fmtMs(58 * MIN), "3 questions, plans and go-aheads that stopped work"]);
  assert.match(k["Sessions waited on you"]!.cls, /\bwarn\b/);
  assert.deepEqual([k["Usual time to answer"]!.value, k["Usual time to answer"]!.sub], [fmtMs(w.p50), `slowest tenth over ${fmtMs(w.p90)}`]);
  assert.match(k["Usual time to answer"]!.cls, /\bwarn\b/);
  // Over three waits past 15 minutes: notifications and batching are suggested.
  await page.evaluate(() => { location.hash = "#improvements?details=1"; });
  await ready(page, "improvements");
  await page.waitForFunction(() => document.querySelector("#main")!.textContent!.includes("Get told when a session waits on you"));
  assert.match(await text(page, "#main"), /3 of 3 questions, plans and go-aheads waited over 15 minutes for an answer; sessions sat stopped 1\.0 h in all\./);
  assert.match(await text(page, "#main"), /Turn on notifications in the Claude app/);
  assert.deepEqual(errors, []);
});

// @req QUAL-8
test("each review agent's runs, change requests, catch rate and cost, the overall catch rate, and a reviewer that approved all ten raises an improvement", async ({ S }) => {
  const rv = ask(S, "wit_quality", { range: "7d" }).reviewers as { name: string; runs: number; approved: number; changes: number; noVerdict: number; cost: number; catchRate: number | null; costPerCatch: number | null }[];
  assert.deepEqual(rv.map((r) => [r.name, r.runs, r.approved, r.changes, r.noVerdict]), [["security-reviewer", 10, 10, 0, 0], ["code-reviewer", 4, 2, 1, 1]]);
  const { page, errors } = await openPage(S, "#cost?details=1");
  await page.waitForSelector("#v-ai .kpi");
  const k = (await kpis(page, "#v-ai"))["Reviewers' catch rate"]!;
  assert.deepEqual([k.value, k.sub], [fmtPct(1 / 13), "1 change request in 13 verdicts"]);
  const rows = await tableRows(page, "#v-ai", "Reviewers");
  assert.deepEqual(rows, rv.map((r) => [r.name, String(r.runs), String(r.changes), fmtPct(r.catchRate), fmtMoney(r.cost)]));
  // Hovering the cost shows what each change request cost.
  const title = await page.$$eval("#v-ai section", (ss) => ss.find((s) => s.querySelector("h2")?.textContent === "Reviewers")!.querySelectorAll("tbody tr")[1]!.querySelector("td:last-child")!.getAttribute("title"));
  assert.equal(title, `${fmtMoney(rv[1]!.costPerCatch)} per change request`);
  // The reviewer that never asked for a change in ten verdicts.
  await page.evaluate(() => { location.hash = "#improvements?details=1"; });
  await ready(page, "improvements");
  await page.waitForFunction(() => document.querySelector("#main")!.textContent!.includes("Rethink security-reviewer: it approved all 10 reviews"));
  assert.deepEqual(errors, []);
});

// @req FLOW-8
test("the Review stage is graded on landings (batches within ten minutes) reviewed by either route: a squash-merged PR, or a review agent's approval since the previous landing", async ({ S }) => {
  const h = ask(S, "wit_health", { range: "7d" });
  const review = h.stages.find((s: { key: string }) => s.key === "review");
  const [either, pr, agent] = review.metrics;
  // Six landings, one by a PR; the four commits ten minutes apart and the revert land as one batch, the PR as another; twelve approvals cap at 100%.
  // The batch is reviewed by the approvals before it, the PR by itself: both landings reviewed, and the stage is graded on that alone.
  assert.deepEqual([either.id, either.value, either.graded, pr.id, pr.value, pr.graded, agent.id, agent.value, agent.graded, review.status], ["review.landedReviewed", 1, undefined, "review.prShare", 1 / 6, false, "review.agentApproval", 1, false, "good"]);
  assert.equal(pr.status, "bad", "shown, but not graded");
  const { page, errors } = await openPage(S, "#overview?details=1");
  await page.waitForSelector("#v-health .stage");
  const stage = await page.$$eval("#v-health .stage", (ss) => {
    const s = ss.find((x) => x.querySelector("h3")?.textContent === "Review")!;
    return { cls: s.className, items: [...s.querySelectorAll("li")].map((li) => (li as HTMLElement).innerText.replace(/\s+/g, " ").trim()) };
  });
  assert.match(stage.cls, /\bs-good\b/);
  assert.deepEqual(stage.items, ["Landings reviewed by either route 100% target ≥ 80%", `Changes landed by merge or PR ${fmtPct(1 / 6)} target ≥ 80%`, "Landings approved by a review agent 100% target ≥ 80%"]);
  assert.deepEqual(errors, []);
});

// @req QUAL-2 UI-34
test("Cost's AI effectiveness: AI co-authored share of commits and lines, redone lines against everyone else's, tokens and cost per AI commit and line, cache, corrections, interrupts, denials, compactions, tool errors; Code › Tests' test-to-code ratio and changed-code coverage, and the Map's churn hotspots", async ({ S }) => {
  const q = ask(S, "wit_quality", { range: "7d" });
  // The seed: one AI co-authored commit of six, an interrupt, a call turned down, a compaction.
  assert.deepEqual([q.commits, q.ai.commits, q.process.interrupts, q.process.denials, q.process.compactions], [6, 1, 1, 1, 1]);
  const { page, errors } = await openPage(S, "#cost?details=1");
  await page.waitForSelector("#v-ai .kpi");
  const k = await kpis(page, "#v-ai");
  const pairs: [string, string, string][] = [
    ["AI co-authored commits", fmtPct(q.ai.share), `1 of 6 commits · ${fmtPct(q.ai.lineShare)} of lines`],
    ["AI lines redone in 14 days", fmtPct(q.rework.ai.rate, 1), `others: ${fmtPct(q.rework.human.rate, 1)}`],
    ["Tokens per AI commit", fmtNum(q.efficiency.tokensPerCommit), `${fmtMoney(q.efficiency.costPerCommit)} each`],
    ["Tokens per AI line", fmtNum(q.efficiency.tokensPerLine), "new tokens ÷ lines added"],
    ["Cache hit rate", fmtPct(q.efficiency.cacheHit), "higher is cheaper"],
    ["Compactions", "1", `in ${q.process.sessions} sessions · they shrink the context`],
    ["Corrections", fmtPct(q.process.correctionRate), countOf(q.process.corrections ?? 0, "prompt") + " pushed back"],
    ["Interrupts", "1", "you stopped Claude mid-task"],
    ["Permission denials", "1", "tool calls you turned down"],
    ["Tool calls failing", fmtPct(q.process.toolErrorRate, 1), `${fmtNum(q.process.toolCalls)} calls`],
  ];
  for (const [label, value, sub] of pairs) assert.deepEqual([label, k[label]?.value, k[label]?.sub], [label, value, sub]);
  // Code › Tests' details (Quality's until UI-34): test lines per code line and coverage of changed code.
  await page.evaluate(() => { location.hash = "#code?pic=tests&details=1"; });
  await ready(page, "code");
  await page.waitForSelector("#v-changes .kpi");
  const kq = await kpis(page, "#v-changes");
  assert.deepEqual([kq["Test lines per code line"]!.value, kq["Test lines per code line"]!.sub], [q.tests.all.ratio.toFixed(2), `${q.tests.all.test} test · ${q.tests.all.src} code lines added`]);
  assert.deepEqual([kq["Changed code covered"]!.value, kq["Changed code covered"]!.sub], [fmtPct(q.changedCoverage.lines), `${q.changedCoverage.measured} of ${q.changedCoverage.files} changed files measured`]);
  // The churn hotspots are under the Map's details, beside the structure they change.
  await page.evaluate(() => { location.hash = "#code?details=1"; });
  await page.waitForSelector("#v-churn table");
  const hot = await tableRows(page, "#v-churn", "Hotspots");
  assert.deepEqual(hot!.map((r) => r[0]), q.hotspots.map((h: { path: string }) => h.path));
  // f1.ts changed twice, once by Claude: the most churn, first.
  assert.deepEqual(hot![0], ["f1.ts", "2", String(q.hotspots[0].churn), String(q.hotspots[0].lines), "1"]);
  await settle(page);
  assert.deepEqual(errors, []);
});
