/** Aider's chat history (.aider.chat.history.md in the project), read whole. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { historyEvents } from "../src/collect/products/aider/history.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { oddContent } from "./products-contract.ts";

const of = <K extends ParsedEvent["type"]>(events: ParsedEvent[], type: K) => events.filter((e): e is Extract<ParsedEvent, { type: K }> => e.type === type);
const START = new Date("2026-07-21T10:26:01").getTime();
const S = "aider-2026-07-21T10:26:01";

const HISTORY = `
# aider chat started at 2026-07-21 10:26:01

> /Users/me/.local/bin/aider --model sonnet
> Aider v0.86.1
> Main model: anthropic/claude-sonnet-4-5 with diff edit format, infinite output
> Weak model: anthropic/claude-haiku-4-5
> Git repo: .git with 25 files

#### add a retry to fetchUser in src/api/users.ts
#### so that a timeout is retried twice

Here is the change.

src/api/users.ts
\`\`\`
<<<<<<< SEARCH
=======
>>>>>>> REPLACE
\`\`\`

> Tokens: 12k sent, 1.3k cache write, 2.1k cache hit, 543 received. Cost: $0.05 message, $0.05 session.
> Applied edit to src/api/users.ts
> Applied edit to test/users.test.ts
> Commit 1a2b3c4 feat: retry fetchUser on timeout

#### /run npm test

> Tokens: 2.5k sent, 98 received. Cost: $0.01 message, $0.06 session.

# aider chat started at 2026-07-22 09:00:00

> Models: gpt-4o with diff edit format, weak model gpt-4o-mini

#### make it faster
####
#### and smaller
> Tokens: 1.2M sent, 4 received.
`;

// @req PROD-5
test("each 'chat started' line opens a session, named by its start, from that time to its last event", () => {
  const sessions = of(historyEvents(HISTORY), "session").map((s) => s.session);
  assert.deepEqual(sessions.map((s) => [s.id, s.family, s.startedAt]), [[S, "aider", START], ["aider-2026-07-22T09:00:00", "aider", new Date("2026-07-22T09:00:00").getTime()]]);
  assert.ok(sessions[0]!.endedAt! > START);
});

// @req PROD-5
test("a prompt is its #### lines, joined; a slash command is a prompt too", () => {
  const prompts = of(historyEvents(HISTORY), "prompt");
  assert.deepEqual(prompts.map((p) => p.text), [
    "add a retry to fetchUser in src/api/users.ts\nso that a timeout is retried twice",
    "/run npm test",
    "make it faster\n\nand smaller",
  ]);
  assert.deepEqual([prompts[0]!.session, prompts[0]!.chars], [S, 79]);
});

// @req PROD-5
test("a tokens line is a reply: cache hits and writes are counted apart, with the session's model, its provider dropped", () => {
  const usage = of(historyEvents(HISTORY), "usage").map((u) => u.usage);
  assert.deepEqual(usage.map((u) => [u.model, u.input, u.cacheWrite, u.cacheRead, u.output]), [
    ["claude-sonnet-4-5", 8600, 1300, 2100, 543],
    ["claude-sonnet-4-5", 2500, 0, 0, 98],
    ["gpt-4o", 1_200_000, 0, 0, 4],
  ]);
  assert.equal(usage[0]!.messageId.startsWith(`aider:${S}:`), true);
});

// @req PROD-5 PROD-9
test("an applied edit edits its file and is a call to Aider, as is a commit; a /run is a call too", () => {
  const events = historyEvents(HISTORY);
  // The path as recorded, unclassified: it may be absolute, and only the analysis knows the project (PROD-9).
  assert.deepEqual(of(events, "edit").map((e) => [e.edit.path, "kind" in e.edit]), [["src/api/users.ts", false], ["test/users.test.ts", false]]);
  assert.deepEqual(of(events, "call").map((c) => [c.call.toolId, c.call.component, c.call.ok]), [["product:aider", "edit", true], ["product:aider", "edit", true], ["product:aider", "commit", true], ["product:aider", "run", true]]);
});

// @req PROD-5
test("events keep their order within a session, and reading the same history again gives the same events", () => {
  const events = historyEvents(HISTORY);
  const times = events.filter((e) => e.type !== "session").map((e) => (e.type === "usage" ? e.usage.at : e.type === "prompt" ? e.at : e.type === "edit" ? e.edit.at : e.type === "call" ? e.call.at : 0));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.deepEqual(historyEvents(HISTORY), events);
});

// @req PROD-5
test("lines before any session, an unreadable start, and junk give nothing", () => {
  assert.deepEqual(historyEvents("#### orphan\n> Tokens: 1k sent, 2 received.\n> Applied edit to a.ts\n"), []);
  assert.deepEqual(historyEvents("# aider chat started at sometime\n#### hi\n"), []);
  assert.deepEqual(historyEvents("# aider chat started at 2026-13-45 10:26:01\n#### hi\n"), [], "no such date");
  assert.deepEqual(historyEvents("# aider chat started at 2026-07-21 10:26:01\n> Tokens: lots sent\n"), [], "a session with nothing in it");
  assert.deepEqual(historyEvents(""), []);
  const [u] = of(historyEvents("# aider chat started at 2026-07-21 10:26:01\n> Tokens: 3k sent, 7 received.\n"), "usage");
  assert.equal(u?.usage.model, null, "no model line yet");
});

// Aider's records are its history's lines: the history above, and one of lines Aider would not write.
const ODD_LINES = ["# aider chat started at 2026-07-21 10:26:01", "> Model: /", "####", "#### /run", "> Tokens: . sent, . cache write, .k cache hit, .M received.", "> Tokens: 99999999999999999999999999M sent, 1.2.3 received.", "> Applied edit to  ", "> Commit 1a2b3c4", "# aider chat started at 9999-99-99 99:99:99", "> Applied edit to \u0000"];
// @req PROD-8 DATA-17
test("Aider's history: lines of odd content among its own are never thrown on, and never stop the read", oddContent([HISTORY.split("\n"), ODD_LINES], (lines: unknown[]) => historyEvents(Array.from(lines, String).join("\n")), { family: "aider", cases: 500 }));
