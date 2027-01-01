/**
 * The measures Targets are scored from (TARGET-2), for one window: TDD episodes from the
 * sessions, SOLID proxies and AI test-touch from git, cache, spend, cost per prompt and tool errors
 * from usage. Spend counts priced usage only: an unpriced reply is never $0.
 */
import type { DatabaseSync } from "node:sqlite";
import { isPriced, priceTotal } from "../core/pricing.ts";
import { storeMemo } from "../core/memo.ts";
import { loadProfile, type Measures, scoreTargets, type TargetScore } from "../core/targets.ts";
import { type DesignHistory, designHistory, designIn } from "./design.ts";
import { measure } from "./practices.ts";
import { tddSummary, type TddStats } from "./tdd.ts";

const DAY = 86_400_000;
const n = Number;

/** The measures over [from, to]; `design` is the history of changes the SOLID proxies read, which any window can share (read once a report). */
export function measures(db: DatabaseSync, root: string, from: number, to: number, tdd: { at: number; tdd?: TddStats }[], design: DesignHistory = designHistory(db, root)): Measures {
  const ai = db.prepare("select count(*) as all_, sum(case when tests > 0 then 1 else 0 end) as tested from commits where ai = 1 and is_merge = 0 and at >= ? and at <= ?").get(from, to) as { all_: number; tested: number | null };
  const usage = db.prepare("select model, tokens_in as tokensIn, tokens_out as tokensOut, tokens_cached as tokensCached, tokens_write as tokensWrite, tokens_write_1h as tokensWrite1h from usage where at >= ? and at <= ?").all(from, to) as unknown as { model: string | null; tokensIn: number; tokensOut: number; tokensCached: number; tokensWrite: number; tokensWrite1h: number }[];
  const input = usage.reduce((s, u) => s + u.tokensIn + u.tokensCached, 0);
  const price = priceTotal(usage);
  // No data only when no reply has a price: `price.unpriced` counts tokens, not replies, so it cannot say.
  const spend = usage.some((u) => isPriced(u.model)) ? price.usd : null;
  const prompts = n((db.prepare("select count(*) as c from prompts where at >= ? and at <= ?").get(from, to) as { c: number }).c);
  const calls = db.prepare("select sum(case when outcome = 'error' then 1 else 0 end) as e, count(*) as c from runs where kind = 'tool' and outcome in ('ok', 'error') and started_at >= ? and started_at <= ?").get(from, to) as { e: number | null; c: number };
  return {
    tdd: tddSummary(tdd.filter((t) => t.at >= from && t.at <= to && t.tdd).map((t) => t.tdd!)),
    design: designIn(design, from, to),
    testTouchAi: ai.all_ ? n(ai.tested) / ai.all_ : null,
    cacheHit: input ? usage.reduce((s, u) => s + u.tokensCached, 0) / input : null,
    spend,
    days: Math.round((to - from) / DAY),
    costPerPrompt: spend !== null && prompts ? spend / prompts : null,
    toolErrorRate: calls.c ? n(calls.e) / calls.c : null,
  };
}

/** Your targets over the last `days`, each with its value the window before. */
export function targetsReport(db: DatabaseSync, root: string, now: number, days = 30, profile = loadProfile(root)): TargetScore & { days: number; sentence: string } {
  const { tasks, per } = measure(db, now, root);
  const tdd = tasks.map((t) => ({ at: t.at, tdd: per.get(t.id)!.tdd }));
  const w = days * DAY;
  // Both windows from one read of the history of changes: on a big project, its rows and each file's size today are most of the report.
  const design = designHistory(db, root);
  const r = scoreTargets(profile, measures(db, root, now - w, now, tdd, design), measures(db, root, now - 2 * w, now - w, tdd, design));
  const sentence = r.measured ? `${r.met} of ${r.measured} targets met${r.measured < r.total ? ` (${r.total - r.measured} not measured yet)` : ""}.` : "No target has data yet.";
  return { ...r, days, sentence };
}

/** Kept for the same window as the server's answers (PERF-5). */
const TARGETS_KEPT_MS = 10_000;
const kept = storeMemo<ReturnType<typeof targetsReport>>(TARGETS_KEPT_MS);

/**
 * The targets report, worked out once for answers asked together (PERF-5): a range change asks
 * Overview and health at once, and both score the same targets. Your targets are part of the key,
 * so an edited goals.yml counts at once; new data in the store works it out again.
 */
export function keptTargets(db: DatabaseSync, root: string, now: number, days = 30): ReturnType<typeof targetsReport> {
  const profile = loadProfile(root);
  // Scored with the profile the key names: goals.yml read once.
  return kept(db, JSON.stringify([root, days, profile]), now, () => targetsReport(db, root, now, days, profile));
}

/** How often the kept targets report was worked out. */
export const targetsWorkedOut = () => kept.computed;
