/** Aider's activity for one project: the chat history it keeps in the project's root. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
                                         
                                                                
import { exists, fileMark } from "../files.js";
import { historyEvents } from "./history.js";

export class AiderSource                          {
           family         = "aider";
                   root        ;

  constructor(root        ) {
    this.root = root;
  }

  sources()                   {
    const path = join(this.root, ".aider.chat.history.md");
    if (!exists(path)) return [];
    return [{ kind: "snapshot", path, mark: () => fileMark(path), read: () => historyEvents(readFileSync(path, "utf8")) }];
  }
}
