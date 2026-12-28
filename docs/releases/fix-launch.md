# Fix: Wit starts whatever Node the project puts first on the PATH (ships in 2.16.0)

PKG-15. The CHANGELOG line is under "Unreleased" until 2.16.0 is cut.

## What happened

On one of a user's projects the Wit MCP server showed "Failed to connect — EBADARCH: unknown error, posix_spawn '…/.nvm/versions/node/v14.0.0/bin/…'", and its hooks failed too.

- `.mcp.json` started the server as `{"command": "node", …}`, and every hook in `hooks/hooks.json` ran `node …/dist/hooks/run.js <event>`. The `/wit:*` commands and skills ran `node …/cli.js` too.
- The host finds `node` on the PATH it has. On that project the PATH put nvm's Node v14.0.0 first: the project pins an old Node (an `.nvmrc`, or a shell's automatic `nvm use`).
- Node 14 was only built for x86_64 on macOS. An Apple-silicon Mac without Rosetta refuses to run it: EBADARCH, "Bad CPU type in executable".
- Even where it runs, Node 14 can't run Wit: Wit needs Node 23.6 or later (`engines`, type stripping, `node:sqlite`).

So a project's choice of Node, made for its own code, stopped Wit from starting at all.

## The reproduction

`plugins/wit/test/launch.test.ts` builds a throwaway HOME and PATH. The PATH's first `node` is either:

- (a) a file this machine can't execute: the header of a 64-bit PowerPC Mach-O, executable bit set, no shebang. Spawning it fails with errno -86, EBADARCH, the user's error. On Linux it would be ENOEXEC.
- (b) a fake Node v14.0.0 that reports its version and fails at anything else.

The only working Node is nvm's: `$HOME/.nvm/versions/node/v<this Node>/bin/node`, a link to the test's own Node.

The test starts Wit exactly as the manifests declare it:

- It reads `.mcp.json`, puts the plugin's folder in place of `${CLAUDE_PLUGIN_ROOT}`, and spawns the command and args with no shell. The environment is PATH and HOME only, as the host gives it. It sends an MCP `initialize` on stdin and expects a valid result carrying the plugin's version.
- It runs the SessionStart hook's command from `hooks.json` through `sh -c`, as the host does. It expects the output this Node gives when it runs the hook directly.

Two switches are added to the environment, `WIT_UPDATE_CHECK=off` and `WIT_HISTORY_FILL=off`. They keep Wit from asking the network or starting the History filler, and they take no part in finding Node.

On the old manifests both cases fail, as the user saw (`~/.claude/plans/logs/fix-launch-repro-red.log`):

- the MCP server didn't connect: `spawn Unknown system error -86` (EBADARCH)
- the MCP server didn't connect: `exited 1: SyntaxError: Unexpected token (Node v14.0.0)`

## The fix

`plugins/wit/bin/wit-node` is a POSIX `sh` launcher. The plugin starts everything through it:

```
sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" [--recheck] [node flags…] <script> [args…]
```

It execs the first Node that runs and is 23.6 or later, trying, in order:

1. `$WIT_NODE`, if set.
2. The Node it picked before, from `${WIT_HOME:-$HOME/.claude/wit}/node-path`. This is the same data home rule as `witHome()` in `src/core/paths.ts`.
3. Every `node` on the PATH, in PATH order. An empty entry is the current folder.
4. The newest installed under nvm (`$NVM_DIR` or `~/.nvm`), then fnm (`$FNM_DIR`, `~/Library/Application Support/fnm`, `${XDG_DATA_HOME:-~/.local/share}/fnm`, `~/.fnm`), then Volta (`$VOLTA_HOME` or `~/.volta`), asdf (`$ASDF_DATA_DIR` or `~/.asdf`) and mise (`$MISE_DATA_DIR` or `${XDG_DATA_HOME:-~/.local/share}/mise`). Versions are compared by number (v100 is newer than v23), and folders not named for a version (nvm's `default`, mise's `latest`) are left out.
5. `$WIT_NODE_DIRS`, default `/opt/homebrew/bin:/usr/local/bin:/usr/bin`.

