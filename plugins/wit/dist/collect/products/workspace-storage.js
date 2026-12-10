/**
 * VS Code and the editors built on it (Cursor, Windsurf) keep a folder per opened workspace under
 * User/workspaceStorage/<hash>/, whose workspace.json names the folder that was opened.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside, list, readJson } from "./files.js";

/** Each workspace folder under a workspaceStorage folder, with the local folder it opened. */
export function workspaces(storage        )                                    {
  return list(storage).flatMap((hash) => {
    const dir = join(storage, hash);
    const folder = folderOf(join(dir, "workspace.json"));
    return folder === null ? [] : [{ dir, folder }];
  });
}

/** The workspace folders under a workspaceStorage folder that are the project or inside it. */
export function projectWorkspaces(storage        , root        )           {
  return workspaces(storage).filter((w) => isInside(w.folder, root)).map((w) => w.dir);
}

/** The local folder a workspace opened; null for a remote folder or a multi-root workspace. */
function folderOf(path        )                {
  const folder = readJson(path)?.folder;
  if (typeof folder !== "string") return null;
  try {
    return fileURLToPath(folder);
  } catch {
    return null;
  }
}
