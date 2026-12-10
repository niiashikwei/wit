/**
 * Recommendations (DISC-1): what to remove, keep, reconsider, switch to or try, each with the
 * evidence behind it (graded A measured here … D claims only), how far to trust a tool not yet
 * used, what switching takes and how to undo it, and what it's worth a month. Ranked by evidence
 * first, then value, trust and effort. Wit installs and removes nothing: it shows the steps.
 */
import type { comparePeriods } from "../compare.ts";
import { EFFORTS, type Effort, effortOf, evidence, type Grade, gradeListing, GRADES, matchScore, type Trust, trustOf } from "./judge.ts";
import type { Listing } from "./listing.ts";
import type { Need } from "./needs.ts";

/** A side-by-side of B against A, as the compare engine gives it. */
export type Compared = ReturnType<typeof comparePeriods>;
export type Kind = "remove" | "keep" | "reconsider" | "switch" | "try";

export interface ListingView {
  id: string;
  kind: Listing["kind"];
  name: string;
  summary: string;
  publisher: string | null;
  repository: string | null;
  homepage: string | null;
  sources: string[];
  downloadsMonthly: number | null;
  stars: number | null;
  updatedAt: number | null;
}

export interface Recommendation {
  id: string;
  rank: number;
  kind: Kind;
  title: string;
  why: string;
  need: string | null;
  toolId: string | null;
  listing: ListingView | null;
  evidence: { grade: Grade; label: string; basis: string };
  /** For a tool from the market; null for what's already here. */
  trust: Trust | null;
  switching: { effort: Effort; label: string; steps: string[]; undo: string[] };
  /** Dollars a month, with a range; null when it can't be told yet. */
  value: { monthly: number | null; low: number | null; high: number | null; basis: string };
  /** An open trial of it. */
  trial: number | null;
}

export interface RecommendInput {
  now: number;
  days: number;
  /** Prompts a month at the range's pace, to turn a cost per prompt into dollars a month. */
  promptsPerMonth: number;
  /** Set up here and idle: what to take out. */
  idle: { id: string; title: string; why: string; steps: string[] }[];
  /** Tools added or first used in the range, each compared before and after that moment. */
  tools: { id: string; label: string; compared: Compared }[];
  /** Each other product against the busiest one (B is the other). */
  products: { family: string; label: string; main: string; compared: Compared }[];
  needs: Need[];
  listings: Listing[];
  installed: Set<string>;
  trials: { id: number; listing: string; toolId: string | null; endedAt: number | null }[];
}

export const MAX_TRIES = 8;
export const TRIES_PER_NEED = 2;

export const view = (l: Listing): ListingView => ({
  id: l.id, kind: l.kind, name: l.name, summary: l.summary, publisher: l.publisher, repository: l.repository, homepage: l.homepage, sources: l.sources,
  downloadsMonthly: l.signals.downloadsMonthly, stars: l.signals.stars, updatedAt: l.signals.updatedAt,
});

const switching = (effort: Effort, steps: string[], undo: string[]) => ({ effort, label: EFFORTS.find((e) => e.id === effort)!.label, steps, undo });
const cents = (n: number) => Math.round(n * 100) / 100;

/** What a comparison's cost per prompt is worth a month: `sign` 1 when acting takes B's rates, -1 when it gives them up. */
export function worth(c: Compared, sign: 1 | -1, promptsPerMonth: number) {
  const m = c.metrics.find((x) => x.id === "costPerPrompt")!;
  if (m.delta === null || !promptsPerMonth) return { monthly: null, low: null, high: null };
  const monthly = cents(-sign * m.delta * promptsPerMonth);
  if (m.lo === null || m.hi === null) return { monthly, low: monthly, high: monthly };
  const ends = [-sign * m.lo * promptsPerMonth, -sign * m.hi * promptsPerMonth].map(cents);
  return { monthly, low: Math.min(...ends), high: Math.max(...ends) };
}

