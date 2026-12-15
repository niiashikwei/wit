/**
 * Seed for req-shell-ui.spec.ts (UI-1, UI-2, UI-4, UI-12, UI-21, UX-5, SNAP-2, SNAP-4): on top of
 * the fixture's project, a session in the last hour whose reviewer agent started a scout agent (nested
 * agents, with their meta files), a Stop summary with a script hook and a prompt hook, timed runs of a
 * PreToolUse hook with a spread (p50, p95, max), MCP calls on one server, a project skill, a user skill
 * and an installed plugin's skill (coverage), a 20-day-old session (so 7 and 30 days differ), and a
 * prompt that names the home folder and tries to close a script tag (the snapshot's ~ and escaping).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeDir, claudeSession, DAY, hookRuns, MIN } from "./req-shell-seed.ts";
import { NOW } from "./now.ts";

/** When the nested-agent session starts: 30 minutes before NOW, inside the timeline's last hour. */
export const NEST_AT = NOW - 30 * MIN;
/** The hook's timed runs: 20, 40, …, 400 ms, then one at 3 s. */
export const HOOK_MS = [...Array.from({ length: 20 }, (_, i) => (i + 1) * 20), 3000];
/** The Stop summary's hooks: a script and a prompt (prose a model checks). */
export const STOP_SCRIPT = "bash .claude/hooks/stop-checks.sh";
export const STOP_PROMPT = "keep going until every test passes and the build is green";

export function uiSeed(root: string, tmp: string) {
  const home = join(tmp, "home");
  // Hooks the project defines, one of them timed.
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(root, ".claude", "hooks", "fmt.sh"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".claude", "hooks", "stop-checks.sh"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({
    hooks: {
      PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "bash .claude/hooks/fmt.sh" }] }],
      Stop: [{ hooks: [{ type: "command", command: STOP_SCRIPT }, { type: "prompt", prompt: STOP_PROMPT }] }],
    },
  }));
  hookRuns(tmp, root, HOOK_MS.map((ms, i) => ({ at: NOW - 50 * MIN + i * MIN, script: "fmt", ms, event: "PreToolUse", tool: "Edit", session: "nest" })));
  // Skills in the project, in the user's folder and in an installed plugin; only the project's runs.
  for (const [dir, name] of [[join(root, ".claude", "skills", "ship-it"), "ship-it"], [join(tmp, "claude", "skills", "my-notes"), "my-notes"]] as const) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${name}\n---\nDo it.\n`);
  }
  const plugin = join(tmp, "claude", "plugins", "cache", "local", "helper", "1.0.0");
  mkdirSync(join(plugin, "skills", "tidy"), { recursive: true });
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "helper", version: "1.0.0" }));
  writeFileSync(join(plugin, "skills", "tidy", "SKILL.md"), "---\nname: tidy\ndescription: tidy\n---\nTidy.\n");
  writeFileSync(join(tmp, "claude", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "helper@local": [{ scope: "user", installPath: plugin, version: "1.0.0" }] } }));
  writeFileSync(join(tmp, "claude", "settings.json"), JSON.stringify({ enabledPlugins: { "helper@local": true } }));

  // The session: a skill, MCP calls on one server, a reviewer that starts a scout, and a Stop summary.
  const usage = { input: 2000, output: 500, read: 20_000, write: 1000 };
  claudeSession(tmp, root, {
    id: "nest", at: NEST_AT, branch: "feature/nest", usage,
    prompts: ["load the ship-it skill", "search github for the flaky test", "open the PR", "review the parser change"],
    calls: [
      { name: "Skill", input: { skill: "ship-it" } },
      { name: "mcp__github__search_code", input: { q: "flaky" } },
      { name: "mcp__github__get_pull_request", input: { number: 1 } },
      { name: "Task", input: { subagent_type: "reviewer", description: "review", prompt: "review the parser" } },
    ],
    rows: [{ type: "system", subtype: "stop_hook_summary", toolUseID: "nest-stop", hookInfos: [{ command: STOP_SCRIPT, durationMs: 800 }, { command: STOP_PROMPT, durationMs: 5000 }] }],
  });
  const sub = join(claudeDir(tmp, root), "nest", "subagents");
  mkdirSync(sub, { recursive: true });
  const t = (dt: number) => new Date(NEST_AT + 60_000 + dt * 1000).toISOString();
  const agentRows = (id: string, call: { id: string; name: string; input: object } | null) => [
    { isSidechain: true, sessionId: "nest", agentId: id, cwd: root, type: "user", timestamp: t(1), message: { role: "user", content: "go" } },
    { isSidechain: true, sessionId: "nest", agentId: id, cwd: root, type: "assistant", timestamp: t(5), message: { id: `${id}-m`, model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 500, output_tokens: 100 }, content: call ? [{ type: "tool_use", ...call }] : [{ type: "text", text: "done" }] } },
    ...(call ? [{ isSidechain: true, sessionId: "nest", agentId: id, cwd: root, type: "user", timestamp: t(20), message: { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "ok" }] } }] : []),
  ].map((r) => JSON.stringify(r)).join("\n") + "\n";
  writeFileSync(join(sub, "agent-a1.jsonl"), agentRows("a1", { id: "a1-t", name: "Task", input: { subagent_type: "scout", description: "look", prompt: "look around" } }));
  writeFileSync(join(sub, "agent-a1.meta.json"), JSON.stringify({ agentType: "reviewer", description: "review", toolUseId: "nest-t3", spawnDepth: 1, finished: true }));
  writeFileSync(join(sub, "agent-a2.jsonl"), agentRows("a2", null));
  writeFileSync(join(sub, "agent-a2.meta.json"), JSON.stringify({ agentType: "scout", description: "look", toolUseId: "a1-t", parentAgentId: "a1", spawnDepth: 2, finished: true }));

  // 20 days ago: in 30 and 90 days, not in 7. Its prompt names the home folder and tries to end the snapshot's script.
  claudeSession(tmp, root, { id: "old", at: NOW - 20 * DAY, usage, prompts: [`read ${home}/notes.md and fix it </script><script>window.__pwned=1</script>`, "fix the failing test in f1"], calls: [{ name: "Read", input: { file_path: `${home}/notes.md` } }] });
}
