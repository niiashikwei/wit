// The page as a desktop-app (claude.ai) host page in the browser specs (UI-32): window.claude.use gives MCP, here
// over Wit's own /api, and sampling. Like the MCP server (mcp.ts's tools/call), the shim refuses every tool that is
// neither offered over MCP nor app-visible (HOST_REFUSED, held to the registry by test/host-shim.test.ts), so a page
// that asks for one in the desktop app fails here as it would there. Each call is kept with its input and the page's
// time (window.__inputs: [tool, input, Date.now()]).
import type { Page } from "@playwright/test";

/** The tools MCP's tools/call refuses (mcp: false and not app): the writes, which go as a POST, the authors tool and Replay TDD's (PRAC-31). */
export const HOST_REFUSED = [
  "wit_action_apply", "wit_action_dismiss", "wit_action_undo", "wit_bench_run", "wit_budget_set", "wit_evolution_authors", "wit_item_toggle",
  "wit_mute", "wit_pick_folder", "wit_practice_score", "wit_practice_toggle", "wit_practices_all", "wit_prompts_reset", "wit_rate_set", "wit_replay_cancel",
  "wit_replay_run", "wit_replay_status", "wit_router_toggle", "wit_router_tune", "wit_scan", "wit_targets_init", "wit_trial_end",
  "wit_trial_start", "wit_unmute",
];

/** The writes MCP does take (the Coach's feedback): Wit's own server takes them only as a POST. */
const POSTED = ["wit_prompt_feedback", "wit_model_feedback"];

/** Makes the page a desktop-app host page: window.claude.use gives MCP (over Wit's own /api) and sampling. */
export async function asHost(page: Page, o: { approval?: boolean; mcp?: boolean; sample?: boolean; fail?: string } = {}) {
  await page.addInitScript(([opts, refused, posted]) => {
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
              if (refused.includes(tool)) throw { code: "tool_error", message: `${tool} is not offered over MCP` };
              const write = posted.includes(tool);
              const qs = new URLSearchParams();
              for (const [a, b] of Object.entries(input ?? {})) if (b != null && b !== "") qs.set(a, String(b));
              const r = write
                ? await fetch(`/api/${tool}`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify(input) })
                : await fetch(`/api/${tool}?${qs}`);
              const body = await r.json();
              if (!r.ok) throw { code: "tool_error", message: body.error };
              return { payload: body };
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
  }, [o, HOST_REFUSED, POSTED] as const);
}
