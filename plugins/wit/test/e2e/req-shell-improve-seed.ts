/**
 * The Improvements and Actions seed (req-shell-improve.spec.ts): a PreToolUse hook timed on 500
 * calls at 1 s (a hook on every call), a project skill never loaded, Bash calls that fail, ten costly sessions before a
 * token experiment's date and ten cheap ones after it (and a second experiment a day ago, too few since), light questions on Opus, two AI products
 * set up with no session (a tie in score), and beside the project a folder with hooks wired but
 * never timed and an empty one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeSession, DAY, hookRuns, MIN, NOW } from "./req-shell-seed.ts";

/** The token experiment's moment: 3 days before NOW. */
export const EXPERIMENT_AT = new Date(NOW - 3 * DAY).toISOString().slice(0, 10);

/** A second experiment's moment, a day before NOW: too few sessions since. */
export const YESTERDAY = new Date(NOW - DAY).toISOString().slice(0, 10);

export function improveSeed(root: string, tmp: string) {
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "bash .claude/hooks/guard.sh" }] }] } }));
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(root, ".claude", "hooks", "guard.sh"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ experiments: [{ name: "lean prompts", at: EXPERIMENT_AT, metric: "tokens" }, { name: "yesterday", at: YESTERDAY, metric: "tokens" }] }));
  writeFileSync(join(root, "GEMINI.md"), "# Gemini rules\n");
  writeFileSync(join(root, ".cursorrules"), "Cursor rules\n");
  hookRuns(tmp, root, Array.from({ length: 500 }, (_, i) => ({ script: "guard.sh", event: "PreToolUse", tool: "Bash", ms: 1000, at: NOW - 6 * DAY + i * 10 * MIN })));
  mkdirSync(join(root, ".claude", "skills", "release-notes"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "release-notes", "SKILL.md"), "---\nname: release-notes\ndescription: writes release notes\n---\nWrite them.\n");
  // Ten costly sessions a day apart before the experiment, ten cheap ones after it; the cheap ones' Bash calls fail.
  for (let i = 0; i < 10; i++)
    claudeSession(tmp, root, { id: `heavy-${i}`, at: NOW - 13 * DAY + i * 0.9 * DAY, prompts: ["add a feature to the parser", "fix the failing test"], usage: { input: 5000, output: 2000, read: 50_000, write: 8000 }, calls: [{ name: "Read", input: { file_path: "f0.ts" } }] });
  for (let i = 0; i < 10; i++)
    claudeSession(tmp, root, { id: `lean-${i}`, at: NOW - 2.9 * DAY + i * 0.25 * DAY, prompts: ["add a feature to the parser", "fix the failing test"], usage: { input: 1000, output: 300, read: 20_000, write: 1000 }, calls: [{ name: "Bash", input: { command: "npm test" }, error: true }] });
  // Light questions on Opus.
  for (let i = 0; i < 6; i++)
    claudeSession(tmp, root, { id: `opus-${i}`, at: NOW - (5 - i * 0.5) * DAY, model: "claude-opus-4-5", prompts: ["what does f0 export?", "where is v1 defined?", "what is in package.json?"], usage: { input: 3000, output: 300, read: 40_000, write: 2000 }, calls: [{ name: "Read", input: { file_path: "f0.ts" } }] });
  // A one-point fix on Opus: light by the default cut-offs, so a "harder" verdict moves it.
  claudeSession(tmp, root, { id: "opus-fix", at: NOW - 2 * DAY, model: "claude-opus-4-5", prompts: ["fix the typo in the f1 comment"], usage: { input: 3000, output: 300, read: 40_000, write: 2000 } });
  // Next to the project: hooks wired with no timing, and an empty folder.
  const other = join(tmp, "work", "other");
  mkdirSync(join(other, ".claude"), { recursive: true });
  writeFileSync(join(other, ".claude", "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "bash .claude/hooks/notify.sh" }] }] } }));
  mkdirSync(join(tmp, "work", "empty"), { recursive: true });
}
