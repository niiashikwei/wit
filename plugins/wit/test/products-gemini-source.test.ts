import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { GeminiSource, projectHash } from "../src/collect/products/gemini-cli/source.ts";
import { fixture } from "./products-helpers.ts";
import { sourceAdapterContract } from "./products-contract.ts";

const root = "/Users/me/projects/app";
const hash = createHash("sha256").update(root).digest("hex");
const T = "2026-07-21T09:40:00.000Z";
const chat = (id: string) => JSON.stringify({ sessionId: id, projectHash: hash, startTime: T, lastUpdated: T, messages: [{ id: "u", timestamp: T, type: "user", content: "fix the login" }] });

function home() {
  return fixture({
    [`tmp/${hash}/chats/session-2026-07-21T09-40-aaaa.json`]: chat("aaaa"),
    [`tmp/${hash}/chats/session-2026-07-22T10-00-bbbb.json`]: chat("bbbb"),
    [`tmp/${hash}/chats/notes.txt`]: "not a chat",
    [`tmp/${hash}/logs.json`]: "[]",
    [`tmp/${projectHash("/Users/me/projects/other")}/chats/session-2026-07-21T09-40-cccc.json`]: chat("cccc"),
  });
}

// @req PROD-4
test("Gemini CLI: a project's chats are filed under the sha256 of its root", () => {
  assert.equal(projectHash(root), hash);
  const sources = new GeminiSource(root, home()).sources();
  assert.deepEqual(sources.map((s) => s.path.split("/").at(-1)).sort(), ["session-2026-07-21T09-40-aaaa.json", "session-2026-07-22T10-00-bbbb.json"]);
  const [s] = sources;
  assert.equal(s?.kind, "snapshot");
  if (s?.kind === "snapshot") assert.deepEqual(s.read().filter((e) => e.type === "prompt").map((e) => e.type === "prompt" && e.text), ["fix the login"]);
});

sourceAdapterContract(
  "Gemini CLI",
  () => new GeminiSource(root, home()),
  () => new GeminiSource(root, fixture({})),
  () => new GeminiSource(root, fixture({ [`tmp/${hash}/chats/session-junk.json`]: "{ not json" })),
);
