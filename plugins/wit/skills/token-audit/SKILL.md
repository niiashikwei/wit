---
name: token-audit
description: Audit a project's Claude Code setup and local usage metrics for token waste, and show what the self-tuner has learned. Use when the user asks to reduce tokens/cost, audit context, check token usage, or run /token-audit.
---
# Token audit

Run Wit's bundled commands. They are deterministic, so don't re-derive their findings by reading files yourself.

1. `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" audit <project-root>`: static findings as JSON (CLAUDE.md size, MCP servers, skills/agents config, large unignored files).
2. `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" tokens`: privacy-safe usage metrics from `~/.claude/wit/` (token mix, cache hit rate, biggest tool outputs, guard outcomes, tuning history).
3. Optional: `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" "${CLAUDE_PLUGIN_ROOT}/dist/hooks/tuner.js" --dry-run` previews what the next self-tuning pass would change.

Then hand both outputs to the `token-steward` subagent and present its top fixes to the user. Apply a fix only if the user says so.

Settings the user may want (in `~/.claude/wit/tuning.json`): `pinned: true` freezes auto-tuning; `read_guard.mode` is `off|warn|nudge`. Per-shell overrides: `WIT_GUARD=off`, `WIT_METRICS=off`.
