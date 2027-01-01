/**
 * What Wit reads from the environment, its homes aside (the old names and Codex's and the old data's homes
 * too): a developer's own settings never reach a test (PRIV-7). The tests' own switches (WIT_TEST_*,
 * WIT_UI_*, WIT_E2E_* and the like) are not here.
 */
export const SETTINGS = /^(WIT_(DB|LOG_DIR|PROJECT|PORT|GUARD|METRICS|MODEL_HINT|UPDATE_CHECK|AUTO_UPDATE|CLAUDE_BIN)|MORPHEUS_.*|CODEX_HOME|XDG_DATA_HOME)$/; // @legacy: old variable names
