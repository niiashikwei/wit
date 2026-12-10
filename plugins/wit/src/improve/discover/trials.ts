/**
 * Trials (TRIAL-1..3): you start one for a tool Discover suggests, install it yourself, and Wit
 * finds the moment it arrived on the timeline (added, or first used) and compares your sessions
 * since then with the same span before, through the one compare engine. It's ready after 14 days,
 * or sooner once each side has 5 sessions; you end it with your decision. Kept in Wit's data home.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { witHome } from "../../core/paths.ts";
import type { TimelineEvent } from "../../analyze/timeline.ts";
import { comparePeriods } from "../compare.ts";
import type { Listing } from "./listing.ts";

const DAY = 86_400_000;
export const TRIAL_DAYS = 14;
export const MIN_SESSIONS = 5;

export interface Trial {
  id: number;
  root: string;
  listing: string;
  name: string;
  toolId: string | null;
  startedAt: number;
  endedAt: number | null;
  decision: "keep" | "revert" | null;
}

const trialsFile = () => join(witHome(), "trials.json");

export function readTrials(): Trial[] {
  try {
    const t = JSON.parse(readFileSync(trialsFile(), "utf8"));
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
}
const save = (t: Trial[]) => (mkdirSync(witHome(), { recursive: true }), writeFileSync(trialsFile(), JSON.stringify(t, null, 2)));

/** Starts a trial of a listing in a project; one already open for it is returned as is. */
export function startTrial(root: string, l: Listing, now: number): Trial {
  const all = readTrials();
  const open = all.find((t) => t.root === root && t.listing === l.id && t.endedAt === null);
  if (open) return open;
  const t: Trial = { id: Math.max(0, ...all.map((x) => x.id)) + 1, root, listing: l.id, name: l.name, toolId: l.toolId, startedAt: now, endedAt: null, decision: null };
  save([...all, t]);
  return t;
}

export function endTrial(id: number, decision: unknown, now: number): Trial {
  if (decision !== "keep" && decision !== "revert") throw new Error("The decision is keep or revert.");
  const all = readTrials();
  const t = all.find((x) => x.id === id && x.endedAt === null);
  if (!t) throw new Error(`No open trial #${id}.`);
  Object.assign(t, { endedAt: now, decision });
  save(all);
  return t;
}

export interface TrialView extends Trial {
  status: "waiting" | "running" | "ready" | "ended";
  /** The timeline's moment it arrived. */
  arrived: { id: string; label: string; at: number } | null;
  sessions: { before: number; since: number };
  verdict: { advice: "keep" | "revert" | "inconclusive"; label: string; headline: string } | null;
}

/** Where a trial stands: waiting for the tool to show up, running, ready with a verdict, or ended. */
export function trialView(t: Trial, db: DatabaseSync, events: TimelineEvent[], now: number): TrialView {
  const base = { ...t, arrived: null, sessions: { before: 0, since: 0 }, verdict: null };
  if (t.endedAt !== null) return { ...base, status: "ended" };
  const arrivals = events.filter((e) => (e.kind === "added" || e.kind === "first-use") && e.at >= t.startedAt).sort((a, b) => a.at - b.at);
  const e = arrivals.find((x) => x.id === t.toolId) ?? arrivals.find((x) => x.kind === "added");
  if (!e) return { ...base, status: "waiting" };
  const span = Math.max(TRIAL_DAYS * DAY, now - e.at);
  const c = comparePeriods(db, e.at, e.at - span, now);
  const arrived = { id: e.id, label: e.label, at: e.at };
  const sessions = { before: c.unitsA, since: c.unitsB };
  if (now - e.at < TRIAL_DAYS * DAY && (c.unitsA < MIN_SESSIONS || c.unitsB < MIN_SESSIONS)) return { ...base, arrived, sessions, status: "running" };
  const advice = c.verdict === "helping" ? "keep" : c.verdict === "hurting" ? "revert" : "inconclusive";
  const headline = c.mixed ? `Mixed: better on ${c.gains.join(", ")}; worse on ${c.losses.join(", ")}.` : advice === "inconclusive" ? "No measurable difference: keep it only if it helps in ways Wit can't see." : `${c.label} since it arrived (${[...c.gains, ...c.losses].join(", ")}).`;
  return { ...base, arrived, sessions, status: "ready", verdict: { advice, label: c.label, headline } };
}
