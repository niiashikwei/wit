// The Prompt Coach's scoring engine: intents, detectors gated by intent, anti-gaming, coaching, shrinkage (COACH-1–COACH-5).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPLIES, bandOf, coach, detect, intentOf, masteryOf, nearDuplicate, scoreOf, scorePrompt, shingles, shrink, SKILLS,
} from "../src/analyze/prompts.ts";

// @req COACH-1
test("each prompt gets the intent it was for, and replies aren't scored", () => {
  const cases: [string, string][] = [
    ["yes", "reply"],
    ["[Request interrupted by user]", "reply"],
    ["the dashboard header", "reply"],
    ["the dashboard header on the left side of the page today", "explore"],
    ["give me a status update", "question"],
    ["will typescipt be better than python? whats your honest opinion", "opinion"],
    ["react vs svelte?", "opinion"],
    ["what do you think of this approach", "opinion"],
    ["what does the parser do with tabs?", "question"],
    ["explain the parser", "explore"],
    ["fix the failing login test", "fix"],
    ["refactor the store module", "refactor"],
    ["review my last commit", "review"],
    ["deploy to staging", "ops"],
    ["add a dark mode toggle", "feature"],
    ["write docs for the CLI", "feature"],
  ];
  for (const [text, intent] of cases) assert.equal(intentOf(text), intent, text);
  // Skills fit the intent: a question is never asked for a test to run; a reply has none.
  assert.ok(!APPLIES.question.includes("success") && !APPLIES.explore.includes("success"));
  assert.ok(APPLIES.fix.includes("success") && APPLIES.feature.includes("examples"));
  assert.deepEqual(APPLIES.reply, []);
  const q = scorePrompt("what does the parser do with tabs?");
  assert.deepEqual(Object.keys(q.skills).sort(), ["fit", "specificity"]);
  const r = scorePrompt("yes");
  assert.equal(r.score, null);
  assert.equal(r.coaching.gap, null);
  assert.equal(bandOf(null), null);
});

// @req COACH-2
test("six rule-based skills score a prompt, weighted, and tuning moves the weights", () => {
  const strong = scorePrompt("Fix the off-by-one in `parseRange()` in src/collect/parse.ts: TypeError: x is undefined at parse.ts:12:4. Only change parse.ts; don't touch the tests. Run npm test and it should pass.");
  assert.equal(strong.intent, "fix");
  assert.deepEqual(Object.keys(strong.skills).sort(), ["context", "fit", "scope", "specificity", "success"]);
  assert.ok(strong.score! >= 85, String(strong.score));
  assert.equal(strong.verify, true, "85 and up is flagged for the judge");
  assert.equal(bandOf(strong.score), "Sharp");
  const weak = scorePrompt("fix it");
  assert.ok(weak.score! < 60, String(weak.score));
  assert.equal(bandOf(weak.score), "Needs work");
  assert.equal(weak.verify, false);
  assert.deepEqual(weak.skills.specificity!.hits, ["verb", "vague"]);
  assert.deepEqual(weak.skills.fit!.hits, ["short"]);
  assert.deepEqual([bandOf(75), bandOf(65)], ["Solid", "Developing"]);
  // Every detector family fires on something.
  const d = detect("Add a `Toggle` like @src/ui/Button.tsx, e.g. a switch; prefer CSS over JS. ```ts\nx\n``` Only change the header. Leave the footer alone. To reproduce, open the page; verify it renders.", "feature");
  assert.deepEqual(d.examples!.hits, ["like", "eg", "prefer", "code"]);
  assert.deepEqual(d.scope!.hits, ["only", "bounds"]);
  assert.deepEqual(d.success!.hits, ["repro", "verify"]);
  assert.deepEqual(d.context!.hits, ["file", "path", "symbol"]);
  const long = detect(Array(1000).fill("word").join(" "), "fix");
  assert.deepEqual([long.fit!.hits, long.fit!.score], [["long"], 40]);
  assert.equal(detect("how?", "question").specificity!.hits.includes("verb"), true);
  // Weights: the same skills score differently when one counts less.
  const skills = { context: { score: 100, hits: [] }, success: { score: 0, hits: [] } };
  assert.equal(scoreOf(skills), 48);
  assert.equal(scoreOf(skills, { success: 0.5 }), 65);
  assert.equal(scoreOf({}), null);
});

