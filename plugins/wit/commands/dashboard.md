---
description: Open Wit's live local dashboard for this project: Overview, Code, Cost and Practices, plus the prompt Coach, Improvements (Next, Trials, Guardrails and Catalogue) and a Glossary, for every AI product you use (⌘K to search)
---
Start the Wit dashboard for this project and give me its address.

Run this as a background command (it keeps running), then tell me the address it prints:

```bash
sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" serve --open
```

If port 4673 is taken, add `--port 4674`. Don't wait on the command: it serves until stopped. Needs Node 24 (or 23.6+).

In the Claude desktop app the same page also opens as an artifact beside the session, reading the `wit` MCP server this plugin installs.
