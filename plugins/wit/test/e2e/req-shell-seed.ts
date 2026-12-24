/**
 * Extra seed data for the shell area's requirement specs (req-shell-*.spec.ts), written through the
 * fixture's `extra` hook before the server starts: more Claude Code and Codex sessions at fixed times
 * before NOW, hook timing lines, commits with co-author trailers, a local plugin marketplace, idle
 * product markers. Each spec composes what it needs; every time is relative to the frozen NOW.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedGitEnv } from "../../src/core/gitenv.ts";
import { slug } from "../../src/core/paths.ts";
import { DAY, HOUR, MIN, NOW } from "../sim/time.ts";

export { DAY, HOUR, MIN };

export type Usage = { input: number; output: number; read: number; write: number };
export type Call = { name: string; input?: Record<string, unknown>; error?: boolean };
export type ClaudeSpec = {
  id: string;
  /** When its first prompt was sent. */
  at: number;
  prompts: string[];
  usage: Usage;
  model?: string;
  branch?: string;
  /** A tool call after each prompt (cycled), if any. */
  calls?: Call[];
  /** Extra transcript rows, written after the prompts. */
  rows?: Record<string, unknown>[];
};

/** The Claude Code projects folder of a project, in the fixture's throwaway Claude home. */
export const claudeDir = (tmp: string, root: string) => join(tmp, "claude", "projects", slug(root));

/** A Claude Code transcript: each prompt, a reply with its usage and a tool call, and the call's result 20 s apart. */
export function claudeSession(tmp: string, root: string, s: ClaudeSpec) {
  const dir = claudeDir(tmp, root);
  mkdirSync(dir, { recursive: true });
  const b = { sessionId: s.id, cwd: root, gitBranch: s.branch ?? "main" };
  let t = s.at - 20_000;
  const at = () => new Date((t += 20_000)).toISOString();
  const lines: string[] = [];
  s.prompts.forEach((p, i) => {
    lines.push(JSON.stringify({ ...b, type: "user", timestamp: at(), uuid: `${s.id}-u${i}`, message: { role: "user", content: p } }));
    const call = s.calls?.length ? s.calls[i % s.calls.length]! : null;
    const content = call ? [{ type: "tool_use", id: `${s.id}-t${i}`, name: call.name, input: call.input ?? {} }] : [{ type: "text", text: "done" }];
    lines.push(JSON.stringify({ ...b, type: "assistant", timestamp: at(), uuid: `${s.id}-a${i}`, message: { id: `${s.id}-m${i}`, model: s.model ?? "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: s.usage.input, output_tokens: s.usage.output, cache_read_input_tokens: s.usage.read, cache_creation_input_tokens: s.usage.write }, content } }));
    if (call) lines.push(JSON.stringify({ ...b, type: "user", timestamp: at(), uuid: `${s.id}-r${i}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${s.id}-t${i}`, content: call.error ? "Error: failed" : "ok", is_error: !!call.error }] } }));
  });
  for (const r of s.rows ?? []) lines.push(JSON.stringify({ ...b, timestamp: at(), ...r }));
  writeFileSync(join(dir, `${s.id}.jsonl`), lines.join("\n") + "\n");
}

export type CodexSpec = {
  id: string; at: number; prompts: string[]; usage: { input: number; output: number; cached: number }; model?: string;
  /** Shell calls after the first prompt, each with its output ("Exit code: 1" marks a failed one). */
  calls?: { cmd: string; output: string }[];
};

/** A Codex rollout in the fixture's CODEX_HOME (<tmp>/home/.codex): each prompt and its reply's token count. */
export function codexSession(tmp: string, root: string, s: CodexSpec) {
  const day = new Date(s.at);
  const dir = join(tmp, "home", ".codex", "sessions", String(day.getUTCFullYear()), String(day.getUTCMonth() + 1).padStart(2, "0"), String(day.getUTCDate()).padStart(2, "0"));
  mkdirSync(dir, { recursive: true });
  let t = s.at - 1000;
  const cx = (type: string, payload: object) => JSON.stringify({ timestamp: new Date((t += 1000)).toISOString(), type, payload });
  const lines = [cx("session_meta", { id: s.id, cwd: root }), cx("turn_context", { model: s.model ?? "gpt-5", cwd: root })];
  let total = 0;
  for (const [n, p] of s.prompts.entries()) {
    lines.push(cx("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: p }] }));
    if (n === 0)
      for (const [k, c] of (s.calls ?? []).entries()) {
        lines.push(cx("response_item", { type: "function_call", name: "shell", call_id: `${s.id}-c${k}`, arguments: JSON.stringify({ cmd: ["bash", "-lc", c.cmd] }) }));
        lines.push(cx("response_item", { type: "function_call_output", call_id: `${s.id}-c${k}`, output: c.output }));
      }
    total += s.usage.input + s.usage.output;
    lines.push(cx("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: s.usage.input, cached_input_tokens: s.usage.cached, output_tokens: s.usage.output }, total_token_usage: { total_tokens: total } } }));
  }
  writeFileSync(join(dir, `rollout-${s.id}.jsonl`), lines.join("\n") + "\n");
}

/** Hook timing lines (hooks/wit-time.sh's runs.jsonl) in the fixture's Wit data home. */
export function hookRuns(tmp: string, root: string, runs: { script: string; event: string; tool?: string; ms: number; at: number; session?: string; exit?: number }[]) {
  const dir = join(tmp, "data", "logs", slug(root));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "runs.jsonl"), runs.map((r, i) => JSON.stringify({ ts: new Date(r.at).toISOString(), script: r.script, ms: r.ms, exit: r.exit ?? 0, event: r.event, ...(r.tool ? { tool: r.tool } : {}), tool_use_id: `tu-${r.script}-${i}`, session: r.session ?? "s1" })).join("\n") + "\n");
}

/** A commit in the fixture's repo at a fixed time, with a body (co-author trailers) and files. */
export function commit(root: string, tmp: string, at: number, subject: string, body: string, files: Record<string, string>) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  const when = new Date(at).toISOString();
  const env = { ...isolatedGitEnv(process.env), HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x", GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
  execFileSync("git", ["add", "."], { cwd: root, env });
  execFileSync("git", ["commit", "-q", "-m", subject, "-m", body], { cwd: root, env });
}

export type Plugin = { name: string; description: string; keywords?: string[]; license?: string; repo?: string; sha?: string; author?: string };
/** A Claude Code plugin marketplace added on this machine (its local copy), in the fixture's Claude home. */
export function marketplace(tmp: string, name: string, plugins: Plugin[]) {
  const loc = join(tmp, "markets", name);
  mkdirSync(join(loc, ".claude-plugin"), { recursive: true });
  writeFileSync(join(loc, ".claude-plugin", "marketplace.json"), JSON.stringify({ name, plugins: plugins.map((p) => ({ name: p.name, description: p.description, keywords: p.keywords ?? [], ...(p.license ? { license: p.license } : {}), ...(p.author ? { author: { name: p.author } } : {}), source: { source: "github", ...(p.repo ? { repo: p.repo } : {}), ...(p.sha ? { sha: p.sha } : {}) } })) }));
  const file = join(tmp, "claude", "plugins", "known_marketplaces.json");
  mkdirSync(join(file, ".."), { recursive: true });
  let known: Record<string, unknown> = {};
  try {
    known = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    /* the first marketplace */
  }
  known[name] = { installLocation: loc, source: { source: "github", repo: `example/${name}` } };
  writeFileSync(file, JSON.stringify(known));
}

export { NOW };
