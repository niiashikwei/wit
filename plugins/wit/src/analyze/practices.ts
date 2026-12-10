/**
 * How well each working practice is followed, and whether it pays off (PRAC-7, PRAC-8).
 *
 * Every task gets a value for each practice that applies to it, worked out from what the session
 * did (the order of edits, test runs, reads and questions), whichever arm the session was in. A
 * task counts for a practice only when the session recorded an arm for it (practices/arms.jsonl),
 * so "with" and "without" are sessions that ran side by side, not different weeks. The contrast is
 * the one compare engine (improve/compare.ts) on the practice's measure; "so far" is claimed only
 * once that is out of "too early", from the per-task difference in cost, time and corrections.
 */
import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { compareValues, type Verdict } from "../improve/compare.ts";
import { PRACTICES, practicesDir, readArms, readState, type Arm } from "../hooks/practices.ts";
import { layerOf } from "./pyramid.ts";
import { isTestFile } from "../core/code.ts";
import { bashEdits, buildTasks, EDIT_TOOLS, READ_TOOLS, TEST_RUN, type Task } from "./tasks.ts";
import { designProxies } from "./design.ts";
import { editStep, runStep, type Step, tddOf, type TddStats } from "./tdd.ts";

export const NEEDED = 10;
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php|cs|kt|swift|c|cc|cpp|h|vue|svelte)$/;
const UI = /\.(html|css|scss|tsx|jsx|vue|svelte)$|(^|\/)(web|ui|components|pages|views)\//;
const COVERAGE_RUN = /(--experimental-test-coverage|--coverage|--cov\b|\bc8\b|\bnyc\b|coverage)/;
const MOCKUP = /artifact|Browser__navigate|preview_start/i;
const DAY = 86_400_000;

export interface Ev {
  at: number;
  kind: string;
  name: string;
  trigger: string | null;
  outcome: string;
  dur: number;
}

/** One file's coverage in a report the project wrote, as the store keeps it (coverage_files). */
export interface CoverageRow {
  at: number;
  file: string;
  linesTotal: number;
  linesHit: number;
  branchesTotal: number;
  branchesHit: number;
}

/** What a task's measures can use beyond its events: the project's folder, its layer globs and its coverage reports. */
export interface TaskOptions {
  root?: string;
  layers?: Record<string, string[]>;
  coverage?: readonly CoverageRow[];
}

/** A value for each practice that applies to a task (absent when it doesn't), 0/1 flags in percent. */
export type Values = Partial<Record<string, number>>;

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The most agent runs going at once. */
export function concurrency(evs: readonly Ev[]): number {
  const agents = evs.filter((e) => e.kind === "agent");
  return Math.max(0, ...agents.map((a) => agents.filter((b) => b.at <= a.at && b.at + b.dur > a.at).length));
}

/**
 * What a task did about each practice. `evs` are the main thread's events for the session in time
 * order; the task spans [task.at, task.endAt]; the work item began at `from` (the end of the
 * session's previous coding task), so a plan or mockup approved in an earlier prompt still counts.
 */
export function taskValues(task: Pick<Task, "at" | "endAt" | "durationMs">, evs: readonly Ev[], from: number, _opts: TaskOptions = {}): { values: Values; coded: boolean; tdd?: TddStats } {
  const inTask = evs.filter((e) => e.at >= task.at && e.at <= task.endAt);
  const edits = inTask.flatMap((e) =>
    EDIT_TOOLS.has(e.name) && e.trigger ? [{ at: e.at, file: e.trigger }] : e.name === "Bash" && e.trigger ? bashEdits(e.trigger).map((file) => ({ at: e.at, file })) : [],
  );
  const html = (f: string) => /\.html?$/.test(f);
  const src = edits.filter((x) => CODE.test(x.file) && !isTestFile(x.file) && !html(x.file));
  const tests = [...new Set(edits.filter((x) => isTestFile(x.file)).map((x) => x.file))];
  const values: Values = {};
  const bash = inTask.filter((e) => e.name === "Bash" && e.trigger);
  if (tests.length) values.pyramid = (100 * tests.filter((f) => layerOf(f, { layers: {} }) === "unit").length) / tests.length;
  const agents = inTask.filter((e) => e.kind === "agent");
  if (agents.length >= 2 && concurrency(inTask) >= 1) values.parallel = task.durationMs / 60_000;
  if (!src.length) return { values, coded: false };
  const first = Math.min(...src.map((x) => x.at));
  const last = Math.max(...src.map((x) => x.at));
  const before = evs.filter((e) => e.at >= from && e.at < first);
  const run = (rx: RegExp, ok?: boolean) => bash.filter((e) => rx.test(e.trigger!) && (ok === undefined || (e.outcome !== "error") === ok));
  // TDD by episodes (analyze/tdd.ts): the share of this task's code episodes that saw a new test fail first.
  const steps: Step[] = [...edits.map((x) => editStep(x.at, x.file)), ...bash.filter((e) => TEST_RUN.test(e.trigger!)).map((e) => runStep(e.at, e.outcome !== "error"))];
  const tdd = tddOf(steps.sort((a, b) => a.at - b.at));
  values.tdd = (100 * tdd.redFirst) / tdd.episodes;
  values.coverage = run(COVERAGE_RUN, true).some((e) => e.at > last) ? 100 : 0;
  values.requirements = tests.length > 0 && run(TEST_RUN, true).some((e) => e.at > last) ? 100 : 0;
  values.research = before.filter((e) => READ_TOOLS.has(e.name) || e.kind === "agent").length;
  values.plan = before.some((e) => e.name === "ExitPlanMode") && before.some((e) => e.name === "AskUserQuestion") ? 100 : 0;
  if (src.some((x) => UI.test(x.file))) {
    const mock = before.filter((e) => MOCKUP.test(e.name) || (EDIT_TOOLS.has(e.name) && html(e.trigger ?? "")));
    const m = mock.length ? Math.min(...mock.map((e) => e.at)) : null;
    const asked = m !== null && before.some((e) => e.name === "AskUserQuestion" && e.at > m);
    values.mockup = m !== null && (m < task.at || asked) ? 100 : 0;
  }
  return { values, coded: true, tdd };
}

