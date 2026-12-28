/**
 * History's evidence overlay, read per request (ARCH-30, PRAC-31, §4, §6): over a range (A, B], the
 * event findings the fold stored (guardrails and proxies) with the report-based refactor exclusion, the
 * replayed TDD of each commit's newest finished Replay run (replay_runs), and the observed TDD of the
 * sessions task_commits links to each commit, resolved by precedence (evidence.ts).
 * Indexed reads of history.db and the main store; it writes nothing, so nothing of it is ever in
 * finding_events. An answer keyed by `inputs_version` (inputs.ts) is re-read when what it reads moves.
 */
import type { DatabaseSync } from "node:sqlite";
import { type Covered, fullyCovered } from "../../core/code.ts";
import { CHANGED_FILES, relPath } from "../../collect/tasklink.ts";
import { type Call, stepsOf } from "../practices.ts";
import { EDIT_NAMES, taskOf } from "../tasks.ts";
import type { Step } from "../tdd.ts";
import { decidedRuns } from "../../core/replayRuns.ts";
import { asOfCoverage, type Candidate, type Flag, newestFirst, noRed, observedAt, refactorOf, type Replay, replayed, type ReportVersion, resolve, type Verdict, withoutRefactors, workItem } from "./evidence.ts";
import { isSource } from "./findings.ts";
import { identities } from "./fold.ts";

/**
 * Every coverage report version mapped to a commit (ingest's mapping, QUAL-5: a working-tree run maps
 * to none, so is never used) that History places on its line (`posOf`), with that commit, newest first.
 */
export function reportVersions(store: DatabaseSync, posOf: (sha: string) => number | null): (ReportVersion & { sha: string })[] {
  return (
    store
      .prepare(
        `select t.path, rc.report, rc.mapped_sha as sha, t.at from report_commits rc join test_reports t on rc.report = t.path || '@' || substr(t.hash, 1, 12)
          where t.kind = 'coverage' and rc.mapped_sha is not null`,
      )
      .all() as { path: string; report: string; sha: string; at: number }[]
  )
    .flatMap((v) => {
      const pos = posOf(v.sha);
      return pos === null ? [] : [{ ...v, pos }];
    })
    .sort(newestFirst);
}

/**
 * The as-of coverage of a file at a commit (by its first-parent position): of each coverage report,
 * the newest version (reportVersions) mapped to that commit or an earlier one, and the file's row in one
 * that lists it fully covered, else in the newest that lists it; null when none does.
 */
export function asOf(store: DatabaseSync, posOf: (sha: string) => number | null): (pos: number, file: string) => Covered | null {
  const versions = reportVersions(store, posOf);
  const row = store.prepare("select lines_total as linesTotal, lines_hit as linesHit, branches_total as branchesTotal, branches_hit as branchesHit from coverage_files where report = ? and file = ?");
  return (pos, file) => asOfCoverage(versions, pos, (report) => row.get(report, file) as Covered | undefined);
}

type EventRow = { id: string; rule: string; family: string; pos: number; sha: string; source: Flag["source"]; confidence: Flag["confidence"]; lineage: number };

/** The flags of (from, to]: the stored events, the observed sessions, the refactor exclusion, resolved. */
export function evidenceOf(store: DatabaseSync, history: DatabaseSync, root: string, { from, to }: { from: number; to: number }): Flag[] {
  // The stored events, each with its files; a test-after's files with the no-test their code's change was.
  const flags = new Map<string, Candidate & { origins: Map<number, number> }>();
  const origin = history.prepare(
    "select e.pos, e.sha from finding_event_subjects s join finding_events e on e.id = s.event_id where s.lineage = ? and s.pos < ? and e.rule = 'no-test' order by s.pos desc limit 1",
  );
  const shaAt = new Map<number, string>();
  for (const r of history
    .prepare("select e.id, e.rule, e.family, e.pos, e.sha, e.source, e.confidence, s.lineage from finding_events e join finding_event_subjects s on s.event_id = e.id where e.pos > ? and e.pos <= ? order by e.pos, e.id, s.lineage")
    .iterate(from, to) as Iterable<EventRow>) {
    const f = flags.get(r.id) ?? flags.set(r.id, { id: r.id, rule: r.rule, family: r.family, pos: r.pos, sha: r.sha, source: r.source, confidence: r.confidence, subjects: [], origins: new Map() }).get(r.id)!;
    f.subjects.push(r.lineage);
    if (r.rule === "no-test") shaAt.set(r.pos, r.sha);
    if (r.rule !== "test-after") continue;
    const o = origin.get(r.lineage, r.pos) as { pos: number; sha: string } | undefined;
    // None when its code's no-test is below the horizon: no refactor then takes it.
    if (!o) continue;
    f.origins.set(r.lineage, o.pos);
    shaAt.set(o.pos, o.sha);
  }
  // The refactor exclusion, at each no-test's commit (§4), never stored.
  const posOf = history.prepare("select pos from commits_pos where sha = ?");
  const covered = asOf(store, (sha) => (posOf.get(sha) as { pos: number } | undefined)?.pos ?? null);
  const subject = store.prepare("select subject from commits where sha = ?");
  const files = store.prepare("select path from commit_files where sha = ? order by path");
  const refactors = new Map<number, boolean>();
  const refactor = (pos: number) => {
    if (!refactors.has(pos)) {
      const sha = shaAt.get(pos)!;
      const changed = (files.all(sha) as { path: string }[]).map((r) => r.path).filter(isSource);
      const c = (f: string) => {
        const row = covered(pos, f);
        return row !== null && fullyCovered(row);
      };
      refactors.set(pos, refactorOf((subject.get(sha) as { subject: string | null } | undefined)?.subject ?? null, changed, c));
    }
    return refactors.get(pos)!;
  };
  const kept = withoutRefactors([...flags.values()], refactor);
  // Replayed: each commit's newest finished run. (A test-after's origin is a no-test commit, which changed no test: its replay is never one that speaks.)
  const replays = replayed(kept, replaysOf(store, history, { from, to }));
  // Observed: the sessions linked to each commit of the range, and to each test-after's origin.
  const { flags: seen, verdicts } = observed(store, history, root, { from, to }, [...shaAt].filter(([pos]) => pos <= from));
  return resolve([...replays.flags, ...seen], [...replays.verdicts, ...verdicts]);
}

