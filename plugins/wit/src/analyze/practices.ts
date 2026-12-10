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
import { layerOf, subjectOf } from "./pyramid.ts";
import { isTestCode, isTestCommand } from "../core/code.ts";
import { loadConfig } from "../core/config.ts";
import { bashEdits, buildTasks, EDIT_TOOLS, READ_TOOLS, type Task } from "./tasks.ts";
import { designProxies } from "./design.ts";
import { runStep, type Step, tddOf, type TddStats } from "./tdd.ts";

export const NEEDED = 10;
/** Research calls count up to this many, so one long dig doesn't outweigh many tasks. */
export const RESEARCH_CAP = 10;
/** Source languages a practice measures (scripts, SQL and config are not). */
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php|cs|kt|swift|c|cc|cpp|h|vue|svelte)$/;
const UI = /\.(html|css|scss|tsx|jsx|vue|svelte)$|(^|\/)(web|ui|components|pages|views)\//;
/** A run that measures coverage: a coverage tool or flag, never just the word (`rm -rf coverage`). */
const COVERAGE_RUN =
  /--experimental-test-coverage|--coverage\b|--cov\b|\s-cover(?:profile)?\b|\b(?:c8|nyc)\s|\bcoverage\s+run\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test:)?coverage\b|\bcargo\s+(?:llvm-cov|tarpaulin)\b/;
/** A mockup: an artifact published or created, or a page written where mockups live (not the app's own pages). */
const MOCKUP_TOOL = /^Artifact$|artifacts__(?:publish|edit|create)/;
const MOCKUP_PAGE = /\.html?$/i;
const MOCKUP_PLACE = /mock|prototype|wireframe|sketch|scratch|(^|\/)tmp\//i;
/** The user's approval: an answered question or an approved plan. */
const APPROVAL = new Set(["AskUserQuestion", "ExitPlanMode"]);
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

/** Source code a practice measures: code that isn't a test. */
export const isSource = (f: string) => CODE.test(f) && !isTestCode(f);
const kindOf = (f: string) => (isTestCode(f) ? "test" : isSource(f) ? "code" : "other");

/**
 * A test run's result, or null when it can't be known: piped into another command without
 * `pipefail`, the exit status is the last command's (`npm test | tail` passes when tests fail).
 */
export function runResult(cmd: string, outcome: string): boolean | null {
  if (/(?<![|])\|(?![|])/.test(cmd) && !/pipefail|PIPESTATUS/.test(cmd)) return null;
  return outcome !== "error";
}

const stem = (f: string) => subjectOf(f).replace(/\.[^.]+$/, "").toLowerCase();
/** Whether a test is about one of the changed files, by name: a.test.ts, test_a.py, a_test.go, a-topic.test.ts are about a. */
const about = (test: string, sources: readonly string[]) => {
  const t = stem(test);
  return sources.some((f) => {
    const s = stem(f);
    return t === s || t.startsWith(`${s}-`) || t.startsWith(`${s}_`) || t.endsWith(`-${s}`) || t.endsWith(`_${s}`);
  });
};

/** The wall time agents ran (the union of their intervals) as a share of their summed time, in percent. */
function wallShare(agents: readonly Ev[]): number {
  const spans = agents.map((a) => [a.at, a.at + a.dur] as const).sort((a, b) => a[0] - b[0]);
  let wall = 0;
  let end = -Infinity;
  for (const [s, e] of spans) {
    wall += Math.max(0, e - Math.max(s, end));
    end = Math.max(end, e);
  }
  return (100 * wall) / spans.reduce((n, [s, e]) => n + e - s, 0);
}

/**
 * What a task did about each practice. `evs` are the session's events (its subagents' included)
 * in time order; the task spans [task.at, task.endAt]; the work item began at `from` (the end of
 * the session's previous coding task), so a plan, a mockup or a test from an earlier prompt of the
 * same work item still counts, and nothing from an earlier work item does.
 */
