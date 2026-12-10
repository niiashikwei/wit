/**
 * What changed, and when: one timeline of the toolset (things added, removed or updated between
 * snapshots), each tool's and product's first recorded use, the tuner's changes to the hooks, and
 * the practices switched on. Comparisons are anchored to these moments.
 */
import type { DatabaseSync } from "node:sqlite";
import { readSnapshots, type Snapshot } from "../collect/snapshots.ts";
import { PRODUCT_LABEL, type Family } from "../collect/products/port.ts";
import { readState, type PracticeState } from "../hooks/practices.ts";
import { loadTuning } from "../hooks/store.ts";

const DAY = 86_400_000;

export type TimelineKind = "added" | "updated" | "removed" | "first-use" | "tuned" | "practice-on";

export interface TimelineEvent {
  at: number;
  kind: TimelineKind;
  id: string;
  label: string;
  detail: string | null;
}

export interface TimelineInput {
  /** Oldest first. */
  snapshots: Snapshot[];
  firstUse: { at: number; id: string; label: string }[];
  /** The tuner's history: seconds since the epoch, the change and its reason. */
  tuning: { ts: number; change: string; reason?: string }[];
  practices: PracticeState;
}

/** Every change, newest first; the same change seen twice on one day is one event. */
export function timeline(x: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const push = (at: number, kind: TimelineKind, id: string, label: string, detail: string | null = null) => events.push({ at, kind, id, label, detail });
  for (let n = 1; n < x.snapshots.length; n++) {
    const before = new Map(x.snapshots[n - 1]!.items.map((i) => [i.id, i]));
    const after = new Map(x.snapshots[n]!.items.map((i) => [i.id, i]));
    const at = x.snapshots[n]!.at;
    for (const [id, i] of after) {
      const was = before.get(id);
      if (!was) push(at, "added", id, i.label, i.version);
      else if (was.version !== i.version) push(at, "updated", id, i.label, `${was.version ?? "?"} → ${i.version ?? "?"}`);
    }
    for (const [id, i] of before) if (!after.has(id)) push(at, "removed", id, i.label);
  }
  for (const f of x.firstUse) push(f.at, "first-use", f.id, f.label);
  for (const t of x.tuning) push(t.ts * 1000, "tuned", `tune:${t.change.split(":")[0]}`, t.change, t.reason ?? null);
  for (const [id, s] of Object.entries(x.practices)) if (s.since) push(s.since, "practice-on", `practice:${id}`, id);
  const unique = new Map<string, TimelineEvent>();
  for (const e of events) {
    const key = `${e.kind}|${e.id}|${e.label}|${Math.floor(e.at / DAY)}`;
    if (!unique.has(key)) unique.set(key, e);
  }
  return [...unique.values()].sort((a, b) => b.at - a.at || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** When each skill, agent, MCP server and AI product was first used, from what the store recorded. */
export function firstUse(db: DatabaseSync): { at: number; id: string; label: string }[] {
  const runs = db.prepare(`
    select kind, case when kind = 'tool' then substr(name, 6, instr(substr(name, 6), '__') - 1) else name end as name, min(started_at) as at
    from runs where kind in ('skill', 'agent') or (kind = 'tool' and name like 'mcp\\_\\_%\\_\\_%' escape '\\')
    group by 1, 2`).all() as { kind: string; name: string; at: number }[];
  const products = db.prepare("select product, min(at) as at from usage group by product").all() as { product: Family; at: number }[];
  return [
    ...runs.map((r) => ({ at: r.at, id: `${r.kind === "tool" ? "mcp" : r.kind}:${r.name}`, label: r.name })),
    ...products.map((p) => ({ at: p.at, id: `product:${p.product}`, label: PRODUCT_LABEL[p.product] ?? p.product })),
  ];
}

/** The whole timeline for a project's store, with the tuner's and the practices' own records. */
export function whatChanged(db: DatabaseSync): TimelineEvent[] {
  const history = loadTuning().history;
  return timeline({ snapshots: readSnapshots(db), firstUse: firstUse(db), tuning: Array.isArray(history) ? history : [], practices: readState() });
}
