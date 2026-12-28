// Branches no other test takes: the tuner's rethrow and the improvement rules' edge cases.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { savePrompt } from "../src/analyze/coach.ts";
import { loadEvents, summarizeSavings } from "../src/hooks/tuner.ts";
import { metricsFile } from "../src/hooks/store.ts";
import { type Inputs, rank } from "../src/improve/improvements.ts";
import { project } from "../src/surfaces/api.ts";
import { modelFit } from "../src/surfaces/improvements.ts";

const DAY = 86_400_000;
const stat = (name: string, o: Record<string, unknown> = {}) => ({
  name, runs: 10, p50: 100, p95: 200, totalMs: 1000, outcomes: { ok: 10 }, lastAt: 0 as number | null, ...o,
});
const quiet: Inputs = {
  weeks: 1, now: 10 * DAY, hooks: [], rules: [], skills: [], agents: [], tools: [],
  kpis: { hints: 0, hintsConverted: 0, overrides: 0 },
  defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: null,
};
const ids = (x: Inputs) => rank(x).map((i) => i.id);

// @req TUNE-5
test("metrics that are not valid UTF-8 are not mistaken for a missing file: loading events and savings throw", () => {
  mkdirSync(dirname(metricsFile()), { recursive: true });
  writeFileSync(metricsFile(), Buffer.from([0xff, 0xfe, 0x0a]));
  try {
    assert.throws(() => loadEvents(), TypeError);
    assert.throws(() => summarizeSavings({}), TypeError);
  } finally {
    rmSync(metricsFile(), { force: true });
  }
});

// @req IMPR-9
test("a hook timed on its main event with no median or p95 for it has none to judge", () => {
  const hook = { ...stat("multi", { runs: 50 }), event: "Stop", eventRuns: 5 };
  assert.deepEqual(ids({ ...quiet, hooks: [{ ...hook, eventP95: 90_000 }] }), ["slow-hook-multi"]);
  const [slow] = rank({ ...quiet, hooks: [{ ...hook, eventP95: 90_000 }] });
  assert.match(slow!.evidence, /over 5 runs \(p50 –\)\.$/, "no event median reads as a dash");
  assert.deepEqual(ids({ ...quiet, hooks: [hook] }), [], "no event p95: nothing to compare to the budget");
});

// @req IMPR-1
test("a rule with no blocks is never noisy", () => {
  const rule = { ...stat("quiet-rule", { outcomes: { ok: 10 } }), workedAround: 5 };
  assert.deepEqual(ids({ ...quiet, rules: [rule] }), []);
});

// @req IMPR-1
test("ignored hints with no skill left unloaded name none and link nowhere", () => {
  const kpis = { hints: 10, hintsConverted: 0, overrides: 0 };
  const [none] = rank({ ...quiet, kpis });
  assert.equal(none!.title, "Skill hints are mostly ignored");
  assert.equal(none!.link, null);
  const [zero] = rank({ ...quiet, kpis, skills: [{ ...stat("a"), hintedNotLoaded: 0 }] });
  assert.equal(zero!.title, "Skill hints are mostly ignored");
  assert.deepEqual(zero!.link, { kind: "skill", name: "a" }, "a skill is still linked");
});

// @req IMPR-1
test("an agent with no runs costs nothing per run", () => {
  assert.deepEqual(ids({ ...quiet, agents: [{ ...stat("idle", { runs: 0 }), tokens: 9_000_000 }] }), []);
});

// @req IMPR-1
test("several review agents without verdicts become one item that counts them", () => {
  const agents = ["a-review", "b-review"].map((n) => ({ ...stat(n, { runs: 3 }), tokens: 0 }));
  const item = rank({ ...quiet, agents }).find((i) => i.id === "review-verdicts")!;
  assert.equal(item.title, "Have 2 review agents end on a verdict line");
  assert.match(item.evidence, /a-review \(3 runs\), b-review \(3 runs\)/);
});

// @req IMPR-1
test("more than six never-loaded skills are listed six at a time with an ellipsis", () => {
  const skills = ["s1", "s2", "s3", "s4", "s5", "s6", "s7"];
  const item = rank({ ...quiet, defined: { hooks: [], skills, agents: [] } }).find((i) => i.id === "unused-skills")!;
  assert.equal(item.title, "7 project skills were never loaded");
  assert.match(item.evidence, /^Never loaded in range: s1, s2, s3, s4, s5, s6…\./);
  assert.deepEqual(item.items, skills.map((name) => ({ kind: "skill", name })), "every one it is about, not only the six named");
});

// @req IMPR-1
test("a wired hook with no recorded run is not called silent", () => {
  const now = 10 * DAY;
  const x = {
    ...quiet, now, lastActivity: now - 1000, timingSince: now - 5 * DAY,
    defined: { hooks: ["ghost", "never-ran", "went-quiet"], skills: [], agents: [] },
    hooks: [stat("never-ran", { lastAt: null }), stat("went-quiet", { lastAt: now - 3 * DAY })],
  };
  const silent = ids(x).filter((i) => i.startsWith("silent-"));
  assert.deepEqual(silent, ["silent-went-quiet"], "no stat or no last run: skipped; a stale one is raised");
});

// @req IMPR-1
test("an agent whose definition has no model line is configured as inherit in the model fit", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-branch-gaps-")));
  try {
    mkdirSync(join(root, ".claude", "agents"), { recursive: true });
    writeFileSync(join(root, ".claude", "agents", "helper.md"), "---\nname: helper\ndescription: Helps\n---\nHelp.\n");
    const p = project(root, { db: ":memory:" });
    const now = Date.now();
    const u = p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, ?, ?, ?, ?)");
    for (let i = 0; i < 12; i++) {
      const at = now - 2 * DAY + i * 600_000;
      savePrompt(p.db, "s", at, `fix the date bug number ${i} somewhere`);
      u.run("s", `m${i}`, at + 1000, "claude-opus-5-5", 20_000, 2000, 200_000);
      u.run(`s/agent-h${i}`, `a${i}`, at + 2000, "claude-opus-5-5", 30_000, 1000, 100_000);
      p.db.prepare("insert into agents (agent_id, agent_type, model) values (?, 'helper', ?)").run(`h${i}`, "claude-opus-5-5");
    }
    const helper = modelFit(p, now).agents.find((a) => a.type === "helper")!;
    assert.equal(helper.configured, "inherit");
    assert.equal(helper.definedIn, "project");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
