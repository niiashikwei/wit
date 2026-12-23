/**
 * Wit as an MCP server: MCP's stdio transport (newline-delimited JSON-RPC) with read-only
 * tools, so Claude, the Claude desktop app and claude.ai artifacts can ask it questions. Nothing
 * leaves your machine.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { answer, TOOLS } from "./api.ts";

const PROTOCOL = "2025-06-18";
/** The plugin's version, from its manifest (two folders up in src/ and dist/ alike). */
export const VERSION: string = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", ".claude-plugin", "plugin.json"), "utf8")).version;

export type Message = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: any;
};

/** Answers one request; notifications get no answer. */
export function handle(
  msg: Message,
  ctx: { call: (name: string, input: Record<string, unknown>) => unknown },
) {
  const reply = (result: unknown) => ({ jsonrpc: "2.0" as const, id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({
    jsonrpc: "2.0" as const,
    id: msg.id ?? null,
    error: { code, message },
  });
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: msg.params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "wit", version: VERSION },
        instructions:
          "Numbers about how a project's Claude Code hooks, skills, agents, tokens and prompts are running. Read-only, except wit_prompt_judge (spends tokens, only when asked), wit_prompt_feedback and wit_model_feedback. Actions are listed by wit_actions; applying one is only from the dashboard or `wit apply`.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: TOOLS.filter((t) => t.mcp !== false).map((t) => ({
          name: t.name,
          description: t.metrics
            ? `${t.description} Metric ids (see wit_definitions): ${[...new Set(Object.values(t.metrics))].join(", ")}.`
            : t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: !t.write, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      try {
        const tool = TOOLS.find((t) => t.name === name);
        if (tool?.mcp === false) throw new Error(`${name} is not offered over MCP`);
        const raw = ctx.call(name, msg.params?.arguments ?? {});
        const data = tool?.mcpAnswer ? tool.mcpAnswer(raw) : raw;
        // MCP's structured result must be an object: a table (a list) goes back as text only.
        const structured =
          data && typeof data === "object" && !Array.isArray(data) ? data : undefined;
        return reply({
          content: [{ type: "text", text: JSON.stringify(data) }],
          ...(structured ? { structuredContent: structured } : {}),
        });
      } catch (e) {
        return reply({ content: [{ type: "text", text: (e as Error).message }], isError: true });
      }
    }
    default:
      return fail(-32601, `Unknown method ${msg.method}`);
  }
}

/** Serves MCP on stdin/stdout for the project at `root`. */
export function serveMcp(
  root: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
) {
  const call = (name: string, args: Record<string, unknown>) => answer(name, args, { root });
  const rl = createInterface({ input });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg: Message;
    try {
      msg = JSON.parse(line);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      return;
    }
    const out = handle(msg, { call });
    if (out) output.write(`${JSON.stringify(out)}\n`);
  });
  return rl;
}
