/**
 * Targets (TARGET-2..5), in headless Chrome on the harness's frozen store with a .claude/wit/goals.yml
 * that sets all twelve targets, cache hits at 95% and cost per prompt at a cent among them. The
 * targets over the local HTTP API, scored as the requirement says; the Overview's headline, key number
 * and Why?; and the health scorecard grading cache hits against your target. Skips with a message when
 * no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-targets
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, request } from "@playwright/test";
import { uiTest } from "./fixtures.ts";
import { answers, squash, view } from "./req-cost-helpers.ts";

const GOALS = `# all twelve, two of them hard to meet
tdd_test_first: 0.8
tdd_red_green: 0.6
tests_verified: 0.9
tests_in_commits: 0.5
focused_changes: 5
large_file_growth: 0.25
new_code_in_new_files: 0.3
ai_survival: 0.85
tool_errors: 0.05
cache_hit:
  target: 0.95
  weight: 3
cost_per_prompt: 0.01
monthly_spend:
  target: 1000
  weight: 2
`;
const test = uiTest("wit-req-targets", { extra: (root) => writeFileSync(join(root, ".claude", "wit", "goals.yml"), GOALS) });
test.describe.configure({ mode: "parallel" });

type Target = { id: string; label: string; direction: "higher" | "lower"; target: number; weight: number; value: number | null; previous: number | null; attainment: number | null; status: string };
type Targets = { score: number | null; met: number; measured: number; total: number; targets: Target[]; from: string | null; sentence: string; days: number };

// @req TARGET-2
test("Twelve targets, each measured over the range beside the window before, scored by how much is reached (met, close, missed, no data); the weighted mean is the score", async ({ S }) => {
  const api = await request.newContext({ baseURL: S.base });
  const r = (await (await api.get("api/wit_targets")).json()) as Targets;
  await api.dispose();
  assert.equal(r.from, join(".claude", "wit", "goals.yml"));
  assert.deepEqual(r.targets.map((t) => t.id), ["tdd_test_first", "tdd_red_green", "tests_verified", "tests_in_commits", "focused_changes", "large_file_growth", "new_code_in_new_files", "ai_survival", "tool_errors", "cache_hit", "cost_per_prompt", "monthly_spend"]);
  assert.equal(r.total, 12);
  for (const t of r.targets) {
    assert.ok("previous" in t, `${t.id}: the window before`);
    if (t.value == null) {
      assert.deepEqual([t.attainment, t.status], [null, "no-data"], t.id);
      continue;
    }
    const a = t.direction === "higher" ? (t.target <= 0 ? 1 : Math.min(1, t.value / t.target)) : t.value <= t.target ? 1 : t.target / t.value;
    assert.ok(Math.abs(t.attainment! - a) < 1e-9, `${t.id}: ${t.attainment} vs ${a}`);
    assert.equal(t.status, a >= 1 ? "met" : a >= 0.8 ? "close" : "missed", t.id);
  }
  const measured = r.targets.filter((t) => t.value != null);
  assert.equal(r.measured, measured.length);
  assert.equal(r.met, measured.filter((t) => t.status === "met").length);
  // On the 0-to-100 scale its definition (targets.score) gives.
  const score = (100 * measured.reduce((s, t) => s + t.weight * t.attainment!, 0)) / measured.reduce((s, t) => s + t.weight, 0);
  assert.ok(Math.abs(r.score! - score) < 1e-9, `${r.score} vs ${score}`);
  // What the frozen store gives: cache hits close to 95% (weight 3), cost per prompt missed, monthly spend met (weight 2).
  const by = Object.fromEntries(r.targets.map((t) => [t.id, t]));
  assert.deepEqual([by.cache_hit!.status, by.cache_hit!.weight, by.cost_per_prompt!.status, by.monthly_spend!.status, by.monthly_spend!.weight], ["close", 3, "missed", "met", 2]);
  assert.equal(r.sentence, `${r.met} of ${r.measured} targets met (${12 - r.measured} not measured yet).`);
});

type Overview = { targets: { met: number; measured: number; total: number; sentence: string; missed: string[] } };

// @req TARGET-4 TARGET-5 OVER-1
test("A target missed from your goals file is critical on Overview's briefing (rule 4), counted in its headline and Critical tile; the targets tile has left Overview's key numbers", async ({ S }) => {
  const o = await view(S, "#overview");
  const [ov] = answers<Overview>(S, o, "wit_overview");
  const t = ov.targets;
  assert.ok(t.missed.length >= 1 && t.measured < t.total);
  assert.deepEqual(t.missed, ["Cost per prompt"]);
  assert.match(t.sentence, /\(\d+ not measured yet\)\.$/);
  await o.page.waitForSelector("#sum-overview #all-of-it", { state: "attached", timeout: 30_000 });
  const row = o.page.locator('#all-of-it tr[id^="brief-target:"]');
  await expect(row).toHaveCount(1);
  assert.match(squash((await row.textContent()) ?? ""), /Missed target: Cost per prompt/, "in All of it, collapsed");
  const card = o.page.locator('#sum-overview .brief-cards > li[id^="card-target:"]');
  assert.match(squash(await card.innerText()), /^1 1\. Critical: Missed target: Cost per prompt 0\.03 against your target 0\.01\. Your own target is missed; it marks its stage bad\./, "the first card");
  const headline = squash(await o.page.locator("#sum-overview .headline").innerText());
  assert.match(headline, /^\d+ needs? you now/);
  assert.equal(await o.page.locator('#sum-overview [data-metric="targets.met"]').count(), 0, "the targets tile left Overview");
  assert.match(squash(await o.page.locator('#sum-overview .num[data-metric="briefing.critical"] .num-sub').innerText()), /1 missed target/);
  assert.deepEqual(o.errors, []);
  await o.page.close();
});

// @req TARGET-3
test("A target that covers a health metric grades it in place of the default threshold: cache hits against your 95%, said as \"your target\"", async ({ S }) => {
  const o = await view(S, "#overview?details=1");
  const [h] = answers<{ stages: { label: string; status: string; metrics: { label: string; value: number; target: string; status?: string }[] }[] }>(S, o, "wit_health");
  const ai = h.stages.find((s) => s.label === "AI efficiency")!;
  const cache = ai.metrics.find((m) => m.label === "Cache hit rate")!;
  assert.equal(cache.target, "your target: input served from cache ≥ 95%");
  // About 90% of input from cache: good against the default 80%, short of your 95%.
  assert.ok(cache.value >= 0.8 && cache.value < 0.95, String(cache.value));
  assert.notEqual(ai.status, "good");
  const stage = o.page.locator(".stage", { hasText: "Are tokens well spent?" });
  await expect(stage).toHaveClass(new RegExp(`s-${ai.status}`));
  await expect(stage.locator("li", { hasText: "Cache hit rate" })).toContainText("target your target: input served from cache ≥ 95%");
  // Close to the target is "needs a look".
  assert.equal(cache.status, "warn");
  // Tool errors have a target too, but no tool call was measured: the default threshold stays.
  await expect(stage.locator("li", { hasText: "Tool calls failing" })).toHaveText(/^Tool calls failing\s*–\s*target ≤ 5%$/);
  assert.deepEqual(o.errors, []);
  await o.page.close();
});