/**
 * The contrast, from the compare engine: with against without, at least ten tasks a side, and a
 * difference of at least 5% of the without-arm (never under 0.05).
 */
export function contrast(withVals: readonly number[], withoutVals: readonly number[], better: "higher" | "lower") {
  return compareValues(withoutVals, withVals, { better, minUnits: NEEDED, minEffect: 0.05 });
}

/** Whether a practice helps: the engine's verdict on its measure. */
export function verdictOf(withVals: readonly number[], withoutVals: readonly number[], better: "higher" | "lower"): Verdict {
  return contrast(withVals, withoutVals, better).verdict;
}

/** A saving per task (without minus with) times the with-tasks, as a range one standard error either side, floored at 0. */
export function savingRange(withVals: readonly number[], withoutVals: readonly number[]): [number, number] {
  const v = (xs: readonly number[]) => (xs.length > 1 ? xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1) : 0);
  const d = mean(withoutVals) - mean(withVals);
  const se = Math.sqrt(v(withVals) / withVals.length + v(withoutVals) / withoutVals.length);
  const n = withVals.length;
  return [Math.max(0, (d - se) * n), Math.max(0, (d + se) * n)];
}

const weekOf = (at: number) => {
  const dow = (new Date(at).getUTCDay() + 6) % 7;
  return new Date(at - dow * DAY).toISOString().slice(0, 10);
};
const avg = (xs: readonly number[]) => (xs.length ? Math.round(mean(xs) * 10) / 10 : null);
const pair = (a: readonly number[], b: readonly number[]): [number | null, number | null] => [avg(a), avg(b)];

interface Obs {
  task: Task;
  arm: Arm;
  value: number;
  reworked: boolean;
}

