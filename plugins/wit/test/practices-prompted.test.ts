// A delegation prompt that already asks for a practice: matched at parse time against the practice's
// rule and key phrase, and only the practices' ids are kept (PRAC-35).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseTranscriptLine } from "../src/collect/parse.ts";
import { apply } from "../src/collect/write.ts";
import { openStore, VERSION } from "../src/core/store.ts";
import { askedFor, PRACTICES } from "../src/hooks/practices.ts";

const T = "2026-12-20T10:00:00.000Z";
const call = (name: string, input: Record<string, unknown>, id = "tu1") =>
  JSON.stringify({ type: "assistant", sessionId: "s1", timestamp: T, message: { id: "m1", content: [{ type: "tool_use", id, name, input }] } });

// @req PRAC-35
test("a text asks for a practice when it carries the practice's rule, its subagent wording or its key phrase", () => {
  for (const p of PRACTICES.filter((x) => x.rule)) {
    assert.ok(askedFor(p.rule!).includes(p.id), `${p.id}: its rule`);
    assert.ok(askedFor(`Do this.\n${p.subagentRule ?? p.rule}\nThanks.`).includes(p.id), `${p.id}: its subagent wording`);
  }
  const cases: [string, string[]][] = [
    ["Write the failing test first, then the code.", ["tdd"]],
    ["Each change test-first, red then green.", ["tdd"]],
    ["Keep 100% of lines, branches and functions covered.", ["coverage"]],
    ["We need full coverage on the parser.", ["coverage"]],
    ["Keep a healthy testing pyramid.", ["pyramid"]],
    ["Apply SOLID and run the practice-design reviewer.", ["solid"]],
    ["Check every requirement is tested; run practice-requirements.", ["requirements"]],
    ["Research first: read the code before you change anything.", ["research"]],
    ["Plan first and get it approved.", ["plan"]],
    ["Build a clickable mockup for the panel.", ["mockup"]],
    ["Run these in parallel.", ["parallel"]],
    ["Rename the helper and update its callers.", []],
    ["a solid fix for the planner", []],
  ];
  for (const [text, ids] of cases) assert.deepEqual(askedFor(text), ids, text);
  assert.deepEqual(askedFor("TDD please, at 100% coverage, in parallel"), ["tdd", "coverage", "parallel"], "in the list's order");
});

// @req PRAC-35
test("each practice carries its own key phrase: one with a rule has one, the router none, so a practice added without one can't be listed", () => {
  for (const p of PRACTICES) assert.equal(p.keyPhrase instanceof RegExp, p.rule !== null, p.id);
  assert.ok(PRACTICES.find((p) => p.id === "tdd")!.keyPhrase!.test("red-green"));
});

// @req PRAC-35
test("an agent call records which practices its delegation prompt asks for, never the prompt beyond the usual excerpt", () => {
  const rule = PRACTICES.find((p) => p.id === "tdd")!.subagentRule!;
  const asked = parseTranscriptLine(call("Agent", { subagent_type: "general-purpose", description: "build it", prompt: `${"Context. ".repeat(60)}\n${rule}\nKeep 100% of lines covered.` })).runs[0]!;
  assert.equal(asked.prompted, "tdd,coverage");
  assert.ok(!asked.trigger!.includes("Keep 100%"), "past the excerpt, the prompt is only matched, not kept");
  assert.equal(parseTranscriptLine(call("Task", { prompt: "rename the helper" })).runs[0]!.prompted, null, "asks for none");
  assert.equal(parseTranscriptLine(call("Agent", {})).runs[0]!.prompted, null, "no prompt");
  assert.equal(parseTranscriptLine(call("Bash", { command: "echo TDD" })).runs[0]!.prompted, undefined, "only agent calls");
  const db = openStore(":memory:");
  apply(db, parseTranscriptLine(call("Agent", { prompt: rule })));
  apply(db, parseTranscriptLine(call("Agent", { prompt: "other" }))); // the same call read again keeps what it found
  apply(db, parseTranscriptLine(call("Bash", { command: "ls" }, "tu2")));
  assert.deepEqual(db.prepare("select kind, prompted from runs order by kind").all().map((r) => ({ ...r })), [
    { kind: "agent", prompted: "tdd" },
    { kind: "tool", prompted: null },
  ]);
});

// @req PRAC-35 QUAL-10
test("a store from before runs.prompted (version 15) is rebuilt with it", () => {
  assert.equal(VERSION, 16);
  const path = join(mkdtempSync(join(tmpdir(), "wit-prompted-")), "s.db");
  const old = openStore(path);
  old.exec("drop table runs; create table runs (id text primary key, kind text not null, name text not null, session text not null, started_at integer not null, outcome text not null)");
  old.exec("pragma user_version = 15");
  old.close();
  const db = openStore(path);
  assert.ok((db.prepare("pragma table_info(runs)").all() as { name: string }[]).some((c) => c.name === "prompted"));
  db.close();
});
