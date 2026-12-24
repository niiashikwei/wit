// No author name in any History answer (PRIV-8): a commit is "AI (<product>)" or "no AI mark", never
// "human", each with its basis (a trailer, a linked session with its confidence, or via merge); and a
// commit subject is masked (PRIV-4's masker) and cut to 72 characters wherever History shows one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attributionOf, subjectOf, summarize, type SummaryInput } from "../src/analyze/history/summary.ts";
import { historyFill } from "../src/collect/filler.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";

// @req PRIV-8
test("attribution classes: a trailer's products, else a linked session's with its confidence, else a merge's side commits (all marked, or mixed: k of n), else no AI mark", () => {
  assert.deepEqual(attributionOf({ products: ["claude-code", "aider"], session: null, sides: null }), { mark: "ai", label: "AI (Claude Code, Aider)", basis: "trailer" });
  assert.deepEqual(attributionOf({ products: [], session: { products: ["claude-code"], confidence: 0.5 }, sides: null }), { mark: "ai", label: "AI (Claude Code)", basis: "linked session", confidence: 0.5 });
  assert.deepEqual(attributionOf({ products: ["cursor"], session: { products: ["claude-code"], confidence: 1 }, sides: null }).basis, "trailer", "a trailer is the stronger basis");
  assert.deepEqual(attributionOf({ products: [], session: { products: ["claude-code"], confidence: 0.7 }, sides: [["codex"], []] }), { mark: "ai", label: "AI (Claude Code)", basis: "linked session", confidence: 0.7 }, "a linked session is the stronger basis than a merge's side commits");
  assert.deepEqual(attributionOf({ products: [], session: null, sides: [["claude-code"], ["claude-code", "codex"]] }), { mark: "ai", label: "AI (Claude Code, Codex CLI)", basis: "via merge", sides: { marked: 2, of: 2 } });
  const mixed = [["claude-code"], ...Array.from({ length: 9 }, () => [])];
  assert.deepEqual(attributionOf({ products: [], session: null, sides: mixed }), { mark: "mixed", label: "AI (Claude Code) in 1 of 10 side commits", basis: "via merge", sides: { marked: 1, of: 10 } });
  assert.deepEqual(attributionOf({ products: [], session: null, sides: [[], []] }), { mark: "none", label: "no AI mark", basis: null });
  assert.deepEqual(attributionOf({ products: [], session: null, sides: null }), { mark: "none", label: "no AI mark", basis: null });
  assert.deepEqual(attributionOf({ products: ["some-new-tool"], session: null, sides: null }).label, "AI (some-new-tool)", "a product with no name yet is named by its id");
});

// @req PRIV-8
test("a subject is masked and cut to 72 characters; none stays none", () => {
  assert.equal(subjectOf("fix: rotate the key password=hunter2hunter2"), "fix: rotate the key password=[masked]");
  const long = `feat: ${"x".repeat(100)}`;
  assert.equal(subjectOf(long)!.length, 72);
  assert.ok(subjectOf(long)!.endsWith("…"));
  assert.equal(subjectOf(`feat: ${"y".repeat(66)}`), `feat: ${"y".repeat(66)}`, "72 exactly is kept whole");
  assert.equal(subjectOf(null), null);
  assert.equal(subjectOf(""), null);
});

// @req PRIV-8
test("a summary names no author: its attributions are AI (<product>) or no AI mark, its subjects masked and cut, wherever a commit is shown", () => {
  const secret = `feat: deploy with token ghp_${"a".repeat(36)} and ${"z".repeat(80)}`;
  const at = { sha: "1".repeat(40), subject: secret, attribution: attributionOf({ products: [], session: null, sides: null }) };
  const input: SummaryInput = {
    range: { from: { sha: "0".repeat(40), tag: null }, to: { sha: "f".repeat(40), tag: null }, rule: 3, n: 1 },
    findings: [{ fid: "f1", class: "introduced", family: "complexity", rule: "cyclomatic", severity: 1, blame: "exact", event: false, subjects: ["src/a.ts"], commit: at }],
    commits: [{ pos: 1, ...at }],
    files: { a: [], b: ["Dockerfile"], changed: [{ path: "Dockerfile", change: "added", ...at }] },
    coverage: { lines: { a: null, b: null }, changedCode: null },
  };
  const out = summarize(input);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /ghp_|zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/);
  assert.doesNotMatch(text, /"author"|human/i);
  const subjects = [out.findings[0]!.commit!.subject, out.sections.find((s) => s.id === "infra")!.files![0]!.subject];
  for (const s of subjects) assert.ok(s!.length <= 72 && s!.includes("[key]"), s!);
  for (const m of text.matchAll(/"label":"([^"]*)"/g)) if (/AI|mark/.test(m[1]!)) assert.match(m[1]!, /^(AI \(.+\)( in \d+ of \d+ side commits)?|no AI mark)$/);
});

// @req PRIV-8
test("golden: wit_evolution_page on the sim names no author (the seed's commits are Ada's), and tools/list offers neither the authors tool nor _page nor _frames", async () => {
  const { dir } = buildCached(releases);
  project(dir, { db: ":memory:" });
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: dir, sdlcMinMs: 0 });
  ask("wit_evolution");
  await historyFill(dir);
  closeHistories();
  const page = JSON.stringify(ask("wit_evolution_page"));
  assert.match(page, /"summary":\{/);
  assert.match(page, /no AI mark/);
  assert.ok(!/\bAda\b|ada@example/.test(page), "no author name");
  const list = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
  for (const n of ["wit_evolution_authors", "wit_evolution_page", "wit_evolution_frames"]) assert.ok(!list.includes(n), n);
});

