/**
 * Model fit: was each prompt handled by the right model? Pure functions over the tasks
 * (tasks.ts): how demanding each task was, worked out mostly from what actually happened (files
 * edited, tool calls, failures, test runs, agents, output), then a verdict against the model that
 * did it: right-sized, overpowered (with what a cheaper model would have cost) or underpowered
 * (only with evidence: a correction next, three or more failed tool calls, or the same ask redone
 * on a stronger model). Agents are judged on their own work. A downgrade is never suggested for a
 * kind of task where your own cheaper runs were corrected.
 */
import { count } from "../core/count.js";
import { costAt, modelName, savingRange,            TIER_NAME, tierOf } from "../core/pricing.js";
import {              intentOf, nearDuplicate, shingles } from "./prompts.js";
                                                       

const DAY = 86_400_000;
const WINDOW = 14 * DAY;
/** Judged prompts needed before the score shows, as for the Coach. */
export const CALIBRATION = 10;

export const DEMANDS = ["light", "moderate", "heavy", "deep"]         ;
                                              
export const DEMAND_LABEL                         = { light: "Light", moderate: "Moderate", heavy: "Heavy", deep: "Deep" };
/** The tiers that fit each demand: the lowest that copes, the highest worth paying for, and the one to suggest. */
export const FITS                                                    = {
  light: { lo: 1, hi: 2, rec: 1 },
  moderate: { lo: 2, hi: 2, rec: 2 },
  heavy: { lo: 2, hi: 3, rec: 3 },
  deep: { lo: 3, hi: 4, rec: 3 },
};
                                                             
export const VERDICT_LABEL                          = { right: "Right-sized", over: "Overpowered", under: "Underpowered", unknown: "Not judged" };

/** Words that mark a hard problem whatever its size: design, races, migrations, security. */
const HARD = /\b(architect\w*|race conditions?|races?\b|migrat\w+|security|concurren\w+|deadlocks?|root cause|flaky|intermittent|memory leaks?|design (a|the)|across (the )?(codebase|modules|files))\b/i;
const LIGHT_INTENTS = new Set        (["reply", "question", "opinion", "explore"]);
/** A short ask that is still a command ("open wit"), not a go-ahead. */
const COMMAND = /^\s*(please\s+)?(open|install|start|launch|run|show|list|check|find|add|fix|make|create|build|deploy|push|commit|update|delete|remove|explain|summari[sz]e)\b/i;

/** What a task did, the inputs to its demand. */
                          
                 
                 
                
                    
                     
               
                
                 
                    
 

/** The most points each demand takes: above `light` is Moderate, and so on. Learned per user (learnCuts). */
                                                                        
export const DEFAULT_CUTS       = { light: 1, moderate: 4, heavy: 8 };
/** How far each cut may move. */
export const CUT_BOUNDS                                       = { light: [0, 3], moderate: [2, 7], heavy: [5, 12] };

/**
 * Moves the cuts on one piece of feedback: "harder" (an overpowered verdict marked wrong, or a
 * downgrade that was then corrected) lowers the cut at that demand, so the same points read as more
 * demanding; "easier" raises it. Bounded, and light < moderate < heavy always holds.
 */
export function learnCuts(cuts      , demand        , direction                     )       {
  const key             = demand === "deep" ? "heavy" : demand;
  const next = { ...cuts };
  const [lo, hi] = CUT_BOUNDS[key];
  next[key] = Math.min(hi, Math.max(lo, cuts[key] + (direction === "harder" ? -1 : 1)));
  return next.light < next.moderate && next.moderate < next.heavy ? next : cuts;
}

/** How demanding a task was: points from the ask and (mostly) from what happened, and why. */
export function demandOf(s         , cuts       = DEFAULT_CUTS)                                                    {
  let points = 0;
  const why           = [];
  if (s.intent === "refactor") points += 2;
  else if (!LIGHT_INTENTS.has(s.intent)) points += 1;
  if (HARD.test(s.prompt)) ((points += 2), why.push("a hard-problem ask"));
  if (s.files) ((points += s.files >= 6 ? 3 : s.files >= 3 ? 2 : 1), why.push(`${s.files} file${s.files === 1 ? "" : "s"}`));
  if (s.toolCalls >= 5) points += s.toolCalls >= 60 ? 3 : s.toolCalls >= 20 ? 2 : 1;
  why.push(`${s.toolCalls} tool call${s.toolCalls === 1 ? "" : "s"}`);
  if (s.dirs >= 3) ((points += 1), why.push(count(s.dirs, "folder")));
  if (s.toolErrors >= 3) ((points += 1), why.push(count(s.toolErrors, "failed call")));
  if (s.tests >= 3) ((points += 1), why.push(count(s.tests, "test run")));
  if (s.agents) ((points += 1), why.push(`${s.agents} agent${s.agents === 1 ? "" : "s"}`));
  if (s.tokensOut > 20_000) points += s.tokensOut > 60_000 ? 2 : 1;
  const demand         = points <= cuts.light ? "light" : points <= cuts.moderate ? "moderate" : points <= cuts.heavy ? "heavy" : "deep";
  return { demand, points, why };
}

                      
                       
                     
                    
                        
                
                 
                   
                                                                                                   
                       
               
                                                                                   
                           
                 
                                                                                                                 
                    
                     
                                                                                      
                
                                                                                               
                            
              
                     
 

