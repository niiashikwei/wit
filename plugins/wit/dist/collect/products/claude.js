/**
 * Claude Code, the first product adapter: the project's transcripts (its worktrees' too), their
 * subagents' transcripts and metadata. Each file's read position is kept, so a refresh reads only
 * new lines.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
                                                
import { parseTranscriptLine, redact } from "../parse.js";
import { projectDirs } from "../../core/paths.js";
import { apply, CHUNK, readNew, stmt } from "../write.js";
                                         

// Only lines that can hold a record are parsed: a transcript is mostly model text.
const WORTH = /"hook_|"tool_use"|"tool_result"|"type":"user"|"usage"|"compact_boundary"|"stop_hook_summary"|"api_error"|"pr-link"|"silent_turn_reminder"|"custom-title"|"agent-name"|"queued_command"|"cost-state"/;

function ingestTranscript(db              , path        , agentId         )         {
  return readNew(
    db,
    path,
    (line) => {
      if (!WORTH.test(line) && !(agentId && line.includes('"timestamp"'))) return;
      apply(db, parseTranscriptLine(line, { agent: agentId }), agentId, path);
    },
    CHUNK,
    () => {
      stmt(db, "delete from usage where file = ?").run(path);
      if (agentId)
        stmt(db, 
          "update agents set tokens_in = 0, tokens_out = 0, tokens_cached = 0, active_ms = 0, first_at = null, last_at = null where agent_id = ?",
        ).run(agentId);
    },
  );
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

/**
 * Every transcript to read in these folders, sessions first, then their agents. A session that moved
 * between worktrees has a copy in each worktree's folder, the newest holding everything the older
 * ones do: only the largest copy of each file is read.
 */
export function transcripts(dirs          )                                                                     {
  const best = new Map                                                                                        ();
  const offer = (key        , path        , session        , agent         , meta         ) => {
    const size = statSync(path).size;
    const had = best.get(key);
    if (!had || size > had.size) best.set(key, { path, size, session, agent, meta });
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

export const claudeCode          = {
  family: "claude-code",
  needsHome: false,
  ingest(db, ctx) {
    let lines = 0;
    const files = transcripts(projectDirs(ctx.root, ctx.projectsDir));
    for (const t of files) lines += ingestTranscript(db, t.path, t.agent);
    // After every transcript: an agent's meta links it to the call that started it, which may be in
    // its session's transcript or in another agent's.
    for (const t of files) if (t.meta) ingestAgentMeta(db, t.meta, t.agent , t.session);
    return lines;
  },
};
