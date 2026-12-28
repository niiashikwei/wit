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
                                                
import { compareValues,                PERIOD_CONFOUNDER,              } from "../improve/compare.js";
import {                           askedFor, fileSource, HOLDOUT_EVERY,                  PRACTICES, practiceById,                                         } from "../hooks/practices.js";
import { layerOf, subjectOf } from "./pyramid.js";
import { fullyCovered, isTestCode, isTestCommand } from "../core/code.js";
import { loadConfig } from "../core/config.js";
import { baseOf, relPath, sessionFile } from "../core/paths.js";
import { buildTasks, EDIT_TOOLS, READ_TOOLS, runCwd, runEdits,            workStart } from "./tasks.js";
import { designProxies } from "./design.js";
import { runStep,            tddOf,               } from "./tdd.js";
import {              intentOf } from "./prompts.js";

/** Tasks each arm needs before a verdict. */
export const NEEDED = 10;
/**
 * Sessions each arm needs before a verdict. A percentile bootstrap over few clusters is too narrow,
 * so too few sessions give false verdicts however many tasks they hold; the power script
 * (scripts/practices-power.ts) sets this so null data gives Helping or Hurting at most about one
 * time in ten.
 */
export const NEEDED_SESSIONS = 8;
/**
 * Sessions without a practice that a typical effect (adherence up 20 points, tasks clustered five
 * to a session) needs to be found four times in five: the power script's answer. Cost and time
 * effects need far more (a 30% cost saving: about 48; 15%: hundreds).
 */
export const TYPICAL_SESSIONS = 16;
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

                     
             
               
               
                         
                  
              
                                                                         
                      
 

/** One file's coverage in a report the project wrote, as the store keeps it (coverage_files). */
                              
             
               
                     
                   
                        
                      
 

/** What a task's measures can use beyond its events: the project's folder, its layer globs and its coverage reports. */
                              
                
                                    
                                    
                                                                                                                 
                                      
 

/** An agent's scratchpad: scripts written there are tools for the task, not its code. */
const SCRATCH = /(^|\/)scratchpad\//;
/**
 * An edited file as the project sees it (relPath), or null when it isn't the project's own: outside
 * the project, or in a scratch folder inside it. Only the path below the project counts, so a project
 * that itself lives under a folder named scratchpad or tests still has its files measured as they are.
 */
const ownFile = (f        , base               ) => {
  const rel = relPath(base, f);
  return rel === null || SCRATCH.test(rel) ? null : rel;
};

/**
 * The project's npm scripts that measure coverage: those that run a coverage tool or flag, and those
 * that run such a script (`verify` → `check` → `test`), so `npm test` or `npm run verify` counts
 * when the project's own script runs coverage. Nothing when there is no readable package.json.
 */
export function coverageScripts(root        )           {
  let scripts                          = {};
  try {
    scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};
  } catch {
    return [];
  }
  const cmds = Object.entries(scripts).filter((e)                        => typeof e[1] === "string");
  const out = new Set(cmds.filter(([, c]) => COVERAGE_RUN.test(c)).map(([k]) => k));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [k, c] of cmds)
      if (!out.has(k) && [...out].some((x) => runsScript(c, x))) (out.add(k), (grew = true));
  }
  return [...out];
}

/** Whether a command runs a package script by name, with any of the package runners (`npm test` and `npm t` run "test"). */
const runsScript = (cmd        , name        ) => new RegExp(`\\b(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+${name}\\b${name === "test" ? "|test\\b|t\\b" : ""})`).test(cmd);

/** Whether a command runs coverage: a coverage tool or flag, or one of the project's coverage scripts. */
const isCoverageRun = (cmd        , scripts                   ) => COVERAGE_RUN.test(cmd) || scripts.some((x) => runsScript(cmd, x));

/** A value for each practice that applies to a task (absent when it doesn't), 0/1 flags in percent. */
                                                     

const mean = (xs                   ) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The most agent runs going at once. */
export function concurrency(evs               )         {
  const agents = evs.filter((e) => e.kind === "agent");
  return Math.max(0, ...agents.map((a) => agents.filter((b) => b.at <= a.at && b.at + b.dur > a.at).length));
}

/** Source code a practice measures: code that isn't a test. */
export const isSource = (f        ) => CODE.test(f) && !isTestCode(f);
const kindOf = (f        ) => (isTestCode(f) ? "test" : isSource(f) ? "code" : "other");

/**
 * A test run's result, or null when it can't be known: piped into another command without
 * `pipefail`, the exit status is the last command's (`npm test | tail` passes when tests fail).
 */
export function runResult(cmd        , outcome        )                 {
  if (/(?<![|])\|(?![|])/.test(cmd) && !/pipefail|PIPESTATUS/.test(cmd)) return null;
  return outcome !== "error";
}

/** A tool call as PRAC-7's steps read it. */
                                                                                         

