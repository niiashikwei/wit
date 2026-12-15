// The shared view model every paradigm renders from: the same headline, key numbers, "Why?",
// details and actions Classic shows, by metric id, so parity can be checked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { esc } from "../web/src/format.js";
import { renderSummary, VIEWS } from "../web/src/nav.js";
import { DETAIL_SECTIONS, viewModel } from "../web/src/paradigms/model.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";

const metricsIn = (html: string) => [...new Set([...html.matchAll(/data-metric="([^"]+)"/g)].map((m) => m[1]!))].sort();

// @req UI-9
test("the model holds what Classic shows: its headline, its key numbers (by id) and the metrics it marks, in every state", () => {
  for (const v of SUMMARY_VIEWS) {
    for (const { key, s, data } of states(v)) {
      const m = viewModel(v, data, { ...s, defs: DEFS });
      const classic = renderSummary(v, data, DEFS, s);
      assert.equal(m.view, v);
      assert.equal(m.label, (VIEWS as any[]).find((x) => x.key === v).label);
      assert.deepEqual([...m.metrics].sort(), metricsIn(classic), key);
      if (m.loading) {
        assert.deepEqual([m.headline, m.keyNumbers, m.extraHtml], [null, [], ""], key);
        continue;
      }
      assert.ok(classic.includes(`>${esc(m.headline)}</p>`), `${key}: headline`);
      assert.ok(m.keyNumbers.length >= 3 && m.keyNumbers.length <= 4, key);
      for (const n of m.keyNumbers) {
        assert.ok(["good", "warn", "bad", "unknown"].includes(n.verdict), `${key} ${n.id}`);
        assert.ok(classic.includes(esc(n.display)), `${key} ${n.id}: display`);
        assert.ok(n.label && typeof n.why === "string" && n.why.length > 0, `${key} ${n.id}: why text`);
        assert.equal(n.open, n.id === s.metric);
        const def = DEFS.find((d: any) => d.id === n.id);
        assert.deepEqual(n.related, def.related.filter((r: string) => r !== n.id), `${key} ${n.id}: its related metrics, from the registry`);
        assert.ok(["none", "early", "estimate", "measured"].includes(n.certainty), `${key} ${n.id}: certainty`);
        if (n.value == null && !/^Calibrating/.test(n.display)) assert.equal(n.certainty, "none", `${key} ${n.id}`);
      }
      assert.equal(m.why.metric, s.metric && m.why.html ? s.metric : null, key);
      if (m.why.html) assert.ok(classic.includes(m.why.html), `${key}: the open Why? is Classic's`);
      if (m.extraHtml) assert.ok(classic.includes(m.extraHtml), `${key}: extra cards are Classic's`);
      assert.equal(m.details.open, !!s.details);
      assert.equal(m.details.toggle, v !== "practices");
      assert.deepEqual(m.details.sections, (DETAIL_SECTIONS as any)[v]);
    }
  }
});

// @req UI-9 ACT-12
test("actions: Overview's next ones, each key number's fix, and on Coach and Cost the measured ones; each once", () => {
  const ids = (v: string) => viewModel(v, DATA, { defs: DEFS }).actions.map((a: any) => a.id);
  assert.deepEqual(ids("overview"), ["agent-model-x", "c"]);
  assert.deepEqual(ids("cost"), ["agent-model-x", "w"], "cost.estimated and model.avoidable share one fix, listed once; the measured one after");
  assert.deepEqual(ids("coach"), ["c", "w"]);
  assert.deepEqual(ids("improvements"), ["agent-model-x", "c", "w"]);
  assert.deepEqual(ids("flow"), []);
  const fix = viewModel("cost", DATA, { defs: DEFS }).actions[0];
  assert.deepEqual(fix, { id: "agent-model-x", what: "Run x on Haiku", status: "suggested", do: "apply", impact: "saves ~$1–2 a week", metric: "cost.estimated" });
  assert.deepEqual(viewModel("overview", { ...DATA, wit_actions: undefined }, { defs: DEFS }).actions, []);
  assert.deepEqual(viewModel("overview", { ...DATA, wit_actions: { actions: [], next: ["gone"] } }, { defs: DEFS }).actions, [], "a next id with no action is skipped");
});

// @req UI-9 UI-14
test("the Glossary's model is its question with no key numbers; defs default to none", () => {
  const g = viewModel("glossary", DATA, { defs: DEFS });
  assert.equal(g.headline, (VIEWS as any[]).find((x) => x.key === "glossary").question);
  assert.deepEqual([g.keyNumbers, g.metrics, g.actions, g.loading], [[], [], [], false]);
  assert.deepEqual(g.details, { open: true, toggle: false, sections: [{ key: "glossary", label: "Glossary" }] });
  const bare = viewModel("flow", DATA);
  assert.equal(bare.keyNumbers[0].why, "", "no registry, no definition text");
  assert.equal(bare.keyNumbers[0].unit, null);
  assert.deepEqual(bare.keyNumbers[0].related, [], "no registry, no related metrics");
  const lensed = viewModel("cost", { ...DATA, wit_tasks: { ...DATA.wit_tasks, totals: { ...DATA.wit_tasks.totals, tasks: 0 } } }, { defs: DEFS, product: "codex" });
  assert.match(lensed.headline, /No sessions for Codex CLI/);
  assert.ok(lensed.keyNumbers.every((n: any) => n.value == null && n.display === "–"));
});

// @req UI-9
test("the detail sections the model names are exactly the ones the page renders", () => {
  const shell = readFileSync(join(import.meta.dirname, "..", "web", "src", "shell.html"), "utf8");
  const block = shell.slice(shell.indexOf("const DETAIL_RENDER = {"), shell.indexOf("};", shell.indexOf("const DETAIL_RENDER = {")));
  for (const v of VIEWS.map((x: any) => x.key)) {
    const line = block.split("\n").find((l) => l.trim().startsWith(`${v}:`))!;
    const keys = [...line.matchAll(/(\w+): \(\) =>/g)].map((m) => m[1]);
    assert.deepEqual((DETAIL_SECTIONS as any)[v].map((s: any) => s.key), keys, v);
  }
});
