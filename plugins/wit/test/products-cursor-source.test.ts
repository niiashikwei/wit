/**
 * Cursor keeps a project's conversations in two SQLite databases: the workspace's own state.vscdb
 * says which conversations belong to it, and the global one holds them. Built here with node:sqlite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ingest } from "../src/collect/ingest.ts";
import { CursorSource } from "../src/collect/products/cursor/source.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import type { SnapshotSource } from "../src/collect/products/port.ts";
import { sourceProduct } from "../src/collect/products/sink.ts";
import { unread } from "../src/collect/unread.ts";
import { openStore } from "../src/core/store.ts";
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
    "composerData:c2": JSON.stringify(composer("c2", ["b2", "b3", "b5"])),
    "bubbleId:c2:b2": JSON.stringify(prompt("b2", "add a test")),
    "bubbleId:c2:b3": "{not json",
    "bubbleId:c2:b5": "42",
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
  assert.deepEqual(texts(sources[0]!.read()), ["fix the login", "add a test"], "values stored as BLOBs or text; a broken message, or one that is no message, is skipped");
});

// @req PROD-7
test("Cursor: a conversation changes the mark; without the global store there is none, so it isn't read", () => {
  const user = cursor();
  const [source] = only(user);
  const before = source!.mark();
  appendFileSync(join(user, "globalStorage/state.vscdb"), Buffer.alloc(4096));
  assert.notEqual(source!.mark(), before);
  const bare = fixture({ "workspaceStorage/aaa/workspace.json": folder(root) });
  database(join(bare, "workspaceStorage/aaa/state.vscdb"), "ItemTable", owns("c1"));
  assert.equal(only(bare)[0]!.mark(), null);
  assert.throws(() => only(bare)[0]!.read(), /unable to open/);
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
test("Cursor: a workspace that never chatted, or whose list names no conversation, gives nothing", () => {
  for (const rows of [{}, { "composer.composerData": "42" }, { "composer.composerData": JSON.stringify({ allComposers: "x" }) }]) {
    const user = cursor();
    database(join(user, "workspaceStorage/ccc/state.vscdb"), "ItemTable", rows);
    const source = only(user).find((s) => s.path.includes("/ccc/"))!;
    assert.deepEqual(source.read(), [], JSON.stringify(rows));
  }
});

// @req PROD-7
test("Cursor: a database without Cursor's tables gives nothing", () => {
  const user = cursor();
  database(join(user, "workspaceStorage/aaa/state.vscdb"), "SomethingElse", {});
  database(join(user, "workspaceStorage/ccc/state.vscdb"), "SomethingElse", {});
  const ccc = () => only(user).find((s) => s.path.includes("/ccc/"))!.read();
  assert.deepEqual(ccc(), [], "no list of conversations");
  database(join(user, "workspaceStorage/ddd/state.vscdb"), "ItemTable", owns("c1"));
  writeFileSync(join(user, "workspaceStorage/ddd/workspace.json"), JSON.stringify(folder(root)));
  rmSync(join(user, "globalStorage/state.vscdb"));
  database(join(user, "globalStorage/state.vscdb"), "SomethingElse", {});
  assert.deepEqual(only(user).find((s) => s.path.includes("/ddd/"))!.read(), [], "no conversations in the global store");
});

// @req PROD-10 DATA-17
test("Cursor: a list of conversations that isn't JSON, or a table whose columns changed, can't be read: neither is taken for a project that never chatted", () => {
  const user = cursor();
  database(join(user, "workspaceStorage/ccc/state.vscdb"), "ItemTable", { "composer.composerData": "{" });
  assert.throws(() => only(user).find((s) => s.path.includes("/ccc/"))!.read(), SyntaxError);
  const global = new DatabaseSync(join(user, "globalStorage/state.vscdb"));
  global.exec("alter table cursorDiskKV rename column value to body");
  global.close();
  assert.throws(() => only(user).find((s) => s.path.includes("/aaa/"))!.read(), /no such column: value/);
});

// @req PROD-10 DATA-17
test("Cursor: a global store that can't be read is noted and tried again on every refresh, and its conversations are stored once it can be", () => {
  const user = cursor();
  const global = join(user, "globalStorage/state.vscdb");
  const whole = readFileSync(global);
  writeFileSync(global, "not a database, just some text that is long enough to have a header's worth of bytes in it");
  const db = openStore(":memory:");
  const product = sourceProduct("cursor", () => new CursorSource(root, user));
  const read = () => ingest(db, { root, projectsDir: user, logDirs: [], home: user, products: [product] });
  const noted = [{ family: "cursor", label: "Cursor", failed: false, lines: 0, documents: 1, errors: ["Error"] }];
  for (const again of [false, true]) {
    assert.equal(read(), 0);
    assert.deepEqual(unread(db), noted, String(again));
  }
  writeFileSync(global, whole);
  assert.equal(read(), 1);
  assert.deepEqual(unread(db), []);
  assert.deepEqual(db.prepare("select text from prompts order by text").all().map((r) => r.text), ["add a test", "fix the login"]);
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
