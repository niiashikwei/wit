// Loaded before every test file (node --import): the suite works in one throwaway home, never the real one (PRIV-7).
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (!process.env.WIT_TEST_HOME) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wit-test-home-")));
  process.env.WIT_TEST_HOME = home;
  process.env.HOME = home;
  process.env.WIT_HOME = join(home, ".claude", "wit");
  process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
  process.on("exit", () => rmSync(home, { recursive: true, force: true }));
}
