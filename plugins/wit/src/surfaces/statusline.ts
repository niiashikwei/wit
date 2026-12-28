/**
 * Claude Code statusline: model · context used · cache hit · tokens saved · session cost. Reads
 * only usage numbers. Set it with
 * `"statusLine": {"type": "command", "command": "sh /path/to/wit/plugins/wit/bin/wit-node /path/to/wit/plugins/wit/dist/surfaces/statusline.js"}`
 * (through Wit's Node launcher, PKG-15, so a project's old Node first on the PATH never runs it).
 */
import { readFileSync } from "node:fs";
import { floorDiv, get, lines, num, pyFixed, pyText, truthy } from "../hooks/compat.ts";
import { fmtTokens, h, loadState } from "../hooks/store.ts";

/** The statusline for the JSON Claude Code sends on stdin. */
export function statusline(stdin: string): string {
  let inp: unknown;
  try {
    inp = JSON.parse(stdin);
  } catch {
    inp = {};
  }
  const model = get(get(inp, "model") || {}, "display_name", "?");
  const window = get(get(inp, "context_window") || {}, "context_window_size") || 200000;
  let last: any = null;
  try {
    for (const line of lines(pyText(readFileSync(get(inp, "transcript_path", "")))))
      if (line.includes('"usage"')) {
        const rec = JSON.parse(line);
        if (get(rec, "type") === "assistant") last = rec.message.usage;
      }
  } catch {
    /* no transcript yet */
  }
  const parts = [String(model)];
  if (truthy(last)) {
    const cr = num(get(last, "cache_read_input_tokens", 0) || 0);
    const ctx = num(get(last, "input_tokens", 0) || 0) + cr + num(get(last, "cache_creation_input_tokens", 0) || 0);
    parts.push(`ctx ${floorDiv(ctx * 100, window)}%`);
    if (ctx) parts.push(`cache ${floorDiv(cr * 100, ctx)}%`);
  }
  try {
    const saved = loadState(h(get(inp, "session_id", ""))).saved;
    if (truthy(saved)) parts.push(`saved ~${fmtTokens(saved)}`);
  } catch {
    /* no data folder */
  }
  const cost = get(get(inp, "cost") || {}, "total_cost_usd");
  if (cost !== null) parts.push(`$${pyFixed(num(cost), 2)}`);
  return parts.join(" · ");
}

/* node:coverage ignore next */
if (import.meta.main) console.log(statusline(readFileSync(0, "utf8")));
