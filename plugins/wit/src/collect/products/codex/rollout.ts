/**
 * One Codex rollout (~/.codex/sessions/…/rollout-*.jsonl), line by line. Each line is
 * { timestamp, type, payload }:
 * - turn_context names the model for the turn;
 * - event_msg/token_count carries a reply's tokens (input includes cached; output includes reasoning);
 * - response_item/message from the user is a prompt, unless it's context Codex added (<environment_context>…);
 * - function_call and custom_tool_call are tool calls, settled by their *_output. In code mode the
 *   `exec` tool runs a script whose `tools.<name>(…)` calls say what it did.
 */
import { isTestCommand, patchedPaths, testRunFailed, writtenByShell } from "../../../core/code.ts";
import type { ParsedEvent } from "../port.ts";
import type { LineParser } from "../port.ts";

const CODEX = "product:codex";

export interface RolloutOptions {
  /** The session the rollout counts in: its own, or its parent's for a subagent. */
  session: string;
  /** The rollout's first model: the one in use where reading starts when no earlier read remembered another. */
  model: string | null;
  /** For a subagent: the tool its tokens are charged to. Its user messages are its parent's instructions, not prompts. */
  agentToolId?: string;
}

interface Watched {
  paths: string[];
  test: boolean;
}

type Json = Record<string, any>;

export function createRolloutParser(opts: RolloutOptions): LineParser {
  const { session } = opts;
  let model = opts.model;
  const watching = new Map<string, Watched>();

  function call(id: string, at: number, tool: { toolId: string; component: string }, watched: Watched): ParsedEvent[] {
    watching.set(id, watched);
    return [{ type: "call", call: { id, session, at, ...tool, ok: null, resultChars: 0 } }];
  }

  function output(id: string, at: number, out: unknown): ParsedEvent[] {
    const parts = typeof out === "string" ? [out] : Array.isArray(out) ? out.map((i) => (typeof i?.text === "string" ? i.text : "")) : [];
    const text = parts.join("\n");
    const ok = !failed(text);
    const events: ParsedEvent[] = [{ type: "result", callId: id, chars: parts.reduce((n, p) => n + p.length, 0), ok }];
    const w = watching.get(id);
    watching.delete(id);
    if (!w) return events;
    if (ok) w.paths.forEach((path, i) => events.push({ type: "edit", edit: { id: w.paths.length > 1 ? `${id}#${i}` : id, session, at, path } }));
    if (w.test) events.push({ type: "testrun", run: { id, session, at, passed: !testRunFailed(text, !ok) } });
    return events;
  }

  function record(type: unknown, p: Json, at: number): ParsedEvent[] {
    if (type === "turn_context") {
      if (typeof p.model === "string") model = p.model;
      return [];
    }
    if (type === "event_msg" && p.type === "token_count") {
      const u = p.info?.last_token_usage;
      if (!u) return [];
      const cached = Number(u.cached_input_tokens) || 0, written = Number(u.cache_write_input_tokens) || 0;
      const total = p.info.total_token_usage?.total_tokens ?? `@${at}`;
      return [{
        type: "usage",
        usage: { session, messageId: `codex:${session}:${total}`, at, model, input: Math.max(0, (Number(u.input_tokens) || 0) - cached - written), output: Number(u.output_tokens) || 0, cacheRead: cached, cacheWrite: written, cacheWrite1h: 0, toolId: opts.agentToolId ?? null },
      }];
    }
    if (type !== "response_item") return [];
    const id = String(p.call_id);
    switch (p.type) {
      case "message": {
        if (p.role !== "user" || opts.agentToolId || !Array.isArray(p.content)) return [];
        const text = p.content.map((c: Json) => (typeof c?.text === "string" ? c.text : "")).join("");
        return text.trim() && !/^\s*<[\w-]+>/.test(text) ? [{ type: "prompt", session, at, chars: text.length, text }] : [];
      }
      case "function_call": {
        const args = parse(p.arguments) ?? {};
        const cmd = [args.cmd].flat().filter((x) => typeof x === "string").join(" ");
        const mcp = String(p.namespace).match(/^mcp__(\w+?)(?:__|$)/);
        const tool = mcp ? { toolId: `mcp:${mcp[1]}`, component: String(p.name) } : { toolId: CODEX, component: p.namespace ? `${p.namespace}.${p.name}` : String(p.name) };
        return call(id, at, tool, { paths: writtenByShell(cmd), test: isTestCommand(cmd) });
      }
      case "custom_tool_call": {
        const input = String(p.input);
        if (p.name !== "exec") return call(id, at, { toolId: CODEX, component: String(p.name) }, { paths: p.name === "apply_patch" ? patchedPaths(input) : [], test: false });
        const inner = [...input.matchAll(/\btools\.(\w+)\s*\(/g)].map((m) => m[1]!);
        const commands = [...input.matchAll(/\bcmd\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g)].map((m) => literal(m[1]!));
        const paths = [...patchedPaths(input.replace(/\\n/g, "\n")), ...commands.flatMap(writtenByShell)];
        return call(id, at, inner.length ? innerTool(inner[0]!) : { toolId: CODEX, component: "exec" }, { paths: [...new Set(paths)], test: commands.some(isTestCommand) });
      }
      case "function_call_output":
      case "custom_tool_call_output":
        return output(id, at, p.output);
      default:
        return [];
    }
  }

  return {
    parse(line: string): ParsedEvent[] {
      const d = parse(line);
      if (typeof d?.payload !== "object" || d.payload === null) return [];
      const at = Date.parse(d.timestamp);
      if (Number.isNaN(at)) return [];
      const events = record(d.type, d.payload, at);
      return events.length ? [...events, { type: "session", session: { id: session, family: "codex", startedAt: at, endedAt: at } }] : [];
    },
    // The model in use is all a later read needs: the calls awaiting their output only feed edits and test runs, which the store doesn't keep.
    state: () => JSON.stringify({ model }),
    resume(state: string | null) {
      const kept = parse(state)?.model;
      model = typeof kept === "string" ? kept : opts.model;
    },
  };
}

/** A tool a code-mode script calls: an MCP server's (mcp__server__tool) or Codex's own (web__run is web.run). */
function innerTool(name: string): { toolId: string; component: string } {
  const mcp = name.match(/^mcp__(\w+?)__(\w+)$/);
  return mcp ? { toolId: `mcp:${mcp[1]}`, component: mcp[2]! } : { toolId: CODEX, component: name.replace(/__/g, ".") };
}

/** A command's outcome: a failed script, or a non-zero exit code. */
function failed(text: string): boolean {
  if (/^\s*Script failed/.test(text)) return true;
  const code = text.match(/(?:exit_code|Exit code|Process exited with code)\W{0,3}(-?\d+)/i);
  return code !== null && code[1] !== "0";
}

/** What a JavaScript escape of one letter stands for; any other escaped character stands for itself. */
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

/**
 * A JavaScript string literal's value, whatever its quotes, with its escapes read as JavaScript reads
 * them (\n, \x41, \u00e9, \u{1F600}; \' and \$ are ' and $). Never JSON: a script's literal may hold
 * escapes and raw control characters JSON has none of. A code point past the last one is dropped.
 */
function literal(quoted: string): string {
  return quoted.slice(1, -1).replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(.))/g, (_, braced, u, x, c) => {
    const hex = braced ?? u ?? x;
    if (hex === undefined) return ESCAPES[c] ?? c;
    const point = parseInt(hex, 16);
    return point > 0x10ffff ? "" : String.fromCodePoint(point);
  });
}

function parse(text: unknown): Json | null {
  try {
    const v = JSON.parse(String(text));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