Checking a candidate runs it once: `-e 'process.stdout.write(process.versions.node+" "+process.execPath)'`. A candidate that can't run, or prints something that isn't a version, is passed over and noted as "can't run". One below 23.6 is noted as "vX is too old". A Node that works is run, and remembered, by the file it says it runs from (`process.execPath`), so a version manager's shim or a link found on the PATH is never what is remembered. A Node that answers its version alone is run by the path it was found at.

With none that works, it prints one line on stderr and exits 1, with nothing on stdout:

```
Wit needs Node 23.6 or later; tried: <path> (<why>), …; set WIT_NODE to a working node
```

When there was nothing to try, the list reads "no node found".

The pick is written to `node-path` atomically: a temporary file is written, given the Node's own modification time (`touch -r`), then moved into place. Its second line, when there is one, is the `WIT_NODE` that chose it. A later start reads that file with the shell's `read` and execs the Node with no check at all, unless one of these holds:

- `WIT_NODE` names another Node: not the pick, not the `WIT_NODE` that chose it, and not one found not to work before and unchanged since (`node-rejected`, below);
- the remembered file is gone or not executable;
- its modification time is not the one kept on `node-path`, newer or older. This is a Homebrew upgrade in place, `n 14` or a tarball writing an older Node over it, or a file replaced by one that doesn't run.

In those cases it checks again, keeps the Node if it still works, and otherwise picks again.

These now start through the launcher:

- `.mcp.json`: `"command": "sh"`, `"args": ["${CLAUDE_PLUGIN_ROOT}/bin/wit-node", "--recheck", "--disable-warning=ExperimentalWarning", "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js", "mcp"]`
- all nine hook commands in `hooks.json`, the SessionStart `session_start` hook with `--recheck`
- every `/wit:*` command and skill that ran `node …/cli.js`, plus `/wit:update`'s `update.js` and the token-audit skill's `tuner.js`

PKG-14's `--disable-warning=ExperimentalWarning` is still passed everywhere it was. The places that already start Wit with `process.execPath` are unchanged: the SessionStart snapshot's CLI and History's filler. They are already running on a Node that works.

## Decisions

