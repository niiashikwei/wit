// The page's own small rules, apart from its DOM: where a tip goes, how long a toast stays, and what a
// desktop-app page says when it can't reach Wit or ask Claude (UI-31, UI-32, UI-33).
import assert from "node:assert/strict";
import test from "node:test";
import { explainFailure, explainPrompt, hostProblem, tipPlace, TOAST_MS } from "../web/src/host.js";

// @req UI-31
test("a tip sits up and to the right of the point, and never off the screen", () => {
  assert.deepEqual(tipPlace(100, 200, 80, 30, 1000), { left: 112, top: 160 }, "12 px right, 10 px above its own height");
  assert.deepEqual(tipPlace(980, 200, 80, 30, 1000), { left: 912, top: 160 }, "kept 8 px inside the right edge");
  assert.deepEqual(tipPlace(-50, 5, 80, 30, 1000), { left: 8, top: 8 }, "and inside the left and top edges");
});

// @req UI-33
test("a toast goes by itself after 6 seconds", () => {
  assert.equal(TOAST_MS, 6000);
});

// @req UI-32
test("a desktop-app page that can't reach Wit says why and where to open it; one waiting for an OK asks for it", () => {
  assert.match(hostProblem("server_not_connected")!.why!, /isn't reachable from here.*add it to the Claude desktop app/);
  for (const code of ["not_granted", "capability_disabled", "capability_removed"]) assert.match(hostProblem(code)!.why!, /Open the page in the Claude desktop app/, code);
  assert.deepEqual(hostProblem("approval_required"), { kind: "approval" });
  assert.match(hostProblem("not_in_manifest")!.why!, /turned off for this page/);
  assert.match(hostProblem("blocked_by_policy")!.why!, /policy blocks/);
  for (const code of ["server_not_connected", "not_in_manifest", "blocked_by_policy"]) assert.equal(hostProblem(code)!.kind, "nohost");
  assert.equal(hostProblem("tool_error"), null, "other errors are shown where they happened");
  assert.equal(hostProblem(undefined), null);
});

// @req UI-32
test("Explain sends the improvement and the project's numbers, and says why when Claude can't answer", () => {
  const p = explainPrompt({ title: "Trim the guard", evidence: "p95 3 s", how: "cache its result" }, { hookRuns: 40, hookP95: "3 s", blocks: 2, hintsConverted: 1, hints: 4, agentRuns: 5, sessions: 9 });
  assert.match(p, /at most 4 short sentences/);
  assert.match(p, /Improvement: Trim the guard\nEvidence: p95 3 s\nSuggested fix: cache its result\n/);
  assert.match(p, /40 hook runs, p95 3 s, 2 blocks, 1\/4 skill hints followed, 5 agent runs over 9 sessions\.$/);
  assert.equal(explainFailure("not_granted"), "Explanations need your OK for this page to ask Claude.");
  assert.equal(explainFailure("rate_limited"), "Too many requests just now; try again in a minute.");
  assert.equal(explainFailure("boom"), "Couldn't get an explanation this time.");
  assert.equal(explainFailure(undefined), "Couldn't get an explanation this time.");
});
