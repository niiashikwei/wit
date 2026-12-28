/**
 * Findings become Actions: each one says what to do differently, why (the evidence behind it),
 * what it is worth (dollars a week or prompt-score points, with a confidence), how to do it
 * (Apply: Wit makes the change to a Claude config file after you see the diff; Copy: a snippet or
 * template; Practise: a focus tip in the Coach), and the metric that should move. Ranked by
 * impact × confidence ÷ effort with the backlog's one formula (backlog.ts), then tracked:
 * Suggested → Applied → Measuring → Worked or Didn't help, from before/after samples through the
 * experiments engine. Pure: files are read through `read`, and nothing here writes (apply.ts does).
 */
import {                defFor, frontmatter } from "../collect/agentDefs.js";
                                                         
import {                                   money, range } from "../analyze/modelFit.js";
                                                              
import { fillRewrite, isCheckedIntent,                     } from "../analyze/prompts.js";
import { tierOf } from "../core/pricing.js";
import { RISK, score } from "./backlog.js";
import { compareValues, PERIOD_CONFOUNDER } from "./compare.js";
import { MIN_RUNS } from "./experiments.js";

/** Minutes a week a dollar a week stands for, and a point of prompt score, so the two rank together. */
export const MIN_PER_USD = 2;
export const MIN_PER_POINT = 1;
/** Relevant prompts after a change before it gets a verdict. */
export const MEASURE_AFTER = 10;
const DAY = 86_400_000;
const WINDOW = 14 * DAY;

                                               
                                                                                                           
export const STATUS_LABEL                         = { suggested: "Suggested", applied: "Applied", measuring: "Measuring", worked: "Worked", didnt: "Didn't help", measured: "Measured", dismissed: "Dismissed" };

/** One file change an Apply makes: the bytes before (null for a new file), after, and the diff. */
                         
               
                            
                        
                
               
 

                         
             
                                                                                                                  
               
               
              
                                                              
                                                                 
                    
                   
                                                                              
                     
                      
         
                        
                                                             
                         
                     
                                                                         
                
                 
                           
                                                                                                                                    
                                                                          
                    
                                                                                                    
                 
 

/** What Wit remembers per action: its status, when it was applied, its backup and a snapshot. */
                               
                 
             
                  
                  
                    
                                                                 
                 
                                                                                                                    
                                             
                                                             
               
 
                              
                                      
                                                                          
                                  
 
export const emptyState = ()              => ({ items: {}, weights: {} });

                               
              
               
                                        
               
                      
                   
                           
                   
                       
                                        
                     
                                                                                                                               
                              
                                                                                                                                                        
                    
 

// ---------------------------------------------------------------- diffs and edits

/** A line diff (longest common subsequence): "-" removed, "+" added, " " kept, unchanged runs trimmed to 2 lines of context. */
export function lineDiff(before               , after        )         {
  const a = before == null || before === "" ? [] : before.replace(/\n$/, "").split("\n");
  const b = after.replace(/\n$/, "").split("\n");
  const n = a.length;
  const m = b.length;
  const lcs             = Array.from({ length: n + 1 }, () => new Array        (m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i] [j] = a[i] === b[j] ? lcs[i + 1] [j + 1]  + 1 : Math.max(lcs[i + 1] [j] , lcs[i] [j + 1] );
  const out                     = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) (out.push([" ", a[i] ]), i++, j++);
    else if (j < m && (i >= n || lcs[i] [j + 1]  > lcs[i + 1] [j] )) out.push(["+", b[j++] ]);
    else out.push(["-", a[i++] ]);
  }
  const near = (k        ) => out.slice(Math.max(0, k - 2), k + 3).some(([t]) => t !== " ");
  const lines           = [];
  let gap = false;
  out.forEach(([t, l], k) => {
    if (t !== " " || near(k)) ((lines.push(`${t} ${l}`)), (gap = false));
    else if (!gap) ((lines.push("  …")), (gap = true));
  });
  return lines.join("\n");
}

/** An agent file with `key: value` set in its frontmatter (replaced, else added before the closing ---). */
export function setFrontmatter(text        , key        , value        )         {
  const m = text.match(/^---\r?\n([\s\S]*?)(\r?\n)---/);
  if (!m) return `---\n${key}: ${value}\n---\n\n${text}`;
  const body = m[1] ;
  const re = new RegExp(`^${key}:.*$`, "m");
  const next = re.test(body) ? body.replace(re, `${key}: ${value}`) : `${body}\n${key}: ${value}`;
  return text.replace(body, () => next);
}

