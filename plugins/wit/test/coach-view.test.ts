// The dashboard's Coach view: summary, key numbers, focus card, skills, the prompt timeline and its card (COACH-5, COACH-10, COACH-11).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { coachReport, savePrompt } from "../src/analyze/coach.ts";
import { openStore } from "../src/core/store.ts";
import { coachLine, focusCard, headline, KEY_NUMBERS, keyNumbers, newMoment, renderSummary, search, searchIndex, skillBars, VIEWS, whyPanel } from "../web/src/nav.js";
import { coachCard, renderCoach, scoreDot } from "../web/src/views.js";

const defs = DEFINITIONS as any[];
const NOW = Date.UTC(2026, 11, 6, 12);
const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`);
};

/** A real report: 12 prompts with a missing success check, one sharp prompt. */
function report() {
  const db = openStore(":memory:");
  for (let i = 0; i < 12; i++) savePrompt(db, "s1", NOW - 86_400_000 + i * 60_000, `Fix the crash in src/api/server${i}.ts when the body is empty`);
  savePrompt(db, "s2", NOW - 1000, "Fix `parseRange()` in src/parse.ts. Only change parse.ts; don't touch tests. Run npm test and it should pass.");
  savePrompt(db, "s2", NOW - 500, "yes");
  return coachReport(db, NOW) as any;
}

const card = (over: Record<string, any> = {}) => ({
  session: "s", at: NOW, intent: "fix", score: 64, band: "Developing", text: "Fix the crash <b>", strength: "You named the file.",
  gap: "success", gapLabel: "Success check", gapText: "Say how to check it worked.", rewrite: { before: "Fix the crash <b>", added: " Then run `<test>`.", note: null },
  corrected: false, repeated: false, verify: false, dismissed: false, judged: null, judgeTokens: 512,
  skills: [{ skill: "context", label: "Context", score: 70, hits: ["path"] }, { skill: "fit", label: "Fit", score: 100, hits: [] }], ...over,
});

// @req COACH-11
test("the Coach is a view with its own question, key numbers from the registry, and a one-sentence headline", () => {
  const coach = VIEWS.find((v) => v.key === "coach")!;
  assert.deepEqual(coach.tools, ["wit_prompts", "wit_actions"]);
  assert.ok(VIEWS.find((v) => v.key === "overview")!.tools.includes("wit_prompts"), "the Overview reads it for its weekly sentence");
  assert.deepEqual(KEY_NUMBERS.coach.map((k: any) => k.id), ["coach.promptScore", "coach.weakestSkill", "coach.successCheckRate", "model.fit"]);
  const d = { wit_prompts: report(), wit_definitions: { definitions: defs } };
  const nums = keyNumbers("coach", d, defs);
  assert.equal(nums[0]!.display, String(d.wit_prompts.score));
  assert.equal(nums[1]!.display, `Success check · ${d.wit_prompts.weakest.score}`);
  assert.equal(headline("coach", nums, d), d.wit_prompts.sentence);
  const html = renderSummary("coach", d, defs, {});
  has(html, d.wit_prompts.sentence, 'class="focus"', "This week's focus", "<ins>", "You did it here");
  assert.equal((html.match(/class="focus"/g) ?? []).length, 1, "exactly one tip");
  // Every key number opens a "Why?" with its driver.
  for (const k of KEY_NUMBERS.coach) assert.match(whyPanel("coach", k.id, d, defs), /class="why"/);
  has(whyPanel("coach", "coach.weakestSkill", d, defs), 'role="meter"', "aria-valuetext");
  has(whyPanel("coach", "coach.successCheckRate", d, defs), "This week's focus");
  has(whyPanel("coach", "coach.promptScore", d, defs), "prompts");
  // Calibrating, with and without prompts; no data.
  const cal = { wit_prompts: { ...d.wit_prompts, calibrating: true, score: null, scored: 3, needed: 10, days: [{ day: "2026-12-06", score: 70, prompts: 1 }], weakest: null, successCheckRate: null, focus: { ...d.wit_prompts.focus, skill: "context" }, moments: [] } };
  assert.equal(keyNumbers("coach", cal, defs)[0]!.display, "Calibrating 3/10");
  has(whyPanel("coach", "coach.promptScore", cal, defs), "1 prompt");
  has(whyPanel("coach", "coach.successCheckRate", cal, defs), "A success check is");
  has(whyPanel("coach", "model.fit", cal, defs), "No prompts with a model to judge yet");
  assert.equal(keyNumbers("coach", { wit_prompts: { ...cal.wit_prompts, scored: 0 } }, defs)[0]!.display, "–");
  assert.equal(keyNumbers("coach", cal, defs)[1]!.display, "–");
  assert.match(whyPanel("coach", "coach.promptScore", { wit_prompts: { ...cal.wit_prompts, days: [] } }, defs), /No prompts scored in the last 14 days/);
  assert.equal(skillBars([]), "");
  assert.equal(focusCard(null), "");
  assert.equal(focusCard({ focus: null }), "");
  const bare = focusCard({ focus: { label: "Scope", tip: "Say what's in bounds.", example: { before: "x", added: "", note: "trim it" }, good: null } });
  has(bare, "trim it");
  assert.ok(!bare.includes("<ins>") && !bare.includes("You did it here"));
  assert.ok(!focusCard({ focus: { label: "Scope", tip: "t", example: null, good: null } }).includes("rw-fig"));
});

// @req COACH-5
test("the details list your prompts with score dots; one opens a card with strength, gap, rewrite and the judge", () => {
  const d = report();
  const html = renderCoach(d, { now: NOW });
  has(html, "Skills", "Weekly recap", "Your prompts", "Start fresh", "wit prompts reset", 'class="ptl"', 'data-act="coach-open"', "reply (not scored)");
  assert.equal(renderCoach(null), '<div class="notice"><p>Waiting for the first numbers…</p></div>');
  // Colour is never the only cue: each dot carries its number and band in words.
  assert.equal(scoreDot(null, null), '<span class="sdot s-none" title="Not scored">–</span>');
  has(scoreDot(90, "Sharp"), "s-good", "of 100, Sharp");
  has(scoreDot(50, "Needs work"), "s-bad");
  has(scoreDot(65, "Developing"), "s-warn");
  // The open card.
  const p = card();
  const open = renderCoach({ ...d, prompts: [{ ...d.prompts[0], session: "s", at: NOW }] }, { selected: p, canReset: true, now: NOW });
  has(open, 'aria-expanded="true"', 'id="coach-card"', "Went well:", "Success check:", "<ins> Then run `&lt;test&gt;`.</ins>", "Fix the crash &lt;b&gt;", "about 512 tokens", "This tip is wrong", 'data-act="coach-reset"');
  assert.ok(!open.includes("wit prompts reset") && !open.includes('role="note"'));
  has(renderCoach(d, { canReset: true, aside: "Still on disk: ~/<p>.broken." }), '<p class="notice code-path" role="note">Still on disk: ~/&lt;p&gt;.broken.</p>');
  has(renderCoach(d, { selected: d.selected }), "Your prompts");
  // The judge's states, a dismissed tip, an error, a reply, a sharp prompt.
  has(coachCard(card({ judged: { score: 88, rewrite: "Better <i>", gap: "add a check" } })), "Claude's version", "Better &lt;i&gt;", "add a check");
  assert.ok(!coachCard(card({ judged: { score: 88, rewrite: "B", gap: "" } })).includes('<p class="meta"></p>'));
  has(coachCard(card(), { judging: true }), "Asking Claude…");
  const dismissed = coachCard(card({ dismissed: true }));
  has(dismissed, "Thanks, noted");
  assert.ok(!dismissed.includes("This tip is wrong") && !dismissed.includes("rw-fig"));
  has(coachCard(card(), { error: "boom" }), 'role="alert"', "boom");
  const reply = coachCard(card({ score: null, band: null, intent: "reply", gap: null, strength: null, rewrite: null }));
  has(reply, "aren't scored");
  assert.ok(!reply.includes("cc-acts"));
  const sharp = coachCard(card({ score: 92, band: "Sharp", gap: null, rewrite: null, verify: true }));
  has(sharp, "Nothing to add", "ask Claude below to check it");
  assert.ok(!sharp.includes("This tip is wrong"));
  has(coachCard(card({ rewrite: { before: "x", added: "", note: "Shorter." }, skills: [{ skill: "fit", label: "Fit", score: 40, hits: [] }] })), "Shorter.", "nothing detected");
  assert.equal(coachCard(null), "");
  // Empty list, recap with a gain and a reset date.
  const none = renderCoach({ ...d, prompts: [], recap: { weekOf: "2026-11-30", gain: { label: "Context", delta: 6 }, best: 81, focus: null }, resetAt: NOW });
  has(none, "No prompts yet", "Context (+6)", "<b>Personal best:</b> 81", "keep going", "Last started fresh");
  has(renderCoach({ ...d, recap: { ...d.recap, best: null, focus: "Scope" } }), "after calibration", "Scope");
});

// @req COACH-10
test("milestones toast once and only when new; the Overview shows the Coach's sentence once a week; ⌘K finds the Coach", () => {
  const m = [{ kind: "best", text: "New personal best: 80.", at: 20 }, { kind: "first", text: "First", at: 10 }];
  assert.equal(newMoment(m, 0), null, "a first visit only marks them seen");
  assert.equal(newMoment(m, 20), null);
  assert.equal(newMoment(m, 15)!.text, "New personal best: 80.");
  assert.equal(newMoment([], 5), null);
  assert.equal(newMoment(undefined, 5), null);
  const c = { calibrating: false, scored: 20, sentence: "Prompting is Solid (74).", recap: { weekOf: "2026-11-30" } };
  assert.equal(coachLine(c, ""), "Prompting is Solid (74).");
  assert.equal(coachLine(c, "2026-11-30"), null, "already shown this week");
  assert.equal(coachLine({ ...c, calibrating: true }, ""), null);
  assert.equal(coachLine({ ...c, scored: 0 }, ""), null);
  assert.equal(coachLine(null, ""), null);
  assert.equal(coachLine({ calibrating: false, scored: 3, sentence: "s" }, ""), "s");
  has(renderSummary("overview", { wit_status: { waiting: [], inFlight: [] } }, defs, { coachLine: "Prompting is Solid (74)." }), '<p class="coach-line"><a href="#coach">Prompting is Solid (74).</a></p>');
  const idx = searchIndex(defs, []);
  assert.equal(search(idx, "how's my prompting")[0]!.target.view, "coach");
  assert.equal(search(idx, "prompt coach")[0]!.target.view, "coach");
  const fresh = search(idx, "start fresh")[0]!;
  assert.deepEqual(fresh.target, { view: "coach", details: true });
});

// @req COACH-15 COACH-16 COACH-17
test("the Coach view shows the cost header, the suggestions and why a prompt cost, all as text", async () => {
  const { promptCostLine, suggestionList, whyCostRow } = await import("../web/src/views.js");
  assert.equal(promptCostLine(null), "");
  assert.equal(promptCostLine({ prompts: 0 }), "");
  has(promptCostLine({ prompts: 1, priced: 0 }), "1 prompt in this range", "no dollar figures");
  has(promptCostLine({ prompts: 3, priced: 2, median: 0.2, top10: 1.5 }), "3 prompts", "median $0.20", "top 10% from $1.50", "1 unpriced left out");
  assert.ok(!promptCostLine({ prompts: 2, priced: 2, median: 0.2, top10: 1.5 }).includes("unpriced"));
  assert.equal(suggestionList([]), "");
  assert.equal(suggestionList(null), "");
  const sug = suggestionList([{ label: "Success", tip: "Say <when> done", example: { before: "fix it", added: " — done when tests pass" }, worth: { did: 0.01, didnt: 0.3, prompts: 24 } }, { label: "Scope", tip: "t", example: { before: "b", added: null }, worth: null }, { label: "Context", tip: "t", example: null, worth: null }]);
  has(sug, "Say &lt;when&gt; done", "<ins> — done when tests pass</ins>", "cost $0.01 a turn against $0.30 (24 prompts)");
  assert.equal(whyCostRow(null), "");
  has(whyCostRow({ cost: 0.42, replies: 2, rereadPerReply: 60000, cacheRead: 120000, fresh: 3000, output: 500, subagents: [{ type: "scout", tokens: 9000 }], largestOutputs: [{ name: "Read", chars: 40000 }] }),
    "Why it cost $0.42", "2 replies, each re-reading about 60k tokens", "Subagent scout: 9.0k tokens", "Read returned about 10k tokens");
  has(whyCostRow({ cost: null, replies: 1, rereadPerReply: null, cacheRead: 0, fresh: 1, output: 1, subagents: [], largestOutputs: [] }), "Why it cost what it did", "1 reply</li>");
  has(renderCoach({ ...report(), suggestions: [{ label: "Scope", tip: "t", example: null, worth: null }], cost: { prompts: 1, priced: 1, median: 0.1, top10: 0.1 } }), "Suggestions", "median $0.10");
});

// @req COACH-13 COACH-15
test("the Coach shows each prompt's Cost size and how many prompts are in each size, beside the cost header", async () => {
  const { costSizeLine, INTENT_LABEL } = await import("../web/src/views.js");
  assert.equal(costSizeLine(null), "");
  assert.equal(costSizeLine({ prompts: 0 }), "");
  const sizes = [
    { id: "light", label: "Light", cost: 0.05, tokens: 250000 },
    { id: "typical", label: "Typical", cost: 0.5, tokens: 1000000 },
    { id: "heavy", label: "Heavy", cost: 2, tokens: 5000000 },
    { id: "very-heavy", label: "Very heavy", cost: null, tokens: null },
  ];
  const counts = [{ id: "light", count: 3 }, { id: "typical", count: 1 }, { id: "heavy", count: 0 }, { id: "very-heavy", count: 2 }];
  has(costSizeLine({ prompts: 6, sizes }, counts.slice(1)), "Light (under $0.05) 0");
  assert.equal(costSizeLine({ prompts: 2 }), "", "no bands, no line");
  has(costSizeLine({ prompts: 6, sizes }, counts), "Cost size:", "Light (under $0.05) 3", "Typical (under $0.50) 1", "Heavy (under $2.00) 0", "Very heavy (from $2.00) 2");
  const r = report();
  const html = renderCoach(r, { now: NOW });
  has(html, "Light (under $0.05)", `Light (under $0.05) ${r.costSizes[0].count}`);
  // Each prompt's row names its size.
  has(html, `${(INTENT_LABEL as any)[r.prompts[0].intent]} · ${r.costSizes.find((s: any) => s.id === r.prompts[0].size).label} · `);
  const bare = renderCoach({ ...r, prompts: [{ ...r.prompts[0], size: undefined }] }, { now: NOW });
  assert.ok(!bare.includes("undefined") && bare.includes(`${(INTENT_LABEL as any)[r.prompts[0].intent]} · `), "a prompt without a size shows none");
});

// @req COACH-1
test("every intent the categoriser gives has a label in the Coach: an opinion prompt never reads \"undefined\"", async () => {
  const { INTENTS } = await import("../src/analyze/prompts.ts");
  const { INTENT_LABEL } = await import("../web/src/views.js");
  for (const i of INTENTS) assert.ok((INTENT_LABEL as Record<string, string>)[i], i);
  const db = openStore(":memory:");
  savePrompt(db, "s", NOW - 1000, "what do you think, is zod better than yup for this?");
  const r = coachReport(db, NOW) as any;
  assert.equal(r.prompts[0].intent, "opinion");
  const html = renderCoach(r, { now: NOW });
  has(html, "opinion · ");
  assert.ok(!html.includes("undefined"));
  has(coachCard({ ...card(), intent: "opinion" }), "opinion prompt");
});
