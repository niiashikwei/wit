/**
 * The Compare and products seed (req-shell-compare.spec.ts): Discover's (req-shell-discover-seed.ts)
 * plus an Aider session that records no tokens, a Claude Code session on a model priced only by its
 * family (≈) and one on a model with no price (its tokens counted apart), and a project agent that never ran.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeSession, DAY, NOW } from "./req-shell-seed.ts";
import { discoverSeed } from "./req-shell-discover-seed.ts";

export const AIDER_AT = NOW - 2 * DAY;

export function compareSeed(root: string, tmp: string) {
  discoverSeed(root, tmp);
  const d = new Date(AIDER_AT).toISOString();
  writeFileSync(join(root, ".aider.chat.history.md"), `\n# aider chat started at ${d.slice(0, 10)} ${d.slice(11, 19)}\n\n> Main model: gpt-5\n\n#### tidy the parser\n\nDone.\n`);
  claudeSession(tmp, root, { id: "family-priced", at: NOW - 3 * DAY, model: "claude-sonnet-9-1", prompts: ["add a feature to the parser"], usage: { input: 1000, output: 100, read: 0, write: 0 } });
  writeFileSync(join(root, ".claude", "agents", "scout.md"), "---\nname: scout\ndescription: explores\n---\nExplore.\n");
  claudeSession(tmp, root, { id: "unpriced", at: NOW - 2.5 * DAY, model: "mystery-model-1", prompts: ["add a feature to the parser"], usage: { input: 2000, output: 500, read: 0, write: 0 } });
}
