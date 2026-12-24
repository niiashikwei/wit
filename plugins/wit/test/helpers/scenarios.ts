/**
 * A small language for one task's events, so each practice's scenario is one readable line:
 *
 *   sc().test("test/a.test.ts").run("npm test", false).edit("src/a.ts").run("npm test").values()
 *
 * Steps go one minute apart from the task's start. `before(...)` adds steps from an earlier prompt
 * of the same work item (no code was written since), `earlier(...)` steps from an earlier coding
 * task, which the work item began after. Steps run in the project's folder, /p, unless `in(...)`
 * names another (or none). `values()` runs taskValues on the result; `store()` writes
 * the same events into a store so measure() and the report can be tested end to end.
 */
import type { DatabaseSync } from "node:sqlite";
import { type Ev, taskValues, type TaskOptions } from "../../src/analyze/practices.ts";

export const MIN = 60_000;
export const T0 = Date.UTC(2026, 11, 1, 9);
/** The task under test spans [AT, END]. */
export const AT = T0 + 60 * MIN;
export const END = AT + 30 * MIN;
/** Where the work item began: the end of the earlier coding task. */
export const FROM = AT - 40 * MIN;

export class Scenario {
  evs: Ev[] = [];
  private clock: number;
  /** The folder the session's tool calls run in (a transcript's `cwd`, which Claude Code writes on every line): the project /p unless `in` says otherwise. */
  private cwd: string | null = "/p";
  constructor(start = AT + MIN) {
    this.clock = start;
  }

  /** Moves the clock to `m` minutes after the task's start. */
  at(m: number) {
    this.clock = AT + m * MIN;
    return this;
  }
  /** Later steps run in folder `cwd`; null: in no folder Wit knows. */
  in(cwd: string | null) {
    this.cwd = cwd;
    return this;
  }
  tool(name: string, trigger: string | null = null, outcome = "ok", kind = "tool", dur = 5) {
    this.evs.push({ at: this.clock, kind, name, trigger, outcome, dur, ...(this.cwd === null ? {} : { cwd: this.cwd }) });
    this.clock += MIN;
    return this;
  }
  read(file = "/p/src/a.ts") {
    return this.tool("Read", file);
  }
  grep(q = "foo") {
    return this.tool("Grep", q);
  }
  web(q = "how to") {
    return this.tool("WebSearch", q);
  }
  edit(file = "/p/src/a.ts") {
    return this.tool("Edit", file);
  }
  write(file: string) {
    return this.tool("Write", file);
  }
  /** A test file edit. */
  test(file = "/p/test/a.test.ts") {
    return this.tool("Edit", file);
  }
  sh(cmd: string, ok = true) {
    return this.tool("Bash", cmd, ok ? "ok" : "error");
  }
  /** A test run that passes (`ok`) or fails. */
  run(cmd = "npm test", ok = true) {
    return this.sh(cmd, ok);
  }
  plan() {
    return this.tool("ExitPlanMode");
  }
  ask() {
    return this.tool("AskUserQuestion");
  }
  /** A subagent run of `minutes`, starting now; the clock moves on one minute, so the next one overlaps. */
  agent(minutes = 5, name = "Task") {
    return this.tool(name, null, "ok", "agent", minutes * MIN);
  }
  /** Steps from an earlier prompt of the same work item (20 minutes before the task). */
  before(f: (s: Scenario) => Scenario) {
    const s = f(new Scenario(AT - 20 * MIN));
    this.evs.unshift(...s.evs);
    return this;
  }
  /** Steps from an earlier coding task, before the work item began (50 minutes before the task). */
  earlier(f: (s: Scenario) => Scenario) {
    const s = f(new Scenario(AT - 50 * MIN));
    this.evs.unshift(...s.evs);
    return this;
  }
  task() {
    return { at: AT, endAt: END, durationMs: END - AT };
  }
  values(opts?: TaskOptions) {
    return taskValues(this.task(), [...this.evs].sort((a, b) => a.at - b.at), FROM, opts);
  }
}

export const sc = () => new Scenario();

/**
 * Writes a session into a store: its prompts, its main-thread events and any subagent events
 * (`agent` names the subagent's session suffix and links its run).
 */
export function store(db: DatabaseSync, session: string, prompts: { at: number; text: string }[], evs: (Ev & { agent?: string; agentEnd?: number })[]) {
  const p = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  for (const x of prompts) p.run(session, x.at, x.text);
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger, agent_id, cwd) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const a = db.prepare("insert or replace into agents (agent_id, first_at, last_at, agent_type) values (?, ?, ?, ?)");
  evs.forEach((e, i) => {
    if (e.kind === "agent" && e.agent) {
      r.run(`${session}-${i}`, e.kind, e.name, session, e.at, null, e.outcome, e.trigger, e.agent, e.cwd ?? null);
      a.run(e.agent, e.at, e.agentEnd ?? e.at + e.dur, "implementer");
    } else r.run(`${session}-${i}`, e.kind, e.name, e.agent ? `${session}/agent-${e.agent}` : session, e.at, e.dur, e.outcome, e.trigger, null, e.cwd ?? null);
  });
}
