---
description: What this project could try, keep, switch or drop (Improvements' ranked recommendations with evidence grade, value a month and switching cost), and how running trials are going
argument-hint: "[scan]"
---
Run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" discover` and read the result. It reads this machine and Wit's cache only.

Show me the top recommendation first: what to do, why, its evidence grade (A measured here, B tried here, C widely used, D claims only), its value a month (≈ means estimated) and what switching costs, with the undo. Then list the rest in one line each, and any open trial with its status and verdict.

Only if I wrote `scan` after the command ($ARGUMENTS), first tell me that Scan asks registry.modelcontextprotocol.io, registry.npmjs.org, api.npmjs.org and api.github.com over HTTPS GET with Wit's own topic words (never the project's name, paths, code or prompts), and run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" scan` only after I say yes. To start a trial I run `wit trial start <listing-id>` myself. Don't install anything and don't change any file.
