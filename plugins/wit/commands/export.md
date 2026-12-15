---
description: Write an offline snapshot of this project's dashboard (one HTML file, home folder shown as ~, prompt text left out unless asked)
argument-hint: "[--out <file>] [--with-prompts]"
---
Run `node --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" export $ARGUMENTS` and tell me the path it wrote. The page works offline and holds this project's answers to Wit's read-only tools for 7, 30 and 90 days; without `--out` it goes to Wit's data home (`~/.claude/wit/exports/`); your home folder appears as `~`, and prompt text is replaced with a note unless `--with-prompts` was given. Remind me to look it over before sharing it. Don't change anything else.