/** The tools (not AI products: those are compared, not tried) that fit a need and aren't installed, best fit first, then trust, downloads, stars and name. */
export function candidates(need: Need, listings: Listing[], installed: Set<string>, now: number): Listing[] {
  return listings
    .filter((l) => l.kind !== "product" && !(l.toolId && installed.has(l.toolId)))
    .map((l) => ({ l, score: matchScore(l, need.terms), trust: trustOf(l, now).score }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.trust - a.trust || (b.l.signals.downloadsMonthly ?? 0) - (a.l.signals.downloadsMonthly ?? 0) || (b.l.signals.stars ?? 0) - (a.l.signals.stars ?? 0) || a.l.name.localeCompare(b.l.name))
    .map((x) => x.l);
}

type Draft = Omit<Recommendation, "rank">;

function own(x: RecommendInput, byTool: Map<string, Listing>): Draft[] {
  const out: Draft[] = [];
  const trialled = new Set(x.trials.filter((t) => t.endedAt === null).map((t) => t.toolId));
  const measured = (basis: string) => evidence("A", basis);
  for (const i of x.idle)
    out.push({
      id: `remove:${i.id}`, kind: "remove", title: i.title, why: i.why, need: null, toolId: null, listing: null,
      evidence: measured(`Not used in the last ${x.days} days.`), trust: null,
      switching: switching("minute", i.steps, ["Git keeps what you take out: restore it from history."]),
      value: { monthly: null, low: null, high: null, basis: "Less standing context on every turn; not priced." }, trial: null,
    });
  for (const t of x.tools) {
    if (trialled.has(t.id)) continue;
    const c = t.compared;
    const keep = c.verdict === "helping";
    if (!keep && c.verdict !== "hurting" && !c.mixed) continue;
    const l = byTool.get(t.id);
    out.push({
      id: `${keep ? "keep" : "reconsider"}:${t.id}`, kind: keep ? "keep" : "reconsider", title: `${keep ? "Keep" : "Reconsider"} ${t.label}`,
      why: `Since it arrived: ${c.label}${c.mixed ? ` (better on ${c.gains.join(", ")}; worse on ${c.losses.join(", ")})` : ""}.`, need: null, toolId: t.id, listing: l ? view(l) : null,
      evidence: measured(`Compared over ${c.unitsA + c.unitsB} sessions: ${c.unitsA} before it, ${c.unitsB} since.`), trust: null,
      switching: keep ? switching("minute", [], []) : switching("minute", l?.uninstall.length ? l.uninstall : [`Take ${t.label} out of where it's set up`], l?.install ?? []),
      value: { ...worth(c, keep ? 1 : -1, x.promptsPerMonth), basis: keep ? "What its sessions save a month against those before it, at this range's pace." : "What dropping it would save a month, at this range's pace." },
      trial: null,
    });
  }
  for (const p of x.products) {
    const c = p.compared;
    if (c.verdict !== "helping" && !c.mixed) continue;
    const l = byTool.get(`product:${p.family}`);
    out.push({
      id: `switch:${p.family}`, kind: "switch", title: `Move more work to ${p.label}`, why: `Against ${p.main}: ${c.label}${c.mixed ? ` (better on ${c.gains.join(", ")}; worse on ${c.losses.join(", ")})` : ""}.`,
      need: null, toolId: `product:${p.family}`, listing: l ? view(l) : null,
      evidence: measured(`Compared over ${c.unitsA + c.unitsB} sessions in the last ${x.days} days: ${c.unitsA} in ${p.main}, ${c.unitsB} in ${p.label}.`), trust: null,
      switching: switching("day", [`Use ${p.label} for more of this project's work`], [`Go back to ${p.main}`]),
      value: { ...worth(c, 1, x.promptsPerMonth), basis: `What it would save a month if all your prompts cost what they do in ${p.label}.` },
      trial: null,
    });
  }
  return out;
}

function tries(x: RecommendInput): Draft[] {
  const out: Draft[] = [];
  const seen = new Set<string>();
  for (const need of x.needs)
    for (const l of candidates(need, x.listings, x.installed, x.now).slice(0, TRIES_PER_NEED)) {
      if (seen.has(l.id) || out.length >= MAX_TRIES) continue;
      seen.add(l.id);
      out.push({
        id: `try:${l.id}`, kind: "try", title: `Try ${l.name}`, why: need.evidence, need: need.id, toolId: l.toolId, listing: view(l), evidence: gradeListing(l, x.now), trust: trustOf(l, x.now),
        switching: switching(effortOf(l), l.install, l.uninstall),
        value: { monthly: null, low: null, high: null, basis: "Not known until you trial it: Wit compares your sessions before and after it arrives." },
        trial: x.trials.find((t) => t.listing === l.id && t.endedAt === null)?.id ?? null,
      });
    }
  return out;
}

const ORDER = Object.fromEntries(GRADES.map((g, i) => [g.grade, i]));
const hours = (e: Effort) => EFFORTS.find((x) => x.id === e)!.hours;

export function rank(recs: Draft[]): Recommendation[] {
  const value = (r: Draft) => r.value.monthly ?? r.value.high ?? -Infinity;
  return [...recs]
    .sort((a, b) => ORDER[a.evidence.grade]! - ORDER[b.evidence.grade]! || value(b) - value(a) || (b.trust?.score ?? 100) - (a.trust?.score ?? 100) || hours(a.switching.effort) - hours(b.switching.effort) || a.title.localeCompare(b.title))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export function recommend(x: RecommendInput): Recommendation[] {
  const byTool = new Map(x.listings.filter((l) => l.toolId).map((l) => [l.toolId!, l]));
  return rank([...own(x, byTool), ...tries(x)]);
}
