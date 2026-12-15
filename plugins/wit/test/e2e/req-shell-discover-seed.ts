/**
 * The Discover and Compare seed (req-shell-discover.spec.ts, req-shell-compare.spec.ts): within the
 * last 7 days, six costly Claude Code sessions, then six cheaper ones that use an MCP server first
 * servers first used 3.5 days ago (fmt a keep; lint on trial), ten cheap Codex sessions (a switch), a dependency on Stripe with two
 * local marketplace listings that fit it (a try, grades C and D), a skill never used and a Gemini CLI
 * rule file with no session (removes), and four trials: ready, running, waiting and ended.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeSession, codexSession, commit, DAY, HOUR, marketplace, NOW } from "./req-shell-seed.ts";

export const LINT_AT = NOW - 3.5 * DAY;

export function discoverSeed(root: string, tmp: string) {
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" }, dependencies: { stripe: "^14.0.0" } }));
  writeFileSync(join(root, "GEMINI.md"), "# Gemini rules\n" + "Keep answers short.\n".repeat(20));
  mkdirSync(join(root, ".claude", "skills", "never-used"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "never-used", "SKILL.md"), "---\nname: never-used\ndescription: a skill nobody calls\n---\nDo nothing.\n");
  for (let i = 0; i < 6; i++)
    claudeSession(tmp, root, { id: `before-${i}`, at: NOW - (6.5 - i * 0.5) * DAY, prompts: ["add a feature to the parser", "fix the failing test", "add a feature to the parser"], usage: { input: 3600, output: 1200, read: 90_000, write: 6000 }, calls: [{ name: "Read", input: { file_path: "f0.ts" } }] });
  for (let i = 0; i < 6; i++)
    claudeSession(tmp, root, { id: `since-${i}`, at: LINT_AT + i * 0.5 * DAY, prompts: ["add a feature to the parser", "fix the failing test", "add a feature to the parser"], usage: { input: 1200, output: 400, read: 30_000, write: 2000 }, calls: [{ name: "mcp__lint__check" }, { name: "mcp__fmt__run" }] });
  // A week of history, so a skill never loaded counts as unused.
  claudeSession(tmp, root, { id: "old-0", at: NOW - 9 * DAY, prompts: ["add a feature to the parser"], usage: { input: 3600, output: 1200, read: 90_000, write: 6000 }, calls: [{ name: "Read", input: { file_path: "f1.ts" } }] });
  for (let i = 0; i < 10; i++)
    codexSession(tmp, root, { id: `codex-${i}`, at: NOW - (6 - i * 0.5) * DAY, prompts: ["tidy the parser", "add a test"], usage: { input: 10_000, output: 300, cached: 9500 } });
  marketplace(tmp, "claude-plugins-official", [{ name: "stripe", description: "Stripe payments from the agent", keywords: ["stripe", "payments"], license: "MIT", repo: "example/stripe-plugin", sha: "abc1234", author: "Stripe" }]);
  marketplace(tmp, "community", [{ name: "stripe-tools", description: "Unofficial Stripe helpers", keywords: ["stripe"] }]);
  // Two AI commits a product: Claude Code's with tests, Codex's without.
  commit(root, tmp, NOW - 2 * DAY, "feat: parser cache", "Co-Authored-By: Claude <noreply@anthropic.com>", { "src/cache.ts": "export const c = 1;\n", "test/cache.test.ts": "test\n" });
  commit(root, tmp, NOW - 1.5 * DAY, "feat: parser tidy", "Co-authored-by: Codex <codex@openai.com>", { "src/tidy.ts": "export const t = 1;\n" });
  mkdirSync(join(tmp, "data"), { recursive: true });
  const trial = (id: number, listing: string, name: string, toolId: string, startedAt: number, end: { endedAt: number; decision: string } | null = null) => ({ id, root, listing, name, toolId, startedAt, endedAt: end?.endedAt ?? null, decision: end?.decision ?? null });
  writeFileSync(join(tmp, "data", "trials.json"), JSON.stringify([
    trial(1, "plugin:community/lint", "lint", "mcp:lint", NOW - 4 * DAY),
    trial(2, "plugin:community/ship", "ship", "skill:ship", NOW - 2 * HOUR),
    trial(4, "plugin:community/later", "later", "skill:later", NOW - HOUR / 2),
    trial(3, "plugin:community/old", "old helper", "skill:old", NOW - 30 * DAY, { endedAt: NOW - 10 * DAY, decision: "keep" }),
  ]));
}
