/**
 * Gemini CLI's activity for one project. The CLI files each project's chats under the sha256 of the
 * folder it was started in: ~/.gemini/tmp/<hash>/chats/session-*.json. So sessions started in the
 * project's root count; one started in a sub-folder is filed under that folder's hash instead.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
                                         
                                                                
import { jsonDocument, list } from "../files.js";
import { chatEvents } from "./chat.js";

export const projectHash = (root        ) => createHash("sha256").update(root).digest("hex");

export class GeminiSource                          {
           family         = "gemini-cli";
                   root        ;
                   home        ;

  /** @param home Gemini CLI's folder, ~/.gemini */
  constructor(root        , home        ) {
    this.root = root;
    this.home = home;
  }

  sources()                   {
    const dir = join(this.home, "tmp", projectHash(this.root), "chats");
    return list(dir).filter((f) => /^session-.*\.json$/.test(f)).map((f) => jsonDocument(join(dir, f), chatEvents));
  }
}