/**
 * PRAC-7's steps from a session's tool calls, in time order (at one time, edits before runs): each
 * file an edit tool or a shell command changed that `path` keeps (mapped, given the call too; null leaves it
 * out), by its kind, and each test run whose result can be known. The practices and History's observed TDD both read them.
 */
export function stepsOf                (calls             , path                                          )         {
  const edits         = [];
  const runs         = [];
  for (const c of calls) {
    for (const f of runEdits(c.name, c.trigger)) {
      const p = path(f, c);
      if (p !== null) edits.push({ at: c.at, edit: kindOf(p), passed: null, path: p });
    }
    if (c.name !== "Bash" || !c.trigger || !isTestCommand(c.trigger)) continue;
    const passed = runResult(c.trigger, c.outcome);
    if (passed !== null) runs.push(runStep(c.at, passed));
  }
  return [...edits, ...runs].sort((a, b) => a.at - b.at);
}

/** A file's subject, lower case, each word singular: `views.js` and `practices-view.test.ts` share `view`. */
const stem = (f        ) =>
  subjectOf(f)
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .split(/[-_]/)
    .map((w) => w.replace(/(?<=[a-z]{3})s$/, ""))
    .join("-");
/** Whether a test is about one of the changed files, by name: a.test.ts, test_a.py, a_test.go, a-topic.test.ts, topic-as.test.ts are about a. */
const about = (test        , sources                   ) => {
  const t = stem(test);
  return sources.some((f) => {
    const s = stem(f);
    return t === s || t.startsWith(`${s}-`) || t.endsWith(`-${s}`);
  });
};

