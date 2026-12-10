/**
 * One Cursor conversation ("composer") and its messages ("bubbles"), as Cursor keeps them in its
 * state.vscdb: composerData:<id> holds { composerId, createdAt, lastUpdatedAt, modelConfig, and
 * fullConversationHeadersOnly (the bubbles' ids in order) or, in older versions, `conversation` with
 * the bubbles inline }; bubbleId:<composer>:<bubble> holds one bubble:
 * - type 1: what the person typed (`text`);
 * - type 2: a reply, with `tokenCount` { inputTokens, outputTokens } (often 0: recent versions stop
 *   recording them, and a reply with none recorded isn't counted) and maybe `toolFormerData`, a tool
 *   it ran: { name, status, rawArgs or params, result }.
 * A bubble without a time follows the conversation's start, in order, a millisecond apart.
 */
import { editKind, isTestCommand, testRunFailed, writtenByShell } from "../../../core/code.js";
                                              

const CURSOR = "product:cursor";
const MCP = /^mcp_([a-z0-9-]+)_(.+)$/i;
const WRITES = new Set(["edit_file", "search_replace", "write"]);

                                

export function composerEvents(composer         , bubble                                  )                {
  const c = composer        ;
  if (typeof c?.composerId !== "string") return [];
  const session = c.composerId;
  const list            = Array.isArray(c.conversation) ? c.conversation : (Array.isArray(c.fullConversationHeadersOnly) ? c.fullConversationHeadersOnly : []).map((h      ) => bubble(String(h?.bubbleId)));
  const events                = [];
  const times           = [];

  list.forEach((x, i) => {
    const b = x        ;
    const at = timeOf(b?.createdAt) ?? (typeof c.createdAt === "number" ? c.createdAt + i + 1 : null);
    if (!b || at === null) return;
    const before = events.length;
    if (b.type === 1 && typeof b.text === "string" && b.text.trim()) events.push({ type: "prompt", session, at, chars: b.text.length, text: b.text });
    if (b.type === 2) {
      const input = Number(b.tokenCount?.inputTokens) || 0, output = Number(b.tokenCount?.outputTokens) || 0;
      const model = b.modelInfo?.modelName ?? c.modelConfig?.modelName ?? null;
      if (input + output > 0) events.push({ type: "usage", usage: { session, messageId: `cursor:${session}:${b.bubbleId}`, at, model, input, output, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, toolId: null } });
      if (b.toolFormerData) events.push(...toolEvents(b.toolFormerData, `cursor:${session}:${b.bubbleId}`, session, at));
    }
    if (events.length > before) times.push(at);
  });
  if (!events.length) return [];
  const startedAt = typeof c.createdAt === "number" ? c.createdAt : Math.min(...times);
  const endedAt = typeof c.lastUpdatedAt === "number" ? c.lastUpdatedAt : Math.max(...times);
  events.push({ type: "session", session: { id: session, family: "cursor", startedAt, endedAt } });
  return events;
}

/** A tool call, and once it's done, its result and what it did: the files it wrote, the tests it ran. */
function toolEvents(t      , id        , session        , at        )                {
  const name = String(t.name), mcp = name.match(MCP);
  const events                = [{ type: "call", call: { id, session, at, toolId: mcp ? `mcp:${mcp[1]}` : CURSOR, component: mcp ? mcp[2]  : name, ok: null, resultChars: 0 } }];
  if (t.status !== "completed" && t.status !== "error" && t.status !== "cancelled") return events;
  const text = typeof t.result === "string" ? t.result : "";
  const exit = parse(text)?.exitCode;
  const ok = t.status === "completed" && !(typeof exit === "number" && exit !== 0);
  events.push({ type: "result", callId: id, chars: text.length, ok });
  const args = parse(t.rawArgs ?? t.params) ?? {};
  const command = name === "run_terminal_cmd" && typeof args.command === "string" ? args.command : "";
  const target = args.target_file ?? args.file_path;
  const paths = WRITES.has(name) && typeof target === "string" ? [target] : writtenByShell(command);
  if (ok) paths.forEach((path, i) => events.push({ type: "edit", edit: { id: paths.length > 1 ? `${id}#${i}` : id, session, at, path, kind: editKind(path) } }));
  if (isTestCommand(command)) events.push({ type: "testrun", run: { id, session, at, passed: !testRunFailed(text, !ok) } });
  return events;
}

/** A bubble's time: milliseconds, or an ISO string. */
function timeOf(v         )                {
  const t = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? null : t;
}

function parse(text         )              {
  try {
    const v = JSON.parse(String(text));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
