/**
 * A store of sixty sessions with a TDD holdout (every third session without it), shared by the
 * Practices report's tests. `seed()` writes the store; `richSeed()` adds what every card reads
 * (arms for each holdout practice, switch history, the blind judge's scores, scenario sessions with
 * UI work, mockups and parallel agents), so one report exercises every branch of every card.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../src/core/store.ts";
import { practicesDir } from "../../src/hooks/practices.ts";
import { AT, sc, store } from "./scenarios.ts";

export const MIN = 60_000;
export const DAY = 86_400_000;
export const T0 = Date.UTC(2026, 11, 1, 9);

export function seed(corrected: "even" | "without" | "with" = "even") {
  const db = openStore(":memory:");
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, 5, ?, ?)");
  const use = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, 'claude-sonnet-5-5', ?, ?, 0)");
  const arms: string[] = [];
  const ids: string[] = [];
  for (let i = 0; i < 60; i++) {
    const s = `sess${i}`;
    const when = T0 + i * 3 * DAY;
    const without = i % 3 === 0;
    ids.push(`${s}:${when}`);
    arms.push(JSON.stringify({ ts: 1, s, id: "tdd", arm: without ? "without" : "with" }));
    prompt.run(s, when, `build feature ${i}`);
    prompt.run(s, when + 40 * MIN, (corrected === "even" ? i % 4 === 0 : corrected === "without" ? without : !without) ? "no, that is wrong" : "thanks");
    if (i % 7 === 0) run.run(`${s}-again`, "tool", "Edit", s, when + 41 * MIN, "ok", "/p/src/a.ts");
    use.run(s, `m${i}`, when + 1000, without ? 400_000 : 100_000, without ? 40_000 : 10_000);
    const steps: [string, string, string, string][] = without
      ? [["Edit", "ok", "/p/src/a.ts", "e"], ["Edit", "ok", "/p/test/a.test.ts", "t"], ["Bash", "ok", "npm test", "r"]]
      : [["Edit", "ok", "/p/test/a.test.ts", "t"], ["Bash", "error", "npm test", "r0"], ["Edit", "ok", "/p/src/a.ts", "e"], ["Bash", "ok", "npm test -- --coverage", "r"]];
    steps.forEach(([name, outcome, trigger, k], j) => run.run(`${s}-${k}`, "tool", name, s, when + (j + 1) * 2000, outcome, trigger));
    run.run(`${s}-a1`, "agent", "Task", s, when + 9000, "ok", null);
  }
  prompt.run("idle", T0, "just a question");
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values ('nodur', 'tool', 'Read', 'sess1', ?, 'ok', null)").run(T0 + 3 * DAY + 500);
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), arms.join("\n") + "\nnot json\n");
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: 3 }, plan: { on: true, since: 3 } }));
  return { db, ids };
}

/** When the rich report is read. */
export const RICH_NOW = T0 + 400 * DAY;

/** The practice files of the rich seed, as the file source reads them back. */
export interface RichFiles {
  arms: { ts: number; s: string; id: string; arm: "with" | "without" }[];
  state: Record<string, { on: true; since: number }>;
  history: { ts: number; id: string; on: boolean }[];
  judged: { task: string; session: string; arm: "with" | "without"; score?: number; skipped?: boolean; at: number }[];
}

/**
 * The seed plus every card's inputs. The practice files are written, and returned as the file
 * source reads them, so a test can hand the same data to an in-memory source.
 */
export function richSeed() {
  const { db, ids } = seed();
  // Scenario sessions: UI work after a mockup and its approval, overlapping agents, research and a plan.
  const ui = sc()
    .before((s) => s.read().grep().tool("Artifact").ask().plan())
    .agent(5)
    .agent(5)
    .test("/p/test/view.test.ts")
    .run("npm test", false)
    .edit("/p/web/view.tsx")
    .run("npm test -- --coverage");
  const bare = sc().agent(3).agent(3).edit("/p/web/page.tsx").test("/p/test/e2e/page.test.ts").run("npm test");
  for (let i = 0; i < 6; i++) {
    const shift = (i + 1) * 7 * DAY;
    const evs = (i % 2 ? bare : ui).evs.map((e) => ({ ...e, at: e.at + shift }));
    store(db, `ui${i}`, [{ at: AT - 30 * MIN + shift, text: `ui task ${i}` }, { at: AT + shift, text: `ui ${i}` }], evs);
  }
  // Two reviewer runs that ended on a verdict line.
  const reviewer = db.prepare("insert into agents (agent_id, agent_type, verdict) values (?, ?, ?)");
  reviewer.run("rev1", "wit:practice-tests", "PRACTICE-VERDICT tdd=pass coverage=fail pyramid=pass");
  reviewer.run("rev2", "wit:practice-tests", "PRACTICE-VERDICT tdd=fail");
  const holdout = ["coverage", "pyramid", "requirements", "research", "plan", "mockup", "parallel"];
  const arms: RichFiles["arms"] = [];
  for (let i = 0; i < 60; i++) {
    arms.push({ ts: 1, s: `sess${i}`, id: "tdd", arm: i % 3 === 0 ? "without" : "with" });
    for (const id of holdout) arms.push({ ts: 1, s: `sess${i}`, id, arm: (i + id.length) % 3 === 0 ? "without" : "with" });
  }
  for (let i = 0; i < 6; i++) for (const id of holdout) arms.push({ ts: 1, s: `ui${i}`, id, arm: i % 2 ? "without" : "with" });
  const sec = (ms: number) => Math.floor(ms / 1000);
  const state: RichFiles["state"] = { tdd: { on: true, since: sec(T0 + 90 * DAY) }, coverage: { on: true, since: sec(T0 + 30 * DAY) }, plan: { on: true, since: 3 }, solid: { on: true, since: 3 } };
  const history: RichFiles["history"] = [
    { ts: sec(T0 + 30 * DAY), id: "tdd", on: true },
    { ts: sec(T0 + 60 * DAY), id: "tdd", on: false },
    { ts: sec(T0 + 90 * DAY), id: "tdd", on: true },
    { ts: sec(T0 + 30 * DAY), id: "coverage", on: true },
    { ts: sec(T0 + 10 * DAY), id: "mockup", on: true },
    { ts: sec(T0 + 20 * DAY), id: "mockup", on: false },
  ];
  const judged: RichFiles["judged"] = ids.slice(0, 24).map((task, i) => ({ task, session: task.split(":")[0]!, arm: i % 2 ? "with" : "without", score: i % 2 ? 80 : 50, at: 1 }));
  judged.push({ task: ids[30]!, session: "sess30", arm: "with", skipped: true, at: 2 });
  const lines = (xs: object[]) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
  writeFileSync(join(practicesDir(), "arms.jsonl"), lines(arms));
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify(state));
  writeFileSync(join(practicesDir(), "history.jsonl"), lines(history));
  writeFileSync(join(practicesDir(), "solid.jsonl"), lines(judged));
  const files: RichFiles = { arms, state, history, judged };
  return { db, ids, files };
}
