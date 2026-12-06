/**
 * Wit's update command: `node dist/surfaces/update.js <check [--force] | apply | auto on|off | status>`.
 * Prints JSON. /wit:update runs it, and session start runs `check` and `apply` in the background.
 * The logic lives in hooks/update.ts, which session start loads.
 */
import { main } from "../hooks/update.ts";

/* node:coverage ignore next */
if (import.meta.main) console.log(main(process.argv.slice(2)));
