/**
 * Copilot's activity in VS Code for one project. Each VS Code build (Code, Code - Insiders,
 * VSCodium) keeps a folder per workspace under User/workspaceStorage/<hash>/: workspace.json names
 * the folder that was opened, and chatSessions/ holds its chats. A workspace counts when its folder
 * is the project or inside it; remote folders and multi-root workspaces don't.
 */
import { join } from "node:path";
                                         
                                                                
import { jsonDocument, list } from "../files.js";
import { projectWorkspaces } from "../workspace-storage.js";
import { chatEvents } from "./chat.js";

export class CopilotSource                          {
           family         = "copilot";
                   root        ;
                   storage          ;

  /** @param storage each VS Code build's User/workspaceStorage folder */
  constructor(root        , storage          ) {
    this.root = root;
    this.storage = storage;
  }

  sources()                   {
    return this.storage.flatMap((dir) => projectWorkspaces(dir, this.root)).flatMap((ws) => {
      const chats = join(ws, "chatSessions");
      return list(chats).filter((f) => f.endsWith(".json")).map((f) => jsonDocument(join(chats, f), chatEvents));
    });
  }
}
