/**
 * Every AI coding product Wit reads, in the order they are read. Adding a product is one more
 * adapter here (port.ts says what an adapter promises). Windsurf has no readable history yet: it is
 * only detected (collect/inventory.ts).
 */
import { join } from "node:path";
import { AiderSource } from "./aider/source.js";
import { claudeCode } from "./claude.js";
import { CodexSource } from "./codex/source.js";
import { CopilotSource } from "./copilot/source.js";
import { CursorSource } from "./cursor/source.js";
import { GeminiSource } from "./gemini-cli/source.js";
                                         
import { appConfigDir, codexDir, sourceProduct, vscodeStorage } from "./sink.js";

export const PRODUCTS            = [
  claudeCode,
  sourceProduct("codex", (c) => new CodexSource(c.root, codexDir(c.home))),
  sourceProduct("gemini-cli", (c) => new GeminiSource(c.root, join(c.home, ".gemini"))),
  sourceProduct("aider", (c) => new AiderSource(c.root), false),
  sourceProduct("copilot", (c) => new CopilotSource(c.root, vscodeStorage(appConfigDir(c.home)))),
  sourceProduct("cursor", (c) => new CursorSource(c.root, join(appConfigDir(c.home), "Cursor", "User"))),
];
