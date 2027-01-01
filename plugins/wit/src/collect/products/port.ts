/**
 * The Product port: the seam between Wit's store and the AI coding products whose activity it reads.
 * Each product is an adapter in the registry (registry.ts): Claude Code's transcript reader is the
 * first; the others read their own logs and chats (sources) into the same store, every row tagged
 * with the product it came from. Adding a product is one more adapter; nothing else changes.
 */
import type { DatabaseSync } from "node:sqlite";

/** The AI coding product a piece of data came from. */
export type Family = "claude-code" | "cursor" | "windsurf" | "codex" | "gemini-cli" | "aider" | "copilot";

/** Each product's name as people know it. */
export const PRODUCT_LABEL: Record<Family, string> = {
  "claude-code": "Claude Code",
  cursor: "Cursor",
  windsurf: "Windsurf",
  codex: "Codex CLI",
  "gemini-cli": "Gemini CLI",
  aider: "Aider",
  copilot: "GitHub Copilot",
};
/** A product's name as people know it; one with no name yet is named by its id. */
export const productLabel = (family: string): string => PRODUCT_LABEL[family as Family] ?? family;

/** Where to look: the project, and the user's home folder (where every product keeps its data). */
export interface ProductContext {
  root: string;
  home: string;
  /** Claude Code's transcripts folder (tests pass their own). */
  projectsDir?: string;
  /**
   * Read each log line whole or not at all (unread.ts, takeLine): set for the second read of a
   * product whose first, without it, met a line it could not take.
   */
  careful?: boolean;
}

/** One AI coding product: reads what it recorded since the last read into the store. */
export interface Product {
  family: Family;
  /**
   * Whether it reads from the user's home folder. One that doesn't (Claude Code reads its own
   * transcripts folder, Aider the project) is still read when no home is given, as in tests.
   */
  needsHome: boolean;
  /** Reads everything new for the project; returns how many lines or documents it read. */
  ingest(db: DatabaseSync, ctx: ProductContext): number;
}

/** One model reply's token use. Input excludes cache reads and writes, which are counted apart. */
export interface TokenUsage {
  session: string;
  messageId: string;
  at: number;
  model: string | null;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** The part of cacheWrite written to the 1-hour cache. */
  cacheWrite1h: number;
  /** The tool whose subagent spent these tokens, when a subagent did. */
  toolId: string | null;
}

/** A call the agent made to a tool. */
export interface ToolCall {
  id: string;
  session: string;
  at: number;
  toolId: string;
  /** The specific piece used: "Read", "shell", "mcp tool". */
  component: string;
  ok: boolean | null;
  resultChars: number;
}

/** The events a product's log line or document can produce. */
export type ParsedEvent =
  | { type: "usage"; usage: TokenUsage }
  | { type: "call"; call: ToolCall }
  | { type: "result"; callId: string; chars: number; ok: boolean }
  | { type: "prompt"; session: string; at: number; chars: number; text: string }
  /** A file the product edited, its path as recorded (often absolute) and left unclassified: only the analysis knows the project (PROD-9). */
  | { type: "edit"; edit: { id: string; session: string; at: number; path: string } }
  | { type: "testrun"; run: { id: string; session: string; at: number; passed: boolean } }
  | { type: "session"; session: { id: string; family?: Family; startedAt?: number; endedAt?: number; title?: string | null } };

export interface LineParser {
  parse(line: string): ParsedEvent[];
  /**
   * What the parser must remember of the lines it has read to read the next ones right (for Codex,
   * the model in use). It is kept with the log's position, so a log read in several refreshes gives
   * the same rows as one read. A parser with nothing to remember has neither this nor `resume`.
   */
  state?(): string;
  /** Takes up what the last read remembered; null (none kept, or the log is read again from the top) starts afresh. */
  resume?(state: string | null): void;
}

/** An append-only log a product writes, with the parser for its lines: read on from where the last read stopped, the parser resumed. */
export interface LineSource {
  kind?: "lines";
  path: string;
  parser: LineParser;
}

/** A document a product rewrites in place (a JSON chat, a SQLite database): read whole whenever it changes. */
export interface SnapshotSource {
  kind: "snapshot";
  path: string;
  /** Changes whenever the document does, e.g. its size and modified time; null when it's gone. */
  mark(): string | null;
  /** Every event in the document, none when it holds nothing Wit reads. Throws when it can't be read or parsed: never an empty list for that (DATA-17). */
  read(): ParsedEvent[];
}

export type Source = LineSource | SnapshotSource;

/** A product's activity logs for one project. */
export interface SourceAdapter {
  family: Family;
  sources(): Source[];
}
