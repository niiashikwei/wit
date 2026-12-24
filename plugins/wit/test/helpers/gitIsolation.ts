/** Test runs started by a git hook or `git bisect run` inherit GIT_DIR and the like (src/core/gitenv.ts). */
import { isolatedGitEnv } from "../../src/core/gitenv.ts";

/** Clears those variables from this process's environment, so every git a test or its children start works in the folder it is given. */
export function isolateGit(): void {
  const kept = isolatedGitEnv(process.env);
  for (const k of Object.keys(process.env)) if (!(k in kept)) delete process.env[k];
}
