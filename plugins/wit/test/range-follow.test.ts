// Every Overview, Coach and Discover number follows the range picked (7, 30 or 90 days), unless it is
// listed here as range-free with its reason (UI-21).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { savePrompt } from "../src/analyze/coach.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1, 12);
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-range-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  delete process.env.CLAUDE_PROJECT_DIR;
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

/**
 * Numbers that keep their own window whatever the range, each with why. A path matches itself and
 * everything under it; `[]` stands for any array index.
 */
export const RANGE_FREE: Record<string, string> = {
  // Overview
  "wit_overview.targets": "Targets are judged on their own windows from goals.yml.",
  "wit_overview.days": "The daily chart always shows the last 14 days, the range's newest end.",
  "wit_overview.improvements": "The Improvements backlog keeps its 7 days (IMP-1).",
  // Coach
  "wit_prompts.score": "The prompt score is a 14-day score by design (COACH-4).",
  "wit_prompts.skills": "Each skill reads your last 20 prompts it applies to (COACH-3).",
  "wit_prompts.recap": "The weekly recap is this week against last (COACH-7).",
  "wit_prompts.days": "The score's own 14 days.",
  "wit_prompts.change": "This fortnight against the last.",
  "wit_prompts.weakest": "Read from the skills' last 20 prompts.",
  "wit_prompts.focus": "The week's focus, from the skills.",
  "wit_prompts.suggestions": "From the skills' last 20 prompts; worth reads the range's costs only when clear.",
  "wit_prompts.modelFit": "Model fit learns from the last 30 days of tasks (COACH-12).",
  "wit_prompts.scored": "Calibration counts every prompt since the last reset.",
  "wit_prompts.needed": "A constant: prompts needed to calibrate.",
  "wit_prompts.successCheckRate": "Part of the 14-day score.",
  "wit_prompts.best": "A personal best is all-time.",
  "wit_prompts.resetAt": "A date, not a measurement.",
  "wit_prompts.cost.sizes": "The size bands themselves, not counts.",
  "wit_prompts.moments": "Milestones are all-time.",
  // Discover
  "wit_discover.trials": "A trial runs on its own dates, before and since it started (TRIAL-1).",
  "wit_discover.openTrials": "The trials not ended now, whatever their dates (trials.open).",
  "wit_discover.needs": "A need is about the project (its stack, files and settings), not a period.",
  "wit_discover.catalog": "What the last scan found in the registries, not a period (DISC-2).",
};

