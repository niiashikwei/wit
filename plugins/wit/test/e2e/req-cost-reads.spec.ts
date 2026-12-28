/**
 * Wit's own tool results read in your sessions (BUD-6, BUD-17), in headless Chrome on a frozen store: a
 * session that called a Wit MCP tool whose result was 4,000 characters, read by Sonnet. The Cost
 * view's card of Wit's own spend shows it as its own part, counted from Claude Code's usage: the
 * turn's input growth less the last reply (2,000 − 900 − 100) as a cache write at that model's price,
 * beside the API's answer. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-reads
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { slug } from "../../src/core/paths.ts";
import { priceOf } from "../../src/core/pricing.ts";
import { fmtMoney } from "../../web/src/format.js";
import { NOW, uiTest } from "./fixtures.ts";
import { answers, squash, view } from "./req-cost-helpers.ts";

const MODEL = "claude-sonnet-4-5";
const RESULT_CHARS = 4000; // 1,000 tokens at 4 characters a token, as the turn's growth says too
const test = uiTest("wit-req-reads", {
  extra: (root, tmp) => {
    const b = { sessionId: "w1", cwd: root, gitBranch: "main" };
    let t = NOW - 30 * 60_000;
    const at = () => new Date((t += 20_000)).toISOString();
    const lines = [
      { ...b, type: "user", timestamp: at(), uuid: "w1-u0", message: { role: "user", content: "how is the project doing?" } },
      { ...b, type: "assistant", timestamp: at(), uuid: "w1-a0", message: { model: MODEL, role: "assistant", usage: { input_tokens: 900, output_tokens: 100 }, content: [{ type: "tool_use", id: "w1-t0", name: "mcp__plugin_wit_wit__wit_overview", input: {} }] } },
      { ...b, type: "user", timestamp: at(), uuid: "w1-r0", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "w1-t0", content: "x".repeat(RESULT_CHARS) }] } },
      { ...b, type: "assistant", timestamp: at(), uuid: "w1-a1", message: { model: MODEL, role: "assistant", usage: { input_tokens: 2000, output_tokens: 80 }, content: [{ type: "text", text: "It is doing well." }] } },
    ];
    writeFileSync(join(tmp, "claude", "projects", slug(root), "w1.jsonl"), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  },
});

type Budget = { cost: number; parts: { id: string; label: string; unit: string; count: number; cost: number; unpriced: number }[] };

// @req BUD-6 BUD-17
test("Wit's tool results read in a session show as their own part of Wit's spend: counted from Claude Code's usage, the turn's growth as a cache write at the reading model's price", async ({ S }) => {
  const o = await view(S, "#cost");
  const [b] = answers<Budget>(S, o, "wit_budget");
  const reads = b.parts.find((p) => p.id === "reads")!;
  const expected = ((2000 - 900 - 100) * priceOf(MODEL)!.cacheWrite) / 1e6;
  assert.equal(reads.count, 1);
  assert.equal(reads.unpriced, 0);
  assert.ok(Math.abs(reads.cost - expected) < 1e-12, `${reads.cost} vs ${expected}`);
  const items = (await o.page.locator("section.budget ul.plain li").allInnerTexts()).map(squash);
  const line = items.find((i) => i.startsWith(reads.label));
  assert.ok(line, `a line for ${reads.label} in ${JSON.stringify(items)}`);
  assert.equal(line, `${reads.label} 1 result · ${fmtMoney(expected)}`, "its count and its dollars at the reading model's cache-write price");
  assert.match(reads.label, /counted from Claude Code's usage/);
  assert.deepEqual(o.errors, []);
  await o.page.close();
});
