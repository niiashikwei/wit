import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { AiderSource } from "../src/collect/products/aider/source.ts";
import { fixture } from "./products-helpers.ts";
import { sourceAdapterContract } from "./products-contract.ts";

const HISTORY = "# aider chat started at 2026-07-21 10:26:01\n\n#### fix the login\n\n> Tokens: 2.5k sent, 98 received.\n";

// @req PROD-5
test("Aider: the chat history in the project's root, read whole whenever it changes", () => {
  const root = fixture({ ".aider.chat.history.md": HISTORY });
  const [s, ...more] = new AiderSource(root).sources();
  assert.equal(more.length, 0);
  assert.equal(s?.kind, "snapshot");
  if (s?.kind !== "snapshot") return;
  assert.deepEqual(s.read().map((e) => e.type), ["prompt", "usage", "session"]);
  rmSync(s.path);
  assert.equal(s.mark(), null);
  assert.throws(() => s.read(), { code: "ENOENT" }, "gone between a refresh's mark and its read");
});

sourceAdapterContract(
  "Aider",
  () => new AiderSource(fixture({ ".aider.chat.history.md": HISTORY })),
  () => new AiderSource(fixture({ "README.md": "no aider here" })),
  () => new AiderSource(fixture({ ".aider.chat.history.md/a-folder": "in its place" })),
);
