/**
 * What every surface shares, as a leaf: the watched project, the shape of a tool (one question the
 * API, the MCP server and the page answer), and how a product named in a question is read. It
 * imports types only, so api.ts and the tool modules it lists can both import it without a cycle.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Defined } from "../collect/inventory.ts";
import type { Runner } from "../collect/gh.ts";
import type { GitRun } from "../collect/gitrun.ts";
import type { WitConfig } from "../core/config.ts";
import type { FoundTest } from "../analyze/pyramid.ts";

/** One watched project: its store, what it defines, and when it was last read. */
export interface Project {
  root: string;
  db: DatabaseSync;
  def: Defined;
  defAt: number;
  readAt: number;
  /** Claude Code's transcripts folder, for tests. */
  projectsDir?: string;
  /** The project's .claude/wit.json over the defaults. */
  cfg: WitConfig;
  /** When git, the test reports and GitHub were last read. */
  sdlcAt: number;
  /** Tests found in the source, and when. */
  found: FoundTest[] | null;
  foundAt: number;
  /** The store's file, for its size; null in memory. */
  dbFile: string | null;
  /** Which file that was when it was opened (its inode), to know another put in its place; unset in memory. */
  dbInode?: number;
  /** How `gh` is run (tests pass a fake). */
  gh?: Runner;
  /** How git is run for the SDLC read and the Map's tree (tests pass one that fails or counts); the shared runner when unset. */
  git?: GitRun;
  /** When the code was last scanned (by the `now` the asker passed); unset before the first. */
  codeScanAt?: number;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /**
   * The metrics shown from this tool's answer: a dotted path into it (an array's first row with
   * `[]`) → its id in the definitions registry. A test checks each path is in the answer and each id
   * is defined.
   */
  metrics?: Record<string, string>;
  /** Its answer, or a promise of it (History's reads await an in-process fill): every surface awaits it. */
  run: (p: Project, input: Record<string, unknown>, now: number) => unknown | Promise<unknown>;
  /**
   * Changes something or spends tokens: the web server takes it only as a same-origin POST (never a
   * GET a link or an image could send), and it is not read-only over MCP.
   */
  write?: boolean;
  /** Left out of the MCP server (deleting history is for you to do, from the page or the CLI). */
  mcp?: false;
  /**
   * The answer as MCP sends it to a call's input, when an agent needs less than the page (wit_codebase's Map as a
   * summary, PERF-8): the desktop app's page, which reads over MCP too, asks for it in full (UI-32).
   */
  mcpAnswer?: (answer: any, input?: Record<string, unknown>) => unknown;
  /** Served to the page alone (History's page and frames): lazy, listed in nav.js's LAZY_TOOLS, never listed over MCP, but answered on MCP's tools/call for the desktop app's page (UI-32). */
  app?: true;
}

/** Every tool's `project` input: the one schema for it. */
export const PROJECT_PROP = { type: "string", description: "The project's folder; default the one Wit was started in." };

/**
 * A product named in a question (the lens, a compare side): a product id such as claude-code or
 * gemini-cli, else null. The one check for every surface.
 */
export function productInput(v: unknown): string | null {
  return typeof v === "string" && /^[a-z][a-z-]{1,30}$/.test(v) ? v : null;
}
