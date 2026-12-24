/**
 * The task linker (PRAC-7; History's observed TDD links episodes to commits through it): which landed
 * commits each task's edits went into, kept in the main store's task_commits.
 *
 * A landed commit C is linked to task T when T edited some of C's source files (code that isn't a test)
 * after the previous landed commit touching that file and before C. Times are compared at git's
 * one-second resolution, so an edit in C's own second counts as before it. The link's confidence is the
 * share of C's source files T edited so. A task's edits are the ones buildTasks sees from its own tool calls (an edit tool's file, a shell
 * command's writes, through `runEdits` and `taskAt`); the files buildTasks takes from git's view, for a
 * task that edited nothing Wit could see, are not edits, so a git-only task owns no edits and links to
 * nothing.
 *
 * It runs after both the git and the transcript ingest, from a meta watermark per side (the newest
 * commit, and the newest run and prompt, it has seen), so a transcript read late still links: anything
 * new relinks every landed commit at or after the earliest time it could change. Its first run (the
 * one-time backfill, under its own meta key) links every commit made before the upgrade. It raises
 * overlay:seq in the same transaction, only when task_commits changed.
 */
                                                
import { at, EDIT_NAMES, runEdits, taskAt, topSession } from "../analyze/tasks.js";
import { isSource } from "../core/code.js";
import { WORKTREES } from "../core/paths.js";
import { getMeta, raiseOverlay, setMeta, stmt } from "../core/store.js";

/** The rule a link was made by, in task_commits.rule. */
export const LINK_RULE = "edits";
/** Meta keys: the newest commit rowid linked; the newest run and prompt rowids (`runs:prompts`); the backfill done. */
export const GIT_MARK = "tasklink:git";
export const TRANSCRIPT_MARK = "tasklink:transcripts";
export const BACKFILL = "tasklink:backfill";

                                                                     
/** A commit's files as the linker reads them: git's, and for a landed merge (git lists none) its side commits' (merge_files). */
export const CHANGED_FILES = "(select sha, path from commit_files union all select sha, path from merge_files)";
                                         

/** A time at git's resolution: its whole second. */
const sec = (t        ) => Math.floor(t / 1000) * 1000;

/**
 * The rule alone: the tasks commit `c` (its `at` in whole seconds) is linked to, by task. `prev(path)`
 * is the previous landed commit touching the path (or -Infinity), `editsOf(path)` the tasks' edits of it.
 */
export function linkCommit(c                                                       , prev                          , editsOf                                   )         {
  const code = c.files.filter(isSource);
  const overlap = new Map                ();
  for (const f of code) {
    const from = prev(f);
    const tasks = new Set(editsOf(f).filter((e) => sec(e.at) > from && sec(e.at) <= c.at).map((e) => e.task));
    for (const t of tasks) overlap.set(t, (overlap.get(t) ?? 0) + 1);
  }
  return [...overlap.keys()].sort().map((task) => ({ task, sha: c.sha, confidence: overlap.get(task)  / code.length }));
}