/** The wall time agents ran (the union of their intervals) as a share of their summed time, in percent. */
function wallShare(agents               )         {
  const spans = agents.map((a) => [a.at, a.at + a.dur]         ).sort((a, b) => a[0] - b[0]);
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
export function taskValues(task                                           , evs               , from        , opts              = {})                                                                                           {
  const work = evs.filter((e) => e.at >= from && e.at <= task.endAt);
  // Every rule below sees the path in the project, never the folders above it (PROD-9); a shell's path is taken from where it ran (or a leading cd).
  const own = (raw        , e    ) => ownFile(sessionFile(runCwd(e.name, e.trigger, e.cwd), raw), baseOf(opts.root, e.cwd));
  const edits = work.flatMap((e) =>
    runEdits(e.name, e.trigger).flatMap((raw) => {
      const file = own(raw, e);
      return file === null ? [] : [{ at: e.at, file }];
    }),
  );
  const mine = edits.filter((x) => x.at >= task.at);
  const inTask = work.filter((e) => e.at >= task.at);
  const src = mine.filter((x) => isSource(x.file));
  const values         = {};
  const written = [...new Set(mine.filter((x) => isTestCode(x.file)).map((x) => x.file))];
  if (written.length) values.pyramid = (100 * written.filter((f) => layerOf(f, { layers: opts.layers ?? {} }) === "unit").length) / written.length;
  const agents = inTask.filter((e) => e.kind === "agent" && e.dur > 0);
  if (agents.length >= 2) values.parallel = wallShare(agents);
  if (!src.length) return { values, coded: false };
  const first = Math.min(...src.map((x) => x.at));
  const last = Math.max(...src.map((x) => x.at));
  const before = work.filter((e) => e.at < first);
  const bash = (ok                          ) => work.flatMap((e) => (e.name === "Bash" && e.trigger && ok(e.trigger) ? [{ at: e.at, cmd: e.trigger, passed: runResult(e.trigger, e.outcome) }] : []));
  const runs = bash(isTestCommand);
  const greenAfter = (xs             ) => xs.some((r) => r.at > last && r.passed === true);
  // TDD by episodes (analyze/tdd.ts) over the work item: the share of its code episodes, refactors
  // under green tests aside, that saw a new test fail first. A run of unknown result is no step.
  const tdd = tddOf(stepsOf(work, own));
  const judged = tdd.episodes - tdd.refactors;
  if (judged > 0) values.tdd = (100 * tdd.redFirst) / judged;
  // Coverage: where a report written after the last edit lists changed files, all of them at 100%
  // of lines and branches; otherwise a passing coverage run after the last edit.
  const changed = [...new Set(src.map((x) => x.file))];
  const report = changed.flatMap((f) => {
    const rows = (opts.coverage ?? []).filter((r) => r.at > last && (f === r.file || f.endsWith(`/${r.file}`)));
    return rows.length ? [rows.reduce((a, b) => (b.at > a.at ? b : a))] : [];
  });
  const full = report.every(fullyCovered);
  values.coverage = (report.length ? full : greenAfter(bash((c) => isCoverageRun(c, opts.coverageScripts ?? [])))) ? 100 : 0;
  const tests = [...new Set(edits.filter((x) => isTestCode(x.file)).map((x) => x.file))];
  values.requirements = tests.some((t) => about(t, changed)) && greenAfter(runs) ? 100 : 0;
  values.research = Math.min(RESEARCH_CAP, before.filter((e) => READ_TOOLS.has(e.name) || e.kind === "agent").length);
  values.plan = before.some((e) => e.name === "ExitPlanMode") && before.some((e) => e.name === "AskUserQuestion") ? 100 : 0;
  if (src.some((x) => UI.test(x.file))) {
    // A page in the project is judged by its path there; one outside it (a scratchpad) by its whole path.
    const page = (e    ) => !!e.trigger && MOCKUP_PAGE.test(e.trigger) && MOCKUP_PLACE.test(relPath(baseOf(opts.root, e.cwd), e.trigger) ?? e.trigger);
    const mock = before.filter((e) => MOCKUP_TOOL.test(e.name) || (EDIT_TOOLS.has(e.name) && page(e)));
    const m = mock.length ? Math.min(...mock.map((e) => e.at)) : null;
    values.mockup = m !== null && before.some((e) => APPROVAL.has(e.name) && e.at > m) ? 100 : 0;
  }
  // Verified: a passing test or check run followed the last source edit (only for tasks that changed source).
  return { values, coded: true, tdd, verified: greenAfter(runs) ? 100 : 0, lastCode: last };
}

/** Each value's session, arm by arm, at the same index: a session's tasks are one cluster (CMP-10). */
                           
                          
                             
 

/**
 * The contrast, from the compare engine: with against without, resampled by session (the arm is a
 * session's, so its tasks are not independent). It needs NEEDED_SESSIONS sessions and NEEDED tasks
 * a side, and a difference of at least 5% of the without-arm (never under 0.05); for a share where
 * higher is better (`pct`, values 0..100), at least 2 points (CMP-2's rate rule).
 */
export function contrast(withVals                   , withoutVals                   , better                    , clusters           , o                                        = {}) {
  const k = o.pct ? 100 : 1;
  const scale = (xs                   ) => (k === 1 ? xs : xs.map((x) => x / k));
  const c = compareValues(scale(withoutVals), scale(withVals), { better, minUnits: NEEDED_SESSIONS, minObs: NEEDED, ...(o.pct ? { rate: true } : { minEffect: 0.05 }), ...(o.resamples ? { resamples: o.resamples } : {}) }, [], clusters && { a: clusters.without, b: clusters.with });
  if (k === 1) return c;
  const back = (x               ) => (x === null ? null : x * k);
  return { ...c, a: back(c.a), b: back(c.b), delta: back(c.delta), lo: back(c.lo), hi: back(c.hi), threshold: back(c.threshold) };
}

/** Whether a practice helps: the engine's verdict on its measure. */
export function verdictOf(withVals                   , withoutVals                   , better                    , clusters           , pct = false)          {
  return contrast(withVals, withoutVals, better, clusters, { pct }).verdict;
}

/**
 * The per-task saving (without minus with), from the same 90% bootstrap as the verdict (resampled
 * by session). The engine reads B − A and resamples A first, as the verdict does with "without"
 * as A; comparing the values' negatives keeps those draws and reads the difference as a saving.
 */
export function savedPerTask(withVals                   , withoutVals                   , clusters           ) {
  const neg = (xs                   ) => xs.map((x) => -x);
  return compareValues(neg(withoutVals), neg(withVals), { better: "higher", minUnits: NEEDED_SESSIONS, minObs: NEEDED }, [], clusters && { a: clusters.without, b: clusters.with });
}

/** A per-task saving's interval times the `n` with-tasks, floored at 0. No interval (too few sessions): nothing claimed. */
export function savingRange(saved                             , n        )                   {
  if (saved.lo === null || saved.hi === null) return [0, 0];
  return [Math.max(0, saved.lo * n), Math.max(0, saved.hi * n)];
}

const weekOf = (at        ) => {
  const dow = (new Date(at).getUTCDay() + 6) % 7;
  return new Date(at - dow * DAY).toISOString().slice(0, 10);
};
const avg = (xs                   ) => (xs.length ? Math.round(mean(xs) * 10) / 10 : null);
const pair = (a                   , b                   )                                 => [avg(a), avg(b)];

               
             
           
                
                    
 

/** The blind judge's scores (SOLID), one per judged task: { task, arm, score }. */
export function readJudged(source                 = fileSource)                                     {
  return source.judged().flatMap((r) => (typeof r.score === "number" ? [{ ...r, score: r.score }] : []));
}

/** The project's coverage reports, file by file, as the store keeps them. */
function coverageRows(db              )                {
  return db.prepare("select at, file, lines_total as linesTotal, lines_hit as linesHit, branches_total as branchesTotal, branches_hit as branchesHit from coverage_files").all()                            ;
}

/**
 * A subagent run as a unit of the holdout (PRAC-34): its agent, the session that started it, when it
 * started (its own first event: the call that asked for it can wait, for a permission, past its arm's
 * grace), what its own work did about each practice (the same per-task measure, over its own
 * sidechain as one task), the practices its delegation prompt asked for (PRAC-35), and the session's
 * task that delegated it (null when none had started).
 */
                          
                
                  
                      
             
                 
                              
 

/**
 * Every task, and for each what it did about each practice and whether the next task reworked its
 * files. A subagent's tool calls count for the session that started it (delegated work is still the
 * task's work), and an agent run with no length of its own lasts until its transcript's last line.
 * Each subagent run with work of its own is also measured on that work alone (`runs`). With the
 * project's folder, its layer globs and coverage reports are used too.
 */
export function measure(db              , now        , root                = null, to = now) {
  // A range's end (2.16): only the tasks begun by then are read.
  const tasks = buildTasks(db, { range: "all" }, now, root).filter((t) => t.at <= to);
  const rows = db
    .prepare(
      "select r.session, r.started_at, r.kind, r.name, r.trigger, r.outcome, coalesce(r.duration_ms, a.last_at - r.started_at) as duration_ms, r.cwd from runs r left join agents a on a.agent_id = r.agent_id where r.kind in ('tool', 'agent') order by r.started_at",
    )
    .all()                                                                                                                                                                  ;
  const bySession = new Map              ();
  const byRun = new Map              ();
  for (const r of rows) {
    const s = r.session.split("/agent-")[0] ;
    const e     = { at: r.started_at, kind: r.kind, name: r.name, trigger: r.trigger, outcome: r.outcome, dur: r.duration_ms ?? 0, cwd: r.cwd };
    (bySession.get(s) ?? bySession.set(s, []).get(s) ).push(e);
    if (s !== r.session) (byRun.get(r.session) ?? byRun.set(r.session, []).get(r.session) ).push(e);
  }
  const opts              = { coverage: coverageRows(db), ...(root === null ? {} : { root, layers: loadConfig(root).layers, coverageScripts: coverageScripts(root) }) };
  // Per task: what it did about each practice, and whether the next task in its session edited the same files again.
  const seen = new Map                ();
  for (const t of tasks) (seen.get(t.session) ?? seen.set(t.session, []).get(t.session) ).push(t);
  const per = new Map                                                                                                  ();
  for (const [session, ts] of seen) {
    let from = 0;
    const prompts = ts.map((t) => t.at);
    ts.forEach((t, i) => {
      const { values, coded, tdd, verified, lastCode } = taskValues(t, bySession.get(session) ?? [], from, opts);
      // The next work item starts at the prompt after this task's last code change (PRAC-7).
      if (coded) from = workStart(prompts, lastCode);
      const next = ts[i + 1];
      per.set(t.id, { values, coded, tdd, verified, reworked: !!next && t.files.some((f) => next.files.includes(f)) });
    });
  }
  return { tasks, per, runs: runUnits(db, byRun, opts, (session, at) => seen.get(session)?.findLast((t) => t.at <= at)?.id ?? null) };
}

/** Each subagent run with events of its own (its sidechain, keyed `<session>/agent-<id>`), measured as one task from its start. */
function runUnits(db              , byRun                           , opts             , taskAt                                                )            {
  const agents = db.prepare("select session, agent_id, started_at, prompted from runs where kind = 'agent' and agent_id is not null order by started_at").all()                                                                                        ;
  return agents.flatMap((r) => {
    const session = r.session.split("/agent-")[0] ;
    const evs = byRun.get(`${session}/agent-${r.agent_id}`);
    if (!evs) return [];
    const at = Math.min(r.started_at, evs[0] .at);
    const { values } = taskValues({ at, endAt: evs.at(-1) .at, durationMs: evs.at(-1) .at - at }, evs, at, opts);
    return [{ agent: r.agent_id, session, task: taskAt(session, r.started_at), at: evs[0] .at, values, prompted: r.prompted ? r.prompted.split(",") : [] }];
  });
}

/** One fix or feature task that changed source: when, what for, and whether it was verified (100) or not (0). */
                                 
             
                 
            
 

/** The fix and feature tasks that changed source, each with whether a passing run followed its last source edit. */
export function verifiedSamples(tasks                                               , per                                            )                   {
  return tasks.flatMap((t) => {
    const v = per.get(t.id) .verified;
    const intent = intentOf(t.prompt);
    return v !== undefined && (intent === "fix" || intent === "feature") ? [{ at: t.at, intent, v }] : [];
  });
}

/** tasks.verified: the share (0–1) of the samples verified, over how many there are; null with none. */
export function verifiedShare(samples                           )                                          {
  return { share: samples.length ? samples.filter((x) => x.v === 100).length / samples.length : null, tasks: samples.length };
}

/** Every task's verified sample, from the store (see verifiedSamples). */
export function verifiedTasks(db              , now        , root                = null)                   {
  const { tasks, per } = measure(db, now, root);
  return verifiedSamples(tasks, per);
}

/** Code tasks in sessions that have a SOLID arm, newest first, not yet judged; with the project's folder, its code by the path in it. */
export function solidCandidates(db              , now        , root                = null, source                 = fileSource)                             {
  const { tasks, per } = measure(db, now, root);
  const done = new Set(source.judged().map((j) => j.task));
  const arms = armIndex(source.arms());
  const periods = new Map([["solid", onPeriods("solid", source.state().solid?.since ?? null, source.history())]]);
  return tasks
    .flatMap((task) => {
      const arm = taskArm(arms, periods, "solid", task);
      return arm && per.get(task.id) .coded && !done.has(task.id) ? [{ task, arm }] : [];
    })
    .sort((x, y) => y.task.at - x.task.at);
}

/**
 * What each practice's reviewer found (PRAC-3): over the runs of its agent that ended on a
 * PRACTICE-VERDICT line naming the practice, how many passed; null when it never gave one.
 */
export function reviewerFindings(db              )                                                  {
  const rows = db.prepare("select agent_type, verdict from agents where agent_type like '%practice-%' and verdict like '%=%'").all()                                             ;
  const out = new Map                                            ();
  for (const p of PRACTICES)
    for (const r of rows)
      if (p.agent && r.agent_type.endsWith(p.agent))
        for (const m of r.verdict.matchAll(/\b([a-z]+)=(pass|fail)\b/g))
          if (m[1] === p.id) {
            const f = out.get(p.id) ?? out.set(p.id, { pass: 0, verdicts: 0 }).get(p.id) ;
            f.verdicts++;
            if (m[2] === "pass") f.pass++;
          }
  return out;
}

/** The products whose prompts the practice rules reach (the Claude Code prompt hook): only their tasks are a "before". */
const RULE_PRODUCTS = new Set(["claude-code"]);

/**
 * When a practice was on, as [from, to) spans in ms, from its switches (practices/history.jsonl).
 * `since` is the state file's own switch-on time (seconds; null when off): with no switch-on in
 * the history after the last switch-off, it opens the last span.
 */
export function onPeriods(id        , since               , history = fileSource.history())                     {
  const out                     = [];
  let open                = null;
  for (const h of history.filter((x) => x.id === id).sort((a, b) => a.ts - b.ts)) {
    if (h.on && open === null) open = h.ts * 1000;
    else if (!h.on && open !== null) (out.push([open, h.ts * 1000]), (open = null));
  }
  if (since === null) return out;
  out.push([open ?? since * 1000, Infinity]);
  return out;
}

/**
 * History before/after (PRAC-18): tasks while the practice was off (before it was first switched
 * on, or in a spell it was off) against tasks while it was on in sessions of its with-arm. Weaker
 * than the holdout (the periods differ, so anything else that changed then may explain it), so it
 * is labelled so, carries the period confounder, and the holdout's verdict wins when both have one.
 */
function beforeAfter(o   
                             
                                                          
               
                              
                         
                                           
                                      
                                 
                                                              
                   
 ) {
  if (!o.periods.length) return null;
  const B         = [], S         = [];
  for (const t of o.tasks) {
    if (o.valueOf(t) === undefined || !RULE_PRODUCTS.has(o.productOf(t))) continue;
    const inOn = o.periods.some(([a, b]) => t.at >= a && t.at < b);
    if (!inOn) B.push(t);
    else if (o.armOf(t) === "with") S.push(t);
  }
  const v = (xs        ) => xs.map((t) => o.valueOf(t) );
  const ses = (xs        ) => xs.map((t) => t.session);
  const c = contrast(v(S), v(B), o.better, { with: ses(S), without: ses(B) }, { pct: o.pct });
  return {
    label: "since you switched it on"         ,
    evidence: "weaker"         ,
    at: o.periods[o.periods.length - 1] [0],
    nBefore: B.length, nSince: S.length, sBefore: new Set(ses(B)).size, sSince: new Set(ses(S)).size,
    before: avg(v(B)), since: avg(v(S)),
    verdict: c.verdict,
    confounders: [PERIOD_CONFOUNDER],
    disagrees: o.holdout !== "early" && c.verdict !== "early" && o.holdout !== c.verdict,
  };
}

/**
 * How long before its session's arm was recorded a task may start and still take it: the prompt is
 * stamped before the hook that records the arm runs, and the record keeps whole seconds.
 */
export const ARM_GRACE_MS = 60_000;

/** A session's arm for a practice, and from when it holds (ms; -Infinity for a record with no time). */
                        
           
               
 

/** The first record per key, with when it holds from. */
function firstArms(records                      , key                          )                     {
  const out = new Map               ();
  for (const a of records) {
    const k = key(a);
    if (!out.has(k)) out.set(k, { arm: a.arm, from: Number.isFinite(a.ts) ? a.ts * 1000 - ARM_GRACE_MS : -Infinity });
  }
  return out;
}

/** Each session's first recorded arm for each practice, keyed `session|practice`, with when it was recorded (its runs' records aside). */
export const armIndex = (records                      ) => firstArms(records.filter((a) => a.a === undefined), (a) => `${a.s}|${a.id}`);

/** Each subagent run's first recorded arm for each practice, keyed `agent|practice` (PRAC-33). */
export const runArmIndex = (records                      ) => firstArms(records.filter((a) => a.a !== undefined), (a) => `${a.a}|${a.id}`);

/** The arm under `key` for a unit that started at `at`: only once it was recorded and while the practice was on (when its switches are known). */
function armAt(arms                            , periods                                         , id        , key        , at        )                  {
  const a = arms.get(`${key}|${id}`);
  if (!a || at < a.from) return undefined;
  const on = periods.get(id);
  return !on?.length || on.some(([from, to]) => at >= from && at < to) ? a.arm : undefined;
}

/**
 * A task's arm for a practice (PRAC-29): its session's, but only for a task that started once the arm
 * was recorded and while the practice was on (when its switches are known). A long session switched
 * on today keeps its earlier tasks out of the holdout: they ran with no rule and no arm.
 */
export const taskArm = (arms                            , periods                                         , id        , t                              ) => armAt(arms, periods, id, t.session, t.at);

/** A subagent run's own arm for a practice, by the same rule (PRAC-29, PRAC-33). */
export const runArm = (arms                            , periods                                         , id        , u                               ) => armAt(arms, periods, id, u.agent, u.at);

/** What a practice's measure reads: the tasks and what each did, the arms, the switches and the judge's scores. */
                                 
                         
                                                                  
                                                                                                   
                                   
                                                                  
                                                   
                                                                                                                    
                           
                                      
                       
                                                      
                    
 

/**
 * How one practice's card finds its evidence (PRAC-7): its unit and direction, its value and arm for
 * a task (null where the evidence is not per task), its observations, whether it is on, a state its
 * card shows whatever the evidence, whether it has a holdout, and whether it shows SOLID's git proxies.
 */
                                  
             
               
                             
                                                                                                                              
                                    
                                 
                                                                   
                                                                                                  
                   
                   
     
                                                                                                   
                                                                                                  
                                              
     
                                 
 

const better = (id        ) => practiceById(id) .better;
const switchedOn = (id        ) => (c                ) => id in c.state;

/** A practice measured on every task from what it did, against its session's arm (and on its subagent runs, when it is measured per run). */
function taskMeasure(id        , unit        )                  {
  const perTask = {
    value: (t      , c                ) => c.per.get(t.id)?.values[id],
    arm: (t      , c                ) => taskArm(c.arms, c.periods, id, t),
  };
  return {
    id, unit, better: better(id), perTask, holdout: true, proxies: false, on: switchedOn(id), fixed: () => null,
    runs: practiceById(id) .perRun ? "own" : "session",
    observe: (c) => {
      const mixed = practiceById(id) .perRun ? mixedTasks(id, c) : new Set        ();
      return c.tasks.flatMap((t) => {
        const arm = perTask.arm(t, c), value = perTask.value(t, c);
        return arm && value !== undefined && !mixed.has(t.id) ? [{ task: t, arm, value, reworked: c.per.get(t.id) .reworked }] : [];
      });
    },
  };
}

/**
 * The tasks with an arm and a value for a practice measured per run that delegated a subagent run on
 * the other arm (PRAC-34): their work was done both with the rule and without it, so they are left
 * out of their session's contrast for that practice, and counted on its card.
 */
function mixedTasks(id        , c                )              {
  const byId = new Map(c.tasks.map((t) => [t.id, t]));
  const out = new Set        ();
  for (const u of c.runs) {
    const t = u.task === null ? undefined : byId.get(u.task);
    const arm = t && taskArm(c.arms, c.periods, id, t);
    const run = arm && runArm(c.runArms, c.periods, id, u);
    if (run && run !== arm && c.per.get(t .id) .values[id] !== undefined) out.add(t .id);
  }
  return out;
}

/**
 * SOLID: the blind judge's scores, each with the arm it judged; not scored until the judge has run.
 * A score for a task its session ran before its SOLID arm was recorded is left out (PRAC-29).
 */
const judgeMeasure = (id        )                  => ({
  id, unit: "score", better: better(id), perTask: null, holdout: true, proxies: true, on: switchedOn(id), runs: null,
  fixed: (c) => (c.judged.length ? null : "not-scored"),
  observe: (c) =>
    c.judged.flatMap((j) => {
      const task = c.tasks.find((t) => t.id === j.task);
      const recorded = task && c.arms.get(`${task.session}|${id}`);
      return task && !(recorded && task.at < recorded.from) ? [{ task, arm: j.arm, value: j.score, reworked: c.per.get(task.id) .reworked }] : [];
    }),
});

/** The router: no holdout (it routes every prompt while on), its own flag, and a replay instead of a contrast (PRAC-17). */
const routerMeasure = (id        )                  => ({
  id, unit: "$", better: better(id), perTask: null, holdout: false, proxies: false, runs: null,
  on: (c) => c.routerOn, fixed: () => "counterfactual", observe: () => [],
});

/** Every practice's measure, in the list's order: adding a practice is adding its entry here. */
export const MEASURES                             = [
  routerMeasure("router"),
  taskMeasure("tdd", "%"),
  taskMeasure("coverage", "%"),
  taskMeasure("pyramid", "%"),
  judgeMeasure("solid"),
  taskMeasure("requirements", "%"),
  taskMeasure("research", "n"),
  taskMeasure("plan", "%"),
  taskMeasure("mockup", "%"),
  taskMeasure("parallel", "%"),
];

/**
 * Where a card's evidence stands: a holdout verdict (helping, hurting, none, early), SOLID before
 * its first scoring (not-scored), the router, which has no holdout (counterfactual: what each
 * prompt would have cost), a holdout still too early beside a before/after verdict (before-after),
 * or a practice that is off with nothing measured (off).
 */
                                                                                           

/**
 * The total saving, each task once (PRAC-16): practices' with-arms overlap (most sessions are in
 * several), and their effects may too (TDD and coverage push the same way), so a task in the
 * with-arm of several helping practices is credited only the largest of their per-task savings.
 */
function onceEach(cards                                                                                                                ) {
  const best = { usd: new Map                (), minutes: new Map                () };
  for (const c of cards)
    if (c.verdict === "helping" && c.gain && c.withTasks.length)
      for (const k of ["usd", "minutes"]         ) {
        const per = (c.gain[k][0] + c.gain[k][1]) / 2 / c.withTasks.length;
        for (const t of c.withTasks) best[k].set(t, Math.max(best[k].get(t) ?? 0, per));
      }
  const sum = (m                     ) => [...m.values()].reduce((a, b) => a + b, 0);
  return { usd: Math.round(sum(best.usd) * 100) / 100, minutes: Math.round(sum(best.minutes)), rule: "each task once"          };
}

/**
 * The subagent runs' contrast for a practice measured per run (PRAC-34, PRAC-35): each run is its own
 * unit (its arm is its own), on the same engine and minimums as sessions. A run in the without-arm
 * whose delegation prompt asked for the practice is left out and counted as `prompted`.
 */
function runContrast(id        , dir                    , pct         , c                ) {
  const w                                     = [];
  const o           = [];
  let prompted = 0;
  for (const u of c.runs) {
    const arm = runArm(c.runArms, c.periods, id, u);
    const value = u.values[id];
    if (!arm || value === undefined) continue;
    if (arm === "without" && u.prompted.includes(id)) prompted++;
    else (arm === "with" ? w : o).push({ agent: u.agent, value });
  }
  const vals = (xs          ) => xs.map((x) => x.value);
  const agents = (xs          ) => xs.map((x) => x.agent);
  const verdict = verdictOf(vals(w), vals(o), dir, { with: agents(w), without: agents(o) }, pct);
  return { nWith: w.length, nWithout: o.length, prompted, with: avg(vals(w)), without: avg(vals(o)), verdict };
}

/** The page's range (2.16): from its start to its end, in ms. */
                                 
               
             
 

/**
 * `routerOn` is the router's own flag: it lives apart from the other practices' state file. The
 * practice files are read through `source` (the files in Wit's data home by default). Over a
 * `range`, the verdicts read every task up to its end and the saving counts only the with-arm tasks
 * inside it, so a narrower range saves less but judges the same.
 */
export function practicesReport(db              , now        , routerOn = false, root                = null, source                 = fileSource, range                 = { from: -Infinity, to: now }) {
  const { tasks, per, runs } = measure(db, now, root, range.to);
  // SOLID's free layer: git proxies over the last 30 days, whenever the project's folder is known (PRAC-15).
  const proxies = root === null ? null : designProxies(db, root, now - 30 * DAY, now);
  const state = source.state();
  const history = source.history();
  const periods = new Map(MEASURES.map((m) => [m.id, onPeriods(m.id, state[m.id]?.since ?? null, history)]         ));
  const records = source.arms();
  const ctx                 = { tasks, per, arms: armIndex(records), periods, state, judged: readJudged(source), routerOn, runs, runArms: runArmIndex(records) };
  // What the project's CLAUDE.md already asks for: the holdout then measures Wit's rule on top of it (PRAC-36).
  const claudeMd = root === null ? [] : askedFor(source.instructions(root));
  const findings = reviewerFindings(db);
  const products = new Map((db.prepare("select session, min(product) as product from prompts group by session").all()                                          ).map((r) => [r.session, r.product]));
  const productOf = (t      ) => products.get(t.session) ;
  const built = MEASURES.map((m) => {
    const p = practiceById(m.id) ;
    const obs = m.observe(ctx);
    const w = obs.filter((o) => o.arm === "with");
    const o = obs.filter((x) => x.arm === "without");
    const vals = (xs       ) => xs.map((x) => x.value);
    const unit = m.unit;
    // Tasks of one session share its arm: they are resampled together (CMP-10).
    const clusters = { with: w.map((x) => x.task.session), without: o.map((x) => x.task.session) };
    // A share where higher is better gets the 2-point rule, in the holdout and the before/after alike.
    const share = unit === "%" && m.better === "higher";
    const verdict = verdictOf(vals(w), vals(o), m.better, clusters, share);
    const col = (xs       , f                    ) => xs.map(f);
    const cost = (x     ) => x.task.cost;
    const min = (x     ) => x.task.durationMs / 60_000;
    const corr = (x     ) => (x.task.corrected ? 100 : 0);
    const rew = (x     ) => (x.reworked ? 100 : 0);
    const inRange = w.filter((x) => x.task.at >= range.from);
    const saved = (f                    ) => savingRange(savedPerTask(col(w, f), col(o, f), clusters), inRange.length);
    let gain = null;
    if (verdict === "helping") {
      const fewer = saved(corr).map((x) => Math.round(x / 100));
      gain = { usd: saved(cost), minutes: saved(min), avoided: fewer[1]  > 0 ? { n: fewer[1] , label: "corrections" } : null };
    }
    const weeks = new Map                                      ();
    for (const x of obs) {
      const k = weekOf(x.task.at);
      const b = weeks.get(k) ?? weeks.set(k, { w: [], o: [] }).get(k) ;
      (x.arm === "with" ? b.w : b.o).push(x.value);
    }
    const on = m.on(ctx);
    const fixed = m.fixed(ctx);
    const needsScore = fixed === "not-scored";
    const perTask = m.perTask;
    const ba = perTask && beforeAfter({
      better: m.better, pct: share, periods: periods.get(m.id) , tasks,
      valueOf: (t) => perTask.value(t, ctx), armOf: (t) => perTask.arm(t, ctx), productOf, holdout: verdict,
    });
    const runCard = m.runs === "own" ? runContrast(m.id, m.better, share, ctx) : null;
    // The first verdict reached names its unit: the sessions', else the subagent runs' (PRAC-37).
    const verdictBy = verdict !== "early" ? ("sessions"         ) : runCard && runCard.verdict !== "early" ? ("runs"         ) : null;
    const reached = verdictBy === "runs" ? runCard .verdict : verdict;
    const cardState            = fixed ?? (verdictBy ? reached : ba && ba.verdict !== "early" ? "before-after" : !on && !obs.length && !runCard?.nWith && !runCard?.nWithout ? "off" : verdict);
    const card = {
      id: p.id, label: p.label, group: p.group, responsibility: p.responsibility, rule: p.rule, agent: p.agent, measure: p.measure, better: p.better,
      unit, on, since: state[p.id]?.since ?? null, state: cardState, verdictBy,
      runs: runCard, mixed: m.runs === "own" ? mixedTasks(m.id, ctx).size : 0, sessionOnly: m.runs === "session", claudeMd: claudeMd.includes(p.id),
      with: avg(vals(w)), without: avg(vals(o)), nWith: w.length, nWithout: o.length, sWith: new Set(clusters.with).size, sWithout: new Set(clusters.without).size,
      needed: NEEDED, neededSessions: NEEDED_SESSIONS, typicalSessions: TYPICAL_SESSIONS, holdoutEvery: HOLDOUT_EVERY, verdict,
      shared: { corrected: pair(col(w, corr), col(o, corr)), rework: pair(col(w, rew), col(o, rew)), cost: pair(col(w, cost), col(o, cost)), minutes: pair(col(w, min), col(o, min)) },
      gain,
      history: ba,
      weeks: [...weeks].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([week, b]) => ({ week, with: avg(b.w), without: avg(b.o) })),
      tasks: [...obs].sort((a, b) => b.task.at - a.task.at).slice(0, 8).map((x) => ({ at: x.task.at, prompt: x.task.prompt.slice(0, 80), arm: x.arm, value: x.value })),
      needsScore,
      proxies: m.proxies ? proxies : null,
      reviewer: findings.get(p.id) ?? null,
    };
    return { card, holdout: m.holdout, withTasks: inRange.map((x) => x.task.id) };
  });
  const cards = built.map((b) => b.card);
  const live = built.filter((b) => b.card.on && b.holdout).map((b) => b.card);
  // Adherence: how often tasks did what a practice asks, so only measures where higher is better.
  const pct = live.filter((c) => c.unit === "%" && c.better === "higher" && c.with !== null);
  return {
    now,
    on: cards.filter((c) => c.on).length,
    total: cards.length,
    adherence: pct.length ? Math.round(mean(pct.map((c) => c.with ))) : null,
    gain: onceEach(built.filter((b) => b.card.on && b.holdout).map((b) => ({ ...b.card, withTasks: b.withTasks }))),
    tooEarly: live.filter((c) => c.verdictBy === null).length,
    verified: verifiedShare(verifiedSamples(tasks, per)),
    cards,
  };
}