/** The blind judge's scores (SOLID), one per judged task: { task, arm, score }. */
export function readJudged(): { task: string; session: string; arm: Arm; score: number; at: number }[] {
  try {
    return readFileSync(join(practicesDir(), "solid.jsonl"), "utf8")
      .split("\n")
      .flatMap((l) => {
        try {
          const r = JSON.parse(l);
          return typeof r.task === "string" && typeof r.score === "number" && (r.arm === "with" || r.arm === "without") ? [r] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/** Every task, and for each what it did about each practice and whether the next task reworked its files. */
export function measure(db: DatabaseSync, now: number) {
  const tasks = buildTasks(db, { range: "all" }, now);
  const rows = db.prepare("select session, started_at, kind, name, trigger, outcome, duration_ms from runs where kind in ('tool', 'agent') and session not like '%/agent-%' order by started_at").all() as {
    session: string; started_at: number; kind: string; name: string; trigger: string | null; outcome: string; duration_ms: number | null;
  }[];
  const bySession = new Map<string, Ev[]>();
  for (const r of rows) (bySession.get(r.session) ?? bySession.set(r.session, []).get(r.session)!).push({ at: r.started_at, kind: r.kind, name: r.name, trigger: r.trigger, outcome: r.outcome, dur: r.duration_ms ?? 0 });
  // Per task: what it did about each practice, and whether the next task in its session edited the same files again.
  const seen = new Map<string, Task[]>();
  for (const t of tasks) (seen.get(t.session) ?? seen.set(t.session, []).get(t.session)!).push(t);
  const per = new Map<string, { values: Values; reworked: boolean; tdd?: TddStats }>();
  for (const [session, ts] of seen) {
    let from = 0;
    ts.forEach((t, i) => {
      const { values, coded, tdd } = taskValues(t, bySession.get(session) ?? [], from);
      if (coded) from = t.endAt;
      const next = ts[i + 1];
      per.set(t.id, { values, tdd, reworked: !!next && t.files.some((f) => next.files.includes(f)) });
    });
  }
  return { tasks, per };
}

/** Code tasks in sessions that have a SOLID arm, newest first, not yet judged. */
export function solidCandidates(db: DatabaseSync, now: number): { task: Task; arm: Arm }[] {
  const { tasks, per } = measure(db, now);
  const done = new Set(readJudged().map((j) => j.task));
  const arms = new Map(readArms().filter((a) => a.id === "solid").map((a) => [a.s, a.arm]));
  return tasks
    .filter((t) => arms.has(t.session) && per.get(t.id)!.values.tdd !== undefined && !done.has(t.id))
    .sort((x, y) => y.at - x.at)
    .map((task) => ({ task, arm: arms.get(task.session)! }));
}

/** `routerOn` is the router's own flag: it lives apart from the other practices' state file. */
export function practicesReport(db: DatabaseSync, now: number, routerOn = false, root: string | null = null) {
  const { tasks, per } = measure(db, now);
  // SOLID's free layer: git proxies over the last 30 days, whenever the project's folder is known (PRAC-15).
  const proxies = root === null ? null : designProxies(db, root, now - 30 * DAY, now);
  const arms = new Map<string, Arm>();
  for (const a of readArms()) arms.set(`${a.s}|${a.id}`, a.arm);
  const state = readState();
  const judged = readJudged();
  const cards = PRACTICES.map((p) => {
    const obs: Obs[] = [];
    if (p.id === "solid")
      for (const j of judged) {
        const task = tasks.find((t) => t.id === j.task);
        if (task) obs.push({ task, arm: j.arm, value: j.score, reworked: per.get(task.id)!.reworked });
      }
    else if (p.id !== "router")
      for (const t of tasks) {
        const arm = arms.get(`${t.session}|${p.id}`);
        const value = per.get(t.id)?.values[p.id];
        if (arm && value !== undefined) obs.push({ task: t, arm, value, reworked: per.get(t.id)!.reworked });
      }
    const w = obs.filter((o) => o.arm === "with");
    const o = obs.filter((x) => x.arm === "without");
    const vals = (xs: Obs[]) => xs.map((x) => x.value);
    const verdict = verdictOf(vals(w), vals(o), p.better);
    const col = (xs: Obs[], f: (x: Obs) => number) => xs.map(f);
    const cost = (x: Obs) => x.task.cost;
    const min = (x: Obs) => x.task.durationMs / 60_000;
    const corr = (x: Obs) => (x.task.corrected ? 100 : 0);
    const rew = (x: Obs) => (x.reworked ? 100 : 0);
    let gain = null;
    if (verdict === "helping") {
      const usd = savingRange(col(w, cost), col(o, cost));
      const minutes = savingRange(col(w, min), col(o, min));
      const fewer = savingRange(col(w, corr), col(o, corr)).map((x) => Math.round(x / 100));
      gain = { usd, minutes, avoided: fewer[1]! > 0 ? { n: fewer[1]!, label: "corrections" } : null };
    }
    const weeks = new Map<string, { w: number[]; o: number[] }>();
    for (const x of obs) {
      const k = weekOf(x.task.at);
      const b = weeks.get(k) ?? weeks.set(k, { w: [], o: [] }).get(k)!;
      (x.arm === "with" ? b.w : b.o).push(x.value);
    }
    return {
      id: p.id, label: p.label, group: p.group, responsibility: p.responsibility, rule: p.rule, agent: p.agent, measure: p.measure, better: p.better,
      unit: ({ router: "$", tdd: "%", coverage: "%", pyramid: "%", solid: "score", requirements: "%", research: "n", plan: "%", mockup: "%", parallel: "min" } as Record<string, string>)[p.id]!,
      on: p.id === "router" ? routerOn : p.id in state, since: state[p.id]?.since ?? null,
      with: avg(vals(w)), without: avg(vals(o)), nWith: w.length, nWithout: o.length, needed: NEEDED, verdict,
      shared: { corrected: pair(col(w, corr), col(o, corr)), rework: pair(col(w, rew), col(o, rew)), cost: pair(col(w, cost), col(o, cost)), minutes: pair(col(w, min), col(o, min)) },
      gain,
      weeks: [...weeks].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([week, b]) => ({ week, with: avg(b.w), without: avg(b.o) })),
      tasks: [...obs].sort((a, b) => b.task.at - a.task.at).slice(0, 8).map((x) => ({ at: x.task.at, prompt: x.task.prompt.slice(0, 80), arm: x.arm, value: x.value })),
      needsScore: p.id === "solid" && judged.length === 0,
      proxies: p.id === "solid" ? proxies : null,
      reviewer: null,
    };
  });
  const live = cards.filter((c) => c.on && c.id !== "router");
  const pct = live.filter((c) => c.unit === "%" && c.with !== null);
  return {
    now,
    on: cards.filter((c) => c.on).length,
    total: cards.length,
    adherence: pct.length ? Math.round(mean(pct.map((c) => c.with!))) : null,
    gain: {
      usd: Math.round(live.reduce((a, c) => a + (c.gain ? (c.gain.usd[0] + c.gain.usd[1]) / 2 : 0), 0) * 100) / 100,
      minutes: Math.round(live.reduce((a, c) => a + (c.gain ? (c.gain.minutes[0] + c.gain.minutes[1]) / 2 : 0), 0)),
    },
    tooEarly: live.filter((c) => c.verdict === "early").length,
    cards,
  };
}
