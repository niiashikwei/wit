/**
 * One Copilot chat session in VS Code: workspaceStorage/<hash>/chatSessions/<id>.json, rewritten as
 * the chat goes on. { sessionId, creationDate, lastMessageDate, requests } where each request has
 * the prompt (`message.text`), its `timestamp` and a `response`: a list of parts, among them
 * - "toolInvocationSerialized": a tool Copilot ran ({ toolId, toolCallId, isConfirmed, isComplete });
 *   an MCP server's tools are named mcp_<server>_<tool>;
 * - "textEditGroup": an edit to the file at `uri`.
 * Copilot records no token counts, and no times inside a response, so a response's parts keep their
 * order a millisecond apart after its prompt.
 */
import { editKind } from "../../../core/code.ts";
import type { ParsedEvent } from "../port.ts";

const COPILOT = "product:copilot";
const MCP = /^mcp_([a-z0-9-]+)_(.+)$/i;

type Json = Record<string, any>;

export function chatEvents(doc: unknown): ParsedEvent[] {
  const d = doc as Json;
  if (typeof d?.sessionId !== "string" || !Array.isArray(d.requests)) return [];
  const session = d.sessionId;
  const events: ParsedEvent[] = [];
  const times: number[] = [];

  for (const r of d.requests as Json[]) {
    const at = r?.timestamp;
    if (typeof at !== "number") continue;
    const before = events.length;
    const text = String(r.message?.text ?? "");
    if (text.trim()) events.push({ type: "prompt", session, at, chars: text.length, text });
    const parts: Json[] = Array.isArray(r.response) ? r.response : [];
    let seq = 0, edits = 0;
    for (const p of parts) {
      if (p?.kind === "toolInvocationSerialized") {
        const id = `copilot:${session}:${p.toolCallId}`, toolId = String(p.toolId);
        const mcp = toolId.match(MCP);
        events.push({ type: "call", call: { id, session, at: at + ++seq, toolId: mcp ? `mcp:${mcp[1]}` : COPILOT, component: mcp ? mcp[2]! : toolId, ok: null, resultChars: 0 } });
        if (p.isComplete !== false) events.push({ type: "result", callId: id, chars: 0, ok: p.isConfirmed !== false && p.resultDetails?.isError !== true });
      } else if (p?.kind === "textEditGroup") {
        const path = p.uri?.fsPath ?? p.uri?.path;
        if (typeof path !== "string") continue;
        events.push({ type: "edit", edit: { id: `copilot:${session}:${r.requestId}:${edits++}`, session, at: at + ++seq, path, kind: editKind(path) } });
      }
    }
    if (events.length > before) times.push(at);
  }
  if (!events.length) return [];
  const startedAt = typeof d.creationDate === "number" ? d.creationDate : Math.min(...times);
  const endedAt = typeof d.lastMessageDate === "number" ? d.lastMessageDate : Math.max(...times);
  events.push({ type: "session", session: { id: session, family: "copilot", startedAt, endedAt } });
  return events;
}
