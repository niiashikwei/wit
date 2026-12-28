/**
 * What Wit has cost this project (BUD-13..17), as wit_overhead answers it: its own spend lines
 * tagged for this project (the untagged ones apart), its tool results read in this project's
 * sessions counted from Claude Code's usage, and since the project began from the kept closed days
 * plus the reads since the last of them, so the chip never reads the whole history.
 */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { keepDays } from "../analyze/keptDays.ts";
import { mostUsedModel, witReads } from "../analyze/witReads.ts";
import { overhead, readSpend, WINDOWS } from "../core/budget.ts";
import { claudeHome, slug } from "../core/paths.ts";
import type { Project } from "./project.ts";

/** How many days Claude Code keeps transcripts: `cleanupPeriodDays` in its settings, else 30. */
export function cleanupDays(): number {
  try {
    const n = JSON.parse(readFileSync(join(claudeHome(), "settings.json"), "utf8"))?.cleanupPeriodDays;
    return typeof n === "number" && n > 0 ? n : 30;
  } catch {
    return 30;
  }
}

/** The store's keep-before-drop step (openStore's `beforeDrop`): its reads into the kept days, at the clock's now, with Claude Code's cleanup age. */
export const keepBeforeDrop = (db: DatabaseSync, project: string): void => void keepDays(db, project, Date.now(), cleanupDays());

export function witCost(p: Project, now: number) {
  const project = slug(p.root);
  const kept = keepDays(p.db, project, now, cleanupDays());
  // The reads the windows need: the last 30 days, and since start's tail when it reaches back further.
  const reads = witReads(p.db, Math.min(now - WINDOWS.month, kept.tailFrom), now);
  const o = overhead(now, readSpend(), reads, mostUsedModel(p.db, now - WINDOWS.month, now), { project, start: kept.start, partial: kept.partial, closed: kept.closed, tailFrom: kept.tailFrom });
  return { ...o, name: basename(p.root) };
}
