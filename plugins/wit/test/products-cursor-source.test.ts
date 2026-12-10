/**
 * Cursor keeps a project's conversations in two SQLite databases: the workspace's own state.vscdb
 * says which conversations belong to it, and the global one holds them. Built here with node:sqlite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CursorSource } from "../src/collect/products/cursor/source.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import type { SnapshotSource } from "../src/collect/products/port.ts";
import { fixture } from "./products-helpers.ts";
import { keyValueDatabase as database } from "./products-helpers.ts";
import { sourceAdapterContract } from "./products-contract.ts";

const root = "/Users/me/projects/app";
const T0 = 1_784_000_000_000;
type Rows = Record<string, unknown>;

const composer = (id: string, bubbles: string[]) => ({ _v: 3, composerId: id, createdAt: T0, lastUpdatedAt: T0 + 1000, fullConversationHeadersOnly: bubbles.map((b) => ({ bubbleId: b, type: 1 })) });
const prompt = (id: string, text: string) => ({ _v: 2, bubbleId: id, type: 1, text });
const owns = (...ids: string[]) => ({ "composer.composerData": JSON.stringify({ allComposers: ids.map((composerId) => ({ composerId, type: "head" })), selectedComposerIds: ids }) });
const folder = (path: string) => ({ folder: pathToFileURL(path).href });

/** Cursor's User folder: the project's workspace, another project's, one never used for chat, and the global store. */
function cursor(globalRows: Rows = {}) {
  const user = fixture({
    "workspaceStorage/aaa/workspace.json": folder(root),
    "workspaceStorage/bbb/workspace.json": folder("/Users/me/projects/other"),
    "workspaceStorage/ccc/workspace.json": folder(`${root}/packages/web`),
  });
  database(join(user, "workspaceStorage/aaa/state.vscdb"), "ItemTable", owns("c1", "c2", "gone"));
  database(join(user, "workspaceStorage/bbb/state.vscdb"), "ItemTable", owns("c3"));
  database(join(user, "globalStorage/state.vscdb"), "cursorDiskKV", {
    "composerData:c1": composer("c1", ["b1"]),
    "bubbleId:c1:b1": prompt("b1", "fix the login"),
    "composerData:c2": JSON.stringify(composer("c2", ["b2", "b3"])),
    "bubbleId:c2:b2": JSON.stringify(prompt("b2", "add a test")),
    "bubbleId:c2:b3": "{not json",
    "composerData:c3": composer("c3", ["b4"]),
    "bubbleId:c3:b4": prompt("b4", "someone else's project"),
    ...globalRows,
  });
  return user;
}

const texts = (events: ParsedEvent[]) => events.flatMap((e) => (e.type === "prompt" ? [e.text] : []));
const only = (user: string) => new CursorSource(root, user).sources() as SnapshotSource[];

// @req PROD-7
test("Cursor: one source per workspace of the project, reading its conversations from the global store", () => {
  const user = cursor();
  const sources = only(user);
  assert.deepEqual(sources.map((s) => s.path), [join(user, "workspaceStorage/aaa/state.vscdb")], "no database in ccc, and bbb is another project");
  assert.deepEqual(texts(sources[0]!.read()), ["fix the login", "add a test"], "values stored as BLOBs or text; a broken message is skipped");
});

// @req PROD-7
test("Cursor: a conversation changes the mark; without the global store there's nothing to read", () => {
  const user = cursor();
  const [source] = only(user);
  const before = source!.mark();
  appendFileSync(join(user, "globalStorage/state.vscdb"), Buffer.alloc(4096));
  assert.notEqual(source!.mark(), before);
  const bare = fixture({ "workspaceStorage/aaa/workspace.json": folder(root) });
  database(join(bare, "workspaceStorage/aaa/state.vscdb"), "ItemTable", owns("c1"));
  assert.equal(only(bare)[0]!.mark(), null);
  assert.deepEqual(only(bare)[0]!.read(), [], "and reading it anyway gives nothing");
});

// @req PROD-7
test("Cursor: a store another process holds locked can't be read this round", () => {
  const user = cursor();
  const writer = new DatabaseSync(join(user, "globalStorage/state.vscdb"));
  writer.exec("begin exclusive");
  try {
    assert.throws(() => only(user)[0]!.read());
  } finally {
    writer.exec("rollback");
    writer.close();
  }
  assert.equal(texts(only(user)[0]!.read()).length, 2, "and can once it's free");
});

// @req PROD-7
test("Cursor: a workspace that never chatted, or whose list is junk, gives nothing", () => {
  for (const rows of [{}, { "composer.composerData": "{" }, { "composer.composerData": "42" }, { "composer.composerData": JSON.stringify({ allComposers: "x" }) }]) {
    const user = cursor();
    database(join(user, "workspaceStorage/ccc/state.vscdb"), "ItemTable", rows);
    const source = only(user).find((s) => s.path.includes("/ccc/"))!;
    assert.deepEqual(source.read(), [], JSON.stringify(rows));
  }
});

sourceAdapterContract(
  "Cursor",
  () => new CursorSource(root, cursor()),
  () => new CursorSource(root, fixture({})),
  () => {
    const user = cursor();
    writeFileSync(join(user, "workspaceStorage/aaa/state.vscdb"), "not a database");
    return new CursorSource(root, user);
  },
);
