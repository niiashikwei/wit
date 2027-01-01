/**
 * Benchmark rounds (BENCH-4..6): every task with every arm, a repetition at a time (the arms'
 * order rotated so drift spreads evenly), each run in a fresh sandbox and kept as it finishes, so
 * a round can be resumed. Before each run its likely cost is checked against what's left of Wit's
 * own budget; a run that doesn't fit stops the round. Each arm is compared with the baseline (the
 * first) through the one compare engine. Only the CLI and the dashboard start a round, never MCP (which may read the plan).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BudgetStatus, fits, recordSpend } from "../../core/budget.ts";
import { count } from "../../core/count.ts";
import { slug, witHome } from "../../core/paths.ts";
import { compareUnits, compareValues, type Comparison } from "../compare.ts";
import type { AgentRunner } from "./runners.ts";
import { type ProcessRunner, type Sandbox, shell } from "./sandbox.ts";
import type { BenchArm, BenchSuite, BenchTask } from "./suite.ts";

const MINUTE = 60_000;

export interface BenchRun {
  rep: number;
  task: string;
  arm: string;
  at: number;
  outcome: "passed" | "failed" | "error";
  error: string | null;
  ms: number;
  timedOut: boolean;
  cost: number | null;
  tokens: number | null;
  files: number;
  added: number;
  removed: number;
  testsTouched: boolean;
}

export interface Round {
  id: number;
  startedAt: number;
  sha: string;
  suite: BenchSuite;
  status: "running" | "done" | "stopped";
  note: string | null;
  runs: BenchRun[];
}

export const roundsFile = (root: string) => join(witHome(), "bench", `${slug(root)}.json`);
export function readRounds(root: string): Round[] {
  try {
    const r = JSON.parse(readFileSync(roundsFile(root), "utf8"));
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}
function saveRound(root: string, round: Round) {
  const all = readRounds(root).filter((r) => r.id !== round.id);
  mkdirSync(join(witHome(), "bench"), { recursive: true });
  writeFileSync(roundsFile(root), JSON.stringify([...all, round].sort((a, b) => a.id - b.id)));
}

const key = (r: { rep: number; task: string; arm: string }) => `${r.rep}|${r.task}|${r.arm}`;

/** Every run of a suite in order: repetition by repetition, task by task, the arms rotated each repetition. */
export function order(suite: BenchSuite): { rep: number; task: BenchTask; arm: BenchArm }[] {
  const out = [];
  for (let rep = 1; rep <= suite.runs; rep++) {
    const shift = (rep - 1) % suite.arms.length;
    const arms = [...suite.arms.slice(shift), ...suite.arms.slice(0, shift)];
    for (const task of suite.tasks) for (const arm of arms) out.push({ rep, task, arm });
  }
  return out;
}

/** The mean cost of an arm's earlier runs in any round, else the suite's limit per run; null when neither says. */
export function estimateFor(rounds: Round[], suite: BenchSuite, arm: string): number | null {
  const costs = rounds.flatMap((r) => r.runs).filter((r) => r.arm === arm && r.cost !== null).map((r) => r.cost!);
  return costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : suite.maxCostPerRun;
}

export interface Plan {
  runs: { rep: number; task: string; arm: string; estimate: number | null }[];
  done: number;
  /** What the runs with an estimate would likely cost together. */
  estimate: number | null;
  unknown: number;
  /** Why the round can't start now, or null. */
  blocked: string | null;
}

/** What a new round (or the rest of `round`) would run and likely cost, and whether the budget allows it. */
export function planBench(suite: BenchSuite, rounds: Round[], budget: BudgetStatus | null, round?: Round): Plan {
  const done = new Set((round?.runs ?? []).map(key));
  const runs = order(suite).filter((r) => !done.has(key({ rep: r.rep, task: r.task.id, arm: r.arm.id }))).map((r) => ({ rep: r.rep, task: r.task.id, arm: r.arm.id, estimate: estimateFor(rounds, suite, r.arm.id) }));
  const known = runs.flatMap((r) => (r.estimate === null ? [] : [r.estimate]));
  const estimate = known.length ? known.reduce((a, b) => a + b, 0) : null;
  return { runs, done: done.size, estimate, unknown: runs.length - known.length, blocked: runs.length ? fits(runs[0]!.estimate, budget) : null };
}

export interface BenchDeps {
  root: string;
  sandbox: Sandbox;
  proc: ProcessRunner;
  runners: AgentRunner[];
  now: () => number;
  /** The budget's status now, read before each run. */
  budget: () => BudgetStatus | null;
  /** Keep each run's sandbox to look at. */
  keep?: boolean;
  onRun?: (run: BenchRun, i: number, n: number) => void;
}

