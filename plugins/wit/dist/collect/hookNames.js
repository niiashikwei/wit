/**
 * Names for hook runs Claude Code records only by their place among the event's hooks ("command
 * hook 3", mostly in subagents' transcripts). The parser keeps that place and the timeout as the
 * run's trigger (hookPlaceholder.ts); after each ingest such runs are named by the script at that
 * place, and merged into the hook timing log's record of the same run when it has one.
 */
                                                
import { stmt } from "../core/store.js";
                                               
import { parsePlaceholder } from "./hookPlaceholder.js";

/**
 * The script a numbered hook is: the hook at that place in the event's hooks when it runs for this
 * tool and its timeout agrees, else the one hook for this tool with that timeout. Null when
 * nothing, or more than one, fits.
 */
export function resolveHookName(event        , trigger               , order                            )                {
  const p = parsePlaceholder(trigger);
  if (!p) return null;
  const [ev, tool] = event.split(":")                                ;
  const list = order[ev] ?? [];
  const fits = (h          ) => {
    if (!tool || !h.matcher || h.matcher === "*") return true;
    try {
      return new RegExp(`^(?:${h.matcher})$`).test(tool);
    } catch {
      return h.matcher === tool;
    }
  };
  const at = list[p.n - 1];
  if (at && fits(at) && (p.timeoutMs == null || at.timeoutMs == null || at.timeoutMs === p.timeoutMs)) return at.name;
  if (p.timeoutMs == null) return null;
  const names = new Set(list.filter((h) => fits(h) && h.timeoutMs === p.timeoutMs).map((h) => h.name));
  return names.size === 1 ? [...names][0]  : null;
}

/** The id a named run has: the timing log's for a tool call, so the two records are one run. */
export const targetId = (run                                                            , name        ) =>
  run.tool_use_id ? `hook:${run.tool_use_id}:${run.detail}:${name}` : `${run.id}:${name}`;

/** One run's outcome from its two records: a block stays a block; Claude Code giving up wins over the rest. */
export const mergeOutcome = (kept        , numbered        ) =>
  kept === "block" ? kept : numbered === "cancelled" ? numbered : kept;

/**
 * Names every run still recorded only by its place (the index runs_placeholder finds them), with
 * the hook order read only when there are some. Runs nothing fits stay as they are, and are tried
 * again next time, when the hooks may be set up differently.
 */
export function resolvePlaceholders(db              , order                                  ) {
  const rows = stmt(db, "select id, detail, trigger, tool_use_id, outcome from runs where kind = 'hook' and name = detail and trigger like 'command hook %'").all()     
                                                                                             
     ;
  if (!rows.length) return;
  const hooks = order();
  for (const row of rows) {
    const name = resolveHookName(row.detail, row.trigger, hooks);
    if (!name) continue;
    const target = targetId(row, name);
    const kept = stmt(db, "select outcome from runs where id = ?").get(target)                                   ;
    if (kept) {
      stmt(db, "update runs set outcome = ? where id = ?").run(mergeOutcome(kept.outcome, row.outcome), target);
      stmt(db, "delete from runs where id = ?").run(row.id);
    } else stmt(db, "update runs set id = ?, name = ? where id = ?").run(target, name, row.id);
  }
}
