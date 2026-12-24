/**
 * History's overlay key (§6): `inputs_version`, a hash of what the per-request overlay reads beyond the
 * fold's spans. It moves when they do and never otherwise, so an answer keyed by it is re-read exactly
 * when its evidence, markers or mutes may have changed.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getMeta, OVERLAY_SEQ } from "../../core/store.ts";
import { resetPoint } from "../coach.ts";

const max = (db: DatabaseSync, sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0;

/**
 * The version of what the overlay reads: the main store's `overlay:seq` (raised in the same
 * transaction by every writer of the tables it reads), the Coach's reset point (COACH-7: a new time on
 * every reset, kept across store rebuilds), and, from `history` when given, its newest replay run and
 * finding event. Nothing from runs, usage or prompts, so transcript lines never move it.
 */
export function inputsVersion(store: DatabaseSync, history: DatabaseSync | null): string {
  const parts = [getMeta(store, OVERLAY_SEQ) ?? "0", resetPoint(store).at, history ? max(history, "select max(seq) as n from replay_runs") : 0, history ? max(history, "select max(rowid) as n from finding_events") : 0];
  return createHash("sha1").update(parts.join(":")).digest("hex").slice(0, 16);
}
