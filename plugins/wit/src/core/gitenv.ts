/**
 * The environment a git command runs in when it must work on the folder it was given. A git hook or
 * `git bisect run` leaves GIT_DIR, GIT_INDEX_FILE and the like in the environment; any git started with
 * them reads or writes the repository they name, whatever its working folder. So every git variable is
 * dropped except those that cannot point git elsewhere: who and when a commit is by, which config files
 * to read, and the settings that keep git from prompting or fetching.
 */
const DROPPED = /^GIT_(?!(?:(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)|CONFIG_(?:NOSYSTEM|GLOBAL|SYSTEM)|TERMINAL_PROMPT|ASKPASS|SSH_COMMAND|NO_LAZY_FETCH)$)/;

/** A copy of `env` with no git variable that names a repository, work tree, index or other location. */
export function isolatedGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !DROPPED.test(k)));
}
