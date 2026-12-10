// ai-ted's six clarity checks, merged into the Coach's skills (COACH-12).
import assert from "node:assert/strict";
import { test } from "node:test";
import { asks, CHECKS, clarityChecks } from "../src/analyze/clarity.ts";
import { detect, scorePrompt } from "../src/analyze/prompts.ts";

const ids = (t: string) => clarityChecks(t).map((c) => `${c.id}:${c.passed ? "pass" : "fail"}`);
const LOG = Array.from({ length: 300 }, (_, i) => `2026-12-01 10:00:${String(i % 60).padStart(2, "0")} INFO step ${i} done`).join("\n");

// @req COACH-12
test("each check applies only where it makes sense, and each belongs to one Coach skill", () => {
  assert.deepEqual(CHECKS.map((c) => [c.id, c.skill]), [["names-target", "context"], ["says-done", "success"], ["pastes-error", "context"], ["one-ask", "scope"], ["not-vague", "specificity"], ["trims-logs", "fit"]]);
  assert.deepEqual(ids("the login is broken, can you fix it"), ["names-target:fail", "pastes-error:fail"]);
  assert.deepEqual(ids("Login fails with a 401: fix refreshToken() in src/auth/session.ts"), ["names-target:pass", "pastes-error:fail"]);
  assert.deepEqual(ids("npm test fails: `TypeError: x` at src/store.ts:42"), ["names-target:pass", "pastes-error:pass"]);
  assert.deepEqual(ids("Refactor the parser into one function per token type, done when npm test passes"), ["names-target:fail", "says-done:pass"]);
  assert.deepEqual(ids("fix it"), ["not-vague:fail"]);
  assert.deepEqual(ids("fix the bug in `parse()`"), ["not-vague:pass"]);
  assert.deepEqual(ids("1. Fix the login bug in src/auth.ts\n2. Update docs/auth.md\n3. Rename src/utils.ts to src/strings.ts and more"), ["names-target:pass", "one-ask:pass"]);
  assert.deepEqual(ids(LOG).slice(-1), ["trims-logs:fail"]);
  assert.deepEqual(ids(`Here is the context.\n${"a plain sentence of prose here\n".repeat(200)}`).slice(-1), ["trims-logs:pass"]);
  assert.equal(asks("Fix the login bug. Update the docs. Can you add caching? and also rename utils"), 4);
});

// @req COACH-12
test("a pass adds the detector a skill lacked; a fail marks the skill down", () => {
  assert.deepEqual(detect("fix the bug in parse_config handling please now", "fix").context, { score: 70, hits: ["target"] });
  const done = "Add an export button to the toolbar component so it opens a dialog for users";
  assert.deepEqual(detect(done, "feature").success, { score: 75, hits: ["done"] });
  assert.deepEqual(detect(done, "feature", true).success, { score: 15, hits: [] }, "a repeated template earns no keyword credit");
  assert.deepEqual(detect("fix the bug", "fix").specificity!.hits.at(-1), "vague");
  assert.deepEqual(detect("fix it", "fix").specificity!.hits.filter((h) => h === "vague"), ["vague"], "named once");
  const many = detect("fix the login bug and also update the docs, can you add caching to the API? rename utils too", "fix");
  assert.deepEqual([many.scope!.score, many.scope!.hits.at(-1)], [35, "many-asks"]);
  assert.deepEqual(detect(LOG, "explore").fit, { score: 40, hits: ["long", "logs"] });
  assert.deepEqual(detect("Fix the crash in src/api/server.ts when the body is empty", "fix").context, { score: 70, hits: ["path", "no-error"] });
  assert.equal(detect("why does the build fail every time?", "question").context, undefined, "a check whose skill doesn't apply is skipped");
  assert.deepEqual(detect("Fix `parse()` in src/a.ts: it throws `TypeError: x` at src/a.ts:3", "fix").context!.hits.includes("target"), false, "found already: no extra credit");
  assert.ok(scorePrompt("fix it").checks.some((c) => c.id === "not-vague" && !c.passed), "the checks are part of a prompt's coaching");
});

// @req COACH-14
test("/wit:coach rewrites a prompt in your own session, for free, without changing anything", async () => {
  const { readFileSync } = await import("node:fs");
  const text = readFileSync(new URL("../commands/coach.md", import.meta.url), "utf8");
  assert.match(text, /^---\ndescription: Free prompt coaching/);
  assert.match(text, /cli\.js" prompts/);
  assert.match(text, /don't change any file/);
  assert.match(text, /wit_prompt_judge/);
});
