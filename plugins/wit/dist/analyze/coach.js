/**
 * The Prompt Coach over the store: scores each prompt as it is read, and answers "how well am I
 * prompting, and what's my next step up?" with a calibrated 14-day score, mastery per skill, one
 * focus tip, the prompt timeline, a weekly recap and quiet milestone moments. It also starts fresh:
 * a reset deletes the prompts' text and scores and leaves a watermark so a rebuild can't bring them back.
 * No streaks, points or leaderboards: nothing here rewards volume.
 */
                                                
import { stmt } from "../core/store.js";
import { buildTasks, isCorrection } from "./tasks.js";
import {            DEFAULT_CUTS, DEMANDS,                        fitAll, fitView,                         learnCuts, modelFitReport,                     } from "./modelFit.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { relPath } from "../core/paths.js";
import { askJudge, estimateTokens, parseJudged, REPLY_TOKENS, sentTokens,             } from "../improve/promptJudge.js";
import { COST_SIZES, sizeCounts, taskSize } from "./costSize.js";
import {             since } from "./metrics.js";
                                       
import { compareValues, median } from "../improve/compare.js";
import { isPriced } from "../core/pricing.js";
import { recordSpend } from "../core/budget.js";
import { costOf } from "../core/pricing.js";
import {
  bandOf, coach, fillRewrite,                                   testCommandOf, LEVELS, masteryOf, nearDuplicate, scoreOf, scorePrompt, shingles, shrink,
  SKILL_LABEL, SKILLS,                          withStanding,
} from "./prompts.js";

const DAY = 86_400_000;
const WINDOW = 14 * DAY;
export const CALIBRATION = 10;

