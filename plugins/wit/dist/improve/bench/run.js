/**
 * Benchmark rounds (BENCH-4..6): every task with every arm, a repetition at a time (the arms'
 * order rotated so drift spreads evenly), each run in a fresh sandbox and kept as it finishes, so
 * a round can be resumed. Before each run its likely cost is checked against what's left of Wit's
 * own budget; a run that doesn't fit stops the round. Each arm is compared with the baseline (the
 * first) through the one compare engine. Only the CLI and the dashboard start a round, never MCP (which may read the plan).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {                    fits, recordSpend } from "../../core/budget.js";
import { count } from "../../core/count.js";
import { slug, witHome } from "../../core/paths.js";
import { compareUnits, compareValues,                 } from "../compare.js";
                                                
import {                                   shell } from "./sandbox.js";
                                                                  

const MINUTE = 60_000;

                           
              
               
              
             
                                         
                       
             
                    
                      
                        
                
                
                  
                        
 

                        
             
                    
              
                    
                                         
                      
                   
 

export const roundsFile = (root        ) => join(witHome(), "bench", `${slug(root)}.json`);
export function readRounds(root        )          {
  try {
    const r = JSON.parse(readFileSync(roundsFile(root), "utf8"));
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}
function saveRound(root        , round       ) {
  const all = readRounds(root).filter((r) => r.id !== round.id);
  mkdirSync(join(witHome(), "bench"), { recursive: true });
  writeFileSync(roundsFile(root), JSON.stringify([...all, round].sort((a, b) => a.id - b.id)));
}

const key = (r                                            ) => `${r.rep}|${r.task}|${r.arm}`;

/** Every run of a suite in order: repetition by repetition, task by task, the arms rotated each repetition. */
export function order(suite            )                                                    {
  const out = [];
  for (let rep = 1; rep <= suite.runs; rep++) {
    const shift = (rep - 1) % suite.arms.length;
    const arms = [...suite.arms.slice(shift), ...suite.arms.slice(0, shift)];
    for (const task of suite.tasks) for (const arm of arms) out.push({ rep, task, arm });
  }
  return out;
}

/** The mean cost of an arm's earlier runs in any round, else the suite's limit per run; null when neither says. */
export function estimateFor(rounds         , suite            , arm        )                {
  const costs = rounds.flatMap((r) => r.runs).filter((r) => r.arm === arm && r.cost !== null).map((r) => r.cost );
  return costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : suite.maxCostPerRun;
}

                       
                                                                              
               
                                                                   
                          
                  
                                                
                         
 

/** What a new round (or the rest of `round`) would run and likely cost, and whether the budget allows it. */
export function planBench(suite            , rounds         , budget                     , round        )       {
  const done = new Set((round?.runs ?? []).map(key));
  const runs = order(suite).filter((r) => !done.has(key({ rep: r.rep, task: r.task.id, arm: r.arm.id }))).map((r) => ({ rep: r.rep, task: r.task.id, arm: r.arm.id, estimate: estimateFor(rounds, suite, r.arm.id) }));
  const known = runs.flatMap((r) => (r.estimate === null ? [] : [r.estimate]));
  const estimate = known.length ? known.reduce((a, b) => a + b, 0) : null;
  return { runs, done: done.size, estimate, unknown: runs.length - known.length, blocked: runs.length ? fits(runs[0] .estimate, budget) : null };
}

                            
               
                   
                      
                         
                    
                                                       
                                    
                                            
                 
                                                        
 

async function runOne(round       , rep        , task           , arm          , d           )                    {
  const base = { rep, task: task.id, arm: arm.id, at: d.now(), ms: 0, timedOut: false, cost: null, tokens: null, files: 0, added: 0, removed: 0, testsTouched: false };
  const error = (message        )           => ({ ...base, outcome: "error", error: message });
  const timeoutMs = task.timeoutMinutes * MINUTE;
  let box                               ;
  try {
    box = await d.sandbox.create(round.sha, `${slug(d.root)}/${round.id}/${rep}-${task.id}-${arm.id}`, arm.files);
  } catch (e) {
    return error((e         ).message);
  }
  try {
    if (task.setup) {
      const s = await shell(d.proc, task.setup, { cwd: box.dir, timeoutMs });
      if (s.code !== 0) return error(`The task's setup failed (exit ${s.code}): ${s.stderr.trim().split("\n").pop()}`);
    }
    const runner = d.runners.find((r) => r.family === arm.product) ;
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
export async function runBench(suite            , d           , resume         )                 {
  const rounds = readRounds(d.root);
  let round       ;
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
    const { task, arm } = all.find((r) => key({ rep: r.rep, task: r.task.id, arm: r.arm.id }) === key(p)) ;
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

                            
              
               
                 
                                                            
                              
                          
                             
 

/** Each arm's runs in a round against the baseline's: pass rate, cost and time. */
export function benchResults(round       )              {
  const [first] = round.suite.arms;
  const of = (arm        ) => round.runs.filter((r) => r.arm === arm);
  const base = of(first .id);
  const pass = (rs            ) => rs.map((r) => ({ num: r.outcome === "passed" ? 1 : 0, den: 1 }));
  const costs = (rs            ) => rs.flatMap((r) => (r.cost === null ? [] : [r.cost]));
  const mins = (rs            ) => rs.filter((r) => r.outcome !== "error").map((r) => r.ms / MINUTE);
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