/** The identity of a path's file at a commit (its position), or null where it doesn't exist (the commit deleted it). */
function identityAt(history: DatabaseSync): (path: string, pos: number) => number | null {
  const lineage = history.prepare("select f.lineage from file_spans f join paths p on p.id = f.path_id where p.path = ? and f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?)");
  const identity = identities(history);
  return (path, pos) => {
    const l = lineage.get(path, pos, pos) as { lineage: number } | undefined;
    return l ? identity(l.lineage) : null;
  };
}

/** The range's finished replays, each with the identities of the code its commit changed. */
function replaysOf(store: DatabaseSync, history: DatabaseSync, { from, to }: { from: number; to: number }): Replay[] {
  const files = store.prepare(`select path from ${CHANGED_FILES} where sha = ?`);
  const at = identityAt(history);
  return decidedRuns(history, from, to).map((r) => ({
    ...r,
    subjects: (files.all(r.sha) as { path: string }[]).map((f) => f.path).filter(isSource).flatMap((p) => {
      const id = at(p, r.pos);
      return id === null ? [] : [id];
    }),
  }));
}

/**
 * What the sessions linked to the range's commits (and to `also`, earlier commits a test-after speaks
 * to) were seen doing: a verdict on every file of a commit an episode changed in its window, and a
 * no-red flag (observed, high) per task for the files changed with no failing test first, in the range only.
 */
function observed(store: DatabaseSync, history: DatabaseSync, root: string, { from, to }: { from: number; to: number }, also: [number, string][]): { flags: Candidate[]; verdicts: Verdict[] } {
  const commits = new Map<string, number>(also.map(([pos, sha]) => [sha, pos]));
  for (const r of history.prepare("select pos, sha from commits_pos where pos > ? and pos <= ?").iterate(from, to) as Iterable<{ pos: number; sha: string }>) commits.set(r.sha, r.pos);
  const links = store.prepare("select sha, task from task_commits where sha in (select value from json_each(?)) order by sha, task").all(JSON.stringify([...commits.keys()])) as { sha: string; task: string }[];
  const flags: Candidate[] = [];
  const verdicts: Verdict[] = [];
  if (!links.length) return { flags, verdicts };
  const commit = store.prepare("select at from commits where sha = ?");
  // A landed merge's files are its side commits' (merge_files), as the task linker reads them.
  const files = store.prepare(`select path from ${CHANGED_FILES} where sha = ?`);
  const prev = store.prepare(`select max(c.at) as at from ${CHANGED_FILES} f join commits c on c.sha = f.sha where f.path = ? and c.landed = 1 and c.at < ?`);
  const identity = identityAt(history);
  const sessions = new Map<string, { steps: Step[]; prompts: number[] }>();
  for (const { sha, task } of links) {
    const pos = commits.get(sha)!;
    const { session, at } = taskOf(task);
    const work = sessions.get(session) ?? sessions.set(session, sessionOf(store, root, session)).get(session)!;
    const c = { at: (commit.get(sha) as { at: number }).at, files: (files.all(sha) as { path: string }[]).map((r) => r.path) };
    const seen = observedAt(workItem(work.steps, work.prompts, at), c, (path) => (prev.get(path, c.at) as { at: number | null }).at ?? -Infinity);
    const flagged: number[] = [];
    for (const v of seen) {
      const s = identity(v.path, pos);
      // A file the commit deleted has no identity there to speak of.
      if (s === null) continue;
      verdicts.push({ pos, family: "tdd", subject: s, source: "observed" });
      if (v.flagged) flagged.push(s);
    }
    flags.push(...noRed({ pos, sha }, task, flagged, from));
  }
  return { flags, verdicts };
}

/**
 * A session's steps in time order, its agents' counting for it, as PRAC-7 reads them (stepsOf, with
 * each file as its repo path, others' left out), and the session's prompt times.
 */
function sessionOf(store: DatabaseSync, root: string, session: string): { steps: Step[]; prompts: number[] } {
  const rows = store
    // Its agents' sessions are `<session>/agent-<id>`: a range on runs' session index, which a LIKE can't use.
    .prepare(`select started_at as at, name, trigger, outcome from runs where (session = ? or (session >= ? and session < ?)) and kind = 'tool' and name in (${EDIT_NAMES.map(() => "?").join(", ")}) order by started_at`)
    .iterate(session, `${session}/agent-`, `${session}/agent.`, ...EDIT_NAMES) as Iterable<Call>;
  const steps = stepsOf(rows, (f) => relPath(root, f));
  const prompts = (store.prepare("select at from prompts where session = ? order by at").all(session) as { at: number }[]).map((p) => p.at);
  return { steps, prompts };
}
