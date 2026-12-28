---
description: The benchmark suite's plan and likely cost against Wit's budget, and past rounds' results by arm; runs a round only when you confirm
argument-hint: "[plan | init | run]"
---
Run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" bench plan` and show me the plan: how many runs, the likely cost, what's left of Wit's budget and anything blocking. Then summarise each past round: every arm against the baseline on pass rate, cost and minutes, with the verdicts as printed.

If I wrote `init` ($ARGUMENTS), run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" bench init` (it writes `.claude/wit/bench.json` only when there is none). If I wrote `run`, don't run it yourself: a round spends tokens on every run, so tell me the run count and likely cost and that I start it with `wit bench run --yes` (or the dashboard's Improvements › Catalogue).