async function runOne(round: Round, rep: number, task: BenchTask, arm: BenchArm, d: BenchDeps): Promise<BenchRun> {
  const base = { rep, task: task.id, arm: arm.id, at: d.now(), ms: 0, timedOut: false, cost: null, tokens: null, files: 0, added: 0, removed: 0, testsTouched: false };
  const error = (message: string): BenchRun => ({ ...base, outcome: "error", error: message });
  const timeoutMs = task.timeoutMinutes * MINUTE;
  let box: { dir: string; base: string };
  try {
    box = await d.sandbox.create(round.sha, `${slug(d.root)}/${round.id}/${rep}-${task.id}-${arm.id}`, arm.files);
  } catch (e) {
    return error((e as Error).message);
  }
  try {
    if (task.setup) {
      const s = await shell(d.proc, task.setup, { cwd: box.dir, timeoutMs });
      if (s.code !== 0) return error(`The task's setup failed (exit ${s.code}): ${s.stderr.trim().split("\n").pop()}`);
    }
    const runner = d.runners.find((r) => r.family === arm.product)!;
    const { cmd, args } = runner.command(arm, task.prompt);
    const agent = await d.proc.run(cmd, args, { cwd: box.dir, timeoutMs, ...(Object.keys(arm.env).length ? { env: arm.env } : {}) });
    if (agent.code === null && !agent.timedOut) return error(`Couldn't start the agent: ${agent.stderr.trim()}`);
    const check = await shell(d.proc, task.check, { cwd: box.dir, timeoutMs });
    const diff = await d.sandbox.diff(box.dir, box.base);
    const report = runner.report(agent.stdout);
    return { ...base, ...diff, ...report, ms: agent.ms, timedOut: agent.timedOut, outcome: check.code === 0 ? "passed" : "failed", error: agent.timedOut ? `Stopped after ${count(task.timeoutMinutes, "minute")}` : null };
  } finally {
    if (!d.keep) d.sandbox.remove(box.dir);
  }
}

/** Runs a new round, or resumes `resume`; each run's spend is recorded as Wit's own. */
export async function runBench(suite: BenchSuite, d: BenchDeps, resume?: number): Promise<Round> {
  const rounds = readRounds(d.root);
  let round: Round;
  if (resume !== undefined) {
    const found = rounds.find((r) => r.id === resume);
    if (!found) throw new Error(`No benchmark round ${resume}.`);
    round = { ...found, status: "running", note: null };
  } else round = { id: Math.max(0, ...rounds.map((r) => r.id)) + 1, startedAt: d.now(), sha: await d.sandbox.resolve(suite.ref), suite, status: "running", note: null, runs: [] };
  saveRound(d.root, round);
  const plan = planBench(round.suite, rounds, null, round);
  const total = plan.done + plan.runs.length;
  const all = order(round.suite);
  for (const [i, p] of plan.runs.entries()) {
    const blocked = fits(estimateFor(readRounds(d.root), round.suite, p.arm), d.budget());
    if (blocked) {
      round = { ...round, status: "stopped", note: `Stopped before run ${plan.done + i + 1} of ${total}: ${blocked}` };
      break;
    }
    const { task, arm } = all.find((r) => key({ rep: r.rep, task: r.task.id, arm: r.arm.id }) === key(p))!;
    const run = await runOne(round, p.rep, task, arm, d);
    round = { ...round, runs: [...round.runs, run] };
    saveRound(d.root, round);
    // The tokens the agent reported, measured (BUD-7); none reported: estimated from its cost when read.
    recordSpend({ at: run.at, part: "bench", usd: run.cost, count: 1, ...(run.tokens === null ? {} : { tokens: run.tokens, est: false }), project: slug(d.root) });
    d.onRun?.(run, plan.done + i + 1, total);
  }
  if (round.status === "running") round = { ...round, status: "done" };
  saveRound(d.root, round);
  return round;
}

export interface ArmResult {
  arm: string;
  runs: number;
  passed: number;
  /** Against the baseline; null for the baseline itself. */
  passRate: Comparison | null;
  cost: Comparison | null;
  minutes: Comparison | null;
}

/** Each arm's runs in a round against the baseline's: pass rate, cost and time. */
export function benchResults(round: Round): ArmResult[] {
  const [first] = round.suite.arms;
  const of = (arm: string) => round.runs.filter((r) => r.arm === arm);
  const base = of(first!.id);
  const pass = (rs: BenchRun[]) => rs.map((r) => ({ num: r.outcome === "passed" ? 1 : 0, den: 1 }));
  const costs = (rs: BenchRun[]) => rs.flatMap((r) => (r.cost === null ? [] : [r.cost]));
  const mins = (rs: BenchRun[]) => rs.filter((r) => r.outcome !== "error").map((r) => r.ms / MINUTE);
  const confounders = ["Benchmark tasks are a sample of your work, run in a fresh copy: real sessions may differ."];
  return round.suite.arms.map((a, i) => {
    const rs = of(a.id);
    const vs = i > 0;
    return {
      arm: a.id,
      runs: rs.length,
      passed: rs.filter((r) => r.outcome === "passed").length,
      passRate: vs ? compareUnits(pass(base), pass(rs), { better: "higher", rate: true, minUnits: 3 }, confounders) : null,
      cost: vs ? compareValues(costs(base), costs(rs), { better: "lower", minUnits: 3 }, confounders) : null,
      minutes: vs ? compareValues(mins(base), mins(rs), { better: "lower", minUnits: 3 }, confounders) : null,
    };
  });
}