/** A settings file with one change made (a JSON object, two-space indented); null when it isn't valid JSON. */
export function editSettings(text               , edit                                  )                {
  let s          = {};
  if (text != null && text.trim()) {
    try {
      s = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  edit(s                       );
  return `${JSON.stringify(s, null, 2)}\n`;
}

const change = (file        , scope                 , before               , after        )         => ({ file, scope, before, after, diff: lineDiff(before, after) });

// ---------------------------------------------------------------- findings

/** Agents a project can't edit the definition of: built-ins and plugin agents. */
const BUILTIN_SEARCH = /^(explore|general-purpose|plan|search)$/i;
const DELIBERATE = /reason|architect|deep|expert|senior|critical/i;

function agentActions(x              )                                                              {
  const out                                                              = [];
  for (const a of x.fit.agents) {
    if (a.runs < 3 || a.fits || a.under >= 2 || !a.suggest) continue;
    const def = defFor(x.defs, a.type);
    const target = a.suggest.toLowerCase();
    const impact = { unit: "usd"         , low: a.perWeek.low, high: a.perWeek.high, text: `saves ${range(a.perWeek.low, a.perWeek.high)}/week` };
    const evidence = [{ text: `${a.over} of ${a.runs} ${a.type} runs in the last 14 days were overpowered on ${a.model}; ${Math.round(a.light * 100)}% were light.` }];
    const measure = { metric: `agent.cost:${a.type}`, label: `cost per ${a.type} run`, better: "lower"          };
    const base = { evidence, impact, confidence: Math.min(0.9, Math.max(0.3, a.over / a.runs)), measure, glossary: "model.avoidable", metrics: ["model.avoidable", "agents.runs"], wraps: `model-agent-${a.type}` };
    // A deliberately strong agent (opus by design) is right for its hard work: send it less light work instead.
    if (def && def.scope !== "plugin" && def.tier != null && def.tier >= 3 && DELIBERATE.test(`${def.name} ${def.description ?? ""}`)) {
      const text = x.read(def.file);
      if (text == null) continue;
      const desc = frontmatter(text).description ?? "";
      const note = "Not for quick questions, lookups or small edits: those go to a cheaper agent or stay in the main thread.";
      const after = desc.includes(note) ? text : setFrontmatter(text, "description", `${desc}${desc ? " " : ""}${note}`.trim());
      out.push({
        ...base, id: `routing-${a.type}`, kind: "routing",
        what: `Send ${a.type} only the hard work`,
        why: `${a.type} runs on ${a.model} by design, but ${Math.round(a.light * 100)}% of its runs were light.`,
        principle: "A strong agent earns its price on hard problems; its description is what Claude routes by, so say what it is not for.",
        effortHours: 0.1, do: "apply", change: change(def.file, def.scope                   , text, after),
        snippet: `# In your routing hook, keep short prompts in the main thread:\n[ "$words" -le 12 ] && emit light main ""`, tip: null,
      });
      continue;
    }
    const what = `Run ${a.type} on ${a.suggest}`;
    const why = `${a.type} mostly did light work on ${a.model}.`;
    const principle = `Searches and small edits don't need deep reasoning; ${a.suggest} does them for a fraction of the price.`;
    if (def && def.scope !== "plugin") {
      const text = x.read(def.file);
      if (text == null) continue;
      out.push({ ...base, id: `agent-model-${a.type}`, kind: "agent-model", what, why, principle, effortHours: 0.1, do: "apply", change: change(def.file, def.scope                   , text, setFrontmatter(text, "model", target)), snippet: null, tip: null });
    } else if (!def && BUILTIN_SEARCH.test(a.type)) {
      // A built-in agent: a project agent of the same name takes its place.
      const file = `${x.root}/.claude/agents/${a.type}.md`;
      const body = `---\nname: ${a.type}\ndescription: Read-only search agent for broad codebase searches when only the conclusion matters. Runs on ${a.suggest} (set by Wit).\ntools: Glob, Grep, Read, Bash\nmodel: ${target}\n---\n\nSearch the codebase and answer with the conclusion and the paths that support it, not file dumps. Never edit files.\n`;
      out.push({ ...base, id: `agent-model-${a.type}`, kind: "agent-model", what, why: `${why} It is built in, so this adds a project agent of the same name that runs on ${a.suggest}.`, principle, effortHours: 0.1, confidence: base.confidence * 0.8, do: "apply", change: change(file, "project", x.read(file), body), snippet: null, tip: null });
    } else {
      out.push({ ...base, id: `agent-model-${a.type}`, kind: "agent-model", what, why: `${why} ${def ? "It comes from a plugin, so Wit can't edit it" : "Wit can't find its definition"}: route its light work to an agent on ${a.suggest} instead.`, principle, effortHours: 0.25, do: "copy", change: null, snippet: `model: ${target}`, tip: null });
    }
  }
  return out;
}

/** The project's settings file and the user's, and whether either already defaults to a cheaper model. */
function defaultModelAction(x              ) {
  const p = x.fit.patterns.find((q) => q.id === "model-route-questions") ?? x.fit.patterns.find((q) => q.id === "model-default-sonnet");
  if (!p?.perWeek) return null;
  const file = `${x.root}/.claude/settings.json`;
  const text = x.read(file);
  const user = x.read(`${x.home}/settings.json`);
  const modelOf = (t               ) => {
    try {
      return t ? (JSON.parse(t).model                      ) ?? null : null;
    } catch {
      return null;
    }
  };
  const cheap = [modelOf(text), modelOf(user)].some((m) => (tierOf(m) ?? 9) <= 2);
  const after = editSettings(text, (s) => (cheap ? (s.env = { ...(s.env ?? {}), WIT_MODEL_HINT: "on" }) : (s.model = "sonnet")));
  const what = cheap ? "Turn on Wit's live model hint" : "Default this project to Sonnet";
  const how = cheap ? "a one-line hint when a light question goes to Opus" : '`"model": "sonnet"`, and `/model opus` for the heavy work';
  return {
    id: "default-model", kind: "default-model", what, wraps: p.id,
    why: `${p.evidence} Apply sets ${how} in the project's .claude/settings.json.`,
    evidence: [{ text: p.evidence }],
    principle: "Most questions need no deep reasoning: the cheaper model answers as well, and sooner.",
    glossary: "model.fit",
    impact: { unit: "usd"         , low: p.perWeek.low, high: p.perWeek.high, text: `saves ${range(p.perWeek.low, p.perWeek.high)}/week` },
    confidence: 0.6, effortHours: 0.1,
    do: (after ? "apply" : "copy")      ,
    change: after ? change(file, "project", text, after) : null,
    snippet: cheap ? '"env": { "WIT_MODEL_HINT": "on" }' : '"model": "sonnet"',
    tip: null,
    measure: { metric: "prompt.cost.light", label: "cost per light prompt", better: "lower"          },
    metrics: ["model.fit", "model.avoidable"],
  };
}

function effortAction(x              ) {
  const low = x.judged.filter((j) => j.task.at > x.now - WINDOW && j.fit.verdict === "under" && /^(low|medium)$/.test(j.fit.effort ?? ""));
  if (!low.length) return null;
  const j = low.at(-1) ;
  return {
    id: "effort-heavy", kind: "effort", what: "Raise the effort for multi-file changes",
    why: `${low.length} heavy task${low.length === 1 ? "" : "s"} ran at ${j.fit.effort} effort and needed redoing.`,
    evidence: low.slice(-3).map((l) => ({ text: l.fit.why, session: l.task.session, at: l.task.at })),
    principle: "Effort is how long Claude thinks before acting: cheap on small asks, worth it when a change spans files.",
    glossary: "model.underpowered",
    impact: { unit: "points"         , low: low.length * 2, high: low.length * 5, text: `${low.length} redone task${low.length === 1 ? "" : "s"} fewer` },
    confidence: 0.5, effortHours: 0.25, do: "practise"      , change: null,
    snippet: "Before a change across several files: raise the effort (in /model), and say which files it spans.",
    tip: "For multi-file changes, raise effort before you start.",
    measure: { metric: "model.under", label: "heavy tasks redone", better: "lower"          },
    metrics: ["model.fit"],
  };
}

const skillOf = (x              , s                       , days = 14) => {
  const xs = x.prompts.filter((p) => p.at > x.now - days * DAY && p.skills[s]).map((p) => p.skills[s] .score);
  return { n: xs.length, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null };
};

function contextAction(x              ) {
  const k = skillOf(x, "context");
  if (k.n < 3 || k.mean  >= 50) return null;
  // A mean under 50 means one prompt at least scored under it.
  const last = [...x.prompts].reverse().find((p) => p.at > x.now - 14 * DAY && p.skills.context && p.skills.context.score < 50) ;
  const file = x.fill.recentFiles?.[0];
  const template = `${last.text.trim().slice(0, 200)}\n\nIn @${file ?? "<file>"}. The error:\n\`\`\`\n<paste the error or output>\n\`\`\``;
  return {
    id: "context-template", kind: "context", what: "Point Claude at the file and paste the error",
    why: `Your prompts' context score is ${Math.round(k.mean )} over the last 14 days: Claude starts by searching for what you already know.`,
    evidence: [{ text: `“${last.text.trim().slice(0, 100)}”`, session: last.session, at: last.at }],
    principle: "Context is what Claude can't find on its own: the file (@path) and the exact error save a round of searching.",
    glossary: "coach.skillContext",
    impact: { unit: "points"         , low: Math.round((70 - k.mean ) * 0.3), high: Math.round((70 - k.mean ) * 0.6), text: `up to +${Math.round((70 - k.mean ) * 0.6)} prompt score` },
    confidence: 0.6, effortHours: 0.5, do: "practise"      , change: null, snippet: template,
    tip: "Name the file with @ and paste the error you saw.",
    measure: { metric: "coach.skill.context", label: "context score per prompt", better: "higher"          },
    metrics: ["coach.weakestSkill", "coach.promptScore"],
  };
}

/** The files Claude Code reads as the project's standing instructions. */
export const STANDING_FILES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];

/** Whether the project's check command stands in its CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md. */
export function standingCheck(root        , read                                 , cmd                           )          {
  return !!cmd && STANDING_FILES.some((f) => read(`${root}/${f}`)?.includes(cmd) === true);
}

/** What a success check is judged by once it stands in CLAUDE.md: whether Claude ran a passing check after each fix and feature. */
const VERIFIED = { metric: "tasks.verified", label: "fix and feature tasks verified by a passing run", better: "higher"          };
const verifiedOf = (x                                ) => x.verified ?? [];
const SUCCESS_PRINCIPLE = "A success check lets Claude prove its own work instead of you finding what broke.";

/** How far a success share is from 70%, as points of Coach score, with the line saying so. */
const successImpact = (share        , what        ) => ({
  unit: "points"         , low: Math.round((0.7 - share) * 10), high: Math.round((0.7 - share) * 25), text: `${what} ${Math.round(share * 100)}% → 70%+`,
});

/** The parts every success-check action shares, whichever way it is judged. */
const successBase = (x              ) => ({
  id: "success-check", kind: "success", principle: SUCCESS_PRINCIPLE, confidence: 0.7, effortHours: 0.1, tip: null,
  snippet: fillRewrite(" Then run `<test command>` and confirm <expected result>.", x.fill).trim(),
});

/** The check stands in CLAUDE.md, so prompts no longer need to say it: what counts is whether Claude ran it. */
function standingSuccessAction(x              ) {
  const cmd = x.fill.testCommand;
  const tasks = verifiedOf(x).filter((t) => t.at > x.now - WINDOW);
  if (tasks.length < 3) return null;
  const ok = tasks.filter((t) => t.v === 100).length;
  const share = ok / tasks.length;
  if (share >= 0.7) return null;
  return {
    ...successBase(x), what: `Have Claude verify with \`${cmd}\``,
    why: `Claude ran a passing check after ${Math.round(share * 100)}% of your fixes and features, though CLAUDE.md asks for \`${cmd}\`.`,
    evidence: [{ text: `${tasks.length} fix and feature tasks changed code in the last 14 days; ${ok} ended with a passing run.` }],
    glossary: "tasks.verified",
    impact: successImpact(share, "verified tasks"),
    do: "copy"      , change: null,
    measure: VERIFIED,
    metrics: ["tasks.verified"],
  };
}

/** No standing check: judged by how many fix and feature prompts said how to check them; Apply adds the check to CLAUDE.md. */
function promptSuccessAction(x              ) {
  const cmd = x.fill.testCommand;
  const rate = x.prompts.filter((p) => p.at > x.now - WINDOW && isCheckedIntent(p.intent));
  if (rate.length < 3) return null;
  const share = rate.filter((p) => p.skills.success?.hits.some((h) => h !== "repeated")).length / rate.length;
  if (share >= 0.7) return null;
  const file = `${x.root}/CLAUDE.md`;
  const text = x.read(file);
  const after = cmd ? `${text ? `${text.replace(/\n*$/, "")}\n\n` : ""}## Checking work\n\nVerify every change with \`${cmd}\` before calling it done.\n` : null;
  return {
    ...successBase(x), what: cmd ? `Have Claude verify with \`${cmd}\`` : "Say how to check the work",
    why: `Only ${Math.round(share * 100)}% of your fixes and features said how to check them.`,
    evidence: [{ text: `${rate.length} fix and feature prompts in the last 14 days.` }],
    glossary: "coach.successCheckRate",
    impact: successImpact(share, "success checks"),
    do: (after ? "apply" : "copy")      ,
    change: after ? change(file, "project", text, after) : null,
    measure: { metric: "coach.skill.success", label: "success-check score per prompt", better: "higher"          },
    metrics: ["coach.successCheckRate"],
  };
}

const successAction = (x              , standing         ) => (standing ? standingSuccessAction(x) : promptSuccessAction(x));

/**
 * What an action is judged by now. An applied success check is judged by what the project has:
 * once its check stands in CLAUDE.md (Apply writes it there), by verified tasks, whatever its
 * snapshot measured then. Every other action keeps its own measure.
 */
export const judgedBy =                                             (a   , standing         )    => (a.kind === "success" && standing ? { ...a, measure: VERIFIED } : a);

// ---------------------------------------------------------------- measuring

                                                                          
                                        

/** Where each measured metric's samples come from, by its exact name or `prefix:`; a new metric is a new entry. */
const SAMPLERS                                                                                                 = [
  [(m) => m === VERIFIED.metric, (x) => verifiedOf(x).map((t) => ({ at: t.at, v: t.v }))],
  [(m) => m.startsWith("agent.cost:"), (x, m) => {
    const type = m.slice("agent.cost:".length);
    return x.judged.flatMap((j) => j.agents.filter((a) => a.type === type).map((a) => ({ at: j.task.at, v: a.cost })));
  }],
  [(m) => m === "prompt.cost.light", (x) => x.judged.filter((j) => j.fit.demand === "light" && j.fit.verdict !== "unknown").map((j) => ({ at: j.task.at, v: j.fit.cost }))],
  [(m) => m === "model.under", (x) => x.judged.filter((j) => j.fit.demand === "heavy" || j.fit.demand === "deep").map((j) => ({ at: j.task.at, v: j.fit.verdict === "under" ? 1 : 0 }))],
];

/** A Coach skill's score per prompt (`coach.skill.<skill>`), the measure when no other sampler matches. */
function skillSamples(x              , metric        )           {
  const skill = metric.slice("coach.skill.".length)                         ;
  return x.prompts.filter((p) => p.skills[skill]).map((p) => ({ at: p.at, v: p.skills[skill] .score }));
}

/** The before/after samples for an action's metric, each with its time. */
export function samplesFor(metric        , x              )           {
  return (SAMPLERS.find(([match]) => match(metric))?.[1] ?? skillSamples)(x, metric);
}

const mean = (xs          ) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** An applied action's status and result: measuring until 10 relevant prompts after, then a verdict. */
export function measure(a                                    , appliedAt        , x                                                       )                                               {
  const all = samplesFor(a.measure.metric, x);
  const before = all.filter((s) => s.at < appliedAt).map((s) => s.v);
  const after = all.filter((s) => s.at >= appliedAt).map((s) => s.v);
  if (!after.length) return { status: "applied", result: null };
  const b = before.length ? mean(before) : null;
  const af = mean(after);
  const fmt = (v        ) => (a.impact.unit === "usd" && a.measure.metric !== "model.under" ? money(v) : String(Math.round(v * 10) / 10));
  if (after.length < MEASURE_AFTER) return { status: "measuring", result: { verdict: null, before: b, after: af, samples: after.length, text: `Measuring: ${after.length} of ${MEASURE_AFTER} relevant prompts since.` } };
  // Nothing from before it was applied: the value since, with no verdict either way.
  if (b == null) return { status: "measured", result: { verdict: null, before: null, after: af, samples: after.length, text: `${a.measure.label}: ${fmt(af)} since, with nothing before to compare.` } };
  const sign = a.measure.better === "lower" ? 1 : -1;
  let worked         ;
  if (before.length >= MIN_RUNS) worked = compareValues(before, after, { better: a.measure.better, minUnits: MIN_RUNS }, [PERIOD_CONFOUNDER]).verdict === "helping";
  else worked = sign * (b - af) > Math.abs(b) * 0.05;
  const text = `Since you applied it: ${a.measure.label} ${fmt(b)} → ${fmt(af)}${worked ? "" : ", not a clear change"}.`;
  return { status: worked ? "worked" : "didnt", result: { verdict: worked ? "worked" : "didnt", before: b, after: af, samples: after.length, text } };
}

// ---------------------------------------------------------------- the list

const EFFORT_RISK                     = { apply: RISK.config, copy: RISK.config, practise: RISK.workflow };

/** Every action, open ones ranked first by score, then applied, measured and dismissed ones. */
export function buildActions(x              )           {
  const { standing } = x;
  const found = [...agentActions(x), defaultModelAction(x), effortAction(x), contextAction(x), successAction(x, standing)].filter((a)                             => !!a);
  const byId = new Map(found.map((a) => [a.id, a]));
  // Applied ones stay listed as the change Wit made (so Undo is offered), even when their finding
  // no longer shows or, with the change in place, now reads as a Copy.
  for (const [id, r] of Object.entries(x.state.items)) if (r.snapshot && r.status !== "suggested") byId.set(id, r.snapshot);
  const out           = [];
  for (const stored of byId.values()) {
    const a = judgedBy(stored, standing);
    const minutes = (a.impact.unit === "usd" ? a.impact.high * MIN_PER_USD : a.impact.high * MIN_PER_POINT) * (x.state.weights[a.kind] ?? 1);
    const s = Math.round(score({ minutesPerWeek: Math.max(0, minutes), confidence: a.confidence, effortHours: a.effortHours, risk: EFFORT_RISK[a.do] }) * 100) / 100;
    const r = x.state.items[a.id];
    let status         = "suggested";
    let result                   = null;
    if (r?.status === "dismissed") status = "dismissed";
    else if (r && r.status !== "suggested") ({ status, result } = measure(a, r.at, x));
    out.push({ ...a, score: s, status, appliedAt: r && r.status !== "dismissed" && r.status !== "suggested" ? r.at : null, result });
  }
  const order                         = { suggested: 0, measuring: 1, applied: 1, worked: 2, didnt: 2, measured: 2, dismissed: 3 };
  return out.sort((a, b) => order[a.status] - order[b.status] || b.score - a.score || a.id.localeCompare(b.id));
}

/** The top open actions for the Overview's "Do this next". */
export const doNext = (actions          , n = 3) => actions.filter((a) => a.status === "suggested").slice(0, n);

/** "Dismiss, with a reason": its kind ranks lower from now on (×0.8, never under 0.3). */
export function dismiss(state             , a                             , reason        , now        )              {
  const weights = { ...state.weights, [a.kind]: Math.max(0.3, Math.round((state.weights[a.kind] ?? 1) * 0.8 * 100) / 100) };
  return { items: { ...state.items, [a.id]: { status: "dismissed", at: now, reason: reason.slice(0, 200) } }, weights };
}

/** The SessionStart line: the top open action, a Practise one only while it is the Coach's focus (model fit's focus is effort's). */
export function briefLine(actions          , focusSkill               )                {
  const a = actions.find((x) => x.status === "suggested" && (x.do !== "practise" || x.kind === focusSkill || (focusSkill === "model" && x.kind === "effort")));
  if (!a) return null;
  const how = a.do === "apply" ? ` (\`wit apply ${a.id}\` or the dashboard's Overview)` : a.do === "copy" ? " (the snippet is on the dashboard's Overview)" : "";
  return `Wit, do this next: ${a.what}, ${a.impact.text}${how}.`;
}
