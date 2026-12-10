/**
 * The practice switches (PRAC-2): which working practices are on, and the record of every switch.
 * The router keeps its own flag and settings hook (ROUTE-9), so switching it hands over to
 * `setRouter`; every other practice is a line in practices/state.json that the prompt hook reads.
 */
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { practicesReport } from "../analyze/practices.ts";
import { PRACTICES, practiceById, practicesDir, readState, type Practice } from "../hooks/practices.ts";
import { isEnabled, setRouter } from "./router.ts";

export interface PracticeRow extends Practice {
  on: boolean;
  since: number | null;
}

/** Every practice with whether it is on (the router's switch is its own flag) and since when. */
export function practiceRows(): PracticeRow[] {
  const state = readState();
  return PRACTICES.map((p) => ({
    ...p,
    on: p.id === "router" ? isEnabled() : p.id in state,
    since: state[p.id]?.since ?? null,
  }));
}

/** Switches a practice on or off and records it; returns the new state. Throws on an unknown id. */
export function setPractice(id: string, on: boolean, now: number) {
  const p = practiceById(id);
  if (!p) throw new Error(`Unknown practice "${id}". Known: ${PRACTICES.map((x) => x.id).join(", ")}.`);
  if (p.id === "router") {
    const was = isEnabled();
    return { id, on: setRouter(on, now).enabled, changed: was !== on };
  }
  const state = readState();
  const changed = (id in state) !== on;
  if (changed) {
    if (on) state[id] = { on: true, since: Math.floor(now / 1000) };
    else delete state[id];
    mkdirSync(practicesDir(), { recursive: true });
    // Written beside and renamed over, so the prompt hook never reads half a file.
    const file = join(practicesDir(), "state.json");
    writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(state, null, 1));
    renameSync(`${file}.${process.pid}.tmp`, file);
    appendFileSync(join(practicesDir(), "history.jsonl"), JSON.stringify({ ts: Math.floor(now / 1000), id, on }) + "\n");
  }
  return { id, on, changed };
}

/** Switches every practice, the router included. A practice that can't be switched is reported and the rest still go. */
export function setAllPractices(on: boolean, now: number) {
  const errors: { id: string; message: string }[] = [];
  let changed = 0;
  for (const p of PRACTICES) {
    try {
      if (setPractice(p.id, on, now).changed) changed++;
    } catch (e) {
      errors.push({ id: p.id, message: (e as Error).message });
    }
  }
  return { on, changed, errors };
}

/** The recorded switches, oldest first; broken lines are skipped. */
export function readHistory(): { ts: number; id: string; on: boolean }[] {
  let text = "";
  try {
    text = readFileSync(join(practicesDir(), "history.jsonl"), "utf8");
  } catch {
    return [];
  }
  const out: { ts: number; id: string; on: boolean }[] = [];
  for (const line of text.split("\n")) {
    try {
      const r = JSON.parse(line);
      if (typeof r.ts === "number" && typeof r.id === "string" && typeof r.on === "boolean") out.push(r);
    } catch {
      /* a partial or blank line */
    }
  }
  return out;
}

const VERDICT: Record<string, string> = { helping: "Helping", hurting: "Hurting", none: "No clear difference" };

/** The text `wit practices` prints: one line per practice with its switch, arm counts and verdict. */
export function practicesSummary(r: ReturnType<typeof practicesReport>): string {
  const head = `${r.on} of ${r.total} practices on${r.adherence === null ? "" : `, adherence ${r.adherence}%`}, gain so far $${r.gain.usd.toFixed(2)} (each task counted once).`;
  const lines = r.cards.map((c) => {
    const verdict = c.verdict === "early" ? `too early (${c.sWithout} of ${c.neededSessions} sessions without)` : VERDICT[c.verdict];
    const arms = c.state === "counterfactual" ? "no holdout: see `wit router` for what each prompt would have cost" : `with ${c.nWith} tasks in ${c.sWith} sessions · without ${c.nWithout} in ${c.sWithout} · ${verdict}`;
    return `${c.on ? "[on] " : "[off]"} ${c.id.padEnd(12)} ${arms}`;
  });
  return [head, ...lines].join("\n");
}
