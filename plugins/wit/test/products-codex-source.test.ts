import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { CodexSource } from "../src/collect/products/codex/source.ts";
import { fixture } from "./products-helpers.ts";
import { sourceAdapterContract, splitRead } from "./products-contract.ts";

const root = "/Users/me/projects/app";
const T = "2026-07-21T09:40:00.000Z";
const rec = (type: string, payload: object) => JSON.stringify({ timestamp: T, type, payload });
const meta = (id: string, cwd: string, o: object = {}) => rec("session_meta", { id, session_id: id, cwd, source: "vscode", originator: "Codex Desktop", ...o });
const turn = (model: string) => rec("turn_context", { model, cwd: root });
const count = (total: number) => rec("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 10, output_tokens: 5 }, total_token_usage: { total_tokens: total } } });
const rollout = (...lines: string[]) => `${lines.join("\n")}\n`;
const A = "019f84e5-b710-7733-be5b-35baf355a66f", B = "019f922f-4e1f-7cf2-a9c1-75902388dd26", D = "01a03126-7d43-7d12-b64d-d76d2014e27a";

function home() {
  return fixture({
    [`sessions/2026/07/21/rollout-2026-07-21T09-37-54-${A}.jsonl`]: rollout(meta(A, root), turn("gpt-5.6-sol"), count(15), count(30), turn("gpt-5.7"), count(45)),
    [`archived_sessions/rollout-2026-07-23T23-33-21-${B}.jsonl`]: rollout(meta(B, `${root}/packages/web`), count(15)),
    [`sessions/2026/07/22/rollout-2026-07-22T10-00-00-${D}.jsonl`]: rollout(
      meta(D, root, { session_id: A, parent_thread_id: A, source: { subagent: { other: "guardian" } }, thread_source: "guardian_review" }),
      turn("codex-auto-review"),
      count(7),
    ),
    "sessions/2026/07/22/rollout-2026-07-22T11-00-00-elsewhere.jsonl": rollout(meta("e", "/Users/me/projects/app-2"), count(1)),
    "sessions/2026/07/22/rollout-2026-07-22T12-00-00-nometa.jsonl": rollout("not json", count(1)),
    "sessions/2026/07/22/notes.txt": "not a rollout",
  });
}

const usageOf = (source: CodexSource, id: string, line: string) => {
  const s = source.sources().find((x) => x.path.endsWith(`${id}.jsonl`))!;
  const e = s.parser.parse(line).find((x) => x.type === "usage");
  return e?.type === "usage" ? e.usage : undefined;
};

// @req PROD-3
test("Codex: the rollouts whose working folder is the project or inside it, live or archived", () => {
  const source = new CodexSource(root, home());
  assert.deepEqual(source.sources().map((s) => s.path.split("-").at(-1)).sort(), [`${A.split("-").at(-1)}.jsonl`, `${B.split("-").at(-1)}.jsonl`, `${D.split("-").at(-1)}.jsonl`].sort());
});

// @req PROD-3
test("Codex: a rollout read from part-way still knows its session and model", () => {
  const u = usageOf(new CodexSource(root, home()), A, count(30));
  assert.deepEqual([u?.session, u?.model, u?.toolId], [A, "gpt-5.6-sol", null]);
});

// @req PROD-3
test("Codex: a subagent's or reviewer's rollout counts in its parent's session, its tokens charged to Codex", () => {
  const u = usageOf(new CodexSource(root, home()), D, count(7));
  assert.deepEqual([u?.session, u?.model, u?.toolId], [A, "codex-auto-review", "product:codex"]);
});

sourceAdapterContract("Codex", () => new CodexSource(root, home()), () => new CodexSource(root, fixture({})));

// @req PROD-8 PROD-10
test("Codex contract: a log read in two parts, its parser resumed, gives the same rows as one read", splitRead(() => new CodexSource(root, home())));
