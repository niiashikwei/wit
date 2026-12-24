// The browser specs' desktop-app shim (test/e2e/host.ts, UI-32): it refuses what MCP's tools/call refuses, every
// tool that is neither offered over MCP nor app-visible, so its list is held to the registry here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TOOLS } from "../src/surfaces/api.ts";
import { HOST_REFUSED } from "./e2e/host.ts";

// @req UI-32
test("the desktop-app shim refuses exactly the registry's tools that are neither offered over MCP nor app-visible (History's _page and _frames are served)", () => {
  const refused = TOOLS.filter((t) => t.mcp === false && !t.app).map((t) => t.name).sort();
  assert.deepEqual([...HOST_REFUSED].sort(), refused);
  for (const n of ["wit_evolution_page", "wit_evolution_frames", "wit_evolution"]) assert.ok(!HOST_REFUSED.includes(n), n);
});
