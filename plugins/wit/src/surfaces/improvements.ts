/**
 * The ranked improvements and what feeds them (model fit, idle AI products), as a module of their
 * own: the Overview, Discover and the Actions all read them, and Discover must not import api.ts
 * (which lists Discover's tools) to get them.
 */
import { coverage, items, overview, type Scope, since, tokens, toolsTable } from "../analyze/metrics.ts";
import { contextBySession } from "../analyze/quality.ts";
import { levers } from "../analyze/levers.ts";
import { localPipeline, reviewers, waitedOnYou } from "../analyze/flow.ts";
import { ciView } from "../analyze/ci.ts";
import { learnFromCorrections, modelCuts } from "../analyze/coach.ts";
import { fitAll, modelFitReport } from "../analyze/modelFit.ts";
import { buildTasks } from "../analyze/tasks.ts";
import { byProduct } from "../analyze/products.ts";
import { agentDefs, defFor } from "../collect/agentDefs.ts";
import { detectProducts } from "../collect/inventory.ts";
import { budgetStatus } from "../core/budget.ts";
import { storeMemo } from "../core/memo.ts";
import { rank } from "../improve/improvements.ts";
import type { Project } from "./project.ts";

/** Kept for the same window as the server's answers (PERF-5), as the targets report is. */
const JUDGED_KEPT_MS = 10_000;
const kept = storeMemo<ReturnType<typeof fitAll>>(JUDGED_KEPT_MS);
/** How often the tasks were judged (for tests, as targetsWorkedOut). */
export const judgedWorkedOut = () => kept.computed;

/**
 * Every task of the last 30 days judged, with the demand cuts learned for this user (and learning from corrected
 * downgrades). Worked out once for answers asked together (PERF-5): model fit, improvements, the actions and the
 * briefing, which asks all three, each judge the same tasks; new data in the store works it out again.
 */
export function judgedTasks(p: Project, now: number) {
  return kept(p.db, "30d", now, () => {
    const tasks = buildTasks(p.db, { range: "30d" }, now);
    const cuts = learnFromCorrections(p.db, fitAll(tasks, modelCuts(p.db)));
    return fitAll(tasks, cuts);
  });
}

/** Model fit over the last 30 days of tasks (its score and avoidable spend cover the last 14), each agent with its configured model. */
export function modelFit(p: Project, now: number) {
  const r = modelFitReport(judgedTasks(p, now), now);
  const defs = agentDefs(p.root);
  return {
    ...r,
    agents: r.agents.map((a) => {
      const d = defFor(defs, a.type);
      return { ...a, configured: d ? (d.model ?? "inherit") : null, definedIn: d?.scope ?? "built-in" };
    }),
  };
}

/** The ranked improvements, always over the last 7 days so the list stays steady while you filter. */
export function improvements(p: Project, now: number) {
  const scope: Scope = { range: "7d" };
  const { db, def } = p;
  const o = overview(db, scope, now, def.skills);
  const first =
    (db.prepare("select min(started_at) as t from runs").get() as { t: number | null }).t ?? now;
  const last = (
    db
      .prepare("select max(started_at) as t from runs where session not like '%/agent-%'")
      .get() as { t: number | null }
  ).t;
  return rank({
    weeks: Math.min(1, (now - Math.max(first, since("7d", now))) / (7 * 86_400_000)),
    now,
    hooks: items(db, "hook", scope, now) as never,
    rules: items(db, "rule", scope, now) as never,
    skills: items(db, "skill", scope, now, def.skills) as never,
    agents: items(db, "agent", scope, now) as never,
    tools: toolsTable(db, scope, now) as never,
    kpis: o.kpis,
    defined: def,
    coverage: coverage(db, now, def).rows,
    tokens: tokens(db, scope, now, def) as never,
    sessions: contextBySession(db, since("7d", now), now),
    waiting: waitedOnYou(db, since("7d", now), now),
    pipeline: localPipeline(db, since("7d", now), now),
    reviewers: reviewers(db, since("7d", now), now),
    levers: levers(db, since("7d", now), now),
    ci: ciView(db, "7d", now, p.cfg.ciStages).bottlenecks,
    modelFit: modelFit(p, now).patterns,
    lastActivity: last,
    timingSince: o.kpis.timingSince,
    budget: budgetStatus(now),
    idleProducts: idleProducts(p, now),
  });
}

/** AI products set up in the project itself with no session in the last 30 days. */
export function idleProducts(p: Project, now: number) {
  const active = new Set(byProduct(p.db, now - 30 * 86_400_000, now).map((a) => a.family));
  return detectProducts(p.root).filter((f) => f.scope === "project" && !active.has(f.family));
}
