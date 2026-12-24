/**
 * Seeds for the Flow requirements' browser tests (req-flow-delivery, req-flow-status): Claude Code
 * transcript lines in the shapes Claude Code writes them (prompts, questions and plans with their
 * answers, background commands and their notices, hook timings, review agents with their own
 * transcripts and a VERDICT line), and extra commits on main (a revert, a squash-merged PR), all at
 * fixed times before the frozen NOW.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedGitEnv } from "../../src/core/gitenv.ts";
import { slug } from "../../src/core/paths.ts";
import { HOUR, MIN } from "../sim/time.ts";
import { NOW } from "./now.ts";

export { HOUR, MIN };
const MODEL = "claude-sonnet-4-5";
const USAGE = { input_tokens: 1000, output_tokens: 300, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 1000 };

/** The project's Claude Code transcripts folder, as the fixture lays it out. */
export const projectDir = (root: string, tmp: string) => join(tmp, "claude", "projects", slug(root));

/** One session's transcript, built line by line at given times. */
export class Session {
  lines: string[] = [];
  private n = 0;
  readonly id: string;
  readonly root: string;
  readonly branch: string;
  constructor(id: string, root: string, branch = "main") {
    this.id = id;
    this.root = root;
    this.branch = branch;
  }
  private base(at: number) {
    return { sessionId: this.id, cwd: this.root, gitBranch: this.branch, timestamp: new Date(at).toISOString(), uuid: `${this.id}-${this.n++}` };
  }
  private push(o: object) {
    this.lines.push(JSON.stringify(o));
    return this;
  }
  prompt(at: number, text: string) {
    return this.push({ ...this.base(at), type: "user", message: { role: "user", content: text } });
  }
  /** An assistant reply calling one tool. */
  call(at: number, id: string, name: string, input: Record<string, unknown>) {
    return this.push({ ...this.base(at), type: "assistant", message: { id: `msg-${this.id}-${this.n}`, model: MODEL, role: "assistant", usage: USAGE, content: [{ type: "tool_use", id, name, input }] } });
  }
  result(at: number, id: string, text: string, extra: Record<string, unknown> = {}) {
    return this.push({ ...this.base(at), type: "user", ...extra, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
  }
  /** A background task's notice, as Claude Code delivers it when the session is idle. */
  notice(at: number, taskId: string, toolUseId: string, status: string, summary: string) {
    return this.push({ ...this.base(at), type: "user", message: { role: "user", content: `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>` } });
  }
  /** A hook that printed something: Claude Code's attachment record with its time. */
  hook(at: number, event: string, name: string, command: string, ms: number, toolUseID: string) {
    return this.push({ ...this.base(at), type: "attachment", attachment: { type: "hook_success", hookEvent: event, hookName: name, command, durationMs: ms, toolUseID, exitCode: 0, stdout: "ok", stderr: "" } });
  }
  /** A turn's Stop hooks summed up in one line. */
  stopHooks(at: number, command: string, ms: number, toolUseID: string) {
    return this.push({ ...this.base(at), type: "system", subtype: "stop_hook_summary", hookEvent: "Stop", hookInfos: [{ command, durationMs: ms }], hookErrors: [], preventedContinuation: false, toolUseID });
  }
  /** A background shell command: its call, its "running in background" result and, unless still running, its notice. */
  background(at: number, id: string, command: string, description: string, end: { at: number; status: string } | null) {
    this.call(at, id, "Bash", { command, description, run_in_background: true });
    this.result(at + 1000, id, `Command running in background with ID: sh-${id}`);
    if (end) this.notice(end.at, `sh-${id}`, id, end.status, `Background command "${description}" ${end.status}`);
    return this;
  }
}

/** Writes a session's transcript into the project's folder. */
export function writeSession(dir: string, s: Session) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${s.id}.jsonl`), s.lines.join("\n") + "\n");
}

/**
 * A review agent run from session `s`: the Task call and its result linking the agent, and the
 * agent's own transcript ending on `verdict` (none: no VERDICT line), with its meta naming its type.
 */
export function reviewRun(dir: string, s: Session, at: number, n: string, type: string, verdict: string | null) {
  const agent = `rv-${n}`;
  s.call(at, `task-${n}`, "Task", { subagent_type: type, description: "review the change", prompt: "Review the last commit." });
  s.result(at + 2 * MIN, `task-${n}`, "Reviewed.", { toolUseResult: { agentId: agent } });
  const sub = join(dir, s.id, "subagents");
  mkdirSync(sub, { recursive: true });
  const line = (dt: number, content: object[]) => JSON.stringify({ sessionId: s.id, isSidechain: true, agentId: agent, cwd: s.root, timestamp: new Date(at + dt).toISOString(), uuid: `${agent}-${dt}`, type: "assistant", message: { id: `msg-${agent}-${dt}`, model: MODEL, role: "assistant", usage: USAGE, content } });
  writeFileSync(join(sub, `agent-${agent}.jsonl`), [line(30_000, [{ type: "text", text: "Reading the diff." }]), line(90_000, [{ type: "text", text: `The change looks ${verdict === "changes-required" ? "wrong" : "fine"}.${verdict ? `\nVERDICT: ${verdict}` : ""}` }])].join("\n") + "\n");
  writeFileSync(join(sub, `agent-${agent}.meta.json`), JSON.stringify({ agentType: type, description: "review the change", finished: true, toolUseId: `task-${n}` }));
}

/** A commit on the project's main branch at `at`, as the fixture makes its own. */
export function commit(root: string, tmp: string, at: number, message: string, change: () => void) {
  change();
  const when = new Date(at).toISOString();
  const env = { ...isolatedGitEnv(process.env), HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x", GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
  execFileSync("git", ["add", "-A"], { cwd: root, env });
  execFileSync("git", ["commit", "-q", "-m", message], { cwd: root, env });
}

/** The full sha of the commit whose subject is `subject`. */
export const shaOf = (root: string, subject: string) => String(execFileSync("git", ["log", "--format=%H", `--grep=^${subject}$`], { cwd: root, env: isolatedGitEnv(process.env) })).trim();

export { NOW };