const IN_WORKTREE = new RegExp(`^${WORKTREES.replace(/\./g, "\\.")}/[^/]+/`);
/** An edited file as the repo names it: below `root`, a worktree of it counting as it; null for a file outside it. */
export function relPath(root        , file        )                {
  if (!file.startsWith("/")) return file.replace(/^\.\//, "");
  if (!file.startsWith(`${root}/`)) return null;
  return file.slice(root.length + 1).replace(IN_WORKTREE, "");
}

const IN = EDIT_NAMES.map(() => "?").join(", ");
                                                  

/** The newest rowids on each side now. */
function newest(db              )        {
  const max = (t        ) => (stmt(db, `select coalesce(max(rowid), 0) as n from ${t}`).get()                 ).n;
  return { git: max("commits"), transcripts: `${max("runs")}:${max("prompts")}` };
}

/** Links what is new since the watermarks (everything, the first time), in one transaction. */
export function linkTasks(db              , root        )       {
  const now = newest(db);
  if (getMeta(db, BACKFILL) && getMeta(db, GIT_MARK) === String(now.git) && getMeta(db, TRANSCRIPT_MARK) === now.transcripts) return;
  db.exec("begin immediate");
  try {
    const done = getMeta(db, BACKFILL) !== null;
    // Before the backfill, everything is new; ingest deletes the git mark when history was rewritten.
    const [runs, prompts] = done ? getMeta(db, TRANSCRIPT_MARK) .split(":").map(Number) : [0, 0];
    const git = done ? Number(getMeta(db, GIT_MARK)) : 0;
    const from = (
      stmt(
        db,
        `select min(t) as t from (select min(at) as t from commits where rowid > ? and landed = 1
          union all select min(started_at) from runs where rowid > ? and kind = 'tool' and name in (${IN})
          union all select min(at) from prompts where rowid > ?)`,
      ).get(git, runs , ...EDIT_NAMES, prompts )                        
    ).t;
    if (from !== null && relink(db, root, sec(from))) raiseOverlay(db);
    const at = newest(db);
    setMeta(db, GIT_MARK, String(at.git));
    setMeta(db, TRANSCRIPT_MARK, at.transcripts);
    setMeta(db, BACKFILL, "1");
    db.exec("commit");
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

/**
 * Ingest's orphan prune, in its transaction after a rewrite: links to commits no longer landed go
 * (raising overlay:seq when one did), and the git side's watermark with them, so every commit read
 * again is linked again.
 */
export function pruneLinks(db              )       {
  const gone = stmt(db, "delete from task_commits where sha not in (select sha from commits where landed = 1)").run().changes;
  stmt(db, "delete from meta where key = ?").run(GIT_MARK);
  if (gone) raiseOverlay(db);
}

/** The latest of sorted times (integer milliseconds) before `t`, or -Infinity. */
const before = (ts                   , t        )         => ts[at(ts, t - 1)] ?? -Infinity;

/** Relinks every landed commit at or after `from`; says whether task_commits changed. */
function relink(db              , root        , from        )          {
  const bySha = new Map                                                      ();
  for (const r of stmt(db, `select c.sha, c.at, f.path from commits c left join ${CHANGED_FILES} f on f.sha = c.sha where c.landed = 1 and c.at >= ? order by c.at, c.sha`).iterate(from)                                                              ) {
    const c = bySha.get(r.sha) ?? bySha.set(r.sha, { sha: r.sha, at: r.at, files: [] }).get(r.sha) ;
    if (r.path !== null && isSource(r.path)) c.files.push(r.path);
  }
  const commits = [...bySha.values()];
  if (!commits.length) return false;
  // Each source file's landed commits, oldest first, for its window's start.
  const landed = new Map                  ();
  const touching = stmt(db, `select c.at from ${CHANGED_FILES} f join commits c on c.sha = f.sha where f.path = ? and c.landed = 1 order by c.at`);
  let lo = commits[0] .at;
  for (const c of commits)
    for (const f of c.files) {
      if (!landed.has(f)) landed.set(f, (touching.all(f)                    ).map((r) => r.at));
      lo = Math.min(lo, before(landed.get(f) , c.at));
    }
  const edits = editsOf(db, root, landed, lo, commits.at(-1) .at);
  // The links these commits have now, in linkCommit's order.
  const have = new Map                ();
  for (const l of stmt(db, "select t.task, t.sha, t.confidence from task_commits t join commits c on c.sha = t.sha where c.landed = 1 and c.at >= ? and t.rule = ? order by t.task").iterate(from, LINK_RULE)                  )
    (have.get(l.sha) ?? have.set(l.sha, []).get(l.sha) ).push({ task: l.task, sha: l.sha, confidence: l.confidence });
  let changed = false;
  for (const c of commits) {
    const want = linkCommit(c, (f) => before(landed.get(f) , c.at), (f) => edits.get(f) ?? []);
    if (JSON.stringify(have.get(c.sha) ?? []) === JSON.stringify(want)) continue;
    stmt(db, "delete from task_commits where sha = ? and rule = ?").run(c.sha, LINK_RULE);
    for (const l of want) stmt(db, "insert into task_commits (task, sha, confidence, rule) values (?, ?, ?, ?)").run(l.task, l.sha, l.confidence, LINK_RULE);
    changed = true;
  }
  return changed;
}

/** The tasks' edits of the given repo paths whose second is in (lo, hi], by path. */
function editsOf(db              , root        , paths                              , lo        , hi        )                      {
  const rows = stmt(db, `select session, started_at as at, name, trigger from runs where kind = 'tool' and name in (${IN}) and started_at >= ? and started_at < ?`).iterate(
    ...EDIT_NAMES,
    lo === -Infinity ? Number.MIN_SAFE_INTEGER : lo + 1000,
    hi + 1000,
  )                                                                                   ;
  const times = new Map                  ();
  const out = new Map                ();
  for (const r of rows) {
    const files = runEdits(r.name, r.trigger).map((f) => relPath(root, f)).filter((f)              => f !== null && paths.has(f));
    if (!files.length) continue;
    const top = topSession(r.session);
    if (!times.has(top)) times.set(top, (stmt(db, "select at from prompts where session = ? order by at").all(top)                    ).map((p) => p.at));
    const task = taskAt(times, r.session, r.at);
    if (task === null) continue;
    for (const f of files) (out.get(f) ?? out.set(f, []).get(f) ).push({ at: r.at, task });
  }
  return out;
}
