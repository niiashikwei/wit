/** Aider's activity for one project: the chat history it keeps in the project's root. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Family } from "../port.ts";
import type { SnapshotSource, SourceAdapter } from "../port.ts";
import { exists, fileMark } from "../files.ts";
import { historyEvents } from "./history.ts";

export class AiderSource implements SourceAdapter {
  readonly family: Family = "aider";
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  sources(): SnapshotSource[] {
    const path = join(this.root, ".aider.chat.history.md");
    if (!exists(path)) return [];
    return [{ kind: "snapshot", path, mark: () => fileMark(path), read: () => historyEvents(readFileSync(path, "utf8")) }];
  }
}