- **The pick is kept in `node-path`, not in a file named `node`.** It holds a path, not a program, so a file called `node` would be misleading. It lives in Wit's data home and follows the same rule (`WIT_HOME`, else `~/.claude/wit`).
- **No check on a remembered start, so the remembered Node is trusted until it changes.** Running Node once more for its version would roughly double a hook's start. The launcher uses only shell builtins instead (`[ -f ]`, `read`, `[ -x ]`, `[ -nt ]`, `[ -ot ]`), and checks again when the file is gone or its modification time differs from the one kept with the pick.
  - Known limit: a Node overwritten in place by another with exactly the same modification time (to the second under macOS's bash 3.2) is not checked again. Comparing size or identity as well would cost a fork of `ls` or `stat` on every start.
  - A remembered Node that stops running without its file changing (a move to a Mac of another architecture, Rosetta removed under an x86_64 Node, a Homebrew library broken by an upgrade) is caught by `--recheck`, once a session (review 2, below). A failed `exec` ends a POSIX shell, so a hot hook can't recover after it: the hot hooks that run before the next session start still fail.
- **A `WIT_NODE` that doesn't work is passed over, not fatal.** The launcher goes on to the remembered Node and the rest, and names `WIT_NODE` in the failure message ("WIT_NODE: not found", "can't run", "too old") only if nothing works. It is kept in `node-rejected` (with "missing" when it wasn't there, else with its modification time), and later starts skip it with no check until it appears or its time changes.
- **The real Node is remembered, not the path it was found at.** A shim (asdf, mise, nodenv, Volta) picks its Node per folder, and a link (fnm's per-shell link, nvm's `current`, Homebrew's, `n`'s) can later point at another Node, so remembering either could run another project's Node 14 unchecked: the original bug. A `WIT_NODE` that is a link is remembered with the Node it chose, so it still costs no check.
- **Only an absolute path is remembered.** `process.execPath` is absolute, so this only matters for a Node that answers its version alone: found through an empty PATH entry, `./node`, it depends on the folder a start runs in, so it is used for that start but not kept.
- **The launcher makes no folder.** It writes the pick only into a data home that exists, and Wit makes that home on its first run. The very first start on a new machine checks again the next time, and later starts are fast.
- **It needs nothing on the PATH but `sh`.** Version sorting is done in the shell, not with `sort -V`, which isn't POSIX. `touch`, `mv` and `rm`, used only when writing the pick, are looked up with `/bin:/usr/bin` added for that one command. The tests run it with a PATH of only `sh`.
- **Native Windows is not covered.** The MCP server is started as `sh …/wit-node` with no shell, and Git for Windows does not normally put `sh` on the PATH. There is no command that runs everywhere and isn't the PATH's `node`, which is the bug. The README says Git's `usr\bin` must be on the PATH there, or use WSL. `.gitattributes` keeps `wit-node` LF on every checkout, so `core.autocrlf` can't break it.
- **The `wit` CLI is out of the plugin's scope.** `npx github:niiashikwei/wit` and `node …/cli.js` in a clone run on the Node the user starts them with; the README says so. The README's statusline now starts through the launcher.
- **`WIT_NODE_DIRS` sets the fixed folders searched last.** The tests set it to an empty folder so this Mac's own Homebrew Node never answers. It is documented in the README for installs elsewhere (for example a Nix profile).
- **The launcher has no extension.** Hook names come from the first `<name>.js` in a command, so the hooks still read as `run` in the Setup view and in the timing log. A `wit-node.sh` would have named every Wit hook `wit-node`.
- **The ID is PKG-15.** The highest PKG row was PKG-14 on main, r214-2, r215-3 and r216-3.

## What was measured

All of this was measured on an Apple-silicon Mac that was heavily loaded by other work, with a load average of 27 to 156 on 10 cores. Treat the absolute numbers as upper bounds.

- **Starting a hook through the launcher with the pick remembered.** `perf.test.ts` has a new row, "session_start (via wit-node)". Like the other hook rows, it nets out the machine's slowdown against a paired bare `node` start.
  - Run: p50 44.9 ms, p95 61.6 ms. The same run's direct `session_start` was p50 62.4 ms, p95 113.6 ms.
  - The budget is 60 ms. The harness reported both rows as over budget on an overloaded machine (skipped with the numbers), not as failures.
- **A paired comparison, the same hook started directly and through the launcher.** Run alternately 40 times each: the launcher added p50 23.5 ms over the direct start. A bare `sh -c :` on the same machine took p50 13.2 ms. The launcher's own cost is one `sh` start; macOS's `/bin/sh` is a trampoline into bash.
- **A second run, at a load of 70.** Every hook row was 4 to 10 times its usual time: direct `session_start` p95 516 ms, through the launcher p95 1609 ms. Both were skipped as overloaded. No quiet window came up while this fix was built.
- **Before release, measure again.** The row must be rerun on a quiet machine, as `npm test` and `npm run verify` do at the end. It is judged against the same 60 ms budget as every hook.

## Checks

- `plugins/wit/test/launch.test.ts`, 18 tests:
  - the reproductions (EBADARCH and an old Node), the MCP server and the hook each on its own
  - a shim across two projects, a link pointed at an older Node, a Node replaced by an older file, and a Node that answers its version alone
  - a `WIT_NODE` that doesn't work checked once until it changes, and a `WIT_NODE` link chosen with no check later
  - no working Node: the message, exit 1, nothing on stdout
  - a remembered Node used with no check, proven by a Node that logs each start
  - a deleted, broken or changed remembered Node
  - `WIT_NODE` wins, and one that doesn't work is passed over
  - newest-first version order
  - every manager's folder, a later PATH entry and an empty PATH entry
  - the data home's edge cases (missing, `WIT_HOME`, unwritable, the pick can't be moved into place)
  - spaces in HOME and in the plugin's folder
  - dash (`/bin/dash` is on this Mac) as well as `/bin/sh`, with `sh -n` and `dash -n` and a check for bashisms
