---
description: Free prompt coaching in this session - your weakest recent prompt, what it missed and a better version, rewritten here without the paid judge
argument-hint: "[what you are about to ask]"
---
Run `sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" prompts` and read the result. If I gave a prompt after the command ($ARGUMENTS), coach that one; otherwise coach my lowest-scoring prompt of the last week from the output.

In under 120 words: name its one strength, its one gap (the Coach's weakest skill, or a failed clarity check such as "names the target" or "says what done looks like"), then write the improved prompt adding only what was missing, in a code block. Use names from this project (files, the test command) instead of placeholders. Don't run anything else and don't change any file. This costs nothing beyond this turn; the Coach's judge (`wit_prompt_judge`) is the paid, scored alternative.