export function getState(db              , key        )                {
  const r = stmt(db, "select value from coach_state where key = ?").get(key)                                 ;
  return r ? r.value : null;
}
export function setState(db              , key        , value        )       {
  stmt(db, "insert into coach_state (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(key, value);
}
const json =    (v               , d   )    => (v ? (JSON.parse(v)     ) : d);

/** The reset watermark (0 when never reset) and whether prompts from before it are forgotten. */
export function resetPoint(db              )                                  {
  return { at: Number(getState(db, "reset_at") ?? 0), forget: getState(db, "forget") !== "0" };
}

/** Feedback-tuned weights: each skill 0.5–1.5× its default. */
const tuning = (db              ) => json                                (getState(db, "weights"), {});

/**
 * Stores a prompt read from a transcript and scores it. One from before a reset is kept without its
 * text (tasks still count it) and isn't scored.
 */
export function savePrompt(db              , session        , at        , text        , product = "claude-code")       {
  const reset = resetPoint(db);
  if (at <= reset.at) {
    stmt(db, "insert or ignore into prompts (session, at, text, product) values (?, ?, ?, ?)").run(session, at, reset.forget ? null : text, product);
    return;
  }
  const added = stmt(db, "insert or ignore into prompts (session, at, text, product) values (?, ?, ?, ?)").run(session, at, text, product);
  if (!added.changes) return;
  const mine = shingles(text);
  const recent = recentShingles(db);
  const repeated = recent.some((r) => nearDuplicate(mine, r));
  const s = scorePrompt(text, { repeated, tune: tuning(db) });
  stmt(db, "insert or ignore into prompt_scores (session, at, intent, score, skills_json, strength, gap, rewrite, dup) values (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    session, at, s.intent, s.score, JSON.stringify(s.skills), s.coaching.strength, s.coaching.gap, s.coaching.rewrite ? JSON.stringify(s.coaching.rewrite) : null, repeated ? 1 : 0,
  );
  if (s.score != null) recent.unshift(mine) > 30 && recent.pop();
}

const recentCache = new WeakMap                             ();
/** The word sets of the last 30 scored prompts, newest first, for the near-duplicate check (kept in memory while reading). */
function recentShingles(db              )                {
  let r = recentCache.get(db);
  if (!r) {
    const rows = db.prepare("select p.text from prompt_scores s join prompts p using (session, at) where s.score is not null and p.text is not null order by s.at desc limit 30").all()                      ;
    recentCache.set(db, (r = rows.map((x) => shingles(x.text))));
  }
  return r;
}
/** Forgets those word sets, for a caller that has undone what it stored: they are read from the store again. */
export function forgetRecent(db              )       {
  recentCache.delete(db);
}

                                                                                                                                                                     

                                
                  
             
                 
                       
                      
                 
               
                     
                    
                                           
 

const excerpt = (t        , n = 160) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** How prompts are read: `standing` when the project has a standing check (its check command in CLAUDE.md). */
                               
                     
 

/**
 * Every prompt since the reset, oldest first, with outcome signals folded in. Skills are stored as
 * the prompt said them; the standing check is applied here, as the project is now, so adding or
 * removing it needs no rescoring.
 */
export function coached(db              , opts               = {})                  {
  const reset = resetPoint(db).at;
  const tune = tuning(db);
  const rows = db
    .prepare("select s.session, s.at, s.intent, s.skills_json, s.dup, s.judged, s.judged_at, p.text from prompt_scores s join prompts p using (session, at) where s.at > ? order by s.session, s.at")
    .all(reset)                    ;
  // Each session's failed tool calls (its subagents' with it), in time order, for counting by range.
  const errors = new Map                  ();
  for (const e of db.prepare("select session, started_at as at from runs where kind = 'tool' and outcome = 'error' and started_at > ? order by started_at").all(reset)                                     ) {
    const top = e.session.split("/agent-")[0] ;
    (errors.get(top) ?? errors.set(top, []).get(top) ).push(e.at);
  }
  const out                  = [];
  rows.forEach((r, i) => {
    const next = rows[i + 1]?.session === r.session ? rows[i + 1]  : null;
    const skills = withStanding(JSON.parse(r.skills_json)          , r.intent, !!opts.standing);
    // The next message pushing back ("no, I meant…", an interrupt) says this one wasn't clear enough.
    const corrected = !!next && r.intent !== "reply" && next.at - r.at < 30 * 60_000 && isCorrection(next.text );
    if (corrected) skills.fit = { score: Math.max(0, skills.fit .score - 40), hits: ["corrected"] };
    let score = scoreOf(skills, tune);
    // Tool churn: three or more failed tool calls before the next prompt.
    const mine = errors.get(r.session) ?? [];
    const churn = (next ? firstAt(mine, next.at) : mine.length) - firstAfter(mine, r.at);
    if (score != null && churn >= 3) score = Math.max(0, score - 4);
    const judged = r.judged ? { ...(JSON.parse(r.judged)          ), at: r.judged_at  } : null;
    out.push({ session: r.session, at: r.at, intent: r.intent, score, band: bandOf(score), skills, text: r.text , corrected, repeated: !!r.dup, judged });
  });
  return out.sort((a, b) => a.at - b.at);
}

/** The index of the first time at or after t in a sorted list (its length when none is). */
function firstAt(times          , t        )         {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]  < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** The index of the first time after t in a sorted list. */
const firstAfter = (times          , t        ) => firstAt(times, t + 1);

const mean = (xs          ) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const label = (s       ) => SKILL_LABEL[s];
const lower = (s       ) => SKILL_LABEL[s].toLowerCase().replace("success check", "success checks");

/** The 14-day score at each scored prompt, from a sliding window; null until calibrated. */
function rolling(scored                 )                                         {
  const out                                         = [];
  let lo = 0;
  let sum = 0;
  scored.forEach((p, i) => {
    sum += p.score ;
    while (scored[lo] .at <= p.at - WINDOW) sum -= scored[lo++] .score ;
    const n = i - lo + 1;
    out.push({ at: p.at, score: i + 1 >= CALIBRATION ? Math.round((sum + 65 * 5) / (n + 5)) : null });
  });
  return out;
}

/** Quiet moments worth a toast: a new personal best, a mastery level-up, a first success check. */
function moments(scored                 , roll                                        ) {
  const out                                                                   = [];
  let best                = null;
  let beat                                       = null;
  for (const r of roll) {
    if (r.score == null) continue;
    if (best != null && r.score > best) beat = { at: r.at, score: r.score };
    if (best == null || r.score > best) best = r.score;
  }
  // Only the latest best is news: an older one has been beaten since.
  if (beat) out.push({ kind: "best", text: `New personal best: ${beat.score}.`, at: beat.at });
  for (const s of SKILLS) {
    const xs           = [];
    let was = 0;
    for (const p of scored) {
      const k = p.skills[s];
      if (!k) continue;
      xs.push(k.score);
      const now = LEVELS.indexOf(masteryOf(xs));
      if (now > was) out.push({ kind: "level", text: `${label(s)} is now ${LEVELS[now]}.`, at: p.at });
      was = now;
    }
  }
  // The project's standing check is not a check you wrote.
  const first = scored.find((p) => p.skills.success?.hits.some((h) => h !== "repeated" && h !== "standing"));
  if (first) out.push({ kind: "first", text: "First prompt with a success check.", at: first.at });
  return { list: out.sort((a, b) => b.at - a.at).slice(0, 10), best };
}

/** The demand cuts learned for this user (modelFit.ts learnCuts), else the defaults. */
export const modelCuts = (db              )       => ({ ...DEFAULT_CUTS, ...json               (getState(db, "model_cuts"), {}) });

/**
 * "This verdict is wrong" on a prompt's model fit: an overpowered verdict means the task was harder
 * than it read, so its demand's cut moves down; any other verdict, easier. Logged like the Coach's feedback.
 */
export function modelFeedback(db              , demand        , verdict        , now        ) {
  if (!(DEMANDS                     ).includes(demand)) throw new Error(`No demand ${demand}`);
  const before = modelCuts(db);
  const cuts = learnCuts(before, demand          , verdict === "over" ? "harder" : "easier");
  setState(db, "model_cuts", JSON.stringify(cuts));
  const history = json                                              (getState(db, "model_history"), []);
  history.push({ at: now, cuts, reason: `a ${demand} ${verdict} verdict marked wrong` });
  setState(db, "model_history", JSON.stringify(history.slice(-50)));
  return { before, cuts };
}

/**
 * Downgrades that were corrected teach the cuts too: each task that ran on a cheaper model than the
 * one before it in the same session, judged light or moderate, and was corrected next, counts as
 * "harder" once (remembered, so a rebuild doesn't count it again).
 */
export function learnFromCorrections(db              , judged           )       {
  let cuts = modelCuts(db);
  const done = new Set(json          (getState(db, "model_learned"), []));
  const before = done.size;
  judged.forEach((j, i) => {
    const prev = judged.slice(0, i).reverse().find((p) => p.task.session === j.task.session);
    if (!prev || done.has(j.task.id) || !j.task.corrected || j.fit.tier == null || prev.fit.tier == null || j.fit.tier >= prev.fit.tier) return;
    if (j.fit.demand !== "light" && j.fit.demand !== "moderate") return;
    cuts = learnCuts(cuts, j.fit.demand, "harder");
    done.add(j.task.id);
  });
  if (done.size > before) {
    setState(db, "model_cuts", JSON.stringify(cuts));
    setState(db, "model_learned", JSON.stringify([...done].slice(-500)));
  }
  return cuts;
}

/** What fills a rewrite's placeholders in this project: its check command, recent files, a failing test. */
export function rewriteContext(db              , root        , now        )                 {
  const text = (f        ) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : null);
  let pkg                                               = null;
  try {
    pkg = JSON.parse(text("package.json") ?? "null");
  } catch {
    pkg = null;
  }
  const files = buildTasks(db, { range: "7d" }, now)
    .reverse()
    .flatMap((t) => t.files)
    .flatMap((f) => relPath(root, f) ?? [])
    .filter((f, i, xs) => xs.indexOf(f) === i && existsSync(join(root, f)));
  const failing = db.prepare("select name from test_cases where status = 'failed' order by at desc limit 1").get()                                ;
  return { testCommand: testCommandOf(pkg, text("Makefile")), recentFiles: files.slice(0, 5), failingTest: failing?.name ?? null };
}