- PKG-1, PKG-2 and PKG-14 tests now expect the launcher, and a new check fails on any bare `node "${CLAUDE_PLUGIN_ROOT}/…"` in the manifests, commands or skills. The SessionStart snapshot hook's exact entry was updated in `products-inventory.test.ts`.

## Review of 1a1404a2..941245a4

Three reviews (tests, design, requirements). Fixed test-first, the failing runs in `~/.claude/plans/logs/fix-launch-review-red*.log`, `fix-launch-repro-hook-red.log` and `fix-launch-statusline-red.log`:

- **A shim or link on the PATH was remembered (high, all three).** Fixed as above. Tests: a shim that runs the Node its folder's `.nvmrc` pins, across a project pinning 24 and one pinning 14 (red: "SyntaxError: Unexpected token (Node v14.0.0)" in the second); a link pointed at Node 14 after the pick.
- **A Node replaced by an older file ran unchecked (medium to high, all three).** Fixed: the pick keeps its Node's modification time, and any other time is checked. Test: a Node overwritten by Node 14 with a build time an hour old. The same-time limit is recorded above.
- **A broken `WIT_NODE` cost two Node starts on every start and rewrote the pick (low).** Fixed with `node-rejected`. Test: a missing `WIT_NODE` and a too-old one are each checked once, then skipped, then checked again once it appears or changes.
- **The statusline was documented with a bare `node` (medium, two).** Fixed in README.md and `statusline.ts`, with a packaging test.
- **No `.gitattributes` keeping `wit-node` LF (medium).** Added, with a packaging test.
- **The hook half of the reproduction was never seen red (low).** The reproductions are now four tests, MCP and hook apart. On the parent's `hooks.json` both hook tests fail: "Bad CPU type in executable" and "SyntaxError: Unexpected token (Node v14.0.0)".

Not fixed, with reasons:

- **Native Windows (high if supported).** No launcher works on native Windows without `sh` and without trusting the PATH's `node`, and none of this could be run on Windows here. Recorded as out of scope in the README, REQUIREMENTS.md (PKG-15) and the CHANGELOG, with the way to make it work (Git's `usr\bin` on the PATH, or WSL).
- **The `wit` CLI and `npx` use the PATH's Node.** They are started by the user from their own shell, not by the plugin; PKG-15 now says so, as does the README.
- **The version check has no timeout (low, two).** POSIX `sh` has no timeout: bounding it needs a background job, a watchdog `sleep` that outlives a quick check, and a temporary file, on every start that checks. A check only runs when nothing is remembered or the remembered file changed, and a Volta shim that downloads a Node on demand finishes and is then remembered as the real file. Setting `WIT_NODE` avoids checking the PATH at all.
- **Speed is unproven on a quiet machine (low, all three).** No quiet window: the load average was 72 to 87 through this work. The fast path gains one builtin `[ -ot ]` and a second `read`, no fork. `perf.test.ts`'s "session_start (via wit-node)" row (60 ms) must pass on a quiet Mac before 2.16.0 is released. A start with nothing remembered pays one Node check per candidate, as before; no perf row covers it.
- **Not run on Linux.** The launcher is POSIX `sh` and passes under macOS's `/bin/sh` and `/bin/dash`; on Linux the reproduction's foreign file gives ENOEXEC instead of EBADARCH.

## Review 2 (re-review of the launcher)

Fixed test-first; the failing runs are in `~/.claude/plans/logs/fix-launch-r2-*-red.log`, the passing ones in `fix-launch-r2-*-green.log`.

