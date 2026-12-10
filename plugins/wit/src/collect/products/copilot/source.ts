/**
 * Copilot's activity in VS Code for one project. Each VS Code build (Code, Code - Insiders,
 * VSCodium) keeps a folder per workspace under User/workspaceStorage/<hash>/: workspace.json names
 * the folder that was opened, and chatSessions/ holds its chats. A workspace counts when its folder
 * is the project or inside it; remote folders and multi-root workspaces don't.
 */
import { join } from "node:path";
import type { Family } from "../port.ts";
import type { SnapshotSource, SourceAdapter } from "../port.ts";
import { jsonDocument, list } from "../files.ts";
import { projectWorkspaces } from "../workspace-storage.ts";
import { chatEvents } from "./chat.ts";

export class CopilotSource implements SourceAdapter {
  readonly family: Family = "copilot";
  private readonly root: string;
  private readonly storage: string[];

  /** @param storage each VS Code build's User/workspaceStorage folder */
  constructor(root: string, storage: string[]) {
    this.root = root;
    this.storage = storage;
  }

  sources(): SnapshotSource[] {
    return this.storage.flatMap((dir) => projectWorkspaces(dir, this.root)).flatMap((ws) => {
      const chats = join(ws, "chatSessions");
      return list(chats).filter((f) => f.endsWith(".json")).map((f) => jsonDocument(join(chats, f), chatEvents));
    });
  }
}