/** The judge's inputs beyond the signals: who did it, what it cost, and what happened next. */
                                           
                       
                        
                
               
                     
                  
                 
              
 

export const money = (x        ) => `$${x < 0.01 ? x.toFixed(3) : x.toFixed(2)}`;
/** "~$0.90–1.40", or "~$1.40" when both ends read the same. */
export const range = (low        , high        ) => (money(low) === money(high) ? `~${money(high)}` : `~${money(low)}–${money(high).slice(1)}`);
const tierList = (from      , to      ) => {
  const names           = [];
  for (let t = from; t <= to; t++) names.push(TIER_NAME[t        ]);
  return names.join(" or ");
};
/** The `/model` alias for a tier. */
export const alias = (t      ) => TIER_NAME[t].toLowerCase();

/** The verdict for one task (or agent run). */
export function judge(x          )      {
  const { demand, why: signs } = demandOf(x, x.cuts);
  const tier = tierOf(x.model);
  const { lo, hi, rec } = FITS[demand];
  const evidence = [...(x.corrected ? ["corrected next"] : []), ...(x.toolErrors >= 3 ? [count(x.toolErrors, "failed tool call")] : []), ...(x.redone ? ["redone on a stronger model"] : [])];
  const base = { model: x.model, modelLabel: modelName(x.model), tier, effort: x.effort, fast: x.fast, demand, cost: x.spend.cost, evidence, held: false };
  const summary = `${DEMAND_LABEL[demand]} task (${signs.join(", ")})`;
  const highEffort = x.effort != null && /^(high|xhigh|max)$/.test(x.effort);
  const effortNote = demand === "light" && (highEffort || x.fast) ? `${highEffort ? `${x.effort} effort` : "fast mode"} on a light task: ${highEffort ? "lower effort" : "standard speed"} would do.` : null;
  if (tier == null) return { ...base, verdict: "unknown", suggest: null, costThere: null, saving: 0, savingLow: 0, effortNote: null, why: "No model recorded for this prompt.", tip: null };
  // A go-ahead that set off little continues the task before it: it's judged with that one.
  if (x.intent === "reply" && demand === "light" && !COMMAND.test(x.prompt))
    return { ...base, verdict: "unknown", suggest: null, costThere: null, saving: 0, savingLow: 0, effortNote: null, why: "A reply that continues the task before it: judged with that task.", tip: null };
  const there = costAt(x.spend, rec, x.model);
  if (tier > hi && !evidence.length && there < x.spend.cost) {
    if (x.held)
      return { ...base, verdict: "right", held: true, suggest: null, costThere: null, saving: 0, savingLow: 0, effortNote, why: `${summary} on ${base.modelLabel}: kept, because your cheaper runs of tasks like this were corrected.`, tip: null };
    const saving = x.spend.cost - there;
    const savingLow = Math.min(saving, savingRange(x.spend, rec, x.model) .low);
    return {
      ...base, verdict: "over", suggest: rec, costThere: there, saving, savingLow, effortNote,
      why: `${summary} on ${base.modelLabel}: ${tierList(lo, Math.min(hi, tier - 1)        )} would do it; you'd have saved ${range(savingLow, saving)} (${money(x.spend.cost)} → ${money(there)}).`,
      tip: LIGHT_INTENTS.has(x.intent) && !x.files
        ? `/model ${alias(rec)} for questions like this, or ask the \`scout\` agent.`
        : x.files <= 2 && rec <= 2
          ? `/model ${alias(rec)} for small changes like this, or hand it to the \`implementer\` agent.`
          : `/model ${alias(rec)} for tasks like this.`,
    };
  }
  // Too weak only with evidence: a stronger model below Opus, or more effort on a hard task.
  const lowEffort = x.effort != null && /^(low|medium)$/.test(x.effort) && (demand === "heavy" || demand === "deep");
  const ceiling = Math.min(hi, 3)        ;
  if (evidence.length && (tier < ceiling || lowEffort)) {
    const target = tier < ceiling ? ceiling : tier;
    const what = x.files ? `This touched ${x.files} file${x.files === 1 ? "" : "s"}` : `This ${DEMAND_LABEL[demand].toLowerCase()} task`;
    return {
      ...base, verdict: "under", suggest: target, costThere: null, saving: 0, savingLow: 0, effortNote,
      why: `${what} with ${evidence.join(" and ")} on ${base.modelLabel}${x.effort ? ` at ${x.effort} effort` : ""}; ${TIER_NAME[target]}${lowEffort ? " with higher effort" : ""} is worth it here.`,
      tip: lowEffort ? `/model ${alias(target)} and a higher effort before tasks like this.` : `/model ${alias(target)} before tasks like this.`,
    };
  }
  return { ...base, verdict: "right", suggest: null, costThere: null, saving: 0, savingLow: 0, effortNote, why: `${summary} on ${base.modelLabel}: a good fit.`, tip: null };
}