- **A remembered Node that no longer runs, its file unchanged, was exec'd on every start with no fallback (medium).** This is the user's own failure, reached another way. Fixed: the MCP server (`.mcp.json`) and the SessionStart `session_start` hook start with a leading `--recheck`, which the launcher strips. It skips the fast path, checks the remembered Node like any other candidate, and picks again if it fails. It also clears `node-rejected`, so a rejected `WIT_NODE` is checked again, and it ignores a kept failure (below). Every other hook keeps the check-free start. Tests: a remembered Node that fails as EBADARCH does, with its time unchanged, fails a hot start with no check (`["x run"]`, exit 126) and is replaced at the next `--recheck` start (`["x check", "a check", "a run"]`), after which hot starts are fast again. The manifests are tested to carry `--recheck` on exactly those two starts. An end-to-end test starts the MCP server and the hook from the manifests with a remembered foreign file whose time matches. Before the fix both failed with "Bad CPU type in executable".
  - **A flag, not an environment variable.** `.mcp.json` runs `sh` with no shell, and a hook would need `WIT_RECHECK=1 sh …`. A leading flag reads the same in both places, and only a leading `--recheck` is taken: a later one is the script's own argument (tested).
  - **Only those two starts.** They run once a session. The SessionStart snapshot hook fires on the same event, in parallel and async, so a second recheck there would only add a Node start. The `/wit:*` commands are the user's own calls, and a broken Node there gets fixed at the next session. The cost is one Node check, plus rewriting `node-path` (`touch`, `mv`), per session for each of the two.
  - Known limit: the hot hooks that run between a Node breaking and the next session start still fail, as before.
- **A `WIT_NODE` link repointed while its old target still exists kept the old Node (low).** Fixed: when `WIT_NODE` is the one that chose the pick and is a link, the fast path also needs `[ "$WIT_NODE" -ef "$known" ]`. When the link points elsewhere, it is checked again. Test: a link from Node 24 repointed at Node 25 (as `brew upgrade` does, before cleanup) runs 25 after one check, then fast again; dash too.
  - **`-ef` only for a link.** A `WIT_NODE` that isn't a link (a wrapper script, a shim) never shares a file with its `process.execPath`, so `-ef` would cost a check on every start. It is trusted as before. Storing the link's target was rejected: reading it needs `readlink`, a fork on every start. `-ef` is a builtin in macOS's `sh` (bash) and in dash.
