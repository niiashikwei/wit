// History over MCP (ARCH-32): wit_evolution's compact answer and its contract, the app-only _page and
// _frames, the HTTP-only authors tool, the surface contract every History read relies on (a promise
// awaited, `Invalid: …` as isError), and scripted MCP sessions from {} on the scenario seeds.
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { handle, serveMcp } from "../src/surfaces/mcp.ts";

const call = (name: string, args: Record<string, unknown> = {}, id = 1) => ({ jsonrpc: "2.0" as const, id, method: "tools/call", params: { name, arguments: args } });

// @req ARCH-32
test("over MCP a read whose answer is a promise is awaited, and a read refused as Invalid (thrown or rejected) is isError with its text", async () => {
  const answers: Record<string, () => unknown> = {
    later: () => Promise.resolve({ later: true }),
    thrown: () => {
      throw new Error("Invalid: at/from/to are commits (SHA, tag, release or HEAD)");
    },
    rejected: () => Promise.reject(new Error("Invalid: detail is one of compact, teaser")),
  };
  const ctx = { call: (name: string) => answers[name]!() };
  assert.deepEqual(await handle(call("later"), ctx), { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: '{"later":true}' }], structuredContent: { later: true } } });
  assert.deepEqual(await handle(call("thrown"), ctx), { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Invalid: at/from/to are commits (SHA, tag, release or HEAD)" }], isError: true } });
  assert.deepEqual(await handle(call("rejected"), ctx), { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Invalid: detail is one of compact, teaser" }], isError: true } });
  // The stdio server writes a later answer when it comes.
  const input = new PassThrough();
  const output = new PassThrough();
  const rl = serveMcp("/nowhere", input, output, { call: ctx.call });
  input.write(`${JSON.stringify(call("later", {}, 7))}\n`);
  const line = await new Promise<string>((ok) => output.once("data", (b: Buffer) => ok(b.toString())));
  assert.deepEqual(JSON.parse(line).result.structuredContent, { later: true });
  rl.close();
});

// @req UI-32 ARCH-32
test("the app-only tools (History's _page and _frames) are answered on tools/call, for the desktop app's page, though tools/list never offers them; the authors tool and the writes stay refused", () => {
  const asked: string[] = [];
  const ctx = { call: (name: string) => (asked.push(name), { ok: name }) };
  const list = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
  for (const n of ["wit_evolution_page", "wit_evolution_frames"]) {
    assert.ok(!list.includes(n), `${n} isn't listed for the model`);
    const r = handle(call(n, { detail: "page" }), ctx) as { result: { isError?: boolean; structuredContent: unknown } };
    assert.equal(r.result.isError, undefined, n);
    assert.deepEqual(r.result.structuredContent, { ok: n });
  }
  for (const n of ["wit_evolution_authors", "wit_mute", "wit_unmute"]) {
    const r = handle(call(n, {}), ctx) as { result: { isError?: boolean; content: { text: string }[] } };
    assert.equal(r.result.isError, true, n);
    assert.match(r.result.content[0]!.text, /not offered over MCP/, n);
  }
  assert.deepEqual(asked, ["wit_evolution_page", "wit_evolution_frames"], "a refused tool never runs");
});