// @req COACH-3
test("repeated boilerplate earns no keyword credit; keywords count only where the intent fits", () => {
  const text = "Implement the export button. Only change the toolbar; don't touch the API. Run npm test and confirm it passes, like the existing pattern.";
  const fresh = scorePrompt(text);
  const again = scorePrompt(text, { repeated: true });
  assert.ok(again.score! < fresh.score!, `${again.score} < ${fresh.score}`);
  assert.deepEqual(again.skills.success!.hits, ["repeated"]);
  assert.ok(again.skills.context, "context (what it names) still counts");
  assert.match(again.coaching.gapText!, /repeated template/);
  assert.match(again.coaching.rewrite!.note!, /specific to this task/);
  // A question saying "run the tests" earns no success credit: success doesn't apply to it.
  assert.equal(scorePrompt("why does npm test fail?").skills.success, undefined);
  // Near-duplicates: word sets at least 85% alike, both at least 8 words.
  const a = shingles("please add the export button to the toolbar and run the tests");
  assert.equal(nearDuplicate(a, shingles("please add the export button to the toolbar and run the tests now")), true);
  assert.equal(nearDuplicate(a, shingles("rename the store module and update every import in the project folder")), false);
  assert.equal(nearDuplicate(a, shingles("hi there")), false);
});

// @req COACH-5
test("coaching leads with one specific strength, names one gap and adds only the missing part", () => {
  const s = scorePrompt("Fix the crash in src/api/server.ts when the body is empty");
  assert.equal(s.coaching.strength, "You named the file, so Claude could go straight to it.");
  assert.equal(s.coaching.gap, "success");
  assert.match(s.coaching.gapText!, /how to check it worked/);
  assert.deepEqual(s.coaching.rewrite, { before: "Fix the crash in src/api/server.ts when the body is empty", added: " Then run `<test command>` and confirm <expected result>.", note: null });
  // Every gap has words and a template.
  for (const [text, gap] of [["fix it", "specificity"], ["refactor the store module to use a single prepared statement cache everywhere, then run npm test", "context"], ["Add a new export button to the toolbar in src/ui/toolbar.ts and run npm test to confirm", "scope"]] as const)
    assert.equal(scorePrompt(text).coaching.gap, gap, text);
  const short = coach("x", { fit: { score: 30, hits: ["short"] } });
  assert.equal(short.rewrite!.added, " Specifically: change <what> in <where> so that <outcome>.");
  const long = coach("y", { fit: { score: 40, hits: ["long"] } });
  assert.deepEqual([long.rewrite!.added, /goal, the limits and the check/.test(long.rewrite!.note!)], ["", true]);
  const corrected = coach("z", { fit: { score: 50, hits: ["corrected"] } });
  assert.match(corrected.gapText!, /corrected this one/);
  const examples = coach("w", { examples: { score: 40, hits: [] } });
  assert.match(examples.rewrite!.added, /Follow the pattern/);
  // Ties go to the skill that counts more; a skill with no matching strength text is passed over.
  assert.equal(coach("t", { examples: { score: 40, hits: [] }, scope: { score: 40, hits: [] } }).gap, "scope");
  assert.equal(coach("t", { scope: { score: 40, hits: [] }, examples: { score: 40, hits: [] } }).gap, "scope");
  assert.equal(coach("t", { specificity: { score: 75, hits: ["object"] } }).strength, null);
  // Nothing under 70: no gap, no rewrite.
  assert.deepEqual(coach("t", { fit: { score: 100, hits: ["length"] } }), { strength: "The length fits the task: enough detail, nothing extra.", gap: null, gapText: null, rewrite: null });
});

// @req COACH-4
test("the headline score shrinks toward a prior with few prompts; mastery needs evidence", () => {
  assert.equal(shrink([]), null);
  assert.equal(shrink([100]), 71);
  assert.equal(shrink(Array(95).fill(100)), 98);
  assert.equal(masteryOf([100, 100, 100, 100]), "Learning", "fewer than 5 samples");
  assert.equal(masteryOf(Array(5).fill(90)), "Mastered");
  assert.equal(masteryOf(Array(5).fill(75)), "Proficient");
  assert.equal(masteryOf(Array(5).fill(60)), "Practising");
  assert.equal(masteryOf(Array(5).fill(30)), "Learning");
  assert.equal(masteryOf([...Array(30).fill(10), ...Array(20).fill(90)]), "Mastered", "only the last 20 count");
  assert.equal(SKILLS.length, 6);
});

// @req COACH-1
test("an opinion question is never asked for a file, a test or a scope", () => {
  const r = scorePrompt("will typescipt be better than python? whats your honest opinion");
  assert.equal(r.intent, "opinion");
  assert.ok(!("context" in r.skills) && !("success" in r.skills) && !("scope" in r.skills));
  assert.ok(!/@path|test command/.test(r.coaching.rewrite?.added ?? ""));
});