- **A node found on a project-local PATH entry was remembered for every project (low).** Fixed: a pick that comes from a PATH entry that is relative, or under `$CLAUDE_PROJECT_DIR` or the folder the start runs in (direnv, `./bin`, `node_modules/.bin`), runs for that start and is not written to `node-path`. Test: under the current folder (with and without a trailing `/`), under `CLAUDE_PROJECT_DIR`, and a relative entry, each checked and not remembered; dash too.
  - **Physical paths.** Folders are compared after `cd -P … && pwd -P` in a subshell, because the PATH and `$PWD` can name the same folder differently (macOS's `/var` and `/private/var`; the test caught this). This costs a few subshells, and only on a start that already checked Node and picked one from the PATH.
  - **HOME, a folder above it, and `/` are never a project.** A session started in `~` would otherwise make nvm's Node, `~/.local/bin` and every other per-user Node "local" and never remembered. Tested: from HOME, from `/`, and with `CLAUDE_PROJECT_DIR` above HOME, such a Node is remembered.
  - **Changed behaviour:** a Node found through an empty PATH entry (the current folder) used to be remembered by its `process.execPath`; it no longer is, as the managers test now says.
  - Known limit: a project whose only working Node is its own checks it on every start, since nothing is remembered. A remembered Node is still checked before the PATH, so one that works wins over a project's own.
- **With no working Node every hook checked every candidate (low).** Fixed: the failure is kept in `node-failed`: the time (`date +%s`), the `WIT_NODE`, the `PATH` and the message. For 60 s, a start with the same `WIT_NODE` and `PATH` that isn't `--recheck` prints the message again and exits 1 with no check. It costs one `date`, only while that file exists. A pick removes the file. Test: kept (no check); `--recheck`, another `WIT_NODE` and another `PATH` look again; expired, a time in the future (a clock set back) and a garbled file look again; a Node installed meanwhile is found by `--recheck`, which removes the file; with no data home nothing is kept; dash too.
  - **Keyed by `WIT_NODE` and `PATH`.** The message tells the user to set `WIT_NODE`, and a fix shouldn't wait 60 s. Projects with other PATHs shouldn't share one project's failure.
  - **The time is stored in the file, not read from its mtime.** `find -mmin -1` is the only fork-light way to read an mtime's age, and BSD `find` rounds up to whole minutes, so on macOS it never matches. `date +%s` works on macOS, GNU and busybox; if it fails, nothing is kept.
  - Known limit: a Node installed during those 60 s is seen by hot hooks only once the time is up, or at the next session start.
- **A Bash step `sh …/bin/wit-node [flags] …/cli.js …` was named "wit-node" (low).** Fixed in `src/analyze/flow.ts`: the launcher is a wrapper like `sh` or `env`, its own flags are skipped, and a word wholly in quotes is read without them. So `sh "/p/bin/wit-node" --disable-warning=ExperimentalWarning "/p/dist/surfaces/cli.js" report` is "cli.js report", as `node /p/dist/surfaces/cli.js report` is. Unit test in `flow.test.ts`; red "wit-node\"".
- **`perf.test.ts` wrote `node-path` without the Node's time (low).** The measured fast path worked only because the warm-up rewrote the file. Fixed: the file gets `process.execPath`'s times, as `sameTime` does. One start through the launcher must leave `node-path` as the same file (same inode), because a start that checked writes a new one. Red with the old setup: "the remembered Node ran with no check".

Checks for review 2: `launch.test.ts` 24 tests, plus the packaging, cli-process, products-inventory, absorbed-map, flow, history-evidence and sim-ingest tests; `perf.test.ts`'s launcher row (fast path asserted; the timing was skipped at load 46: p50 94 ms, p95 223 ms); `sh -n` and `dash -n`; typecheck, trace (386 requirements, 0 untested) and build pass. `npm test` (`fix-launch-r2-npm-test.log`, load average 110 to 140): 2450 passed and 4 failed, all timing tests that pass alone (`fix-launch-r2-rerun-*.log`): fill.test.ts's one-second git cache (passed on its second run alone), practices.test.ts's prompt-hook budget, and scaling.test.ts's two linearity rows. Coverage is 100% of lines, branches and functions, and the branch gate passes. The perf suite at the end of `npm test` didn't run after the failure; its launcher row was run alone, as above.

## Review 3

Four findings, all fixed test-first. Five new tests in `launch.test.ts` failed on the old launcher (`~/.claude/plans/logs/fix-launch-r3-red.log`) and pass now (`fix-launch-r3-green.log`: 29 of 29). The new tests also pass with `dash` as the `sh` (`fix-launch-r3-dash.log`).

- **A `--recheck` that found the remembered Node broken left `node-path` in place (medium).** This happened when the new pick was the project's own Node (never remembered) or when no Node worked. Hot starts then still exec'd the broken Node and never reached the new pick or `node-failed`. Fixed: the launcher notes when it checked the remembered Node and that Node failed. The note is skipped when a `WIT_NODE` was picked first, because then the remembered Node is never checked. When the start then writes no new `node-path` (the pick is the project's own, or relative, or there is none), it removes the old file. Two tests, red with "the broken Node is forgotten". With a project-local pick, the next hot start checks and runs the project's Node, not the broken one. With no Node that works, the next hot start repeats the kept failure with no check.
  - **Removed, not replaced.** Writing the project's own Node would bring back review 2's bug: another project would run it. Keeping the broken Node is this bug. A start that isn't `--recheck` and finds the remembered Node changed and broken forgets it the same way, since there is nothing in the file worth keeping.
  - Known limit, as in review 2: a project whose only working Node is its own checks it on every start.
- **A `WIT_NODE` that is a link to a shim or wrapper was checked on every hot start (low, a regression against ec000ec8).** Volta's and mise's shims are links. Such a link is never `-ef` the real Node the shim runs, so review 2's `-ef` check sent every start back to checking and rewrote `node-path`. That broke PKG-15's "a later start runs no check". Fixed: at pick time, the launcher compares `WIT_NODE` with the pick using `-ef`. When they aren't the same file, it writes a third line, `wrapper`, to `node-path`, and later starts trust that `WIT_NODE` as before. Otherwise later starts need `WIT_NODE -ef` the remembered Node. Test, red with "no check on a later start": a link to a shim script runs with no check on its second start, and `node-path` keeps its inode. A wrapper script that isn't a link still behaves as it did before.
  - **`-ef` decided at pick time, not by `-L`.** The `-L` check missed a `WIT_NODE` that reaches its Node through a folder link, such as Homebrew's `/opt/homebrew/opt/node/bin/node`, where `opt/node` links to the keg. That `WIT_NODE` isn't a link itself, so `brew upgrade` repointing `opt/node` went unseen. With the pick-time rule, that path is `-ef` the Node when it is picked, so later starts check it again. A separate test failed on the old launcher with `["a run"]` and now gives `["c check", "c run"]`.
  - **Marked when `WIT_NODE` is a wrapper, not when it is the Node's file.** A `node-path` with no third line (every one written before this change) still requires `-ef`, which is the safe default. An older `node-path` from a wrapper `WIT_NODE` costs one check, then gets the mark. The existing two-line `node-path` contents that the tests assert don't change.
  - Rejected: storing the link's target, because reading it needs `readlink`, a fork on every start. The fast path gains one more builtin `read` and no fork.
  - Known limit: a `WIT_NODE` marked `wrapper` that is later repointed at another real Node is trusted until that Node's time changes or the next `--recheck` (once a session).
- **"If `date` fails, nothing is kept" was untested (coverage), and a `date` that printed no number did keep a file.** Writing the failure only checked that `date` succeeded, so its output, such as `soon`, became the stored time. That file was never trusted, because `fresh` rejects a time that isn't a number, but the note said nothing is kept. Fixed: one `clock` function runs `date` and accepts only digits. Both reading and writing `node-failed` use it. Test, with a `date` first on the PATH that fails and one that prints `soon`: no `node-failed` is written, and a fresh one written by hand with the same `WIT_NODE` and PATH is not trusted (the Node is checked and the real message printed). The run that prints `soon` was red with "prints no number: nothing kept".
- **PKG-15 left out that HOME, a folder above it and `/` never count as a project folder (requirements).** Added to REQUIREMENTS.md. PKG-15 also now says three more things: a `WIT_NODE` that reached its Node as the Node's file (a link, or a path through a folder link) is checked again once it reaches another Node, and a shim or wrapper is trusted; a remembered Node found broken is forgotten when nothing replaces it; and a `date` that fails keeps nothing. The launcher's header comment and the CHANGELOG line say the same.

Checks for review 3: `launch.test.ts` 29 of 29; packaging, cli-process and flow 26 of 26 (`fix-launch-r3-others.log`). `perf.test.ts`'s launcher row passed its fast-path assertion, which keeps `node-path`'s inode. Its timing was skipped at load 453 on 10 cores (p50 71 ms, p95 95 ms; `fix-launch-r3-perf.log`). `sh -n` and `dash -n` pass, as do typecheck, trace (386 requirements, 0 untested) and build (no change to dist). `npm run verify`, `test:ui` and the full `npm test` were not run, as instructed, because the machine was heavily loaded. The practice reviewers could not be started from this subagent, so the diff was reviewed by hand against the three practices.
