/**
 * Gemini CLI's activity for one project. The CLI files each project's chats under the sha256 of the
 * folder it was started in: ~/.gemini/tmp/<hash>/chats/session-*.json. So sessions started in the
 * project's root count; one started in a sub-folder is filed under that folder's hash instead.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Family } from "../port.ts";
import type { SnapshotSource, SourceAdapter } from "../port.ts";
import { jsonDocument, list } from "../files.ts";
import { chatEvents } from "./chat.ts";

export const projectHash = (root: string) => createHash("sha256").update(root).digest("hex");

export class GeminiSource implements SourceAdapter {
  readonly family: Family = "gemini-cli";
  private readonly root: string;
  private readonly home: string;

  /** @param home Gemini CLI's folder, ~/.gemini */
  constructor(root: string, home: string) {
    this.root = root;
    this.home = home;
  }

  sources(): SnapshotSource[] {
    const dir = join(this.home, "tmp", projectHash(this.root), "chats");
    return list(dir).filter((f) => /^session-.*\.json$/.test(f)).map((f) => jsonDocument(join(dir, f), chatEvents));
  }
}
