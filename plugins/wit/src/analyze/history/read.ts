/**
 * What one History read decides (ARCH-32, §6), as pure functions of what the surface read: why a
 * history.db can't answer yet (one of REASONS, with how soon to ask again), the frame every answer
 * carries, the range as echoed, and the requests the read records (Tier 2 intent only when it changes
 * something; a priority request for each flag named while its blame is bounded short of the horizon).
 * The surface (surfaces/evolution.ts) does the reading and the writing.
 */
import { type FillRecord, failedReason } from "../../collect/fillBlocked.ts";
import type { HistoryState } from "../../core/history.ts";
import type { Frame, Head, RangeEcho } from "./evolution.ts";
import { NO_HEAD, NO_RANGE } from "./evolution.ts";
import type { Readiness } from "./readiness.ts";
import type { Resolved } from "./refs.ts";
import { labelOf } from "./summary.ts";

export type Blocked = { reason: string; retry: number | null };

/**
 * Why a history.db can't answer, or null when it can (or is still filling: retry soon). `state` is
 * its handle's (undefined with none), `record` the failure record beside it, `commits` how many commits there
 * are (History's once its pass is done, else at most 2 of the main store's: an empty repo's pass never is).
 */
export function blockedBy({ state, record, commits }: { state: HistoryState | undefined; record: FillRecord | null; commits: () => number }): Blocked | null {
  if (state === "newer") return { reason: "needs_newer_wit", retry: null };
  if (record?.class === "git_too_old") return { reason: "git_too_old", retry: null };
  const failed = record && failedReason(record);
  if (failed) return { reason: failed, retry: 300 };
  if (state === undefined || state === "rebuilding") return { reason: "rebuilding", retry: 2 };
  const n = commits();
  if (n === 0) return { reason: "empty_repo", retry: null };
  if (n === 1) return { reason: "single_commit", retry: null };
  return null;
}

/**
 * Whether a range is ready for a read, and the frame it answers with: a teaser is ready at tier0 until
 * the repo's intent is set, every other read at complete; an empty range is `empty_range`; with no
 * reason and not ready, ask again in 2 s.
 */
export function frameOf(r: {
  stop: Blocked | null;
  range: Resolved | null;
  ready: Readiness | null;
  read: number | null;
  teaser: boolean;
  intent: boolean;
  head: Head | null;
  inputs_version: string;
  horizon: Frame["horizon"];
}): Frame {
  const target: Readiness = r.teaser && !r.intent ? "tier0" : "complete";
  const ok = r.ready !== null && (r.ready === target || r.ready === "complete");
  const why = r.stop ?? (r.range !== null && r.range.n === 0 ? { reason: "empty_range", retry: null } : null);
  return {
    ready: ok && !why,
    reason: why?.reason ?? null,
    retry_after_s: ok && !why ? null : why ? why.retry : 2,
    readiness: r.ready,
    read: r.read,
    inputs_version: r.inputs_version,
    horizon: r.horizon,
    head: r.head ?? NO_HEAD,
  };
}

/** The range as answered: its ends by SHA and tag, `at`, its rule, commits, label (summary.ts's) and notice. */
export function echoOf(range: Resolved | null, sha: (pos: number) => string): RangeEcho {
  if (!range) return NO_RANGE;
  const from = { sha: sha(range.from.pos), tag: range.from.tag };
  const to = { sha: sha(range.to.pos), tag: range.to.tag };
  return { from, to, at: sha(range.at), rule: range.rule, n: range.n, label: labelOf({ from, to, rule: range.rule, n: range.n }), notice: range.notice };
}

export type Request = { kind: "intent" | "priority"; payload: Record<string, unknown> };

/**
 * The requests a read records: Tier 2 intent for the range (and the repo's flag) while it is below
 * complete, the repo's flag alone while that is unset, none once both hold; then, once complete, a
 * priority request for each flag named (by `flag`, or by a focus) whose blame `bounded` says is bounded
 * short of the horizon.
 */
export function requestsFor(r: { echo: RangeEcho; complete: boolean; intent: boolean; named: readonly string[]; bounded: (fid: string) => boolean }): Request[] {
  const out: Request[] = [];
  if (!r.complete) out.push({ kind: "intent", payload: r.echo.from ? { range: { from: r.echo.from.sha, to: r.echo.to!.sha }, repo: true } : { repo: true } });
  else if (!r.intent) out.push({ kind: "intent", payload: { repo: true } });
  if (r.complete) for (const fid of new Set(r.named)) if (r.bounded(fid)) out.push({ kind: "priority", payload: { flag: fid, source: "mcp" } });
  return out;
}
