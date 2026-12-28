---
description: A text summary of how this project's hooks, skills, agents and tokens ran, with the top improvements (the dashboard's Practices and Improvements views, in chat)
argument-hint: "[1h|today|7d|30d|90d|all]"
---
Run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" report --range ${ARGUMENTS:-7d}` and show me the result. Then, in two or three sentences, say which improvement you'd do first and why. Don't change anything.
