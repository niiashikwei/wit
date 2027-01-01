/**
 * Wit as an MCP server: MCP's stdio transport (newline-delimited JSON-RPC) with read-only
 * tools, so Claude, the Claude desktop app and claude.ai artifacts can ask it questions. Nothing
 * leaves your machine.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { answer, TOOLS } from "./api.js";

const PROTOCOL = "2025-06-18";
/** The plugin's version, from its manifest (two folders up in src/ and dist/ alike). */
export const VERSION         = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", ".claude-plugin", "plugin.json"), "utf8")).version;

                       
                 
                              
                  
               
  

                                                                                                                         

/**
 * Answers one request (later, as a promise, when the tool's answer is one); notifications get no answer. What isn't a
 * request object (null, a number, a string, a batch: this protocol has none), or has an id and a method that isn't text,
 * gets Invalid Request, never a throw (UI-36).
 */
export function handle(
  msg         ,
  ctx                                                                     ,
) {
  const reply = (result         )        => ({ jsonrpc: "2.0"         , id: msg.id ?? null, result });
  const fail = (code        , message        ) => ({
    jsonrpc: "2.0"         ,
    id: msg.id ?? null,
    error: { code, message },
  });
  if (msg === null || typeof msg !== "object" || Array.isArray(msg)) return { jsonrpc: "2.0"         , id: null, error: { code: -32600, message: "Invalid Request" } };
  if (msg.id === undefined) return null;
  // A method that isn't text names nothing to call (and one that can't be made text would throw in the answer below).
  if (typeof msg.method !== "string") return fail(-32600, "Invalid Request");
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: msg.params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "wit", version: VERSION },
        instructions:
          "Start with wit_briefing: what matters most right now and what it's worth, each item naming the tool to open next. Numbers about how a project's Claude Code hooks, skills, agents, tokens and prompts are running. Read-only, except wit_prompt_judge (spends tokens, only when asked), wit_prompt_feedback and wit_model_feedback. Actions are listed by wit_actions; applying one is only from the dashboard or `wit apply`.",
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
      // A name that isn't text names no tool: it is refused as an unknown one, never turned into text (UI-36).
      const name = typeof msg.params?.name === "string" ? msg.params.name : "";
      const answered = (data         ) => {
        // MCP's structured result must be an object: a table (a list) goes back as text only.
        const structured =
          data && typeof data === "object" && !Array.isArray(data) ? data : undefined;
        return reply({
          content: [{ type: "text", text: JSON.stringify(data) }],
          ...(structured ? { structuredContent: structured } : {}),
        });
      };
      // A refusal (`Invalid: …` names what the tool takes) or a failure is the tool's answer, not the protocol's.
      const failed = (e         ) => reply({ content: [{ type: "text", text: (e         ).message }], isError: true });
      try {
        const tool = TOOLS.find((t) => t.name === name);
        // An app-only tool (History's page and frames) is never listed for the model, but the desktop app's page asks it (UI-32).
        if (tool?.mcp === false && !tool.app) throw new Error(`${name} is not offered over MCP`);
        // A tool whose page answer is too big for MCP gives MCP its own shape of it (wit_codebase's Map summary).
        const input = msg.params?.arguments ?? {};
        const shaped = (raw         ) => (tool?.mcpAnswer ? tool.mcpAnswer(raw, input) : raw);
        const data = ctx.call(name, input);
        // A read that answers later (History's in-process fill) is awaited.
        return data instanceof Promise ? data.then(shaped).then(answered, failed) : answered(shaped(data));
      } catch (e) {
        return failed(e);
      }
    }
    default:
      return fail(-32601, `Unknown method ${msg.method}`);
  }
}

/** Serves MCP on stdin/stdout for the project at `root`. */
export function serveMcp(
  root        ,
  input                        = process.stdin,
  output                        = process.stdout,
  { call = (name        , args                         ) => answer(name, args, { root }) }                                                                      = {},
) {
  const rl = createInterface({ input });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg         ;
    try {
      msg = JSON.parse(line);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      return;
    }
    const out = handle(msg, { call });
    const write = (o              ) => {
      if (o) output.write(`${JSON.stringify(o)}\n`);
    };
    if (out instanceof Promise) void out.then(write);
    else write(out);
  });
  return rl;
}
