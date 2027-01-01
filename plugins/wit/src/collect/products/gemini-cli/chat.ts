/**
 * One Gemini CLI chat (~/.gemini/tmp/<project hash>/chats/session-*.json), a JSON document the CLI
 * rewrites as the session grows: { sessionId, startTime, lastUpdated, messages }. A message is:
 * - "user": a prompt; `displayContent` is what was typed, `content` what was sent (files expanded);
 * - "gemini": a reply, with its `model`, `tokens` { input (cached included), output, cached,
 *   thoughts, tool } and `toolCalls` { id, name, args, status, result, displayName };
 * - "info", "error", "warning": the CLI's own notes, which aren't events.
 * An MCP tool's display name says its server: "list_prs (github MCP Server)".
 */
import { isTestCommand, testRunFailed, writtenByShell } from "../../../core/code.ts";
import type { ParsedEvent } from "../port.ts";

const GEMINI = "product:gemini-cli";
const WRITES = new Set(["write_file", "replace"]);
const MCP = /^(.+) \((.+) MCP Server\)$/;

type Json = Record<string, any>;

export function chatEvents(doc: unknown): ParsedEvent[] {
  const d = doc as Json;
  if (typeof d?.sessionId !== "string" || !Array.isArray(d.messages)) return [];
  const session = d.sessionId;
  const id = (x: unknown) => `gemini:${session}:${x}`;
  const events: ParsedEvent[] = [];
  const times: number[] = [];

  for (const m of d.messages as Json[]) {
    const at = Date.parse(m?.timestamp);
    if (Number.isNaN(at)) continue;
    if (m.type === "user") {
      const text = textOf(m.displayContent ?? m.content);
      if (!text.trim()) continue;
      events.push({ type: "prompt", session, at, chars: text.length, text });
    } else if (m.type === "gemini") {
      const t: Json = m.tokens ?? {};
      const n = (k: string) => Number(t[k]) || 0;
      events.push({
        type: "usage",
        usage: { session, messageId: id(m.id), at, model: typeof m.model === "string" ? m.model : null, input: Math.max(0, n("input") - n("cached")) + n("tool"), output: n("output") + n("thoughts"), cacheRead: n("cached"), cacheWrite: 0, cacheWrite1h: 0, toolId: null },
      });
      for (const c of Array.isArray(m.toolCalls) ? m.toolCalls.filter(isRecord) : []) events.push(...callEvents(c, id(c.id), session, at));
    } else continue;
    times.push(at);
  }
  if (!events.length) return [];
  const startedAt = Date.parse(d.startTime), endedAt = Date.parse(d.lastUpdated);
  events.push({ type: "session", session: { id: session, family: "gemini-cli", startedAt: Number.isNaN(startedAt) ? Math.min(...times) : startedAt, endedAt: Number.isNaN(endedAt) ? Math.max(...times) : endedAt } });
  return events;
}

/** Whether a value read from the chat is a record (a call), not text, a number, a list or nothing. */
const isRecord = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);

/** A tool call, and once it has finished, its result and what it did: the files it wrote, the tests it ran. */
function callEvents(c: Json, id: string, session: string, at: number): ParsedEvent[] {
  const mcp = String(c.displayName).match(MCP);
  const tool = mcp ? { toolId: `mcp:${mcp[2]}`, component: mcp[1]! } : { toolId: GEMINI, component: String(c.name) };
  const events: ParsedEvent[] = [{ type: "call", call: { id, session, at, ...tool, ok: null, resultChars: 0 } }];
  if (c.status !== "success" && c.status !== "error" && c.status !== "cancelled") return events;
  const text = textOf(c.result);
  const ok = c.status === "success" && !exitedBadly(text);
  events.push({ type: "result", callId: id, chars: text.length, ok });
  const args: Json = c.args ?? {};
  const command = c.name === "run_shell_command" && typeof args.command === "string" ? args.command : "";
  const paths = WRITES.has(c.name) && typeof args.file_path === "string" ? [args.file_path] : writtenByShell(command);
  if (ok) paths.forEach((path, i) => events.push({ type: "edit", edit: { id: paths.length > 1 ? `${id}#${i}` : id, session, at, path } }));
  if (isTestCommand(command)) events.push({ type: "testrun", run: { id, session, at, passed: !testRunFailed(text, !ok) } });
  return events;
}

/** A shell command's output ends with its exit code; anything but 0 failed. */
function exitedBadly(text: string): boolean {
  const code = text.match(/\bExit Code: (-?\d+)/);
  return code !== null && code[1] !== "0";
}

/** The text in a message or result: a string, text parts, or a function response's output, error or whole value. */
function textOf(x: unknown): string {
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return x.map(textOf).join("");
  const part = x as Json;
  if (typeof part?.text === "string") return part.text;
  const r = part?.functionResponse?.response;
  if (r === undefined || r === null) return "";
  return typeof r.output === "string" ? r.output : typeof r.error === "string" ? r.error : JSON.stringify(r);
}
