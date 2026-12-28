/**
 * The project's kept days (BUD-15): Wit's reads summed by closed UTC day in `project_days`, and when
 * the project began in `project_start`, tables a store rebuild keeps (store.ts KEPT_SCHEMA), so since
 * start survives Claude Code deleting old transcripts. How long Claude Code keeps transcripts is
 * passed in (`keepFor`): reading its settings is the shell's job.
 */
                                                
                                               
import { dayOf, firstSeen, sumDays,                witReads } from "./witReads.js";

const DAY = 86_400_000;
                                                                        

/** The kept start of a project, or none yet. */
const readStart = (db              , project        ) => db.prepare("select first_seen, partial, closed_to from project_start where project = ?").get(project)                     ;
/** Stores closed days' totals, a day already kept being replaced. */
function putDays(db              , project        , days            ) {
  const put = db.prepare(
    "insert into project_days (project, day, part, est, tokens, usd, count, unpriced) values (?, ?, 'reads', ?, ?, ?, ?, ?) on conflict (project, day, part, est) do update set tokens = excluded.tokens, usd = excluded.usd, count = excluded.count, unpriced = excluded.unpriced",
  );
  for (const d of days) put.run(project, d.day, d.est ? 1 : 0, d.tokens, d.usd, d.count, d.unpriced);
}
/** The kept days before `to`, as spend lines dated by their day. */
function readDays(db              , project        , to        )          {
  const rows = db.prepare("select day, part, est, tokens, usd, count, unpriced from project_days where project = ? and day < ? order by day, est").all(project, to)   
                                                                                                                            ;
  return rows.map((d) => ({ at: d.day, part: d.part, usd: d.usd, count: d.count, tokens: d.tokens, est: d.est === 1, unpriced: d.unpriced }));
}

/**
 * Brings the project's kept days up to date and returns what since start needs: when the project
 * began (kept once seen, so a rebuild can't move it), whether that is only the oldest transcript
 * kept, the closed days' totals before `tailFrom`, and `tailFrom`, where the reads take over. A day
 * is closed once it is over (UTC), so a day is summed once and never again. When it is first seen,
 * the project is taken to be older than its transcripts (`partial`) when its oldest is within 2 days
 * of `keepFor` (Claude Code's cleanup age) or past it: older ones may already be deleted.
 */
export function keepDays(db              , project        , now        , keepFor        ) {
  let kept = readStart(db, project);
  const seen = firstSeen(db);
  if (!kept) {
    if (seen === null) return { start: null, partial: false, closed: []           , tailFrom: now };
    kept = { first_seen: seen, partial: seen <= now - (keepFor - 2) * DAY ? 1 : 0, closed_to: dayOf(seen) };
    db.prepare("insert into project_start (project, first_seen, partial, closed_to) values (?, ?, ?, ?)").run(project, kept.first_seen, kept.partial, kept.closed_to);
  } else if (seen !== null && seen < kept.first_seen) {
    kept.first_seen = seen;
    db.prepare("update project_start set first_seen = ? where project = ?").run(seen, project);
  }
  const today = dayOf(now);
  if (kept.closed_to < today) {
    putDays(db, project, sumDays(witReads(db, kept.closed_to, today - 1)));
    db.prepare("update project_start set closed_to = ? where project = ?").run(today, project);
    kept.closed_to = today;
  }
  const tailFrom = Math.min(kept.closed_to, today);
  return { start: kept.first_seen, partial: kept.partial === 1, closed: readDays(db, project, tailFrom), tailFrom };
}
