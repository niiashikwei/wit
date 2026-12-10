/**
 * The toolset over time: what was set up (hooks, skills, agents and AI products, each with where it
 * applies) is snapshotted on each refresh when it differs from the last snapshot. Snapshots live in
 * the store's `inventory_snapshots`, which a store rebuild keeps: they can't be read again from
 * anywhere. The timeline (analyze/timeline.ts) diffs them into what changed.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Defined, ProductFound } from "./inventory.ts";

/** One thing set up, at one moment. */
export interface ToolItem {
  /** "hook:x", "skill:x", "agent:x", "product:codex". */
  id: string;
  label: string;
  scope: string;
  version: string | null;
}

export interface Snapshot {
  at: number;
  items: ToolItem[];
}

/** Everything set up, in a stable order. */
export function toolset(def: Defined, products: ProductFound[]): ToolItem[] {
  const where = def.where ?? {};
  const items: ToolItem[] = [];
  for (const [kind, names] of [["hook", def.hooks], ["skill", def.skills], ["agent", def.agents]] as const)
    for (const n of names) items.push({ id: `${kind}:${n}`, label: n, scope: where[`${kind}:${n}`] ?? "project", version: null });
  for (const p of products) items.push({ id: `product:${p.family}`, label: p.label, scope: p.scope, version: null });
  return items.sort((a, b) => a.id.localeCompare(b.id));
}

/** Every snapshot, oldest first. */
export function readSnapshots(db: DatabaseSync): Snapshot[] {
  return (db.prepare("select at, items from inventory_snapshots order by at").all() as { at: number; items: string }[]).map((r) => ({ at: r.at, items: JSON.parse(r.items) }));
}

/** Records the toolset if it differs from the last snapshot; says whether it did. */
export function recordSnapshot(db: DatabaseSync, at: number, items: ToolItem[]): boolean {
  const json = JSON.stringify(items);
  const last = db.prepare("select items from inventory_snapshots order by at desc limit 1").get() as { items: string } | undefined;
  if (last?.items === json) return false;
  db.prepare("insert or replace into inventory_snapshots (at, items) values (?, ?)").run(at, json);
  return true;
}
