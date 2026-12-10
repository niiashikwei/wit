/**
 * Codex's activity for one project. Codex keeps one rollout per session, filed by date rather than
 * by project: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, and archived_sessions/. Each rollout's
 * first line (session_meta) names its working folder, so a rollout belongs to the project when
 * that folder is the project or inside it. A subagent's or reviewer's rollout names its parent
 * (parent_thread_id) and counts in the parent's session.
 */
import { join } from "node:path";
                                         
                                                            
import { headLines, isInside, listDeep } from "../files.js";
import { createRolloutParser } from "./rollout.js";

const ROLLOUT = /(^|\/)rollout-[^/]+\.jsonl$/;

export class CodexSource                          {
           family         = "codex";
                   root        ;
                   home        ;

  /** @param home Codex's home folder, ~/.codex */
  constructor(root        , home        ) {
    this.root = root;
    this.home = home;
  }

  sources()               {
    return rollouts(this.home)
      .filter(({ head }) => isInside(head.cwd, this.root))
      .map(({ path, head }) => ({ path, parser: createRolloutParser(head.parent ? { session: head.parent, model: head.model, agentToolId: "product:codex" } : { session: head.id, model: head.model }) }));
  }
}

/** Every rollout Codex kept, current and archived, with what its first lines say. */
export function rollouts(home        )                                   {
  return [join(home, "sessions"), join(home, "archived_sessions")].flatMap((dir) =>
    listDeep(dir).filter((f) => ROLLOUT.test(f)).flatMap((file) => {
      const path = join(dir, file);
      const head = HEADERS.get(path) ?? header(path);
      if (head) HEADERS.set(path, head);
      return head ? [{ path, head }] : [];
    }));
}

/** A rollout's first lines never change once written: read them once per process, not on every refresh. */
const HEADERS = new Map                ();

                  
             
              
                        
                       
 

/** What a rollout's first lines say: whose session it is, where it ran, and the first model. */
function header(path        )                {
  let meta      = null, model                = null;
  for (const line of headLines(path)) {
    let d     ;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d?.type === "session_meta" && !meta) meta = d.payload;
    if (d?.type === "turn_context" && typeof d.payload?.model === "string") {
      model = d.payload.model;
      break;
    }
  }
  if (typeof meta?.id !== "string" || typeof meta.cwd !== "string") return null;
  return { id: meta.id, cwd: meta.cwd, parent: typeof meta.parent_thread_id === "string" ? meta.parent_thread_id : null, model };
}

