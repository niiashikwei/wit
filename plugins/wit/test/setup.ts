// Loaded before every test file (node --import): the suite works in one throwaway home, never the real one (PRIV-7).
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolateGit } from "./helpers/gitIsolation.ts";
import { SETTINGS } from "./helpers/settings.ts";

// A run from a git hook or `git bisect run` must not reach the repository GIT_DIR names.
isolateGit();

// A home is inherited only from a test that handed it over as HOME too; a marker alone (left in a shell, or by another run) isolates nothing.
if (!process.env.WIT_TEST_HOME || process.env.HOME !== process.env.WIT_TEST_HOME) {
  for (const k of Object.keys(process.env)) if (SETTINGS.test(k)) delete process.env[k];
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wit-test-home-")));
  process.env.WIT_TEST_HOME = home;
  process.env.HOME = home;
  process.env.WIT_HOME = join(home, ".claude", "wit");
  process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
  process.on("exit", () => rmSync(home, { recursive: true, force: true }));
}

// No History fill and no filler spawned, unless a test that exercises filling asks for one (DATA-15).
process.env.WIT_HISTORY_FILL = "off";
