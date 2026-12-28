/**
 * Replay TDD's tools (PRAC-31, §7): `wit_replay_status`, over HTTP only (never MCP or a snapshot), is
 * what the dialog shows before and during a run; `wit_replay_run` and `wit_replay_cancel` are write
 * tools, a same-origin POST with Wit's header from the page alone. Each reads the command from the
 * working tree's `.claude/wit.json` as it is now, so a run whose argv changed since the dialog showed
 * it is refused (409). A run answers at once with its row; the dialog reads its progress from status.
 */
import { join } from "node:path";
import { loadConfig } from "../core/config.js";
import { witHome } from "../core/paths.js";
import { nodeRunner } from "../improve/bench/sandbox.js";
import { cancelReplay,                  replayStatus, startReplay } from "../improve/replay/runner.js";
import { SHA } from "./evolution.js";
import { PROJECT_PROP,           } from "./project.js";

let deps                    = null;
/** Tests swap what a run uses; called with nothing, Wit's own come back. */
export function setReplayDeps(d                      ) {
  deps = d ? { ...own(), ...d } : null;
}
const own = ()             => ({ proc: nodeRunner(), base: join(witHome(), "replays"), env: process.env, now: Date.now });

const shaOf = (v         )         => {
  if (typeof v !== "string" || !SHA.test(v)) throw new Error("Invalid: sha is a commit's sha (7 to 64 hex characters)");
  return v;
};
const hashOf = (v         )         => {
  if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) throw new Error("Invalid: argvHash is the sha-256 of the argv the dialog showed (wit_replay_status's argvHash)");
  return v;
};

const sha = { type: "string", pattern: SHA.source, description: "The commit to replay." };

export const REPLAY_TOOLS         = [
  {
    name: "wit_replay_status",
    mcp: false,
    description: "Replay TDD's dialog: for a commit, the test command it would run (argv, from .claude/wit.json's replay or the stack's default), its sha-256, the folder clones go in, the time limit, whether it can run (and why not), and its newest run. Over HTTP only, never MCP or a snapshot.",
    inputSchema: { type: "object", properties: { sha, project: PROJECT_PROP }, required: ["sha"] },
    run: (p, input) => replayStatus(p.root, shaOf(input.sha), loadConfig(p.root).replay, deps ?? own()),
  },
  {
    name: "wit_replay_run",
    write: true,
    mcp: false,
    description: "Runs Replay TDD on a commit, once you confirm the command the dialog showed (argvHash): its tests against the parent's code, then at the commit, in fresh clones. Answers at once with the run; refused when the command changed since, or a replay is running. again runs it even when a finished run of the same command is kept.",
    inputSchema: { type: "object", properties: { sha, argvHash: { type: "string", pattern: "^[0-9a-f]{64}$" }, again: { type: "boolean" }, project: PROJECT_PROP }, required: ["sha", "argvHash"] },
    run: (p, input) => {
      const { run } = startReplay(p.root, shaOf(input.sha), hashOf(input.argvHash), loadConfig(p.root).replay, deps ?? own(), { again: input.again === true });
      return { run };
    },
  },
  {
    name: "wit_replay_cancel",
    write: true,
    mcp: false,
    description: "Stops the replay running in this project, killing its whole process group.",
    inputSchema: { type: "object", properties: { project: PROJECT_PROP } },
    run: (p) => ({ cancelled: cancelReplay(p.root) }),
  },
];