/** What the Coach view and the wit_prompts tool show. */
const RANGES          = ["1h", "today", "7d", "30d", "90d", "all"];

/** The ninetieth percentile, nearest rank. */
const p90 = (xs          ) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.ceil(0.9 * xs.length) - 1]  : null);
const pricedTask = (t      ) => Object.keys(t.models).every((m) => isPriced(m));

/**
 * What a prompt's turn cost, and why: how many replies re-read the conversation, the split between
 * cache re-reads, fresh input and output, the subagents it started, and its largest tool outputs.
 */
export function whyCost(db              , t      ) {
  const replies = (db.prepare("select count(*) as n from usage where session = ? and at >= ? and at <= ?").get(t.session, t.at, t.endAt)                 ).n;
  const largest = db.prepare("select name, chars from runs where kind = 'tool' and session = ? and started_at >= ? and started_at <= ? and chars > 0 order by chars desc limit 3").all(t.session, t.at, t.endAt)                                     ;
  return {
    cost: pricedTask(t) ? t.cost : null,
    size: taskSize(t),
    replies,
    rereadPerReply: replies ? Math.round(t.main.tokensCached / replies) : null,
    cacheRead: t.tokensCached,
    fresh: t.tokensIn,
    output: t.tokensOut,
    subagents: t.subagents.map((a) => ({ type: a.type, cost: a.cost, tokens: a.tokensIn + a.tokensOut + a.tokensCached })).sort((a, b) => b.tokens - a.tokens).slice(0, 3),
    largestOutputs: largest,
  };
}

