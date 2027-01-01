/**
 * Claude Code, the first product adapter: the project's transcripts (its worktrees' too), their
 * subagents' transcripts and metadata. Each file's read position is kept, so a refresh reads only
 * new lines.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
                                                
import { parseTranscriptLine, redact } from "../parse.js";
import { projectDirs } from "../../core/paths.js";
import { logRestarted, takeLine } from "../unread.js";
import { apply, CHUNK, readNew, stmt } from "../write.js";
                                         

// Only lines that can hold a record are parsed: a transcript is mostly model text.
const WORTH = /"hook_|"tool_use"|"tool_result"|"type":"user"|"usage"|"compact_boundary"|"stop_hook_summary"|"api_error"|"pr-link"|"silent_turn_reminder"|"custom-title"|"agent-name"|"queued_command"|"cost-state"/;

/** How a transcript's line is read: parse.ts's reader (a test passes one with a fault in it). */
                                         

function ingestTranscript(db              , read        , careful         , path        , agentId         )         {
  return readNew(
    db,
    path,
    (line) => {
      if (!WORTH.test(line) && !(agentId && line.includes('"timestamp"'))) return;
      takeLine(db, "claude-code", path, () => apply(db, read(line, { agent: agentId }), agentId, path), careful);
    },
    CHUNK,
    () => dropCounted(db, path, agentId),
  );
}

/** Drops what reading a transcript counted (its replies, its agent's totals, its skipped lines), before it is read again from the top. */
function dropCounted(db              , path        , agentId         )       {
  logRestarted(db, "claude-code", path);
  stmt(db, "delete from usage where file = ?").run(path);
  if (agentId)
    stmt(db, 
      "update agents set tokens_in = 0, tokens_out = 0, tokens_cached = 0, active_ms = 0, first_at = null, last_at = null where agent_id = ?",
    ).run(agentId);
}

/** A transcript's name, the same in each of the project's folders: `s1.jsonl` for a session's, `s1/agent-x.jsonl` for an agent's. */
const nameOf = (t            ) => (t.agent ? `${t.session}/agent-${t.agent}.jsonl` : `${t.session}.jsonl`);

/** The copies of each transcript read before this refresh: the paths a position is kept for, by the transcript's name. */
function copiesRead(db              )                        {
  const by = new Map                  ();
  for (const { path } of stmt(db, "select path from files").all()                      ) {
    // An agent's transcript is in its session's `subagents` folder.
    const parts = path.split(sep);
    const name = parts.at(-2) === "subagents" ? `${parts.at(-3)}/${parts.at(-1)}` : parts.at(-1) ;
    by.set(name, [...(by.get(name) ?? []), path]);
  }
  return by;
}

/**
 * Before a transcript is read: whether another copy of it than the one to read now was read before
 * (DATA-7), so that nothing is counted twice.
 * - Another copy that is still there was read: a different copy has become the largest since. What
 *   every copy counted is dropped and its position forgotten, and the largest is read from the top.
 * - The copy that was read is gone, and this one was never read: it is read from the top over the
 *   rows the gone copy left. Those keep their tokens and become this copy's; their block counts,
 *   which reading adds to, start again.
 */
function restartIfCopyChanged(db              , t            , wasRead                       )       {
  const copies = wasRead.get(nameOf(t)) ?? [];
  const before = copies.filter((path) => path !== t.path);
  if (before.some((path) => t.others.includes(path))) {
    for (const path of [t.path, ...t.others]) {
      dropCounted(db, path, t.agent);
      stmt(db, "delete from files where path = ?").run(path);
    }
    return;
  }
  if (copies.includes(t.path)) return;
  for (const gone of before) {
    logRestarted(db, "claude-code", gone);
    stmt(db, "update usage set file = ?, work = 0, orchestration = 0, text = 0 where file = ?").run(t.path, gone);
    stmt(db, "delete from files where path = ?").run(gone);
  }
}

function ingestAgentMeta(
  db              ,
  metaPath        ,
  agentId        ,
  session        ,
)       {
  try {
    const m = JSON.parse(readFileSync(metaPath, "utf8"));
    stmt(db, 
      `
      insert into agents (agent_id, session, agent_type, description, finished, parent_id, spawn_depth) values (?, ?, ?, ?, ?, ?, ?)
      on conflict (agent_id) do update set session = excluded.session, agent_type = excluded.agent_type,
        description = excluded.description, finished = excluded.finished, parent_id = excluded.parent_id,
        spawn_depth = excluded.spawn_depth`,
    ).run(
      agentId,
      session,
      m.agentType ?? null,
      redact(m.description, 120),
      m.finished ? 1 : 0,
      m.parentAgentId ?? null,
      Number.isInteger(m.spawnDepth) ? m.spawnDepth : null,
    );
    // The call that started it: the only link for an agent started by another agent, whose result
    // names it in text alone.
    if (typeof m.toolUseId === "string")
      stmt(db, 
        "update runs set agent_id = ? where tool_use_id = ? and kind = 'agent' and agent_id is null",
      ).run(agentId, m.toolUseId);
  } catch {
    /* no meta yet */
  }
}

/** A transcript to read: the largest copy of a session's or an agent's, and where its other copies are. */
                             
               
                  
                 
                
                                                                                     
                   
 

/**
 * Every transcript to read in these folders, sessions first, then their agents. A session that moved
 * between worktrees has a copy in each worktree's folder, the newest holding everything the older
 * ones do: only the largest copy of each file is read.
 */
export function transcripts(dirs          )               {
  const best = new Map                                       ();
  const offer = (key        , path        , session        , agent         , meta         ) => {
    const size = statSync(path).size;
    const had = best.get(key);
    if (!had) best.set(key, { path, size, session, agent, meta, others: [] });
    else if (size > had.size) best.set(key, { path, size, session, agent, meta, others: [...had.others, had.path] });
    else had.others.push(path);
  };
  for (const dir of dirs)
    for (const f of readdirSync(dir)) {
      if (f.endsWith(".jsonl")) offer(f, join(dir, f), f.slice(0, -6));
      const sub = join(dir, f, "subagents");
      if (!existsSync(sub)) continue;
      for (const s of readdirSync(sub)) {
        const id = s.match(/^agent-([\w-]+)\.jsonl$/)?.[1];
        if (id) offer(`${f}/${s}`, join(sub, s), f, id, join(sub, `agent-${id}.meta.json`));
      }
    }
  // Sessions before agents, as a person reads them.
  return [...best.values()].sort((a, b) => Number(!!a.agent) - Number(!!b.agent)).map(({ size, ...t }) => t);
}

/** Claude Code as a product, its transcripts' lines read by `read`. */
export function claudeCodeReading(read        )          {
  return {
    family: "claude-code",
    needsHome: false,
    ingest(db, ctx) {
      let lines = 0;
      const files = transcripts(projectDirs(ctx.root, ctx.projectsDir));
      const wasRead = copiesRead(db);
      for (const t of files) {
        restartIfCopyChanged(db, t, wasRead);
        lines += ingestTranscript(db, read, !!ctx.careful, t.path, t.agent);
      }
      // After every transcript: an agent's meta links it to the call that started it, which may be in
      // its session's transcript or in another agent's.
      for (const t of files) if (t.meta) ingestAgentMeta(db, t.meta, t.agent , t.session);
      return lines;
    },
  };
}

export const claudeCode          = claudeCodeReading(parseTranscriptLine);