const leaves = (v: unknown, path: string, out: Map<string, number[]>) => {
  if (Array.isArray(v)) v.forEach((x) => leaves(x, `${path}[]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) leaves(x, `${path}.${k}`, out);
  else if (typeof v === "number") out.set(path, [...(out.get(path) ?? []), v]);
  if (!out.has(path) && (v === null || (Array.isArray(v) && !v.length))) out.set(path, []);
  return out;
};
const free = (path: string) => Object.keys(RANGE_FREE).some((k) => path === k || path.startsWith(`${k}.`) || path.startsWith(`${k}[]`));

/** Activity spread over 90 days: more of it and dearer the older it is, so every count and mean moves. */
function seeded() {
  const root = join(tmp, "app");
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { pg: "1", stripe: "1" } }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const p = project(root, { db: ":memory:", projectsDir: join(tmp, "none") });
  const use = p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, ?, ?, ?, ?)");
  const run = p.db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome) values (?, ?, ?, ?, ?, ?, ?, ?)");
  for (let d = 1; d <= 88; d += 1) {
    const at = NOW - d * DAY;
    const n = d <= 7 ? 1 : d <= 30 ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const s = `s${d}-${k}`, t = at + k * 3600_000;
      savePrompt(p.db, s, t, k % 2 ? `fix the thing ${d}` : `Fix the off-by-one in src/page${d}.ts; done when npm test passes`);
      use.run(s, `${s}a`, t + 1000, d <= 30 ? "claude-sonnet-4-5" : "claude-opus-4-1", 1000 * d, 50 * d, 5000 * d);
      run.run(`${s}t`, "tool", "Read", null, s, t + 1100, 20 * d, d % 5 ? "ok" : "error");
      p.db.prepare("update runs set tool_use_id = id where id = ?").run(`${s}t`);
      run.run(`${s}h`, "hook", "guard", "PreToolUse", s, t + 1200, 10 + d, "ok");
      run.run(`${s}k`, "skill", "tdd", null, s, t + 1300, null, "ok");
      run.run(`${s}g`, "agent", "scout", null, s, t + 1400, 1000 * d, "ok");
      p.db.prepare("update runs set agent_id = ? where id = ?").run(`${s}A`, `${s}g`);
      p.db.prepare("insert into agents (agent_id, session, agent_type, first_at, last_at, tokens_in, tokens_out, tokens_cached, finished) values (?, ?, 'scout', ?, ?, ?, ?, ?, 1)").run(`${s}A`, s, t + 1400, t + 2400, 100 * d, 10 * d, 1000 * d);
      if (d % 3 === 0) {
        run.run(`${s}b`, "hook", "guard", "PreToolUse:Bash", s, t + 1050, 5, "block");
        p.db.prepare("insert into events (ts, hook, type, detail) values (?, 'guard', 'block', ?)").run(t + 1050, s);
      }
      p.db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values (?, 'hint', 'prompt-context', ?, ?, 'ok', 'tdd')").run(`${s}i`, s, t + 10);
      if (d % 2 === 0) p.db.prepare("insert into events (ts, hook, type, detail) values (?, 'guard', 'override', ?)").run(t + 1700, s);
      run.run(`${s}m`, "tool", "mcp__lint__check", "mcp__lint__check", s, t + 1500, 30, "ok");
    }
  }
  return p;
}

const call = (p: ReturnType<typeof project>, name: string, input: Record<string, unknown>) => TOOLS.find((t) => t.name === name)!.run(p, input, NOW);

// @req UI-21 UI-11
test("every Overview, Coach and Discover number follows the 7, 30 or 90 days picked, unless listed as range-free", () => {
  const p = seeded();
  const ranges = [["7d", 7], ["30d", 30], ["90d", 90]] as const;
  const per = ranges.map(([range, days]) => {
    const out = new Map<string, number[]>();
    leaves(call(p, "wit_overview", { range }), "wit_overview", out);
    leaves(call(p, "wit_prompts", { range }), "wit_prompts", out);
    leaves(call(p, "wit_discover", { days }), "wit_discover", out);
    return out;
  });
  const stuck = [...per[0]!.keys()].filter((path) => !free(path) && per[0]!.get(path)!.length && per.every((m) => JSON.stringify(m.get(path)) === JSON.stringify(per[0]!.get(path))));
  assert.ok(per[0]!.size > 40, "enough numbers to judge");
  const keys = [...per[0]!.keys()];
  const missing = Object.keys(RANGE_FREE).filter((k) => !keys.some((x) => x === k || x.startsWith(`${k}.`) || x.startsWith(`${k}[]`)));
  assert.deepEqual(missing, [], "every range-free entry is still something Wit gives");
  assert.deepEqual(stuck, [], "these numbers don't move with the range; make them follow it or list them in RANGE_FREE with a reason");
});

// @req UI-11
test("the page offers 90 days beside 1 hour, today, 7 and 30 days and everything, and keeps it in the address", async () => {
  const nav = await import("../web/src/nav.js");
  assert.deepEqual(nav.RANGES, ["1h", "today", "7d", "30d", "90d", "all"]);
  assert.equal(nav.RANGE_LABEL["90d"], "Last 90 days");
  assert.equal(nav.RANGE_DAYS["90d"], 90);
  assert.equal(nav.parseHash("#cost?range=90d").range, "90d");
  assert.ok(nav.toHash({ ...nav.parseHash("#cost?range=90d") }).includes("range=90d"));
  assert.ok(nav.scopeText({ range: "90d" }).startsWith("Last 90 days"));
});
