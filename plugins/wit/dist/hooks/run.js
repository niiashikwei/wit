/**
 * The hook entry point Claude Code runs: `node dist/hooks/run.js <event>` with the event's JSON on
 * stdin. Kept slim for speed: it loads only node:fs/path/crypto/child_process and the hooks/
 * modules (never SQLite or the dashboard server).
 */
import { run } from "./handlers.js";

run(process.argv[2]);
