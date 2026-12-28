---
description: Compare two AI products on this project, a tool with and without, or the sessions before and after a change, per prompt and per commit, with intervals, confounders and a plain verdict
argument-hint: "[<product-a> <product-b> | --tool <id> | --at <date>] [--days n]"
---
Run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" compare $ARGUMENTS` and show me the result. With no arguments it compares the two busiest products over 30 days; `--tool mcp:docs` compares sessions with and without a tool; `--at 2026-11-20` compares the same span before and after that date.

Lead with the verdict in one sentence (Helping, No difference, Hurting, Mixed or Too early), then each metric's change with its 90% interval, then the confounders. Never call a difference real when its interval crosses zero, and say "too early" plainly when there is too little data. Don't change anything.