/**
 * The prompts' cost over the range (COACH-15): the median and the top tenth beside the size bands,
 * from priced turns only, and how many prompts in each size.
 */
function costHeader(tasks        ) {
  const costs = tasks.filter(pricedTask).map((t) => t.cost);
  return { prompts: tasks.length, priced: costs.length, median: median(costs), top10: p90(costs), sizes: COST_SIZES };
}

/**
 * What doing a skill was worth in your own prompts (COACH-16): the cost of the turns that did it
 * against those that didn't, shown only when the difference clears Compare's rules (CMP-2).
 */
function skillWorth(scored                 , skill       , costs                     ) {
  const did           = [], didnt           = [];
  for (const p of scored) {
    const c = costs.get(`${p.session}:${p.at}`);
    const s = p.skills[skill];
    if (c === undefined || !s) continue;
    (s.score >= 70 ? did : didnt).push(c);
  }
  const r = compareValues(didnt, did, { better: "lower" });
  return r.verdict === "helping" ? { did: r.b , didnt: r.a , prompts: did.length + didnt.length } : null;
}

export function coachReport(db              , now        , input                          = {}, fill                 = {}, opts               = {}) {
  // The range narrows the prompt list and what prompts cost; the score keeps its own 14 days (COACH-4).
  const range = RANGES.includes(input.range         ) ? (input.range         ) : null;
  const from = range ? since(range, now) : 0;
  const all = coached(db, opts);
  const scored = all.filter((p) => p.score != null);
  const roll = rolling(scored);
  const inWindow = (from        , to        ) => scored.filter((p) => p.at > from && p.at <= to).map((p) => p.score );
  const calibrating = scored.length < CALIBRATION;
  const score = calibrating ? null : shrink(inWindow(now - WINDOW, now));
  const before = inWindow(now - 2 * WINDOW, now - WINDOW);
  const change = score != null && before.length >= 3 ? score - shrink(before)  : null;
  const m = moments(scored, roll);
  const skillsNow = SKILLS.map((s) => {
    const xs = scored.filter((p) => p.skills[s]).map((p) => p.skills[s] .score);
    const last = xs.slice(-20);
    return { skill: s, label: label(s), score: last.length ? Math.round(mean(last) ) : null, level: masteryOf(xs), samples: last.length };
  });
  const weakestRow = skillsNow.filter((s) => s.samples >= 3).sort((a, b) => a.score  - b.score )[0];
  const weakest = weakestRow && weakestRow.score  < 85 ? weakestRow : null;
  const tasks = scored.filter((p) => p.at > now - WINDOW && (p.intent === "fix" || p.intent === "feature"));
  const successCheckRate = tasks.length ? tasks.filter((p) => p.skills.success?.hits.some((h) => h !== "repeated")).length / tasks.length : null;
  // Model fit: each prompt's verdict, read with the tasks of the last 30 days.
  const judgedTasks = fitAll(buildTasks(db, { range: "30d" }, now), modelCuts(db));
  const fits = new Map(judgedTasks.map((j) => [j.task.id, j.fit]));
  // The tasks the range covers (the last 30 days unless a range is asked for), and their cost sizes (COACH-13).
  const rangeTasks = range === "90d" || range === "all" ? buildTasks(db, { range }, now) : judgedTasks.map((j) => j.task).filter((t) => t.at >= from);
  const sizes = new Map([...judgedTasks.map((j) => j.task), ...rangeTasks].map((t) => [t.id, taskSize(t)]));
  const byId = new Map([...judgedTasks.map((j) => j.task), ...rangeTasks].map((t) => [t.id, t]));
  const costs = new Map(rangeTasks.filter(pricedTask).map((t) => [t.id, t.cost]));
  const modelFit = modelFitReport(judgedTasks, now);
  // Model fit takes the week's one focus when it is further behind than the weakest skill.
  const fitFocus = modelFit.score != null && modelFit.score < 85 && (!weakest || modelFit.score < weakest.score );
  // Suggestions (COACH-16): up to three habits, the weakest skills first, each a before→after from your own prompts.
  const habits = skillsNow.filter((s) => s.samples >= 3 && s.score  < 85).sort((a, b) => a.score  - b.score )
    .map((s) => ({ ...focusCard(scored, s.skill, fill), worth: skillWorth(scored, s.skill, costs) }));
  const focus = fitFocus ? modelFocus(modelFit, judgedTasks) : (habits[0] ?? null);
  // The first suggestion is the week's focus (COACH-17): model fit leads them when it is the focus (MODEL-7).
  const suggestions = (fitFocus ? [{ ...focus , worth: null }, ...habits] : habits).slice(0, 3);
  const week = (from        , to        , s       ) => mean(scored.filter((p) => p.at > from && p.at <= to && p.skills[s]).map((p) => p.skills[s] .score));
  const gains = SKILLS.map((s) => ({ skill: s, label: label(s), delta: Math.round((week(now - 7 * DAY, now, s) ?? NaN) - (week(now - 14 * DAY, now - 7 * DAY, s) ?? NaN)) }))
    .filter((g) => Number.isFinite(g.delta) && g.delta >= 3)
    .sort((a, b) => b.delta - a.delta);
  const gain = gains[0] ?? null;
  const days = Array.from({ length: 14 }, (_, i) => {
    const end = now - (13 - i) * DAY;
    const xs = inWindow(end - DAY, end);
    return { day: new Date(end).toISOString().slice(0, 10), score: xs.length ? Math.round(mean(xs) ) : null, prompts: xs.length };
  });
  const limit = Math.min(200, Math.max(1, Number(input.limit) || 40));
  const prompts = all.filter((p) => p.at >= from).slice(-limit).reverse().map((p) => ({ session: p.session, at: p.at, intent: p.intent, score: p.score, band: p.band, excerpt: excerpt(p.text), gap: coach(p.text, p.skills).gap, verify: p.score != null && p.score >= 85, judged: !!p.judged, model: dot(fits.get(`${p.session}:${p.at}`)), size: sizes.get(`${p.session}:${p.at}`) ?? null }));
  const pick = typeof input.session === "string" && input.at != null ? all.find((p) => p.session === input.session && p.at === Number(input.at)) : undefined;
  const dismissed = new Set(json          (getState(db, "dismissed"), []));
  return {
    calibrating,
    scored: scored.length,
    needed: CALIBRATION,
    score,
    band: bandOf(score),
    change,
    best: m.best,
    days,
    skills: skillsNow,
    weakest,
    successCheckRate,
    focus,
    prompts,
    selected: pick ? { ...selected(pick, dismissed.has(`${pick.session}:${pick.at}`), fill), fit: fitOf(fits.get(`${pick.session}:${pick.at}`)), why: byId.has(`${pick.session}:${pick.at}`) ? whyCost(db, byId.get(`${pick.session}:${pick.at}`) ) : null } : null,
    recap: { weekOf: new Date(now - ((new Date(now).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10), gain, best: m.best, focus: focus ? focus.label : null },
    modelFit,
    range,
    costSizes: sizeCounts(rangeTasks.map(taskSize)),
    cost: costHeader(rangeTasks),
    suggestions,
    moments: m.list,
    sentence: sentence(scored.length, calibrating, score, change, gain?.skill ?? null, weakest?.skill ?? null),
    resetAt: resetPoint(db).at || null,
  };
}

export function sentence(n        , calibrating         , score               , change               , gain              , weakest              )         {
  if (!n) return "No prompts scored yet. Your next prompt in this project starts the Coach.";
  if (calibrating) return `Calibrating (${n}/${CALIBRATION}): a few more prompts and the Coach has a score.`;
  const moved = change ? ` and ${change > 0 ? "up" : "down"} ${Math.abs(change)} this fortnight` : "";
  const next = gain ? ` Biggest gain: ${lower(gain)}.` : weakest ? ` Next step up: ${lower(weakest)}.` : "";
  return `Prompting is ${bandOf(score)} (${score})${moved}.${next}`;
}

/** The one tip for the week: the weakest skill, a real before/after from your history, and a time you got it right. */
function focusCard(scored                 , skill       , fill                ) {
  const recent = [...scored].reverse();
  const miss = recent.find((p) => coach(p.text, p.skills).gap === skill);
  const c = miss ? coach(miss.text, miss.skills) : null;
  const hit = recent.find((p) => (p.skills[skill]?.score ?? 0) >= 85);
  return {
    skill,
    label: label(skill),
    tip: c?.gapText ?? `Work on ${lower(skill)}.`,
    example: c?.rewrite ? { before: excerpt(c.rewrite.before, 300), added: fillRewrite(c.rewrite.added, fill), note: c.rewrite.note } : null,
    good: hit ? excerpt(hit.text, 300) : null,
  };
}

/** The model a prompt ran on, as the timeline's small dot. */
const dot = (f                 ) => (f?.model ? { label: f.modelLabel, tier: f.tier, verdict: f.verdict } : null);
const fitOf = (f                 ) => (f ? fitView(f) : null);

/** Model fit as the week's focus: match the model to the job, with your own most overpowered prompt. */
export function modelFocus(r                , judged           ) {
  const top = r.top[0];
  const good = [...judged].reverse().find((j) => j.fit.verdict === "right" && j.fit.tier  <= 2);
  return {
    skill: "model"         ,
    label: "Model fit",
    tip: "Match the model to the job: Haiku for questions, Sonnet for fixes in a file or two, Opus for cross-file work and hard problems.",
    example: top ? { before: excerpt(top.excerpt, 300), added: null, note: `Ran on ${top.model}; ${top.suggest} would have done it for ~$${top.saving.toFixed(2)} less.` } : null,
    good: good ? excerpt(good.task.prompt, 300) : null,
  };
}

/** One prompt in full: its skills, coaching and any cached judge answer. */
function selected(p               , dismissed         , fill                ) {
  const c = coach(p.text, p.skills);
  if (c.rewrite) c.rewrite.added = fillRewrite(c.rewrite.added, fill);
  return {
    session: p.session, at: p.at, intent: p.intent, score: p.score, band: p.band, text: p.text,
    skills: SKILLS.filter((s) => p.skills[s]).map((s) => ({ skill: s, label: label(s), score: p.skills[s] .score, hits: p.skills[s] .hits })),
    strength: c.strength, gap: c.gap, gapLabel: c.gap ? label(c.gap) : null, gapText: c.gapText, rewrite: c.rewrite,
    corrected: p.corrected, repeated: p.repeated, verify: p.score != null && p.score >= 85, dismissed,
    judged: p.judged, judgeTokens: estimateTokens(p.text),
  };
}

/** Asks the judge about one prompt, unless it answered in the last 24 hours; its spend is tagged with `project` (BUD-16). */
export function judge(db              , session        , at        , now        , project         ) {
  const r = db.prepare("select s.intent, s.judged, s.judged_at, p.text from prompt_scores s join prompts p using (session, at) where s.session = ? and s.at = ? and s.at > ?").get(session, at, resetPoint(db).at)   
                                                                                                        ;
  if (!r?.text) throw new Error("No such prompt (it may have been reset).");
  if (r.judged && now - r.judged_at  < DAY) return { cached: true, at: r.judged_at , ...(JSON.parse(r.judged)          ) };
  // A judge that could not be run throws here, before anything is spent or recorded.
  const out = askJudge(r.text, r.intent);
  // Wit's own spend (BUD-2): an estimate at Haiku's list price, as the judge's cost was shown, recorded
  // as soon as the model has answered, whether or not the answer can be used. Its tokens (BUD-7) are the
  // same estimate: the rubric and prompt at about 4 characters a token in, plus the reply's allowance out.
  recordSpend({ at: now, part: "judge", usd: costOf("claude-haiku-4-5", { tokensIn: sentTokens(r.text), tokensOut: REPLY_TOKENS, tokensCached: 0 }), count: 1, tokens: estimateTokens(r.text), est: true, ...(project ? { project } : {}) });
  // An answer that can't be used throws here and is not cached: "try again" asks, and records, again.
  const j = parseJudged(out);
  db.prepare("update prompt_scores set judged = ?, judged_at = ? where session = ? and at = ?").run(JSON.stringify(j), now, session, at);
  return { cached: false, at: now, ...j };
}

/**
 * "This tip is wrong": the gap's skill counts 10% less from now on (never under 0.5×), the tip is
 * marked dismissed, and the change is logged with its reason, as the hook tuner logs its own.
 */
export function feedback(db              , session        , at        , skill        , now        ) {
  if (!(SKILLS                     ).includes(skill)) throw new Error(`No skill ${skill}`);
  const s = skill         ;
  const w = tuning(db);
  w[s] = Math.max(0.5, Math.round((w[s] ?? 1) * 0.9 * 100) / 100);
  setState(db, "weights", JSON.stringify(w));
  const dismissed = json          (getState(db, "dismissed"), []);
  setState(db, "dismissed", JSON.stringify([...new Set([...dismissed, `${session}:${at}`])].slice(-500)));
  const history = json                                                                 (getState(db, "history"), []);
  history.push({ at: now, skill: s, weight: w[s] , reason: `marked wrong on a prompt from ${new Date(at).toISOString().slice(0, 10)}` });
  setState(db, "history", JSON.stringify(history.slice(-50)));
  return { skill: s, weight: w[s], weights: w };
}

/**
 * Starts fresh: deletes every score, the Coach's tuning and, unless `forget` is false, the text of
 * every prompt so far. The watermark keeps a rebuild of the store from scoring them again.
 */
export function resetPrompts(db              , now        , opts                       = {}) {
  const forget = opts.forget !== false;
  forgetRecent(db);
  const scores = Number(db.prepare("delete from prompt_scores").run().changes);
  const texts = forget ? Number(db.prepare("update prompts set text = null where at <= ? and text is not null").run(now).changes) : 0;
  // Applied actions keep their backups: undo must still work after a fresh start.
  db.prepare("delete from coach_state where key != 'actions'").run();
  setState(db, "reset_at", String(now));
  setState(db, "forget", forget ? "1" : "0");
  return { resetAt: now, forget, scores, texts };
}
