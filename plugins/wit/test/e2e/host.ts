// The page as a desktop-app (claude.ai) host page in the browser specs (UI-32): window.claude.use gives MCP and
// sampling. Each tools/call is answered by the MCP server's own handle() (mcp.ts), so a tool it refuses fails here and
// an answer it reshapes arrives reshaped; what handle() calls is read from the spec's server by the page itself, so a
// test sees and routes those reads. Each call is kept with its input and the page's time (window.__inputs:
// [tool, input, Date.now()]).
import type { Page } from "@playwright/test";
import { TOOLS } from "../../src/surfaces/api.ts";
import { handle } from "../../src/surfaces/mcp.ts";

/** A tool's answer from the spec's server, asked for in the page: a write (the Coach's feedback) goes as the POST that server takes. */
const answerIn = (page: Page, tool: string, input: Record<string, unknown>) =>
  page.evaluate(async ([name, args, write]) => {
    const qs = new URLSearchParams();
    for (const [a, b] of Object.entries(args)) if (b != null && b !== "") qs.set(a, String(b));
    const r = write
      ? await fetch(`/api/${name}`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify(args) })
      : await fetch(`/api/${name}?${qs}`);
    const body = await r.json();
    if (!r.ok) throw new Error(body.error);
    return body as unknown;
  }, [tool, input, !!TOOLS.find((t) => t.name === tool)?.write] as const);

type CallResult = { result: { content: { text: string }[]; structuredContent?: unknown; isError?: true } };
/** What the page gets for a tools/call: the structured answer, a list (which MCP sends as text only) read from its text, or why it failed. */
async function callTool(page: Page, name: string, input: Record<string, unknown>) {
  const { result } = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }, { call: (n, args) => answerIn(page, n, args) })) as CallResult;
  const text = result.content[0]!.text;
  return result.isError ? { error: text } : { payload: result.structuredContent ?? JSON.parse(text) };
}

/** Makes the page a desktop-app host page: window.claude.use gives MCP and sampling. */
export async function asHost(page: Page, o: { approval?: boolean; mcp?: boolean; sample?: boolean; fail?: string } = {}) {
  await page.exposeFunction("__mcp", (tool: string, input: Record<string, unknown>) => callTool(page, tool, input));
  await page.addInitScript((opts) => {
    const w = window as any;
    w.__asked = [];
    w.__inputs = [];
    w.__approved = !opts.approval;
    w.__sampleMode = "ok";
    w.claude = {
      use: async (k: string) => {
        if (k === "mcp") {
          if (opts.mcp === false) return null;
          return {
            callTool: async (_server: string, tool: string, input: Record<string, unknown>) => {
              w.__asked.push(tool);
              w.__inputs.push([tool, input, Date.now()]);
              if (opts.fail) throw { code: opts.fail };
              if (!w.__approved) throw { code: "approval_required" };
              const out = await w.__mcp(tool, input ?? {});
              if (out.error) throw { code: "tool_error", message: out.error };
              return out;
            },
          };
        }
        if (k === "sample") {
          if (opts.sample === false) throw new Error("no sampling here");
          return async (prompt: string, { onText }: { onText: (t: { text: string }) => void }) => {
            w.__prompt = prompt;
            if (w.__sampleMode !== "ok") throw { code: w.__sampleMode };
            onText({ text: "Because…" });
            return { text: "Because Wit can count verdicts then." };
          };
        }
        return null;
      },
    };
  }, o);
}
