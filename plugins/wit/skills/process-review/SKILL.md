---
name: process-review
description: Use when the user asks how their Claude Code setup is working (hooks, skills, agents, subagents, tokens, orchestration overhead), which hooks are slow or noisy, which skills or agents go unused, or what to improve in their Claude Code process. Answers from Wit's read-only MCP tools (wit_overview, wit_tokens, wit_coverage, wit_improvements).
---

# Reviewing the Claude Code process with Wit

Wit's MCP tools (server `wit`) answer from the project's own Claude Code transcripts and hook logs. They are read-only and local.

1. Start with `wit_overview` (range `7d` unless the user names one). It returns the headline numbers and `improvements`, ranked by ROI with evidence.
2. For token questions, `wit_tokens`: work vs orchestration vs replies, by session and agent type, and the context hooks and skills add (estimates).
3. To check whether things fire when they should, `wit_coverage`. To dig into one item, `wit_item` with its kind and name.
4. For one session's sequence of hooks, skills and agents, `wit_timeline`.
5. For what to change next across the whole delivery cycle (CI bottlenecks, guardrails, experiments), `wit_improvements`. To explain any metric, `wit_definitions` (also in the dashboard's Glossary).

Answer with the two or three findings that matter most, each with its number and the change you'd make. Quote numbers as Wit gives them, and point to the dashboard view that shows them (Practices › Tools for hooks, skills and agents; Cost for tokens; Improvements for the backlog); say "estimate" for hook and skill context. If hook timing is off (an improvement says so), suggest running `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" init` in the project (or `npx github:niiashikwei/wit init`).
