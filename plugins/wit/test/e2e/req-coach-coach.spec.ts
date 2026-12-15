/**
 * The Coach's requirements end to end in headless Chrome, on the default seed plus one session of
 * every kind of prompt the Coach treats differently (req-coach-seed.ts: a question, a reply, a
 * prompt corrected next, one with three failed tool calls, a pasted error, a very heavy one on Opus,
 * one on a model with no price, a subagent and large tool outputs). Each number on screen is checked
 * against Wit's own answer for the same frozen store (answersFor) or worked out here from the
 * Coach's rules (scoreOf, detect, clarityChecks, estimateTokens). The judge runs a stand-in
 * `claude` (WIT_CLAUDE_BIN) that counts its calls. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-coach-coach
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detect, scoreOf, bandOf, type Intent, type Skills } from "../../src/analyze/prompts.ts";
import { clarityChecks } from "../../src/analyze/clarity.ts";
import { estimateTokens } from "../../src/improve/promptJudge.ts";
import { fmtMoney, fmtNum } from "../../web/src/format.js";
import { INTENT_LABEL as LABELS } from "../../web/src/views.js";
import { answersFor, axe, NOW, openPage, uiTest, type Page, type Suite } from "./fixtures.ts";
import { COACH_PROMPTS as P, coachSeed, DAY } from "./req-coach-seed.ts";

/** The stand-in judge: counts each call in a file beside it and answers as the rubric asks. */
const JUDGE = { score: 82, strength: "Names the failing test.", gap: "Say which test.", rewrite: "fix the failing test in parser.test.ts, then run npm test" };
const test = uiTest("wit-req-coach", {
  extra: (root, tmp) => {
    coachSeed(root, tmp);
    const bin = join(tmp, "fake-claude.sh");
    writeFileSync(bin, `#!/bin/sh\ncat > /dev/null\necho x >> "${join(tmp, "judge-calls")}"\necho '${JSON.stringify(JUDGE)}'\n`);
    chmodSync(bin, 0o755);
    process.env.WIT_CLAUDE_BIN = bin;
  },
});
test.afterAll(() => { delete process.env.WIT_CLAUDE_BIN; });

type Prompt = { session: string; at: number; intent: Intent; score: number | null; band: string | null; excerpt: string; size: string; gap: string | null };
type Coach = {
  score: number; band: string; sentence: string; modelFit: { avoidablePerWeek: number }; scored: number; prompts: Prompt[]; skills: { label: string; level: string; score: number }[];
  focus: { label: string; tip: string; example: { before: string; added: string | null } }; recap: { weekOf: string; best: number; focus: string; gain: { label: string; delta: number } | null };
  cost: { prompts: number; priced: number; median: number; top10: number; sizes: { id: string; label: string; cost: number | null }[] };
  costSizes: { id: string; label: string; count: number }[]; suggestions: { skill: string; label: string; tip: string; example: { before: string; added: string | null } | null }[];
  moments: { text: string; at: number }[];
};
type Selected = {
  text: string; intent: Intent; score: number | null; strength: string | null; gap: string | null; gapLabel: string; gapText: string; rewrite: { before: string; added: string } | null;
  skills: { skill: string; label: string; score: number; hits: string[] }[];
  why: { cost: number | null; replies: number; rereadPerReply: number | null; cacheRead: number; fresh: number; output: number; subagents: { type: string; tokens: number }[]; largestOutputs: { name: string; chars: number }[] };
};
// The page asks for the Coach over its default range, 7 days.
const coach = (S: Suite) => answersFor(S, [["wit_prompts", { range: "7d" }]])[0] as Coach;
const prompt = (c: Coach, text: string) => c.prompts.find((p) => p.excerpt === text.slice(0, p.excerpt.length) && text.startsWith(p.excerpt) && p.session === "c1")!;
const selected = (S: Suite, p: Prompt) => (answersFor(S, [["wit_prompts", { session: p.session, at: p.at, limit: 1, range: "7d" }]])[0] as { selected: Selected }).selected;
const INTENT_LABEL = LABELS as Record<string, string>;
const SIZE = { light: "Light", typical: "Typical", heavy: "Heavy", "very-heavy": "Very heavy" } as Record<string, string>;

