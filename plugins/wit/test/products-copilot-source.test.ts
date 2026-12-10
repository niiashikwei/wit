import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CopilotSource } from "../src/collect/products/copilot/source.ts";
import { fixture } from "./products-helpers.ts";
import { sourceAdapterContract } from "./products-contract.ts";

const root = "/Users/me/projects/app";
const chat = (id: string) => JSON.stringify({ version: 3, sessionId: id, creationDate: 1_784_000_000_000, lastMessageDate: 1_784_000_000_000, requests: [{ requestId: "r", message: { text: "fix the login" }, response: [], timestamp: 1_784_000_000_000 }] });
const folder = (path: string) => JSON.stringify({ folder: pathToFileURL(path).href });

/** Two VS Code builds' storage: the project, a sub-folder of it, another project, a remote folder and a multi-root workspace. */
function storage() {
  const code = fixture({
    "aaa/workspace.json": folder(root),
    "aaa/chatSessions/s1.json": chat("s1"),
    "aaa/chatSessions/notes.txt": "not a chat",
    "bbb/workspace.json": folder(`${root}/packages/web`),
    "bbb/chatSessions/s2.json": chat("s2"),
    "ccc/workspace.json": folder("/Users/me/projects/app-2"),
    "ccc/chatSessions/s3.json": chat("s3"),
    "ddd/workspace.json": JSON.stringify({ folder: "vscode-remote://ssh-remote+box/Users/me/projects/app" }),
    "ddd/chatSessions/s4.json": chat("s4"),
    "eee/workspace.json": JSON.stringify({ workspace: pathToFileURL("/Users/me/app.code-workspace").href }),
    "fff/chatSessions/s5.json": chat("s5"),
  });
  const insiders = fixture({ "zzz/workspace.json": folder(root), "zzz/chatSessions/s6.json": chat("s6") });
  return [code, insiders, join(code, "missing")];
}

// @req PROD-6
test("Copilot: the chat sessions of every VS Code workspace that is the project or inside it", () => {
  const sources = new CopilotSource(root, storage()).sources();
  assert.deepEqual(sources.map((s) => s.path.split("/").at(-1)).sort(), ["s1.json", "s2.json", "s6.json"]);
  assert.ok(sources.every((s) => s.kind === "snapshot"));
});

sourceAdapterContract(
  "Copilot",
  () => new CopilotSource(root, storage()),
  () => new CopilotSource(root, [fixture({})]),
  () => new CopilotSource(root, [fixture({ "aaa/workspace.json": folder(root), "aaa/chatSessions/junk.json": "[1,2" })]),
);