/** Kinds of task for the routing playbook. */
export const KINDS = ["question", "small", "broad", "ops"]         ;
                                          
export const KIND_LABEL                       = { question: "Your questions", small: "Fixes in 1–2 files", broad: "Cross-file changes", ops: "Ops and reviews" };
export function kindOf(intent        , files        )       {
  if (files >= 3 || intent === "refactor") return "broad";
  if (files || intent === "fix" || intent === "feature") return "small";
  if (intent === "ops" || intent === "review") return "ops";
  return "question";
}

/** An agent run's verdict: a search on Opus could have been a `scout` run on Haiku. */
export function judgeAgent(s         , cuts       )      {
  const f = judge({
    intent: s.edits ? "fix" : "explore", prompt: "", files: s.edits, toolCalls: s.toolCalls, toolErrors: s.toolErrors, dirs: 0, tests: 0, agents: 0,
    tokensOut: s.tokensOut, model: s.model, effort: null, fast: false, spend: s, corrected: false, redone: false, cuts,
  });
  if (f.verdict === "over") f.tip = s.edits ? `This ${s.type} run could have run on ${TIER_NAME[f.suggest ]} via \`implementer\`.` : `This ${s.type} search could have run on ${TIER_NAME[f.suggest ]} via \`scout\`.`;
  return f;
}

                         
             
             
           
                                     
 

/**
 * Every task's verdict, oldest first. A cheaper model is not suggested for a kind of task where at
 * least a third of your runs at or below it (two or more) were corrected or churned.
 */
export function fitAll(tasks        , cuts       = DEFAULT_CUTS)           {
  const history = new Map                                          ();
  const out           = [];
  tasks.forEach((t, i) => {
    const intent = intentOf(t.prompt);
    const kind = kindOf(intent, t.files.length);
    const next = tasks.slice(i + 1).find((n) => n.session === t.session);
    const nextTier = next ? tierOf(next.main.model) : null;
    const tier = tierOf(t.main.model);
    const redone = !!next && nextTier != null && tier != null && nextTier > tier && nearDuplicate(shingles(t.prompt), shingles(next.prompt));
    const x           = {
      intent, prompt: t.prompt, files: t.files.length, toolCalls: t.toolCalls, toolErrors: t.toolErrors, dirs: t.dirs, tests: t.tests, agents: t.agents,
      tokensOut: t.tokensOut, model: t.main.model, effort: t.main.effort, fast: t.main.fast, spend: t.main, corrected: t.corrected, redone, cuts,
    };
    const { rec } = FITS[demandOf(x, cuts).demand];
    const past = (history.get(kind) ?? []).filter((h) => h.tier <= rec);
    x.held = past.length >= 2 && past.filter((h) => h.trouble).length * 3 >= past.length;
    const fit = judge(x);
    if (tier != null) (history.get(kind) ?? history.set(kind, []).get(kind) ).push({ tier, trouble: fit.evidence.length > 0 });
    out.push({ task: t, kind, fit, agents: t.subagents.map((s) => ({ ...judgeAgent(s, cuts), type: s.type })) });
  });
  return out;
}

const excerpt = (t        , n = 120) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const share = (n        , of        ) => (of ? n / of : null);

/** The model-fit report: score, avoidable spend, the playbook, agents and patterns worth acting on. */
/** An agent whose runs were mostly overpowered and almost never under: it fits a cheaper model. */
export const overpowered = (a                                  ) => !a.fits && a.under < 2;
/** The pattern an overpowered agent gets once it has run enough to rank (3 runs): its id, else null. */
export const agentPatternId = (a                                                              ) => (a.runs >= 3 && overpowered(a) ? `model-agent-${a.type}` : null);

