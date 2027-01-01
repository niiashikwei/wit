// What WIT_METRICS=off still logs: the spend a person starts (PRIV-2, BUD-3). Apart from privacy.test.ts, whose
// tests need the built files: a test that imports core/budget.ts also runs in npm run mutate's copies, which have none.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { judge, savePrompt } from "../src/analyze/coach.ts";
import { scan } from "../src/collect/scan/catalog.ts";
import { budgetStatus, fits, setBudget } from "../src/core/budget.ts";
import { slug } from "../src/core/paths.ts";
import { openStore } from "../src/core/store.ts";
import { runBench } from "../src/improve/bench/run.ts";
import { RUNNERS } from "../src/improve/bench/runners.ts";
import { setJudgeRunner } from "../src/improve/promptJudge.ts";
import { PLUGIN, Wit } from "./hooks-helpers.ts";

// @req PRIV-2 BUD-3
test("WIT_METRICS=off still logs the spend a person starts, as amounts and its project, never text, so the budget still stops a benchmark; the README says so wherever it says what off records", async () => {
  const saved = { WIT_HOME: process.env.WIT_HOME, WIT_METRICS: process.env.WIT_METRICS };
  process.env.WIT_HOME = join(new Wit().work, "off");
  process.env.WIT_METRICS = "off";
  setJudgeRunner(() => '{"score": 50, "rewrite": "a better PROMPT-TEXT"}');
  try {
    const now = Date.now();
    setBudget({ amount: 0.0001, period: "month" });
    assert.equal(fits(0, budgetStatus(now)), null, "nothing spent yet");
    const db = openStore(":memory:");
    savePrompt(db, "s", now - 1000, "Add a PROMPT-TEXT export to the report page with the same columns as the table");
    judge(db, "s", now - 1000, now, slug("/p/acme"));
    await scan(["PROMPT-TEXT"], { sources: [], repos: async () => null, pick: () => [], now, requests: () => 2, project: slug("/p/acme") });
    const ran = { code: 0, stdout: '{"total_cost_usd": 0.1, "usage": {"input_tokens": 10}, "result": "PROMPT-TEXT"}', stderr: "", ms: 1, timedOut: false };
    await runBench(
      { runs: 1, ref: "HEAD", maxCostPerRun: null, tasks: [{ id: "t", prompt: "PROMPT-TEXT", check: "true", setup: null, timeoutMinutes: 1 }], arms: [{ id: "a", product: "claude-code", model: null, files: {}, args: [], permissions: "default", env: {} }] },
      {
        root: "/p/acme",
        proc: { run: async () => ran },
        sandbox: { resolve: async () => "sha", create: async () => ({ dir: "/box", base: "sha" }), diff: async () => ({ files: 0, added: 0, removed: 0, testsTouched: false }), remove: () => {} },
        runners: RUNNERS,
        now: () => now,
        budget: () => null,
      },
    );
    const text = readFileSync(join(process.env.WIT_HOME, "spend.jsonl"), "utf8");
    const lines = text.trim().split("\n").map((l) => JSON.parse(l));
    for (const l of lines) assert.deepEqual(Object.keys(l).sort(), ["at", "count", "est", "part", "project", "tokens", "usd"]);
    assert.deepEqual(lines.map((l) => [l.at, l.part, l.project]), ["judge", "scan", "bench"].map((part) => [now, part, "-p-acme"]));
    assert.doesNotMatch(text, /PROMPT-TEXT|better/);
    assert.match(fits(0, budgetStatus(now))!, /nothing left/, "the cap still holds");
  } finally {
    setJudgeRunner();
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const said = readFileSync(join(PLUGIN, "..", "..", "README.md"), "utf8").split("\n").filter((l) => /`WIT_METRICS=off`.*records? nothing/i.test(l));
  assert.equal(said.length, 2);
  for (const l of said) {
    assert.match(l, /spend you start yourself \(the judges, benchmark runs, Scan\)/);
    assert.match(l, /`wit init` again/, "a project's copy of the timer may be an older Wit's, which still writes");
  }
});