export function taskValues(task: Pick<Task, "at" | "endAt" | "durationMs">, evs: readonly Ev[], from: number, opts: TaskOptions = {}): { values: Values; coded: boolean; tdd?: TddStats } {
  const work = evs.filter((e) => e.at >= from && e.at <= task.endAt);
  const editsOf = (xs: readonly Ev[]) =>
    xs.flatMap((e) => (EDIT_TOOLS.has(e.name) && e.trigger ? [{ at: e.at, file: e.trigger }] : e.name === "Bash" && e.trigger ? bashEdits(e.trigger).map((file) => ({ at: e.at, file })) : []));
  const edits = editsOf(work);
  const mine = edits.filter((x) => x.at >= task.at);
  const inTask = work.filter((e) => e.at >= task.at);
  const src = mine.filter((x) => isSource(x.file));
  const values: Values = {};
  const rel = (f: string) => (opts.root && f.startsWith(`${opts.root}/`) ? f.slice(opts.root.length + 1) : f);
  const written = [...new Set(mine.filter((x) => isTestCode(x.file)).map((x) => x.file))];
  if (written.length) values.pyramid = (100 * written.filter((f) => layerOf(rel(f), { layers: opts.layers ?? {} }) === "unit").length) / written.length;
  const agents = inTask.filter((e) => e.kind === "agent" && e.dur > 0);
  if (agents.length >= 2) values.parallel = wallShare(agents);
  if (!src.length) return { values, coded: false };
  const first = Math.min(...src.map((x) => x.at));
  const last = Math.max(...src.map((x) => x.at));
  const before = work.filter((e) => e.at < first);
  const bash = (ok: (cmd: string) => boolean) => work.flatMap((e) => (e.name === "Bash" && e.trigger && ok(e.trigger) ? [{ at: e.at, cmd: e.trigger, passed: runResult(e.trigger, e.outcome) }] : []));
  const runs = bash(isTestCommand);
  const greenAfter = (xs: typeof runs) => xs.some((r) => r.at > last && r.passed === true);
  // TDD by episodes (analyze/tdd.ts) over the work item: the share of its code episodes, refactors
  // under green tests aside, that saw a new test fail first. A run of unknown result is no step.
  const steps: Step[] = [
    ...edits.map((x): Step => ({ at: x.at, edit: kindOf(x.file), passed: null })),
    ...runs.flatMap((r) => (r.passed === null ? [] : [runStep(r.at, r.passed)])),
  ];
  const tdd = tddOf(steps.sort((a, b) => a.at - b.at));
  const judged = tdd.episodes - tdd.refactors;
  if (judged > 0) values.tdd = (100 * tdd.redFirst) / judged;
  // Coverage: where a report written after the last edit lists changed files, all of them at 100%
  // of lines and branches; otherwise a passing coverage run after the last edit.
  const changed = [...new Set(src.map((x) => x.file))];
  const report = changed.flatMap((f) => {
    const rows = (opts.coverage ?? []).filter((r) => r.at > last && (f === r.file || f.endsWith(`/${r.file}`)));
    return rows.length ? [rows.reduce((a, b) => (b.at > a.at ? b : a))] : [];
  });
  const full = report.every((r) => r.linesHit >= r.linesTotal && r.branchesHit >= r.branchesTotal);
  values.coverage = (report.length ? full : greenAfter(bash((c) => COVERAGE_RUN.test(c)))) ? 100 : 0;
  const tests = [...new Set(edits.filter((x) => isTestCode(x.file)).map((x) => x.file))];
  values.requirements = tests.some((t) => about(t, changed)) && greenAfter(runs) ? 100 : 0;
  values.research = Math.min(RESEARCH_CAP, before.filter((e) => READ_TOOLS.has(e.name) || e.kind === "agent").length);
  values.plan = before.some((e) => e.name === "ExitPlanMode") && before.some((e) => e.name === "AskUserQuestion") ? 100 : 0;
  if (src.some((x) => UI.test(x.file))) {
    const page = (f: string) => MOCKUP_PAGE.test(f) && MOCKUP_PLACE.test(f);
    const mock = before.filter((e) => MOCKUP_TOOL.test(e.name) || (EDIT_TOOLS.has(e.name) && page(e.trigger ?? "")));
    const m = mock.length ? Math.min(...mock.map((e) => e.at)) : null;
    values.mockup = m !== null && before.some((e) => APPROVAL.has(e.name) && e.at > m) ? 100 : 0;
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

/** Every line of the blind judge's file (SOLID) that names a task: scores and recorded skips. */
function solidLines(): { task: string; session: string; arm: Arm; score?: unknown; at: number }[] {
  try {
    return readFileSync(join(practicesDir(), "solid.jsonl"), "utf8")
      .split("\n")
      .flatMap((l) => {
        try {
          const r = JSON.parse(l);
          return typeof r.task === "string" && (r.arm === "with" || r.arm === "without") ? [r] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/** The blind judge's scores (SOLID), one per judged task: { task, arm, score }. */
export function readJudged(): { task: string; session: string; arm: Arm; score: number; at: number }[] {
  return solidLines().flatMap((r) => (typeof r.score === "number" ? [{ ...r, score: r.score }] : []));
}

/** The project's coverage reports, file by file, as the store keeps them. */
function coverageRows(db: DatabaseSync): CoverageRow[] {
  return db.prepare("select at, file, lines_total as linesTotal, lines_hit as linesHit, branches_total as branchesTotal, branches_hit as branchesHit from coverage_files").all() as unknown as CoverageRow[];
}

/**
 * Every task, and for each what it did about each practice and whether the next task reworked its
 * files. A subagent's tool calls count for the session that started it (delegated work is still the
 * task's work), and an agent run with no length of its own lasts until its transcript's last line.
 * With the project's folder, its layer globs and coverage reports are used too.
 */
export function measure(db: DatabaseSync, now: number, root: string | null = null) {
  const tasks = buildTasks(db, { range: "all" }, now);
  const rows = db
    .prepare(
      "select r.session, r.started_at, r.kind, r.name, r.trigger, r.outcome, coalesce(r.duration_ms, a.last_at - r.started_at) as duration_ms from runs r left join agents a on a.agent_id = r.agent_id where r.kind in ('tool', 'agent') order by r.started_at",
    )
    .all() as { session: string; started_at: number; kind: string; name: string; trigger: string | null; outcome: string; duration_ms: number | null }[];
  const bySession = new Map<string, Ev[]>();
  for (const r of rows) {
    const s = r.session.split("/agent-")[0]!;
    (bySession.get(s) ?? bySession.set(s, []).get(s)!).push({ at: r.started_at, kind: r.kind, name: r.name, trigger: r.trigger, outcome: r.outcome, dur: r.duration_ms ?? 0 });
  }
  const opts: TaskOptions = { coverage: coverageRows(db), ...(root === null ? {} : { root, layers: loadConfig(root).layers }) };
  // Per task: what it did about each practice, and whether the next task in its session edited the same files again.
  const seen = new Map<string, Task[]>();
  for (const t of tasks) (seen.get(t.session) ?? seen.set(t.session, []).get(t.session)!).push(t);
  const per = new Map<string, { values: Values; coded: boolean; reworked: boolean; tdd?: TddStats }>();
  for (const [session, ts] of seen) {
    let from = 0;
    ts.forEach((t, i) => {
      const { values, coded, tdd } = taskValues(t, bySession.get(session) ?? [], from, opts);
      if (coded) from = t.endAt;
      const next = ts[i + 1];
      per.set(t.id, { values, coded, tdd, reworked: !!next && t.files.some((f) => next.files.includes(f)) });
    });
  }
  return { tasks, per };
}

/** Code tasks in sessions that have a SOLID arm, newest first, not yet judged. */
export function solidCandidates(db: DatabaseSync, now: number): { task: Task; arm: Arm }[] {
  const { tasks, per } = measure(db, now);
  const done = new Set(solidLines().map((j) => j.task));
  const arms = new Map(readArms().filter((a) => a.id === "solid").map((a) => [a.s, a.arm]));
  return tasks
    .filter((t) => arms.has(t.session) && per.get(t.id)!.coded && !done.has(t.id))
    .sort((x, y) => y.at - x.at)
    .map((task) => ({ task, arm: arms.get(task.session)! }));
}

/**
 * What each practice's reviewer found (PRAC-3): over the runs of its agent that ended on a
 * PRACTICE-VERDICT line naming the practice, how many passed; null when it never gave one.
 */
export function reviewerFindings(db: DatabaseSync): Map<string, { pass: number; verdicts: number }> {
  const rows = db.prepare("select agent_type, verdict from agents where agent_type like '%practice-%' and verdict like '%=%'").all() as { agent_type: string; verdict: string }[];
  const out = new Map<string, { pass: number; verdicts: number }>();
  for (const p of PRACTICES)
    for (const r of rows)
      if (p.agent && r.agent_type.endsWith(p.agent))
        for (const m of r.verdict.matchAll(/\b([a-z]+)=(pass|fail)\b/g))
          if (m[1] === p.id) {
            const f = out.get(p.id) ?? out.set(p.id, { pass: 0, verdicts: 0 }).get(p.id)!;
            f.verdicts++;
            if (m[2] === "pass") f.pass++;
          }
  return out;
}

/** `routerOn` is the router's own flag: it lives apart from the other practices' state file. */
export function practicesReport(db: DatabaseSync, now: number, routerOn = false, root: string | null = null) {
  const { tasks, per } = measure(db, now, root);
  // SOLID's free layer: git proxies over the last 30 days, whenever the project's folder is known (PRAC-15).
  const proxies = root === null ? null : designProxies(db, root, now - 30 * DAY, now);
  const arms = new Map<string, Arm>();
  for (const a of readArms()) arms.set(`${a.s}|${a.id}`, a.arm);
  const state = readState();
  const judged = readJudged();
  const findings = reviewerFindings(db);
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
      unit: ({ router: "$", tdd: "%", coverage: "%", pyramid: "%", solid: "score", requirements: "%", research: "n", plan: "%", mockup: "%", parallel: "%" } as Record<string, string>)[p.id]!,
      on: p.id === "router" ? routerOn : p.id in state, since: state[p.id]?.since ?? null,
      with: avg(vals(w)), without: avg(vals(o)), nWith: w.length, nWithout: o.length, needed: NEEDED, verdict,
      shared: { corrected: pair(col(w, corr), col(o, corr)), rework: pair(col(w, rew), col(o, rew)), cost: pair(col(w, cost), col(o, cost)), minutes: pair(col(w, min), col(o, min)) },
      gain,
      weeks: [...weeks].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([week, b]) => ({ week, with: avg(b.w), without: avg(b.o) })),
      tasks: [...obs].sort((a, b) => b.task.at - a.task.at).slice(0, 8).map((x) => ({ at: x.task.at, prompt: x.task.prompt.slice(0, 80), arm: x.arm, value: x.value })),
      needsScore: p.id === "solid" && judged.length === 0,
      proxies: p.id === "solid" ? proxies : null,
      reviewer: findings.get(p.id) ?? null,
    };
  });
  const live = cards.filter((c) => c.on && c.id !== "router");
  // Adherence: how often tasks did what a practice asks, so only measures where higher is better.
  const pct = live.filter((c) => c.unit === "%" && c.better === "higher" && c.with !== null);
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