export function modelFitReport(judged          , now        ) {
  const recent = judged.filter((j) => j.task.at > now - WINDOW);
  const main = recent.filter((j) => j.fit.verdict !== "unknown");
  const runs = recent.flatMap((j) => j.agents.filter((a) => a.verdict !== "unknown").map((a) => ({ ...a, at: j.task.at })));
  // Weighted by the money at stake, shrunk toward 65 as if 5 average prompts had scored it.
  const w = (f     ) => Math.max(f.cost, 0.001);
  const total = main.reduce((s, j) => s + w(j.fit), 0);
  const avg = main.length ? total / main.length : 0;
  const calibrating = main.length < CALIBRATION;
  const score = calibrating ? null : Math.round((main.reduce((s, j) => s + (j.fit.verdict === "right" ? 100 * w(j.fit) : 0), 0) + 65 * 5 * avg) / (total + 5 * avg));
  const over = main.filter((j) => j.fit.verdict === "over");
  const avoidable = over.reduce((s, j) => s + j.fit.saving, 0) + runs.reduce((s, a) => s + a.saving, 0);
  const avoidableLow = over.reduce((s, j) => s + j.fit.savingLow, 0) + runs.reduce((s, a) => s + a.savingLow, 0);
  const days = Math.max(1, Math.min(14, (now - Math.min(now, ...recent.map((j) => j.task.at))) / DAY));
  const perWeek = (x        ) => (x * 7) / Math.max(7, days);
  // Right-sized cost per model: what each model's spend would be with the overpowered work moved down.
  const byModel = new Map                                                                            ();
  for (const f of [...main.map((j) => j.fit), ...runs]) {
    const m = byModel.get(f.model ) ?? byModel.set(f.model , { model: f.model , label: f.modelLabel, cost: 0, rightSized: 0 }).get(f.model ) ;
    m.cost += f.cost;
    m.rightSized += f.cost - f.saving;
  }
  const playbook = KINDS.map((k) => {
    const xs = main.filter((j) => j.kind === k);
    const recs = xs.map((j) => (j.fit.held ? j.fit.tier  : j.fit.suggest ?? j.fit.tier ));
    const rec = recs.length ? (Math.round(recs.reduce((a, b) => a + b, 0) / recs.length)        ) : null;
    return { kind: k, label: KIND_LABEL[k], prompts: xs.length, model: rec ? TIER_NAME[rec] : null, matched: share(xs.filter((j) => j.fit.verdict === "right").length, xs.length), held: xs.some((j) => j.fit.held) };
  }).filter((p) => p.prompts);
  const types = new Map                                    ();
  for (const a of runs) (types.get(a.type) ?? types.set(a.type, []).get(a.type) ).push(a);
  const agents = [...types].map(([type, xs]) => {
    const light = xs.filter((a) => a.demand === "light").length;
    const overN = xs.filter((a) => a.verdict === "over").length;
    const under = xs.filter((a) => a.verdict === "under").length;
    const models = xs.map((a) => a.modelLabel);
    const model = models.sort((a, b) => models.filter((m) => m === b).length - models.filter((m) => m === a).length)[0] ;
    const suggest = xs.filter((a) => a.verdict === "over").map((a) => a.suggest ).sort((a, b) => b - a)[0] ?? null;
    const fits = overN * 2 < xs.length && under < 2;
    const note = under >= 2
      ? `${under} of ${xs.length} runs struggled: a stronger model is worth it.`
      : fits
        ? "Fits the work it does."
        : `Did ${Math.round((100 * light) / xs.length)}% light tasks: consider ${TIER_NAME[suggest ]}.`;
    return { type, runs: xs.length, model, light: light / xs.length, over: overN, under, saving: xs.reduce((s, a) => s + a.saving, 0), savingLow: xs.reduce((s, a) => s + a.savingLow, 0), perWeek: { low: perWeek(xs.reduce((s, a) => s + a.savingLow, 0)), high: perWeek(xs.reduce((s, a) => s + a.saving, 0)) }, fits, suggest: suggest ? TIER_NAME[suggest] : null, note };
  }).sort((a, b) => b.saving - a.saving);
  // Patterns for the improvement backlog, each with its weekly saving.
  const patterns                                                                                                                                                                                = [];
  const questions = over.filter((j) => j.kind === "question");
  if (questions.length >= 3) {
    const s = perWeek(questions.reduce((a, j) => a + j.fit.saving, 0));
    const sLow = perWeek(questions.reduce((a, j) => a + j.fit.savingLow, 0));
    patterns.push({
      id: "model-route-questions", title: `Route questions to Haiku: saves ${range(sLow, s)}/week`,
      evidence: `${questions.length} of your questions in the last 14 days ran on ${questions[0] .fit.modelLabel} and needed no edits.`,
      how: "Ask quick questions after `/model haiku`, or hand them to the `scout` agent; switch back for real work.",
      promptsPerWeek: perWeek(questions.length), link: null, perWeek: { low: sLow, high: s },
    });
  }
  const strong = main.filter((j) => j.fit.tier  >= 3);
  const lightish = strong.filter((j) => j.fit.demand === "light" || j.fit.demand === "moderate");
  if (main.length >= CALIBRATION && strong.length * 2 > main.length && lightish.length >= 0.6 * main.length) {
    const s = perWeek(lightish.reduce((a, j) => a + (j.fit.cost - costAt(j.task.main, 2)), 0));
    patterns.push({
      id: "model-default-sonnet", title: `Default this project to Sonnet: saves ~${money(Math.max(0, s))}/week`,
      evidence: `${lightish.length} of ${main.length} prompts were light or moderate, yet most ran on Opus or stronger.`,
      how: 'Set `"model": "sonnet"` in the project\'s .claude/settings.json, and `/model opus` for the hard ones.',
      promptsPerWeek: perWeek(lightish.length), link: null, perWeek: { low: Math.max(0, s) * 0.6, high: Math.max(0, s) },
    });
  }
  for (const a of agents)
    if (agentPatternId(a))
      patterns.push({
        id: agentPatternId(a) , title: `${a.type} → ${a.suggest } for its ${a.light >= 0.5 ? "light work" : "small fixes"}: saves ${range(perWeek(a.savingLow), perWeek(a.saving))}/week`,
        evidence: `${a.over} of ${a.runs} ${a.type} runs in the last 14 days were overpowered on ${a.model}.`,
        how: `Set \`model: ${a.suggest .toLowerCase()}\` in ${a.type}'s agent definition, or route its light work to an agent that already runs on ${a.suggest }.`,
        promptsPerWeek: perWeek(a.runs), link: { kind: "agent", name: a.type }, perWeek: { low: perWeek(a.savingLow), high: perWeek(a.saving) },
      });
  const top = over
    .sort((a, b) => b.fit.saving - a.fit.saving)
    .slice(0, 5)
    .map((j) => ({ session: j.task.session, at: j.task.at, excerpt: excerpt(j.task.prompt), model: j.fit.modelLabel, demand: j.fit.demand, cost: j.fit.cost, saving: j.fit.saving, savingLow: j.fit.savingLow, suggest: TIER_NAME[j.fit.suggest ] }));
  const under = main.filter((j) => j.fit.verdict === "under").slice(-5).map((j) => ({ session: j.task.session, at: j.task.at, excerpt: excerpt(j.task.prompt), model: j.fit.modelLabel, why: j.fit.why }));
  return {
    calibrating, judged: main.length, needed: CALIBRATION, score,
    counts: { right: main.filter((j) => j.fit.verdict === "right").length, over: over.length, under: main.filter((j) => j.fit.verdict === "under").length },
    avoidable, avoidablePerWeek: perWeek(avoidable), avoidableLow, avoidablePerWeekLow: perWeek(avoidableLow),
    byModel: [...byModel.values()].sort((a, b) => b.cost - a.cost),
    playbook, agents, patterns, top, underpowered: under,
    sentence: !main.length
      ? "No prompts with a model to judge yet."
      : calibrating
        ? `Calibrating (${main.length}/${CALIBRATION}): a few more prompts and model fit has a score.`
        : `Model fit is ${score}: ${over.length} of ${main.length} prompts were overpowered${avoidable >= 0.01 ? `, ${range(perWeek(avoidableLow), perWeek(avoidable))}/week avoidable` : ""}.`,
  };
}
                                                               

/** One prompt's fit, as the Coach card and the task list show it. */
export const fitView = (f     ) => ({
  model: f.model, modelLabel: f.modelLabel, tier: f.tier, effort: f.effort, fast: f.fast, demand: f.demand, demandLabel: DEMAND_LABEL[f.demand],
  verdict: f.verdict, verdictLabel: VERDICT_LABEL[f.verdict], why: f.why, tip: f.tip, effortNote: f.effortNote, saving: f.saving, savingLow: f.savingLow, held: f.held,
});