/** Opens the Coach's details; the prompt list is drawn. */
async function openCoach(S: Suite) {
  const o = await openPage(S, "#coach?details=1");
  await o.page.waitForSelector("#v-coach .ptl-row", { state: "attached" });
  return o;
}
/** Opens one prompt's card from its row by keyboard, and returns the card's text. */
async function openCard(page: Page, p: Prompt) {
  const row = `#v-coach .ptl-row[data-session="${p.session}"][data-at="${p.at}"]`;
  await page.focus(row);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "coach-card");
  return page.$eval("#coach-card", (c) => (c as HTMLElement).innerText);
}
/** The card's "Skill by skill" lines, as shown: "Label: score hits". */
const skillLines = (page: Page) => page.$$eval("#coach-card details li", (l) => l.map((x) => (x.textContent ?? "").replace(/\s+/g, " ").trim()));
const expectLines = (s: Selected) => s.skills.map((k) => `${k.label}: ${k.score} ${k.hits.join(", ") || "nothing detected"}`);

// @req COACH-1
test("each prompt shows the intent it was for; a reply is listed but not scored; a question is never asked for a success check, scope or examples", async ({ S }) => {
  const c = coach(S);
  const { page, errors } = await openCoach(S);
  const rows = await page.$$eval("#v-coach .ptl-row", (r) => r.map((x) => ({ session: (x as HTMLElement).dataset.session, at: Number((x as HTMLElement).dataset.at), dot: x.querySelector(".sdot")!.textContent, meta: x.querySelector(".meta")!.textContent })));
  assert.equal(rows.length, c.prompts.length);
  rows.forEach((r, i) => {
    const p = c.prompts[i]!;
    assert.deepEqual([r.session, r.at], [p.session, p.at], "newest first, as the Coach answers");
    assert.ok(r.meta!.startsWith(`${INTENT_LABEL[p.intent]} · `), `${p.excerpt}: ${r.meta}`);
  });
  // The seeded kinds: a question, a reply, fixes, features and a refactor.
  const intentOf = (t: string) => prompt(c, t).intent;
  assert.deepEqual([intentOf(P.question), intentOf(P.opinion), intentOf(P.reply), intentOf(P.pasted), intentOf(P.corrected), intentOf(P.heavy)], ["question", "opinion", "reply", "fix", "feature", "refactor"]);
  const opinion = rows.find((r) => r.at === prompt(c, P.opinion).at)!;
  assert.match(opinion.meta!, /^opinion · /, "an opinion is labelled, never blank");
  const reply = rows.find((r) => r.at === prompt(c, P.reply).at)!;
  assert.deepEqual([reply.dot, reply.meta!.startsWith("reply (not scored) · ")], ["–", true], "a reply is kept, not scored");
  assert.match(await openCard(page, prompt(c, P.reply)), /Replies such as “yes” or “go ahead” aren't scored\./);
  await page.click("[data-act=coach-close]");
  await openCard(page, prompt(c, P.question));
  const q = await skillLines(page);
  const asked = q.map((l) => l.split(":")[0]);
  for (const never of ["Success check", "Scope & constraints", "Examples & preferences"]) assert.ok(!asked.includes(never), `a question is never asked for ${never}`);
  assert.deepEqual(asked, ["Specificity", "Fit"]);
  // A feature is asked for all six.
  await page.click("[data-act=coach-close]");
  await openCard(page, prompt(c, P.corrected));
  assert.deepEqual((await skillLines(page)).map((l) => l.split(":")[0]), ["Context", "Success check", "Specificity", "Scope & constraints", "Examples & preferences", "Fit"]);
  await page.click("[data-act=coach-close]");
  await openCard(page, prompt(c, P.question));
  assert.deepEqual(q, expectLines(selected(S, prompt(c, P.question))));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-2 COACH-12
test("a prompt's score is the weighted mean of its skills; a correction next takes 40 off fit, three failed tool calls 4 off the score; the clarity checks that applied show on its card", async ({ S }) => {
  const c = coach(S);
  const { page, errors } = await openCoach(S);
  const shown = async (p: Prompt) => Number(await page.$eval(`#v-coach .ptl-row[data-session="${p.session}"][data-at="${p.at}"] .sdot`, (d) => d.firstChild!.textContent));
  const skillsOf = (s: Selected): Skills => Object.fromEntries(s.skills.map((k) => [k.skill, { score: k.score, hits: k.hits }]));
  // A plain prompt: its six-skill score is the weighted mean of the skills that apply.
  for (const text of [P.pasted, P.heavy, P.unpriced, P.question]) {
    const p = prompt(c, text);
    const s = selected(S, p);
    assert.equal(await shown(p), scoreOf(skillsOf(s)), `${text}: the weighted mean`);
    await openCard(page, p);
    assert.deepEqual(await skillLines(page), expectLines(s), `${text}: skill by skill`);
    await page.click("[data-act=coach-close]");
  }
  // Corrected next ("no, that's wrong") within 30 minutes: fit is the rules' fit less 40.
  const cp = prompt(c, P.corrected);
  const cs = selected(S, cp);
  const rules = detect(P.corrected, cs.intent);
  await openCard(page, cp);
  assert.ok((await skillLines(page)).includes(`Fit: ${Math.max(0, rules.fit!.score - 40)} corrected`), "fit less 40, marked corrected");
  assert.equal(await shown(cp), scoreOf(skillsOf(cs)));
  await page.click("[data-act=coach-close]");
  // Three failed tool calls before the next prompt: 4 off the weighted mean.
  const np = prompt(c, P.noError);
  const ns = selected(S, np);
  assert.equal(await shown(np), scoreOf(skillsOf(ns))! - 4, "three failed tool calls take 4 off");
  // The clarity checks: "pastes the error" applied to both error prompts; it failed on one (context marked down, no-error), passed on the other.
  const checks = (t: string) => clarityChecks(t).find((x) => x.id === "pastes-error");
  assert.deepEqual([checks(P.noError)?.passed, checks(P.pasted)?.passed], [false, true]);
  await openCard(page, np);
  const noErr = (await skillLines(page)).find((l) => l.startsWith("Context:"))!;
  assert.match(noErr, /no-error/, "the failed check shows on the card");
  assert.ok(Number(noErr.split(" ")[1]) <= 70, "and marks context down to at most 70");
  await page.click("[data-act=coach-close]");
  await openCard(page, prompt(c, P.pasted));
  const pasted = (await skillLines(page)).find((l) => l.startsWith("Context:"))!;
  assert.doesNotMatch(pasted, /no-error/);
  assert.match(pasted, /error/, "the pasted error is the context detector's hit");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-4
test("the headline is the 14 days' scores shrunk toward 65 as if 5 more prompts had scored it, with its band, its change against the fortnight before and one sentence", async ({ S }) => {
  const c = coach(S);
  const shrink = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) + 5 * 65) / (xs.length + 5));
  const scores = c.prompts.map((p) => p.score).filter((s): s is number => s != null);
  const shrunk = shrink(scores);
  assert.ok(scores.length >= 10, "past calibration");
  // The fortnight before: the three sharp prompts 20 days ago.
  const month = answersFor(S, [["wit_prompts", { range: "30d" }]])[0] as Coach;
  const before = month.prompts.filter((p) => p.at <= NOW - 14 * DAY && p.score != null).map((p) => p.score!);
  assert.equal(before.length, 3);
  const change = shrunk - shrink(before);
  assert.ok(change < 0, "down against the sharp fortnight");
  assert.equal(scores.length + before.length, c.scored);
  const band = bandOf(shrunk)!;
  assert.equal(band, "Needs work", "under 60");
  const { page, errors } = await openPage(S, "#coach");
  assert.equal(await page.$eval("#sum-coach .headline", (h) => h.textContent), `Prompting is ${band} (${shrunk}) and down ${-change} this fortnight. Next step up: success checks.`);
  assert.equal(await page.$eval('#sum-coach [data-metric="coach.promptScore"] .num-val', (b) => b.textContent), String(shrunk));
  assert.equal(await page.$eval('#sum-coach [data-metric="coach.promptScore"]', (n) => n.className), "num s-bad", "Needs work reads as bad");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-5
test("a prompt's card gives one strength, one gap and a minimal rewrite with only the missing part highlighted; skills show their mastery; exactly one focus tip", async ({ S }) => {
  const c = coach(S);
  const { page, errors } = await openCoach(S);
  const p = prompt(c, P.unpriced);
  const s = selected(S, p);
  const text = await openCard(page, p);
  assert.ok(s.strength && s.gap && s.rewrite, "this prompt has all three");
  assert.ok(text.includes(`Went well: ${s.strength}`));
  assert.ok(text.includes(`${s.gapLabel}: ${s.gapText}`));
  assert.equal(await page.$eval("#coach-card .rw-fig .rw", (r) => r.textContent), s.rewrite!.before + s.rewrite!.added);
  assert.equal(await page.$eval("#coach-card .rw-fig ins", (r) => r.textContent), s.rewrite!.added, "only the added part is highlighted");
  assert.ok(s.rewrite!.before === P.unpriced, "the rewrite keeps the prompt as written");
  // The gap is the weakest applicable skill under 70.
  const weakest = [...s.skills].sort((a, b) => a.score - b.score)[0]!;
  assert.ok(weakest.score < 70);
  // Mastery: every skill's level from its last 20 prompts, as the Coach answers.
  const levels = await page.$$eval("#v-coach .skills li", (l) => l.map((x) => [x.querySelector(".sk-l")!.textContent, x.querySelector(".lvl")!.textContent, x.querySelector(".stamp")!.textContent]));
  assert.deepEqual(levels, c.skills.map((k) => [k.label, k.level, String(k.score)]));
  assert.ok(levels.every(([, l]) => ["Learning", "Practising", "Proficient", "Mastered"].includes(l!)));
  // Exactly one focus tip, for the weakest skill, with a before/after from your own prompts.
  assert.equal(await page.$$eval(".focus", (f) => f.length), 1);
  assert.equal(await page.$eval(".focus h2", (h) => h.textContent), c.focus.label);
  assert.equal(await page.$eval(".focus .rw", (r) => r.textContent), c.focus.example.before + (c.focus.example.added ?? ""));
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-13 COACH-15
test("the prompt list's cost header: how many, the median and the top 10% from priced turns only, the unpriced left out, beside the Cost size bands with their counts; each prompt names its size", async ({ S }) => {
  const c = coach(S);
  assert.equal(c.cost.prompts - c.cost.priced, 1, "the prompt on a model with no price");
  const { page, errors } = await openCoach(S);
  const metas = await page.$$eval("#v-coach .section .meta, #v-coach p.meta", (m) => m.map((x) => x.textContent ?? ""));
  assert.ok(metas.includes(`${c.cost.prompts} prompts in this range · median ${fmtMoney(c.cost.median)} · top 10% from ${fmtMoney(c.cost.top10)} · 1 unpriced left out`), metas.join("\n"));
  const bands = c.cost.sizes.map((s, i) => `${s.label} (${s.cost == null ? `from ${fmtMoney(c.cost.sizes[i - 1]!.cost)}` : `under ${fmtMoney(s.cost)}`}) ${c.costSizes[i]!.count}`);
  assert.equal(await page.$eval("#v-coach .cost-sizes", (p) => p.textContent), `Cost size: ${bands.join(" · ")}`);
  assert.equal(bands[0], "Light (under $0.05) " + c.costSizes[0]!.count);
  assert.equal(c.costSizes.reduce((n, s) => n + s.count, 0), c.prompts.length, "every prompt in one size");
  assert.equal(prompt(c, P.heavy).size, "very-heavy", "the Opus refactor");
  assert.equal(prompt(c, P.unpriced).size, "light", "the unpriced one sized by its tokens");
  const heavyMeta = await page.$eval(`#v-coach .ptl-row[data-at="${prompt(c, P.heavy).at}"] .meta`, (m) => m.textContent);
  assert.match(heavyMeta!, /^refactor · Very heavy · /);
  for (const p of c.prompts) assert.ok(SIZE[p.size]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-16
test("a prompt's card says why it cost what it did: replies and the conversation each re-read, cache, new input and output, its subagents and largest tool outputs", async ({ S }) => {
  const c = coach(S);
  const p = prompt(c, P.corrected);
  const w = selected(S, p).why;
  assert.deepEqual(w.subagents.map((a) => [a.type, a.tokens]), [["scout", 9600]], "the scout it started");
  assert.deepEqual(w.largestOutputs.map((o) => [o.name, o.chars]), [["Read", 8000], ["Grep", 2000]], "its two tool outputs, largest first");
  const { page, errors } = await openCoach(S);
  await openCard(page, p);
  assert.equal(await page.$eval("#coach-card .why-cost h4", (h) => h.textContent), `Why it cost ${fmtMoney(w.cost)}`);
  assert.deepEqual(await page.$$eval("#coach-card .why-cost li", (l) => l.map((x) => x.textContent)), [
    `${w.replies} repl${w.replies === 1 ? "y" : "ies"}, each re-reading about ${fmtNum(w.rereadPerReply)} tokens of conversation`,
    `${fmtNum(w.cacheRead)} tokens read from cache · ${fmtNum(w.fresh)} new input · ${fmtNum(w.output)} output`,
    `Subagent scout: ${fmtNum(9600)} tokens`,
    `Read returned about ${fmtNum(2000)} tokens`,
    `Grep returned about ${fmtNum(500)} tokens`,
  ]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-17
test("suggestions: up to three habits, weakest skill first and the first the week's focus, each with a before→after from your own prompts", async ({ S }) => {
  const c = coach(S);
  assert.ok(c.suggestions.length >= 1 && c.suggestions.length <= 3);
  const { page, errors } = await openCoach(S);
  const items = await page.$$eval("#v-coach ol.plain:not(.ptl) > li", (l) => l.map((x) => ({ label: x.querySelector("b")!.textContent, rw: x.querySelector(".rw")?.textContent ?? null, ins: x.querySelector(".rw ins")?.textContent ?? null })));
  assert.deepEqual(items.map((i) => i.label), c.suggestions.map((s) => s.label));
  assert.equal(items[0]!.label, c.recap.focus, "the first is the week's focus");
  assert.equal(items[0]!.label, c.focus.label);
  c.suggestions.forEach((s, i) => {
    assert.equal(items[i]!.rw, s.example ? s.example.before + (s.example.added ?? "") : null);
    assert.equal(items[i]!.ins, s.example?.added ?? null);
  });
  // Model fit, furthest behind, is this week's focus and leads; then the weakest skills, in rising order of their score.
  assert.equal(c.suggestions[0]!.skill, "model");
  const score = (label: string) => c.skills.find((k) => k.label === label)!.score;
  const scores = c.suggestions.slice(1).map((s) => score(s.label));
  assert.deepEqual(scores, [...scores].sort((a, b) => a - b));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-10
test("rewards stay quiet: a new milestone shows once as a toast, the weekly recap, the Coach's sentence on the Overview once a week; no streaks or points", async ({ S }) => {
  const c = coach(S);
  const { page, errors } = await openCoach(S);
  // A first visit only marks the milestones seen: no toast.
  assert.equal(await page.$eval("#toast", (t) => (t as HTMLElement).hidden), true);
  // A returning visit that last saw an older milestone gets one toast for the newest.
  await page.evaluate(() => localStorage.setItem("wit-coach-moment", "1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !(document.getElementById("toast") as HTMLElement).hidden, undefined, { timeout: 20_000 });
  assert.equal(await page.$eval("#toast", (t) => t.textContent), c.moments[0]!.text);
  assert.equal(await page.evaluate(() => localStorage.getItem("wit-coach-moment")), String(c.moments[0]!.at));
  // Reloaded again: seen, so no toast.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#v-coach .ptl-row", { state: "attached" });
  await page.waitForTimeout(500);
  assert.equal(await page.$eval("#toast", (t) => (t as HTMLElement).hidden), true, "shown once");
  const recap = await page.$$eval("#v-coach .recap li", (l) => l.map((x) => x.textContent));
  assert.deepEqual(recap, [`Biggest gain: ${c.recap.gain ? `${c.recap.gain.label} (+${c.recap.gain.delta})` : "none this week yet"}`, `Personal best: ${c.recap.best}`, `Next week's focus: ${c.recap.focus}`]);
  assert.match(await page.$eval("#v-coach", (v) => v.textContent ?? ""), new RegExp(`Week of ${c.recap.weekOf}`, "i"));
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /streak|points|leaderboard|badge/i);
  // The Overview carries the Coach's sentence the first time this week, then not again.
  await page.evaluate(() => localStorage.removeItem("wit-coach-week"));
  await page.goto(S.base + "#overview", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#sum-overview .coach-line a", { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval("#sum-overview .coach-line a", (a) => [a.textContent, a.getAttribute("href")].join(" ")), `${c.sentence}${c.modelFit.avoidablePerWeek >= 1 ? ` You'd save ~${fmtMoney(c.modelFit.avoidablePerWeek)}/week by right-sizing models.` : ""} #coach`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#sum-overview .headline", { state: "attached" });
  await page.waitForTimeout(500);
  assert.equal(await page.$("#sum-overview .coach-line"), null, "once a week");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-8
test("the judge runs only when asked, from a POST with Wit's header: its token cost shown first, its answer on the card, cached for 24 hours", async ({ S, request }) => {
  const calls = join(S.tmp, "judge-calls");
  const c = coach(S);
  const p = prompt(c, P.pasted);
  const { page, errors, requests } = await openCoach(S);
  await openCard(page, p);
  assert.equal(await page.$eval("[data-act=coach-judge]", (b) => b.textContent), `Show a better version (Claude, about ${fmtNum(estimateTokens(P.pasted))} tokens)`);
  assert.ok(!existsSync(calls) && !requests.some((u) => u.includes("wit_prompt_judge")), "opening a card asks nothing of Claude");
  // Never as a GET, never without Wit's header or from another origin.
  const url = `${S.base}api/wit_prompt_judge`;
  const body = { session: p.session, at: p.at };
  assert.equal((await request.get(`${url}?session=${p.session}&at=${p.at}`)).status(), 405);
  assert.equal((await request.post(url, { data: body })).status(), 403);
  assert.equal((await request.post(url, { data: body, headers: { "x-wit": "1", origin: "http://evil.example" } })).status(), 403);
  assert.ok(!existsSync(calls), "none of those reached the judge");
  await page.click("[data-act=coach-judge]");
  await page.waitForSelector("#coach-card .judged", { state: "attached", timeout: 20_000 });
  assert.equal(await page.$eval("#coach-card .judged h4", (h) => (h.textContent ?? "").replace(/\s+/g, " ")), `Claude's version (${JUDGE.score} of 100, Haiku)`);
  assert.equal(await page.$eval("#coach-card .judged .rw", (r) => r.textContent), JUDGE.rewrite);
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 1);
  // Asked again within 24 hours: the cached answer, no second call.
  const again = await page.evaluate(async (b) => (await fetch("/api/wit_prompt_judge", { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify(b) })).json(), body);
  assert.deepEqual([again.cached, again.score], [true, JUDGE.score]);
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 1, "cached: Claude asked once");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req COACH-9
test("\"This tip is wrong\" dismisses the tip and lowers that skill's weight by 10%: the prompts' scores move by exactly that", async ({ S }) => {
  const c = coach(S);
  const target = c.prompts.find((p) => p.session === "s1" && p.gap === "success")!;
  const s = selected(S, target);
  const skills: Skills = Object.fromEntries(s.skills.map((k) => [k.skill, { score: k.score, hits: k.hits }]));
  const { page, errors } = await openCoach(S);
  await openCard(page, target);
  assert.equal(await page.$eval("[data-act=coach-wrong]", (b) => b.dataset.skill), "success");
  await page.click("[data-act=coach-wrong]");
  await page.waitForFunction(() => /Thanks, noted: this kind of tip counts less from now on\./.test(document.getElementById("coach-card")?.textContent ?? ""), undefined, { timeout: 20_000 });
  assert.equal(await page.$("#coach-card [data-act=coach-wrong]"), null, "dismissed: no second click");
  assert.equal(await page.$("#coach-card .rw-fig"), null, "the dismissed tip's rewrite goes too");
  // The list is read again with the new weight: success counts 0.9 of what it did.
  const expected = scoreOf(skills, { success: 0.9 })!;
  assert.notEqual(expected, scoreOf(skills), "the weight change moves this prompt's score");
  // The card, read again, shows the prompt's new score.
  assert.equal(await page.$eval("#coach-card h3 .sdot", (d) => d.firstChild!.textContent), String(expected));
  assert.deepEqual(errors, []);
  await page.close();
});
