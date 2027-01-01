# Changelog

## 2.16.1 (2026-12-31)

2.16.1 fixes defects a testing audit of 2.16.0 found, and the double-counted switch savings. It adds no screen. Some figures change because they were wrong before: each is named under "Figures that change".

Below, `wit` means `npx github:niiashikwei/wit`; `/wit:dashboard` starts `wit serve`.

### Security and privacy
- **No other website can change anything through the dashboard.** A page on another site could run any of its 25 write tools with a plain GET to the short address (`/api/budget_set` instead of `/api/wit_budget_set`), past the POST, header and origin checks. One resolver now names the tool for reads and writes, so a write is taken only as a POST with `x-wit: 1` from Wit's own origin, however its address is spelled (PRIV-10).
- **No other site can show the dashboard in a frame and borrow a click.** Every answer of the local server carries `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` (PRIV-11).
- **A project named over HTTP or MCP is checked before anything is opened.** A repeated `project` parameter skipped the check, and MCP had none, so a mistyped project answered zeros and left a new store behind. Over MCP a relative `project` (`.`) is now an error naming the rule (PRIV-6).
- **The model router's log masks every secret Wit's own store does,** such as passwords, tokens and keys, in the prompt, in Haiku's reason and in errors (ROUTE-9). Lines already in the log are not masked again. To clear them, delete `router/route.jsonl` in Wit's data folder; this also clears what the router page shows as really saved, its scored reroutes, and any overrides it has not learned from yet.
- **`WIT_METRICS=off` now covers the router and the hook timer.** The router still routes but writes no line to its log, and the timer runs the hook and writes nothing. A project keeps its own copy of the timer: run `wit init` again to update it. The README now says what is still logged with it set: the cost of what you start yourself (the judges, benchmark runs, Scan), as amounts and the project's folder, never text, so your budget still holds (PRIV-2, BUD-3).

### Fixed: Wit keeps running
- **One request could end `wit serve`** (`GET //`, a NUL byte in `project`, a project path that is too long, a store that can't be opened), and one odd line could end `wit mcp`. Each now gets an error answer, and the next request is answered (UI-36).
- **`npx github:niiashikwei/wit` starts.** The npm package left out the plugin's manifest, so every command failed with ENOENT. It also left out Wit's own hooks, commands, skills and agents, so `wit items` listed none of them (PKG-16). The README's pre-commit guard command is `npx github:niiashikwei/wit guard`.
- **Hooks print no `MODULE_TYPELESS_PACKAGE_JSON` warning** when a `package.json` without `"type"` lies above the plugin's folder (PKG-17).
- **One odd line in a session file no longer stops new data for every product.** Each product is read on its own; what can't be read is skipped or tried again, and counted: `wit_products` answers it as `unread` (DATA-17, PROD-8, PROD-10).
- **A damaged project store no longer makes every answer fail.** Wit sets the file aside as `<store>.broken`, never deleting it or replacing an earlier one, reads the transcripts into a new store, and carries over the Coach's reset point, mutes, setup snapshots and cost since start when they can still be read (DATA-19). Session data from before the oldest transcript Claude Code still keeps is not in the new store; it stays only in the file set aside. The file set aside still holds the project's stored prompts, so **Start fresh** in the Coach (and `wit prompts reset`) now names it and says that deleting it clears them (COACH-7).
- **An older Wit no longer drops a store a newer one wrote.** It leaves the store as it is and answers with one line naming both store versions and asking you to update or restart. This starts with 2.16.1: 2.16.0 and earlier still rebuild a newer store. 2.16.1 uses the same store version as 2.16.0, so going between those two rebuilds nothing (DATA-18).
- **A store replaced or upgraded while Wit has it open is let go of.** An older dashboard or session no longer writes to a store a newer Wit has upgraded; it asks you to update or restart (DATA-18). When another process sets a damaged store aside, or you delete a project's `.db` file, Wit moves to the store now at that path at the next question, so what you mute or reset from then on is no longer written to the old file (DATA-19). Deleting the file still deletes the mutes and the Coach's reset point it held.
- **Three more faults no longer end the dashboard:** a damaged store met while it reports History's progress, a transcripts folder it can't list, and a request that fails after its answer began (DATA-19, UI-36).
- **A file from Aider, Copilot, Cursor or Gemini CLI that can't be read or parsed is reported as unread** and tried again, instead of passing for an empty one (DATA-17, PROD-10).
- **Deleting Wit's data folder no longer blocks your prompts** when the model router was set up: its hook does nothing when its files are gone (ROUTE-12). If 2.16.0 or earlier set it up, open the dashboard (`/wit:dashboard`) or run `wit router` once after updating and before you delete the folder; until then the old hook is still in place.
- **An update reaches a router that is already installed.** Wit brings its script and rules up to date when it starts, and from 2.16.1 on an older Wit still running never puts its own back. `wit serve` and `wit router` also replace 2.16.0's hook entry in `~/.claude/settings.json`, after a backup. They never add a router you didn't install or edit a file that isn't valid JSON. An entry you edited by hand is left alone when it is the only one; where there are several for Wit's router, they become one, after the backup (ROUTE-9, ROUTE-12).
- **In nudge mode the read guard never denies the same file twice in a session.** Hooks running at the same time no longer overwrite each other's record, and when the record can't be made the read is allowed. Only the retry of a denied read counts as overriding a nudge, so repeated full reads no longer push the tuner to loosen the guard (HOOK-3, TUNE-1).

### Fixed: figures and pages
- **The value a month counts one switch of product, not all of them.** Moving work to Codex and moving it to Gemini are priced on the same prompts, so only the switch worth most is in the total. The others keep their rank and value and say "Instead of #n, so not in the total" (OVER-1, DISC-7).
- **Code's Map, its API, Data and Infra levels, and History draw in the Claude desktop app.** The page was given the short answer meant for an agent (UI-32, ARCH-22).
- **Code › Tests waits for a module's own numbers** instead of showing the whole project's under the module's name while they load (UI-34).
- **A link whose tab, metric or lens is a word such as `constructor` no longer opens a dead page:** it opens Overview, or the default View of the tab it names (UI-11).
- **Counts read right for one** on the page, in the CLI, over MCP and in the message at session start: "1 run", not "1 runs" (UI-24).
- **Prompts read again after a failed read are no longer marked as repeats of themselves.** Prompts already marked wrongly are not corrected (DATA-17).
- **Masking secrets in a very long unbroken paste** takes milliseconds instead of minutes (PRIV-4).
- **Four figures are empty, not $0, when none of the usage has a price:** cost per deploy, cost per AI commit, the cost of re-reading context, and Wit's estimate beside the cost Claude Code reports; the page says so. Some others still count it as $0 (see Known limits) (PRICE-3, FLOW-7).
- **Each model gets its own price.** A newer minor (`claude-opus-5-7`) is priced as its family's latest listed model and marked ≈, not as an older entry. Opus 5.6, Sonnet 5.6, Fable 5.1 and Mythos 5.1 have their own list prices, and a region before `anthropic.` (such as `us.` or `apac.`) or a leading `models/`, `openai/` or `anthropic/` is dropped before a model is looked up (PRICE-1, PRICE-2).
- **A Codex reply read in a later refresh keeps its own turn's model** (PROD-10).
- **When a session's copy in another worktree is read in place of the first,** its replies' blocks are no longer counted twice, which skewed the split between work, orchestration and text. Tokens and cost were already counted once (DATA-7).
- **`WIT_HOME` and `CLAUDE_CONFIG_DIR` are read the same way by every part of Wit:** a leading `~` is your home folder and an empty value counts as unset. If you set `WIT_HOME` with a literal `~`, 2.16.0's dashboard kept its data in a folder named `~` where it was started; move it if you want to keep it (PRIV-4).
- **A target on the health scorecard grades the figure shown,** over the page's range, instead of copying its own 30-day status. The briefing says a missed target is over the last 30 days (TARGET-3).
- **The coverage guardrail allows a drop of exactly 0.1 points** from every starting value (QUAL-6).
- **The Coach's judge records its spend when its answer couldn't be used,** and prices its reply once; each judging was overstated by $0.0003 (BUD-2, BUD-7).

### Figures that change
- **The cost of Opus 5.6, Sonnet 5.6, Fable 5.1 and Mythos 5.1** falls, for past usage too: they were priced as Opus 5, Sonnet 5, Fable 5 and Mythos 5. Opus 5.6 is now $4 in, $20 out and $0.20 for cache reads per million tokens, not $5, $25 and $0.50; for the other three only cache reads are cheaper. Usage named with a prefix Wit did not know, such as `openai/gpt-5`, had no price and is now counted (PRICE-1). Wit's own cost since the project began is added up once a day, so days already over keep the dollars they had.
- **Monthly spend and Cost per prompt** appear where they read "no data" because some replies had no price (TARGET-2).
- **Tool error rate** is failed calls out of calls that finished, everywhere, so it may rise slightly; some stage grades and the health score may move (QUAL-2).
- **A Codex session's cost** no longer depends on when it was read. Replies already stored keep the model they were given.
- **Savings from moving work to Haiku** can rise: work on a model with no Haiku of its own generation, such as Opus 5.6, is compared with Haiku 5.5, not the dearer Haiku 4.5. A model on its own tier costs what it was billed (MODEL-2).
- **Bash savings** change: a saving is counted only when the hint was followed, on the first run after it that limits its output. Before, the hinted run itself was compared, so ordinary variation in output size showed as savings and a followed hint counted nothing. The figure falls if hints are mostly ignored and can rise if they are followed. Savings already recorded stay in the 30-day total until they age out (SAVE-1).
- **The router's would-have-saved figures** replay each prompt from its whole stored text, with its lines counted as you typed them. Prompts stored before 2.16.1 have no line count, and the page says how many (ROUTE-2, ROUTE-4).
- **The value a month** falls on a project where two or more products beat the one you use most.

### For contributors
- **Wit's own tests can't reach your real Wit data through its TypeScript code:** the hooks, the server and the router's settings all refuse the real folder in a test. The router's Python script, the hook timer and the Node launcher rely on the tests' throwaway home (PRIV-7).
- **`npm run verify` passes on a release squashed into one commit.** `seal.ts --attest <ref>` proves on the unsquashed history that every corpus was sealed before its detector and records it; 2.16.0's 24 proofs are recorded (QUAL-15).
- The Machine page's snapshot no longer depends on how full the computer's disk is, and the CLI's compare test no longer depends on the date.

### Known limits
- Some figures still count unpriced usage as $0; PRICE-3 lists them. Haiku 5.5's higher price for prompts above 100,000 tokens isn't applied.
- A judge call that times out or exits with an error records no spend, even if it was billed.
- A router hook entry you changed by hand still blocks prompts if Wit's data folder is deleted, until you turn the router on again.
- A switch of product and another token-saving change can save on the same prompts, and both are still added to the value a month.
- Nothing on the page says yet that a store was rebuilt after damage. When the damaged file was too broken to read the Coach's reset point, prompts you had cleared that are still in Claude Code's transcripts are stored again: start fresh once more.
- After updating, restart a dashboard left running from 2.16.0: turning the router off and on in the old page puts 2.16.0's script back and adds a second router hook beside the new one. Starting the 2.16.1 dashboard, or running `wit router`, puts it right.
- When several sessions meet the same damaged store at the same instant, one of them can set aside another's new store. Nothing is deleted: what it held stays in a `.broken` file.

## 2.16.0 (2026-12-28)

2.16.0 holds the 2.14 and 2.15 work as well as 2.16's: no 2.14.0 or 2.15.0 was tagged, and the three were joined into one release. Six unbuilt 2.15 parts moved to 2.17 (listed below); their server side ships where it was built.

### 2.14: API, data, DDD and Replay
- **Endpoints and tables on the Map.** After the source come two roots: `api:` (each endpoint, by its method and resolved path) and `db:` (each table, holding its columns). Each entity is a cell of fixed size, so nothing moves as History plays. Its kind has a dashed keyline and a line in the Kinds legend, which in History counts each kind's entities added, changed and removed at the playhead (ARCH-36, ARCH-38).
- **DDD roles at L2 and L3.** A type's methods carry its role (aggregate root, entity, value object, repository, domain service or application service) as a keyline and a word. A role read from folder and name conventions says "(likely)"; one from base types, decorators or `wit.json "roles"` doesn't (ARCH-37).
- **API and Data in History's summary.** API counts endpoints at A → B; an OpenAPI operation and a code endpoint with the same method and path are one endpoint. Data counts tables and lists each table and column the migrations changed, with its commit. A removed table or column is a Data event, and a rename is a change, not a drop and an add. ⌘K answers "When did the schema last change?" and "Which tables does GET /invoices reach?" (ARCH-38, ARCH-39).
- **Schema replay.** Migrations are replayed in each tool's own order, per namespace, to give the schema at every commit. A namespace whose migrations couldn't all be read says "partly read" and drops nothing. Where models and migrations disagree, the Data section and `db:`'s panel say what only each one has (ARCH-35).
- **Entity graphs.** At `focus=db:`, Dependencies and Matrix draw the ER graph (tables and their foreign keys). At `focus=api:` they draw endpoint → handler module → … → table. Dependencies adds **Layers by role** (`layers=role`): endpoints, application services, domain services, the domain model, repositories, then tables. In History each graph is the range's union, with what isn't there at the playhead ghosted (ARCH-39).
- **Likely Liskov and interface breaks.** A subtype that stubs or refuses a member its base implements (L), and an implementer that stubs part of its interface while implementing the rest (I), are "likely" design flags beside S: in History's Design section, as hollow L and I glyphs on the Map, and in Now as insights counted by `code.designBreaks` (ARCH-30, ARCH-33, ARCH-34).
- **Replay TDD.** At History's playhead, Replay runs the commit's changed tests against its parent's code, then at the commit, in a fresh clone with an allowlisted environment. It runs only when you confirm it in its dialog, which names the command, folder and time limit, and never over MCP, in a snapshot or in the desktop app. The verdict is "replayed" evidence: below an observed session, above guardrails and git's proxies. The command is `wit.json "replay"` or the stack's default (PRAC-31).
- **The readers.** SQL DDL in each dialect, Prisma schemas and OpenAPI files. Endpoints for Express, Fastify, Hono, Koa, NestJS, FastAPI, Flask, Django, Spring, ASP.NET (controllers and minimal APIs), gin and net/http. Models for Django, SQLAlchemy, TypeORM, JPA and EF Core. Migrations for Alembic, Django, EF and Liquibase, each tool's order (Flyway, Alembic, Django, EF, Drizzle, Prisma Migrate, TypeORM), and DDD roles. Each reads without running anything and keeps only names, methods, route templates and types, never a value or a secret. Each family passes one accuracy gate on its own sealed corpus (CODE-13..30, PRIV-9, DEF-6).
- `wit_evolution` carries the entities and takes `focus` `api:` and `db:` (ARCH-32).

### 2.15: Infra and depth
- **Infra on the Map.** A third root, `ci:`, comes after `api:` and `db:`. It holds each GitHub Actions workflow, Dockerfile, compose file and Terraform file as one cell. A file's cell holds its CI jobs, Docker stages, compose services or Terraform resources, one level down. Each kind has its keyline and a line in the Kinds legend. In History each one is shown added, removed (a ghost in its file) or not yet added at the playhead. Under `ci:` the Views offer the Map, Tests and Delivery (ARCH-41).
- **Infra in History's summary.** The Infra section counts jobs, stages, services and resources at A → B. It lists each one added, changed or removed, with its commit, its AI mark and a Show me, then the Infra files changed (Helm and Kustomize files are listed). Play the story pauses at a new one, as it does at an endpoint or a table. `wit_evolution` narrows to them with `focus=ci:` or a file under it, and `only=infra` (ARCH-41, ARCH-32).
- **The infra readers.** Workflows (jobs and `needs:`), Dockerfiles (stages and `FROM`), compose files (services and `depends_on`), Terraform (resources) and Kubernetes manifests (objects) are each read without running anything and checked against their own sealed corpus. Only names and types are kept, never a value, a default, an environment variable or a secret (CODE-31..35, PRIV-9).
- **3D on the GPU.** Where the browser has WebGL2, 3D is one WebGL2 draw, picked by colour, and it survives the context being lost and restored. Without WebGL2, under forced colours and in History, 3D stays on the 2.5D canvas (ARCH-40, ARCH-43).
- **`wit export --md`** writes History's summary of a range as Markdown, saying first how much was read if the time cap passed (SNAP-6).
- **On the server, for 2.17's screens.** `wit_evolution_page`'s `seesoft` detail gives, for the files in focus, each line's last change and each function's changed lines; its `multiples` detail gives the flags held at each minor release in the range. The commit panel of `wit_evolution_page` and the `state` detail carries the first 160 characters of the masked prompt that started the commit's task, read at query time, never kept in `history.db`, and left out of exports without `--with-prompts`. `wit export` embeds History's answers for a range (the default, or `--from` and `--to`), and the snapshot's reader finds them. No page draws any of these yet (ARCH-44..47, SNAP-3, SNAP-5).
- Infra is counted by its entities, no longer by file: the "(by file)" titles are gone from the page and from Markdown. Below complete, every section reads "reading… k%", Infra included.

### 2.16: Seven tabs
- **Seven tabs where there were eleven:** Overview, Code, Cost, Practices, Coach, Improvements and Glossary. Setup is Practices › Tools, Discover is Improvements › Next and Flow is Code › Delivery. Someone upgrading sees one line naming the three moves, each a link, in every design and on a phone, until they dismiss it. An old `#setup`, `#flow`, `#discover` or `#resources` link says where it landed. `wit_definitions` still takes `setup`, `discover` and `flow` as names for those Views' metrics (UI-35).
- **Overview is a ranked briefing.** What matters most across every tab: critical items first, then the top five by what each is worth a month, with Details, Also flagged, All of it and a line per tab. `wit_briefing` gives it over MCP, and `wit ask` leads with it (OVER-1).
- **Wit's cost since the project began** in the top bar, beside 1h, 1d and 30d, with how reads are counted in its popover. It survives a store rebuild, and spend from before projects were tagged is summed apart (BUD-13..17).
- **Practices' four Views:** By practice, Tools, Products and Machine. A practice's net gain counts your time at a rate you set (`wit_rate_set`; $100/h by default) (PRAC-10, BUD-18).
- **Improvements' four Views:** Next, Trials, Guardrails and Catalogue (IMPR-10, IMPR-11, DISC-13).
- **Code › Delivery**, Code's fifth View: what the Flow tab was, led by CI on main, with recent deploys, their worst file and lines covered. A deploy that needed a fix names the fixing commit and opens History from the deploy to it (FLOW-14, FLOW-15, CI-9).
- ⌘K: a hook, skill or agent opens Practices › Tools with its runs, and the link names it (`item=hook:<name>`). Every View of Code, Practices and Improvements is findable, under the old tabs' names too.
- On a phone the tab bar scrolls with an edge fade and keeps the open tab in view. Chart text is never smaller than 11 px on screen, so a chart wider than its box scrolls sideways. Every View switcher is a row of links marking the open View as the current page.

### Fixed
- **Wit starts with a working Node even when the project's first node is old or can't run on this Mac.** A project that pinned an old Node (an `.nvmrc`, a shell's automatic `nvm use`) put nvm's v14.0.0 first. On an Apple-silicon Mac without Rosetta, that build can't run, so the MCP server showed "Failed to connect — EBADARCH" and every hook failed. Even where it runs, Node 14 can't run Wit. The MCP server, every hook and every `/wit:*` command and skill now start through `bin/wit-node`, a POSIX `sh` launcher. It runs the first Node 23.6+ that runs, trying `WIT_NODE`, the one it picked before, the PATH, then nvm, fnm, Volta, asdf, mise, Homebrew and `/usr/bin`, newest first. It runs and remembers the Node file itself, never a version manager's shim (asdf, mise, nodenv, Volta) or a link (fnm, nvm, Homebrew, `n`), so a pick made in one project can't run another project's old Node. Later starts check nothing until that file changes, newer or older, or a `WIT_NODE` that reached it through a link (its own, or a folder's such as Homebrew's `opt/node`) points elsewhere (a link to a shim is trusted); the MCP server and the SessionStart hook check it once a session and pick again if it no longer runs, forgetting it if nothing new is remembered. A Node on a PATH folder inside the project is used but not remembered. A `WIT_NODE` that doesn't work is checked again only once it changes. With none that works, it says on one line which Nodes it tried and why, and exits 1, and repeats that for 60 s without looking again. The README's statusline starts through the launcher too, and the launcher keeps LF line ends on every checkout. On native Windows the MCP server needs `sh` on the PATH (Git for Windows' `usr\bin`), or use WSL (PKG-15).
- **History's step and the filler's memory on a 20,000-commit project** (2.13.0's known limits). A step no longer draws the whole Code view again: it patches the Map's figure in place, and the canvas's scene is kept in the page's model, not in its HTML. On the 20,000-commit project a step's p95 is 50 to 74 ms on the machine's GPU (against 100 ms). The filler keeps only git's short answers, interns its own copies of paths and blobs and lets them go after a read, reads the config again only where a commit changes it, and runs with a 1 MB young generation. At a fill's first step it no longer keeps empty records for every file (import lookups, module keys, function lists), and it no longer holds every file's scan while it works out events, which that step never has. It starts from its own small entry, `filler-bin.js`, rather than `cli.js` with the server, MCP and the dashboard it never used (`history-fill` is no longer a `cli.js` command), with V8 set to give freed memory back (`--optimize-for-size`); Tier 0 lists each commit's tree once, as git sends it, rather than reading A's, B's and HEAD's trees whole, and B's twice when it is HEAD, and stops a listing under way when HEAD or B's position moves or the fill ends. Its peak went from 460 to 530 MB to 190 to 215 MB on the 20,000-commit project and 196 to 212 MB on the 5,000-commit one, 7 runs each at load 7 to 13 (the build before at 7 to 17), measured from dist by a harness that follows `bench:sim`'s filler measurement line for line (against 256 MB; the build before these last changes read 252 to 268 MB beside them); the full `bench:sim` runs on the final build (28 Dec, load 4 to 13, three runs) read 220 to 235 MB on the 20,000-commit project and 210 to 221 MB on the 5,000-commit one. A full fill takes no longer (median 35.5 s against 37.3 s on 20,000 commits, 33.4 s against 35.5 s on 5,000). `bench:sim` now measures the server and filler as they ship, from dist, and judges xl/4's filler peak too (xl's tree over 5,000 commits) (PERF-8, DATA-15, PKG-14).
- **Overview shows its first content without waiting for the briefing.** The headline, the health score and Right now appear as soon as their answers arrive; the briefing's three key numbers, its cards, Also flagged and the tab index are quiet placeholders until it answers (never busy, no live region), and fill in without moving keyboard focus, in Classic, Samsara and Matrix. The page asks for `wit_status` and `wit_health` before `wit_briefing`. On the large simulated project, first content after a restart fell from 1,918 ms to 527 ms (median of 5 interleaved runs at the same load) (PERF-6, OVER-1).
- **`wit_briefing`'s first answer on a big project does less work and says the same thing.** It reads the Code view's figures without listing HEAD's files or drawing the Map, which it never shows; it runs the first code scan before the reads that answers asked together share, so one briefing works out the targets report once and judges the last 30 days' tasks once (model fit, improvements and the actions share that judging for 10 s while nothing new is written). Discover's comparisons read each side's commit files in one query, and a product's side reads only that product's commits. The targets report reads the history of changes once for both its windows, the walk for test files stats only links, the code scan reads each file through one open and a first scan drops no rows it never wrote, and a comparison whose sides each draw one ratio every time is not resampled (the interval is what resampling gave, to the bit). On the 20,000-commit project its cold answer went from 3,404–3,818 ms to 2,312–2,852 ms in full `bench:sim` runs at load 4.6 to 9 (PERF-7's 3,000 ms), and its answers are byte-identical to before; `wit_discover` (about 610 to about 367 ms) and `wit_overview` (about 1,085 to about 682 ms) got faster with it (OVER-1, PERF-5, PERF-7, CMP-1, CMP-5, TARGET-2, QUAL-1, PRAC-15, CODE-5).
- **Charts and tables that scroll sideways on a phone can be reached by keyboard,** in Classic, Samsara and Matrix. While one is wider than its box it is a named region ("<what it shows>, scrolls sideways") that Tab reaches, with a focus ring, and the arrow keys scroll it; once it fits it is no tab stop, so the desktop Tab order is unchanged. The accessibility checks at 360 px in all three designs now include the details they used to leave out (UI-13, UX-4).
- **`npm run bench:sim` times the page on the machine's own GPU** and prints which. The browser tests' software GPU (SwiftShader) had pushed History's 20,000-commit step to 3,420 ms and inflated the Map's redraw and the design loads. On a software GPU, with no WebGL, or with only WebGL's masked name, the bench judges no page row and fails as "not measured on a hardware GPU". The page rows run in three groups, each alone on a fresh page, so the Matrix design's rain no longer draws behind the Map's and History's rows (PERF-8, PRAC-22).
- **History's labels count one commit as one.** A one-commit range read "Last 1 commits"; it reads "Last 1 commit", as do the release labels, a strip bucket's slider and the AI co-authored commits tiles. The treemap says "1 line" and "1 file" (ARCH-25, ARCH-28).

### Moved to 2.17
By the scope decisions of 24 Dec (12:55 and 18:35). None is built in 2.16.0, and no page offers any of them.
- **The pipeline diagram** (`focus=ci:` in Dependencies and Matrix). Nothing of it ships, so under `ci:` the Views offer the Map, Tests and Delivery, never Dependencies or Matrix.
- **L4 and the Seesoft strips on the page** (each function's changed lines, `path#Owner.name` opening L4). The line hunks, `symbol_changes`, `line_age` and the `seesoft` detail ship.
- **Small multiples on the page.** The `multiples` detail ships.
- **Kubernetes objects as entities** (on the Map and in History's Infra section). Their reader ships; History's scan reads one file at a time, and the objects need the whole manifest set.
- **The prompt excerpt on the page** (a commit panel that draws it while History plays). The server field ships.
- **History offline in a snapshot** (stepping or playing through the range from the snapshot). The answers `wit export` embeds and the snapshot's reader ship.

### Known limits
- **Still over budget in the quiet full `bench:sim` runs** (28 Dec, on the final build, load 4 to 13, on the machine's GPU; three runs on the 20,000-commit project, one on the large). On the 20,000-commit project, in every run: changing the range to 90 days (1,946 to 3,036 ms against 1,000 ms), the Classic design's load (1,081 to 1,339 ms against 1,000 ms), `wit_codebase`'s answer to the page (2.84 MB against 400 KB; over MCP it is 34 KB, within budget) and the Code tab's click (108 to 116 ms against 100 ms). In one run of the three each: the Code view's first content (7,089 ms against 5,000 ms; 3,393 and 4,357 ms in the other two) and Tier 2's flags for the default range (31.6 s against 30 s; 25.4 and 28.7 s in the other two). On the large project: changing the range to 90 days (1,102 ms) and `wit_status` while the filler runs (p95 225 ms against 100 ms).
- **Not yet measured on a quiet machine:** 2.14's and 2.15's bench rows (the detector budget at xl, 1,000 blobs a second with the format and infra readers, reopening a 2.13 store).
- **A snapshot still shows History's strip and transport.** The snapshot's reader answers a step's Map with "Not in this snapshot: this step; open it in Wit": stepping offline is 2.17's.
- **The api graph reaches a table only through SQL in a module's strings.** An ORM model, the Prisma client and query builders aren't followed to their tables; the graph's caption says so.
- **Likely L and I flags are worked out per request, not stored.** They have no Mute, the strip's per-commit counts leave them out, a `flag=` link to one resolves nothing, and one introduced and fixed inside a range isn't listed.
- **The Node launcher's speed is unmeasured on a quiet machine, and it hasn't been run on Linux.** A Node overwritten in place by one with the same modification time isn't checked again, and the hot hooks that run between a Node breaking and the next session start still fail.
- **Three of History's play checks failed under load** (the narrow width's panel, the link after A is set, the desktop app's region during 2× play). Two pass once real time is allowed before the read; the third wasn't probed.

## 2.13.0 (2026-12-24)

### Added
- **History and time travel.** The Code tab can show a range of commits instead of only the last one. By default it is since the last release, else the last release, else the recent commits. Pick another range on the strip or in the link (`from=`, `to=`, `at=`: a tag, a branch or a SHA) (ARCH-25).
- **What changed, in six sections.** The panel's summary leads with one headline, then Architecture, Design, Tests, API, Data and Infra, each with its flag counts at A → B. Each flag is introduced, reintroduced, worse, carried or fixed, and shows when it came in and its AI mark ("AI (<product>)", never a person's name). Its flag id survives renames, moves, splits and merges. **Show me** opens a flag on the picture, **As table** shows each section as a table, and **Copy as Markdown** copies the summary, escaped (ARCH-26, ARCH-27, SNAP-6, PRIV-8).
- **Evidence, strongest first.** Observed TDD sessions linked to their commits, then guardrails, then git's test-first proxy and the design proxies, each marked "likely" where it is a proxy (ARCH-30).
- **The strip, playhead and transport.** The strip shows every commit around the range, with tags, deploys and failed CI. Brush or drag A and B, and step or play the playhead: a commit or a Release at a time, either way, at ½× to 4×. **▶ Play the story** pauses at each chapter. Every key has one table, the sliders follow the APG, and a screen reader hears one line per step and the level after a drill (ARCH-28, UX-26, UX-27).
- **The Map, Dependencies and Matrix through time.** One layout over the whole range, so nothing moves as you play. Changed files are outlined, new flags carry a "+", files removed in the range are faded ghosts, files not yet added are dotted, and the files a step touched are ticked. This holds on the canvas past 6,000 files and on 3D's roofs. Dependencies and Matrix draw the range's modules and imports, with an import not there at the playhead faded and dashed (ARCH-29).
- **Mute and Unmute.** A flag can be muted from the panel, in History and in Now: it still counts ("3 (1 muted)") but stops colouring the picture, its glyph is slashed and the legend counts it under Muted. In Now the import cycles and rule breaks key numbers read "3 (1 muted)", and a mute made in either is the same mute, so a flag muted in History is muted in Now while its files keep their paths. The mute survives renames and rebuilds (ARCH-31).
- **`wit_evolution` over MCP.** The compact History answer: the headline, the sections, the top 10 flags by rank, more with `offset`, and one flag's earlier history. When History isn't ready, it says why in the same shape (ARCH-32).
- **History in the desktop app and on narrow screens.** The page reads History through the app-only `wit_evolution_page` and `wit_evolution_frames`. Below 720 px the panel is a bottom sheet that Back closes (UI-32, UX-28).
- **Speed at scale for History.** `npm run bench:sim` times History's reads and fill on a 20,000-commit project (PERF-8).

### Changed
- **History has its own store.** It is read by a background filler (one per repository, under a lease) into `history.db`, beside the store, which has its own version, so a store upgrade never throws History away. The filler uses only local git, with no fetches, and a blob not available locally is hatched (QUAL-14, DATA-14, DATA-15, PRIV-5).
- The store keeps its version (16): the new task links between sessions and commits (`task_commits`) are filled once in place, and mutes are kept across any later rebuild (QUAL-10, PRAC-7).

### Fixed
- A project inside a folder whose name marks tests (such as `~/work/tests/app`) no longer has every edit counted as a test edit: each path is judged from the project's root, and a shell command's leading `cd` is followed (PROD-9, PRAC-7).
- Wit reads the project it was asked about even when started from a git hook or under `git bisect run`, whose `GIT_DIR` and `GIT_WORK_TREE` used to point it at another repository (DATA-3).
- The filler closes `history.db` when it ends, so an in-process fill leaves no connection open (DATA-15).

### Known limits
- On a 20,000-commit project, stepping through History takes 144–168 ms a step against PERF-8's 100 ms, and the filler peaks at about 480–560 MB against 256 MB. Every PERF-8 row is within budget on the 6,668-commit project. Both are being fixed for the next release.

## 2.12.0 (2026-12-23)

### Added
- **One Code tab, with the picture.** Quality and Code are one tab with four Views: **Map**, **Dependencies**, **Matrix** and **Tests**, chosen by `pic=`. Quality's numbers are Code › Tests, which follows the module or file in focus (its pyramid, coverage and failing and flaky tests count only that part's tests). Old `#quality`, `#tests` and `lens=` links land on the right View with a one-line notice you can dismiss, and every metric has one home (UI-34, UX-24).
- **The Map.** The last commit's files as one map, each sized by its bytes, in its folder's box in path order along a curve that keeps neighbours together, so a file stays where it is as the code grows. It is coloured by **Flags** by default, with Complexity, Churn, Coverage, Size and Who wrote it (the AI product of each file's last change) a click away. The flags come in families, each with its glyph, filled when Wit observed it and hollow when it is likely: single responsibility, coupling and layering, import cycles, complexity and change risk, and hotspots. The legend counts each family and filters the Map by one (`only=`); "How to read the map" says what every mark means; the table twin is always under it and "Show all as table" lists every file. It sizes SQL, Dockerfiles, workflows and other config files too, and says how many files it leaves out (ARCH-11, ARCH-22).
- **Family count strips.** Each module's header counts its files' flags by family, in glyph order ("S 2 · cycles 1"), on the canvas and on 2.5D's roofs too, as many families as fit beside its name, and its name counts every family for a screen reader; so a flag on a file too small to draw is still counted in its module, and always in the legend. A property test checks that every flag is drawn or counted (ARCH-22).
- **Zoom from the system to a method.** The Map opens a folder, a file and a function in turn, L0 System to L3 Symbol, with methods named `Owner.name` (`#code?focus=src/a.ts%23Store.save` opens that method). The scan records each method's class, struct, interface, impl or receiver in every language it reads, and `wit_codebase` answers `path#Owner.name` (ARCH-9, ARCH-23).
- **A Map for the keyboard, the mouse and touch.** The Map is one tab stop, a tree: the arrows, Home and End move through it in the map's order, Enter or → opens, Backspace or ← goes up, + and − zoom, and the hint under it lists the keys. A click selects and a second opens; ⌘ or Ctrl with the wheel, or a pinch, zooms about the pointer, and the plain wheel scrolls the page. The zoom control and, above 1×, a mini-map you can press or drag show where you are. Moving and zooming replace the link rather than add to Back (UX-23, UX-25).
- **3D and large codebases.** Above 6,000 files a level is drawn on a canvas, its tree a list of the 200 items around the one you're on. **3D** (the 3D button or 3) stands each file as tall as its complexity, turned a quarter at a time with q and e, with what stands in front of your selection seen through; above 3,000 files it shows modules (ARCH-24).
- **The Map stays put.** Live updates redraw the page around the Map: your focus, selection and zoom are kept (UX-22).
- **Forced colours.** Under Windows High Contrast the Map and its legend draw each severity and AI product as a hatch of their own, in SVG and on the canvas alike, with a Highlight ring for the selection (ARCH-22).
- **Speed at scale for the Map.** `npm run bench:sim` times the Map's redraw by file count (which sets the 6,000-file limit), the Code tab's click in frames, the layout of 10,000 files, a frame per renderer and `wit_codebase`'s size over MCP (PERF-8).

### Changed
- **Test and coverage reports are kept for longer.** Beyond the newest 60 of a report, Wit keeps the newest version for each release tag and each commit on main, up to 200 (DATA-5). A report written after its commit, or from a worktree or uncommitted code, is matched to the commit it was run on by time and never counts as a commit's state; a fail and a pass at different commits are no longer flaky (QUAL-5).
- **Git is read one way.** Every read goes through one runner that pins the settings that would change what Wit reads (renames, attributes files, external diffs and the like), never touches the network and never reads a failure as data; tags are read once into the store, and file paths are read again once with `-z` (DATA-3, FLOW-2).
- **A function is flagged as its file is.** Complexity and change risk flag a function over cyclomatic 10, or with a CRAP score of 30 or more, at every level of the Map and in `wit_codebase`.

### Removed
- **Bleach, Stormlight and Hybrid.** Wit now has three designs: Classic, Samsara and Matrix. Bleach's manga panels and Slash, Stormlight's scene of spren and Hybrid's written briefing and Ask bar are gone, with their code, styles, tests and snapshots; the design bar offers the three that remain, and the parity, accessibility and snapshot checks run over them. A saved choice or an old link (`paradigm=bleach`, `stormlight` or `hybrid`) opens Classic, which becomes your choice, and that page says so in one line above the headline ("Hybrid was removed in Wit 2.12, so this is Classic") with a Dismiss button; once dismissed it never shows again (UX-29).

## 2.11.2 (2026-12-23)

### Added
- **Practices reach subagents.** The rules of the practices you switched on rode only on the main session's prompt, so delegated work never saw them. A `SubagentStart` hook now gives each subagent the rules of the practices on for its run, worded for a subagent: plan's says the main thread has approved the plan, so record any decision and its reason in the report instead of stopping to ask; mockup and parallel send nothing (they describe how the main thread works with you). Same budget, failure rules and logging as the prompt hook (PRAC-32).
- **A holdout that fills.** Each practice compared whole sessions, one in five without it, and needed 8 sessions without, so a project worked in one long session read "Too early (0 of 8 sessions without)" for weeks. For TDD, coverage, pyramid, requirements and research, each subagent run now draws its own arm (about one run in five without), recorded per run, and is measured on its own work by the same per-task measure (PRAC-33, PRAC-34). Plan, mockup and parallel stay measured on sessions, and their cards say so. A session held out of a practice holds out its subagent runs too, and a task that delegated a run on the other arm is left out of its session's comparison and counted on the card, so no arm mixes work done with and without the rule. A run started again records its arm once, and a run whose start waited for a permission keeps its arm.
- **Contamination is excluded, not hidden.** A run whose delegation prompt already asked for the practice (its rule or its key phrase, matched when the transcript is read and never stored) is left out of "without" and counted on the card (PRAC-35). When your CLAUDE.md asks for the same thing, the card says the holdout measures Wit's rule on top of CLAUDE.md (PRAC-36).
- **Two units on a card.** A card measured both ways shows "Your sessions: …" and "Subagent runs: n with · m without", each with its own verdict; the pill shows the first verdict reached and names its unit ("Helping · subagent runs"). `wit practices` prints the runs too (PRAC-37). A saving is still claimed from sessions only.

### Changed
- The store is rebuilt once on upgrade (version 16, for the agent calls' `prompted` column), so the first open reads the project's history again.

## 2.11.1 (2026-12-18)

### Fixed
- **Changing the range is faster.** Overview and health both score your targets, and a range change asks for both at once, so the same targets report was worked out twice. It is now worked out once and kept for 10 s while nothing new reaches the store; an edited goals.yml counts at once (PERF-5). On the large simulated project, changing the range to 90 days went from 1,025 ms (over its 1 s budget) to 872 ms.
- **Per-file coverage when every report is tagged with a layer.** A project whose coverage reports all name a layer (unit, e2e…) got no change risk, untested hubs or branch coverage per file, because only untagged reports counted per file. Such a file now takes the coverage of the layer that hits most of its lines; an untagged report still wins (PYR-2).
- **One way to write a time.** The dashboard's own tables wrote an hour and more as "1 h 7 min" while every view wrote "1.1 h"; they now all write it the same way.

## 2.11.0 (2026-12-18)

### Added
- **A simulated project.** `npm run sim -- small|large` builds a deterministic fake project in a temp folder and opens Wit on it, with every source of data Wit reads: a git history with branches, merges, a revert and its hotfix, and weekly release tags; TypeScript, Python and Java code with an import cycle, a hub and an orphan; test and coverage reports; CI runs through a stand-in `gh`; Claude Code, Codex CLI and Gemini CLI sessions; hook runs, the router's log and a budget. `large` is a year: about 3,000 sessions and 5,000 commits.
- **Wit's numbers are checked against the truth.** The generator records what it wrote, and the tests check that Wit's DORA, CI, build and product numbers equal the right values over 7, 30 and 90 days, that every metric a tool names has a value on it, and that every view in every design shows its content with no error and no empty notice (DEF-6).
- **Speed and responsiveness at scale.** `npm run bench:sim -- large` times the first open and a restart, each answer cold and kept and its size, each view's first content and click to content, opening a "Why?" or details, changing the range, ⌘K search, loading each design, and the page's memory, against PERF-7's budgets.
- **Every dashboard handler is tested in the browser.** The page's script went from 94% to 99.7% of lines and 100% of its functions under test, including its behaviour as a desktop-app page (MCP, Allow, Explain), chart tips (UI-31, UI-32, UI-33).
- Every metric in the glossary is now named by the tool that reports it, so an agent can find it (30 more; only the statusline's own two are not) (DEF-4). For that, `wit_codebase` counts its hubs and orphans (`key.hubs`, `key.orphans`), `wit_discover` its open trials (`openTrials`), and `wit_practices` the share of verified tasks (`verified`).

### Fixed
- **Time to restore** ran from the failed release to when the fix was committed, not to the release that shipped it, so it read too short with release-tag deploys (30 minutes for a 45-minute outage), and showed a time before any release had shipped the fix. It now runs to the successful deploy that ships the fix (a queued, skipped or failed one doesn't count), and waits until one has.
- **The target score** is 0 to 100, as its definition says; `wit_targets` and the Overview answered 0 to 1.
- **Practices in a project under a folder named "scratchpad"** counted none of its edits, so adherence read "too early" for ever.
- **An exported snapshot no longer offers changes it can't make.** Apply, Dismiss and Undo on Improvements, the practice, router and item switches, "Start fresh…" on Coach and the trial buttons on Discover showed in a snapshot and failed when clicked; a snapshot is read-only, so they're gone there.
- **A refused "Start fresh" says why.** The server's error was lost; it now shows in a message.
- **Large histories open much faster.** The coach's tool-churn check and the task list's commit matching compared every pair; both are now linear. On a year of history the first open went from 32 s to under 4 s, Overview's first content from 18 s to 0.3 s, and `wit_actions` from 4 s to 0.2 s.

## 2.10.1 (2026-12-17)

### Fixed
- **The project you pick stays as you move between views.** Every view's tab and link kept only the view, so the page went back to the project it was started in, and forgot your time range and AI product the same way. Now a link that doesn't name them keeps the ones you chose, in every design; the page's link names them, so a reload keeps them, and each view reads that project's data (UI-30).

## 2.10.0 (2026-12-17)

### Added
- **Metrics on the Code view.** The codebase level shows a scorecard after its insights, in two groups, Pipeline (the DORA four and the build and commit metrics below) and Code, with the common code metrics: complex functions, hard-to-follow functions (cognitive complexity), the maintainability index, duplicated code, deep nesting, size, line and branch coverage, churn, instability, hotspots and import cycles. Each row gives the value now, a rating, what it is and how Wit measures it, and the DORA rows link to Flow's charts (ARCH-17).
- **Delivery pipeline metrics.** The scorecard's Pipeline group adds build duration (the median green build on the main branch, 10 minutes or less is good), build success (over 98% is good, each run counted once at its latest attempt) and commits to main a week, beside the DORA four; `wit_dora` carries them as `delivery` (FLOW-10).
- **Design and testing metrics.** The Code group adds cohesion (connected method pairs within each class), coupling (the median file's dependents plus dependencies), testedness (assertions per hundred lines of source) and change risk (the CRAP score: complexity weighed against missing coverage), and rates instability (under 0.20 good). The page lists the files riskiest to change and the least cohesive classes (ARCH-18 to ARCH-21).
- Delivery metrics that need an issue tracker's story states (throughput, cycle time, small-story share, ready backlog) are left out: the code base can't measure them.
- **Duplicated code.** The scan finds repeated runs of 50 tokens (renamed copies included) across the codebase; the Code view lists the copies, largest first, with a link to each place (ARCH-15).
- **Maintainability index.** Each function's 0–100 maintainability index, from its Halstead volume, cyclomatic complexity and size (the Visual Studio formula); the scorecard shows the line-weighted mean (ARCH-16).

### Changed
- **Clearer insights on the Code view.** An import cycle names its files once, under their common folder ("find.ts, languages.ts and measure.ts in plugins/wit/src/analyze/code"), links every one of them, says why it matters and where to break it: its lightest import, with the line. More than three cycles collapse into "and N more import cycles", and a file in a cycle lists its cycles (ARCH-8).
- The store is rebuilt once after the update, and the scan reads every file again, to add the new measurements.

## 2.9.1 (2026-12-17)

### Fixed
- The project switcher lists a project whose sessions started in another folder and moved to it, as the desktop app's do when they begin in a scratch folder. Each project used to be named after the first folder its transcripts mention; now it's the folder they belong to, read from the start and the end of each transcript, so a long session that moved is still found (UI-15).

## 2.9.0 (2026-12-17)

### Added
- **The Code view**, a new tab between Quality and Cost, in every design: how the code is put together and where it is tangled, from the whole codebase down to one function, one level at a time (ARCH-10).
  - **Codebase:** the modules as a layered map with import arrows (cycles drawn apart), a treemap coloured by size, complexity, churn or coverage, or a dependency matrix, each with an equal table (ARCH-11). Key numbers: modules, import cycles, layering rule breaks and hotspots.
  - **Insights first**, most serious first: import cycles, breaks of the layering rules you set in `.claude/wit.json` (`architecture.rules`), hubs that are untested or hotspots, orphan files nothing imports, and the outside packages used most (ARCH-6 to ARCH-8).
  - **A module:** its parts, what it imports and what imports it, its public surface and its instability. **A file:** imports and importers with lines, its classes and functions with complexity, churn, coverage and Claude's reads and edits. **A function:** its complexity, size, parameters and nesting.
  - Where you are lives in the address (`focus=`, `lens=`), so a link or a reload opens the same place; ⌘K answers "who imports X", "dependencies of X", "cycles" and "hotspots in X"; Quality's Code analysis links to it.
  - Honest about its limits: imports are read from tokens, so dynamic loading, reflection and dependency injection aren't seen, and it says so, with the scan's age and the files it skipped (ARCH-13).
- The scan now reads each file's imports and declared classes, interfaces, structs, enums, types and traits in JS/TS, Python, Go, Java, Kotlin, C#, Rust and C/C++, resolves them to files in the repository (tsconfig paths, Go modules, Python source roots) or to outside packages, and keeps them up to date incrementally (ARCH-1 to ARCH-4). A file that runs itself (`import.meta.main`, `__name__ == "__main__"`) counts as an entry point.
- `wit_codebase` over MCP and the API: the same structure at any level, for Claude to ask (ARCH-9). The offline export includes it.

- **One way to switch projects.** The scope bar had a Project dropdown and a Switch… button that did the same thing two ways, and the dropdown gave no sign it had worked: the old numbers stayed until the new ones arrived. Now one button names the open project ("Project: wit ▾") and opens the switcher, which lists every project you've used Claude Code in, with its sessions (and a filter past 12), the projects next to this one, your folder dialog and a pasted path. Switching clears the old numbers at once, and the title and a toast name the new project (UI-15, UI-19). Matrix's Construct switches the same way.

### Changed
- The actions take the standing check from their caller, so the Coach and the actions always agree on it.

### Fixed
- An applied action with nothing from before it to compare said "Didn't help" (the success check did, live, right after 2.8.5). It now reads **Measured**, with the value since and no verdict (ACT-8).
- The README covers everything Wit does: the eleven views, the one project control, the Practices and the model router, every MCP tool and CLI command, the HTTP API, and what the router sends and keeps.

## 2.8.5 (2026-12-17)

### Fixed
- "Time in failed runs" counted a dashboard server as a failed run: it ran 75 minutes until a restart stopped it, and Wit added all 75 minutes as lost time. A server or watcher (`serve`, `dev`, `start`, `watch`, `preview`, or `--watch`) that ends that way was stopped from outside, so it now counts as stopped, with no time lost. Steps are also named better: `time (npx playwright …)` is "npx playwright", not "(npx playwright", and `pkill …; node cli.js serve` is "cli.js serve", not "pkill" (FLOW-6).
- A test fixed between two runs before committing was called flaky, because both runs were tagged with the same commit. Results are now tagged with the commit plus a hash of the uncommitted changes, so only a test that passed and failed on the same code is flaky (QUAL-5).
- The Review stage was graded on its worst number, so a project that lands straight on main after a review agent approves was always "bad" on its pull-request share. It is now graded on the share of landings reviewed by either route, a merge or PR, or a review agent's approval since the previous landing, as FLOW-8 always said; the two routes are shown as its parts (QUAL-3, FLOW-8).
- "Have Claude verify with `npm run verify`" said "Didn't help" after it worked: once the check is in CLAUDE.md, prompts no longer need to say it, so the per-prompt score it was judged by fell. With a standing check, the action is judged by whether Claude ran a passing check after each fix or feature, and the Coach counts the check as met for those prompts instead of marking them down (COACH-2, ACT-7).
- Discover's "More recommendations" closed again whenever the page refreshed its numbers, hiding the card you were reading. It now stays as you left it (DISC-7).

### Changed
- With no CI data, Build & CI is graded on Claude's local background runs, with a note saying so, instead of showing no data (QUAL-3).
- Two tests that could fail under load are now stable: the practice rules' 60 ms budget is measured in the performance suite (no coverage, one retry, overload-aware) instead of inside the coverage run, and the metrics-off privacy test waits for the tuner it starts instead of racing it. Four browser tests waited on one number or one step of a refresh and could read the page before it settled; each now waits for everything it checks. The success-check test now makes its fixes change code and run the tests, as the measure counts them, and checks that fixes from before Apply aren't counted as after it.

## 2.8.4 (2026-12-16)

### Changed
- The 100% branch coverage gate could pass with branches no test reached: Node merges the coverage of each test process in an order that varies, and usually counted a never-taken branch as covered. 46 such branches in 22 files had no test; they now do, and the one that could never run is removed. `npm test` now also judges every process's coverage itself and fails on any branch or function no test reaches (QUAL-13).
- The dashboard shell's coverage floors are raised to the measured level: 93.5% of lines and 89.5% of functions.

## 2.8.3 (2026-12-15)

### Fixed
- Pressing Enter on a row in Setup, the timeline or a list opened the item's details and then, with the same keypress, pressed the Close button the focus had just moved to, so the details closed at once. Enter now opens them and leaves them open, and focus goes to Close only if it isn't already inside the details.

### Changed
- The tests are now proved to catch wrong changes. `npm run mutate` makes 953 small wrong changes, one at a time, to Wit's eight most critical modules (hook storage, practices, apply, item toggles, the budget, pricing, health and compare): a boundary moved, a condition flipped, a number off by one. It then checks that the tests fail. At first they caught 735 of the 953 (77%). With the new tests they catch 941; the other 12 are each listed with the reason it can't change behaviour. A change counts as caught only if the tests fail again on a second run, so a test that is only flaky under load can't pass as a catch. This is part of `npm run verify` (QUAL-12).
- The dashboard shell's own script is now measured in the browser tests: 91% of its lines and 89% of its functions run. `npm run verify` fails if either drops below those floors, and lists every function no browser test runs (QUAL-11).
- New tests: the price table and its edges, hook storage, practices, apply, item toggles, compare, health and the budget at their exact boundaries; the item drawer opened from Setup in a real browser.

## 2.8.2 (2026-12-15)

### Fixed
- With `WIT_METRICS=off`, Wit no longer records which practice arm each session got (`practices/arms.jsonl`, which carried the raw session id) and no longer counts savings in a session's state. The arm still decides the rules; nothing about it is kept.
- `wit --version`, `wit help` and the MCP server reported version 0.1.0. They now report the plugin's version.
- `wit audit --project <dir>` audited the folder it ran in instead of the one given.
- Every `/wit:*` command, both skills that run the CLI, and the MCP server printed Node's "SQLite is an experimental feature" warning to stderr, so Claude read it in every command's answer. They now start Node with that warning off.

### Changed
- `npm run verify` also runs the hook, CLI and update tests against the built `dist/` files as separate processes (`npm run test:dist`).
- New tests: the CLI commands run as their own processes; every hook event, the tuner and the snapshot run with all network access made to fail loudly, and none tried it (PRIV-3); `WIT_METRICS=off` with every practice on, through every hook event (PRIV-2).

## 2.8.1 (2026-12-15)

### Fixed
- Setup's Sessions counts every session in range that has a run, a reply or a prompt. Before, it counted only sessions with hook or tool runs, so under the Aider lens (Aider runs none) Setup said "No sessions" even though Aider had one.
- A live redraw no longer deletes what you are typing in a field such as Hybrid's Ask bar. The text and caret are kept, along with focus as before.
- The local server answers a refused change (a file changed since you looked, a home-folder item, a settings file that isn't valid JSON) with 409 Conflict and the reason. Other failures still answer 500.

## 2.8.0 (2026-12-15)

### Added

- Stormlight, a sixth design: a living scene instead of a page. Each key number is a spren on a dusk plain (its kind from its view or state, as big as its need for a look, drifting by its verdict, with an infused sphere whose light says how sure and how fresh the number is), and only what is near your lantern is lit, at most twelve at a time; the rest is fog, dimmed, never hidden. Hold a spren to bring it to your hand (value, trend, sphere, bands, definition, its bonds and its Why?), follow a bond to travel to a related number (stored relations only), open the sphere for the details and look inside for the real items as a ring of motes; each step is in the URL, Esc lets go one step. A list mode shows the same spren as a plain list sorted by need, the default on narrow screens and under reduced motion, with a hint line and a three-step reading guide. The ten views are a quiet rail of stones (UX-19, UX-20, UX-21).
- Each key number in the shared view model carries its related metrics (from the registry) and how sure it is (measured, an estimate, still calibrating, no data), worked out once for every design; Hybrid's certainty pips now read the same rule (UX-19, UX-13).
- Flow's details draw the CI heat map: critical-path minutes per stage and day (or week, from Monday), hottest stage first, each cell's minutes written in it and shaded to repeat them (CI-5).
- Every requirement you can see in the dashboard or the local HTTP API now has a browser test, and the build checks it: `npm run trace` lists each requirement's unit and browser tests, and the traceability test fails when a visible requirement has no browser test. Requirements only the hooks, router, collectors or CLI can show are listed with their reason in `test/e2e/not-e2e.json`.

### Changed

- The browser tests run on Playwright instead of Puppeteer, with the Chrome you have installed (no browser download). The seeded project, the server and the page share one frozen clock, so every number is known; every view in every design is pinned by an accessibility-tree snapshot (all its text and numbers), and each view's key numbers are checked against the tools' own answers.
- Stormlight's 60-spren layout budget (20 ms) is timed in the perf suite, outside coverage, so a busy machine no longer fails the coverage run.

### Fixed

- Totals that include a model priced as its family's entry carry `≈` everywhere: the Cost view's Estimated cost and Cost per task, the Cost details tiles and Health's tile, and every model, category and task row; a model with no price says unpriced instead of `$0`, and so does a part of Wit's own spend with no price (PRICE-2, PRICE-3, BUD-5).
- A change written just after the page read the view on screen is read once that answer is 3 s old; before, it was dropped until the 30 s refresh (UI-27).
- CI still queued or running shows under Overview's Running now (GitHub's read stores those states where Wit looked for none).
- Quality's Failing tests number divides failures by the tests that ran, as its definition and the scorecard do, not by every test found.
- Quality's Shape tile follows the inversion rule (end-to-end tests outnumber unit tests) and is no longer coloured as a grade.
- The Coach shows each prompt's Cost size and a count per size beside the cost header (COACH-13, COACH-15); prompts asking for an opinion show their intent; when model fit is the week's focus it leads the suggestions.
- SOLID's card shows its free git layer, or says there are no commits in the last 30 days yet (PRAC-15).
- The Branch picker lists the sessions' branches as soon as the token answer arrives, not after something else redraws the scope bar.
- Setup's Most used table names its rank column.
- The Cost view under the lens of a product whose tokens Wit can't read (Aider) says "tokens not recorded" instead of $0 and a healthy headline.
- Improvements lists experiments with their verdicts and reasons (they read "[object Object]") and held items with why they are held, in every design.
- An applied action keeps its Undo: once its change was in place, it came back as Copy and lost the button.
- When the server refuses an Apply or a Dismiss (a file changed since the diff, say), the page says why instead of nothing.

## 2.7.0 (2026-12-13)

### Added

- A **Code analysis** section at the end of Quality's details, in every design (Classic, Samsara, Matrix, Bleach, Hybrid), from `wit_quality`'s `code`: four tiles (Hotspots, Complexity, Test pyramid, Coverage where it matters), each with a Why? that gives its definition, provisional bands and glossary entry; then tables of hotspots (path, churn, max complexity, coverage), the most complex functions (path and line, cyclomatic, cognitive, nesting) and the pyramid's layers. It carries an "approximate" badge ("estimated from a token-based scan"), the scan's notes and age, a "still scanning" line while files are pending, and "not measured" with the reason wherever a figure is missing, never 0. The pyramid's shape is described, never graded, with how sure the layer sorting is (CODE-10, CODE-11).
- A line under Quality's key numbers that opens the details at the section, and ⌘K entries for "hotspots", "complexity", "test pyramid" and "patch coverage" that do the same. Quality's four key numbers are unchanged (CODE-12).
- Hotspot files and the most complex functions are Quality's items for `code.hotspots` and `code.complexity` (Matrix's Wire, Bleach's Bankai), each linking back to the section (CODE-10).

### Changed

- Every tab's data is ready before you click it, in every design: just after the page opens every view's answers are prefetched (the view on screen first, then its neighbours in tab order, two at a time beside the view on screen's own three), then kept live in the background, read again on each change the live stream reports and at least every 30 s, and paused while the page is hidden. A tab is drawn at once from what is in memory and refreshed quietly; "Updated … ago" is as old as the numbers it shows; a failed read keeps the last good numbers, marked stale, and is retried with growing waits. Snapshots stay static (UI-26, UI-27, UI-28, PERF-6).
- `wit serve` keeps its slowest read-only answers for 10 s so every page and view asking for them shares one computation (`x-wit-cache: hit`), drops them on any change or write, and warms the default scope's in the background after start and after each change, never while a request is in flight (PERF-5).

### Fixed

- Practices' with and without numbers move with new work. A session's arm now counts only for the tasks it ran after the arm was recorded, while the practice was on; before, a long session switched on today carried weeks of earlier tasks into one side, which left the other side empty and the numbers frozen (PRAC-29). A session's arm is no longer recorded twice when its own state was lost (PRAC-30).
- The router's "Really saved" counts real reroutes again. When Haiku couldn't classify a prompt, the failure logged in the same second as the rules' decision hid that decision, so nothing was ever counted (ROUTE-11).
- Setup's overview panel no longer fails on a header element that is gone, which showed "The server didn't answer this time" under it.

## 2.6.0 (2026-12-11)

### Added

- Bleach, a fifth design: a manga page of diagonal-cut panels in paper, ink and one red, with a reiatsu burst behind each key number, numbered chapter tabs and a page wipe between views. The Slash (a drag across a panel, or the "Cut open: Why?" button) opens a number; Sealed, Shikai and Bankai choose how much is open, and Bankai lists the real items as a chapter list (UX-16, UX-17, UX-18).

### Changed

- Wit's own tokens show their dollars beside them: in the header chip (`Wit used 1h ≈1.7k (≈$0.02) · 1d ≈157k (≈$0.41) · 30d ≈1.2M (≈$3.10)`, and in the words for screen readers) and in every cell of the popover, where the separate Dollars row is gone. Context Wit's hooks inject is now priced as an estimate (≈) at the input price of the model you used most in the last 30 days, which the popover names; with no usage to choose from it stays unpriced, never $0. `wit_overhead` gains `injectPrice` and per-window `usdEst` (BUD-12).

## 2.5.2 (2026-12-11)

### Fixed

- A link that names the design before the `#` (`/?paradigm=matrix#cost`) is no longer ignored in favour of the saved design; it moves into the hash (UX-1).

## 2.5.1 (2026-12-10)

### Changed

- The Practices view lists **This project**'s hooks, skills and agents first, then Wit's own, then the home directory's (PRAC-23).

## 2.5.0 (2026-12-10)

Switches for every hook, skill and agent in the Practices view, and Wit's own tokens, live, in the header of every view.

### Added

- **Hook, skill and agent switches** (PRAC-23..PRAC-28) below the practice switches, in three groups: **Wit** (its own hooks, skills and agents), **This project** (`.claude/` and plugins enabled for it) and **Home directory** (`~/.claude` and plugins installed for you), split by kind with counts, each with its state as a word, its file, its command for a hook and what off does. Home switches show on or off but are disabled: Wit never writes your home folder.
- On or off is read as Claude Code reads it: `permissions.deny` rules `Skill(name)`, `Agent(name)` or `Task(name)` merged from the project's, its local and your settings, and `enabledPlugins` for a plugin's items.
- Switching writes only the project's files: a deny rule in `.claude/settings.json`, a hook's exact entry moved into `.claude/wit-disabled-hooks.json` and back, or one of Wit's hooks named in `.claude/wit.json`'s new `disabled_hooks` (Wit's hook runner skips it). Every switch is backed up, refuses a file changed since you saw it, and is undone by switching back (exact bytes) or `wit undo item:<id>`. Switching off a Wit hook that records what happens warns first.
- `wit items [list | on <id> | off <id>]`; `wit_practices` answers with an `items` section; the write tool `wit_item_toggle` is the dashboard's POST only, never MCP. New metric `practices.itemsOn`.
- Every design (Classic, Samsara, Matrix, Hybrid) shows the same switches; the Practices list in each includes every item with its group and state.
- **Wit's own tokens in every view** (BUD-7..BUD-11): the header shows "Wit used" over the rolling last hour, day and 30 days (≈ where estimated), in every design, light and dark; at 360 px the day's figure, with all three in its popover (by part, dollars, what is estimated, a glossary link). It updates without a reload on each stream event (the server now watches Wit's spend log), every 10 s while visible and on focus; it greys and says "not live" when the connection drops or the last read is stale; a snapshot shows its capture time.
- Every spend line now records its tokens and whether they are measured (benchmark runs that report usage) or estimated (judges); older lines are estimated from their dollars. Every hook answer the model reads is recorded as Wit's own tokens (size and event only, never the text; off with `WIT_METRICS=off`). New read-only tool `wit_overhead`; new metrics `budget.witTokens` and `budget.injected`; the Cost view's spend list gains "Context Wit's hooks added to your sessions".

### Changed

- The header's view tabs take their own row (all of them in view, no sideways scroll), and the header now really stays at the top while you scroll (`overflow-x: clip` instead of `hidden`, which had turned sticky off). Hybrid keeps its index column, with Wit's own tokens under the masthead.

### Not yet confirmed

- That a deny rule in a plugin's `plugin:name` form (`Skill(wit:coach)`) turns that plugin's skill or agent off; Claude Code's docs show the rule with a plain name.

## 2.4.0 (2026-12-10)

A design bar, a Matrix you can follow the code down into, and a Hybrid that is a different product.

### Added

- **A design bar** (UX-11) above the header and the view tabs: four lens tiles with drawn glyphs, the same in every design and theme, unlike any other control.
- **Matrix as a six-level semantic zoom** (UX-12, UX-7): Construct, Mainframe, Operator, Source, Code and Wire, green on black with a low-contrast digital rain of its own glyphs. Each level shows more going in; the Wire lists the real items behind a number as a log (UX-14). Wheel, pinch, drag, keys, a blue pill (back) and a red pill (deeper), a depth gauge and a breadcrumb; numbers decode from glyphs as they arrive; the level is kept in the URL (`alt`).
- **Hybrid is now a briefing with questions** (UX-8, UX-13): one editorial column of sentences made only from your data, most pressing first, and an Ask bar and ⌘K that answer from your data, offline, labelled, stacked newest first, and say so when they can't answer.
- Contract hooks for designs (UX-15): `ctx.items`, `ask`, `askSlot`, a page API for `mount`.

### Fixed

- **Samsara's wheel turns smoothly** from where it stood, instead of restarting its animation on every re-render; the duplicate "Around the wheel" list is gone on wide screens.
- Dragging Samsara's rim now changes the time range.

## 2.3.0 (2026-12-10)

Four designs for the dashboard, one switch away.

### Added

- **A Design switcher in the scope bar** (UX-1): Classic (today's look, still the default and pinned byte for byte, UX-3), **Samsara** (a wheel: the answer at the hub, six realms, the timeline as the rim), **Matrix** (follow the code down: green on black, six levels from every project to the real items, a blue pill and a red pill) and **Hybrid** (an answer line capped by the strength of the evidence, a level dial, bullet-graph targets, a table twin for every chart). The choice is saved in `wit-paradigm` and kept in the URL as `paradigm`.
- **A parity gate** (UX-2): every paradigm shows every number, "Why?", detail, action and control that Classic does, from one shared view model, and passes axe in light and dark, by keyboard, with reduced motion and at 360 px (UX-4, UX-5).
- `docs/ux-research.md` and `docs/hybrid-design.md`: the research and spec behind Hybrid, with sources and what was adopted or rejected.

### Fixed

- A link that names a design (`?paradigm=matrix`) now becomes the saved choice, so clicking a tab afterwards keeps it.
- A branch of the transcript parser that only a timing accident covered is now covered by a test.

## 2.2.1 (2026-12-10)

The last audit items.

### Fixed

- **Overview no longer slows with history.** Its hook filter looked up each hook's first timed run with no index, so time grew with the square of the history (36,000 runs took 10 s). An index fixes it (36,000 runs: 44 ms), and the daily series reads its window in one query instead of two per day (PERF-4).
- **The competitors page** said Wit reads Claude Code only; it reads six products (PKG-12).

### Added

- A check that every table in the store schema is either rebuilt on a version bump or deliberately kept (QUAL-10).

## 2.2.0 (2026-12-10)

Tests can no longer touch your real data, Discover stops overstating, and the work is checkable.

### Added

- **A guard for the real data folder (PRIV-7).** A test preload moves `HOME`, `WIT_HOME` and `CLAUDE_CONFIG_DIR` to a throwaway folder, and under the test runner the path functions refuse the account's real `~/.claude`. Earlier runs had left about 285 stray stores there.
- **`npm run tdd:evidence`** replays each commit's tests against its parent and writes `docs/tdd-evidence.md`: which tests were red before the change. Backfilled from v1.5.2.

### Changed

- **Discover's numbers are honest.** A value a month counts only the sessions compared and never exceeds what they cost; with no interval it says "Not known yet". Grade A needs 8 sessions and 10 tasks a side (Practices' bar); before/after evidence is never A. Every value carries ≈ (DISC-9 to DISC-12).
- **Product chips** appear only for products with sessions in the last year; a product that is only set up is listed in Setup as "set up, no sessions yet" (UI-25).
- **Practices code**: the report reads a table of measures (one entry per practice) and its files through a `PracticeSource`; `beforeAfter` and `savingRange` take cleaner inputs. The report output is unchanged, pinned by a fixture (PRAC-20, PRAC-21).
- Sideways-scrolling tables are keyboard-reachable named regions.

## 2.1.0 (2026-12-10)

The Practices view now proves what it claims. Every practice was tested scenario by scenario, the
measures that were wrong were fixed, the with/without verdict was made honest about how much
evidence it has, and each card says in words why it says what it says. The defect log
(`docs/practices-defects.md`) lists every suspected bug and the test that settled it.

### Changed

- **Verdicts are judged by session, not by task.** A practice's arm is a session's, so a session's tasks are resampled together (the compare engine takes a cluster per unit, CMP-10). A verdict needs 8 sessions and 10 tasks on each side. On data with no real difference, Helping or Hurting came up in about 45% of runs when tasks were treated as independent; now about 13% at most (property-tested).
- **One confidence level.** "So far" ranges come from the same 90% bootstrap interval as the verdict, not ±1 standard error.
- **The total saving counts each task once**: a task in the with-arm of several helping practices gets only the largest of their savings (PRAC-16).
- **Shares where higher is better** (TDD, coverage, pyramid, requirements, plan, mockup) need a 2-point difference, the compare engine's rule for rates.
- **The measures were fixed**: coverage needs a real coverage tool, flag or one of the project's npm scripts that runs one (never `rm -rf coverage`), and 100% of lines and branches on the changed files where a report shows them; requirements need tests named for the changed files; TDD knows every common runner, leaves refactors under green tests out and treats a piped run as unknown; the pyramid uses the project's layer globs and Rust's `tests/` folder; parallel is the agents' wall time as a share of their summed time; a mockup is an artifact or a mockup page followed by an approval; research is capped at 10 calls; a subagent's work counts for the task that started it; files in an agent's scratchpad or outside the project are not source edits.
- **Reviewer verdicts are read.** The `PRACTICE-VERDICT` line the practice reviewers end with is parsed, stored, counted among reviewers' verdicts and shown on each card.
- **The prompt hook runs synchronously**, so the practice rules reach the prompt they are for, and a failure to record the arm never costs the prompt its rules.

### Added

- **History before/after** (PRAC-18): beside the 1-in-5 holdout, tasks before a practice was switched on (or while it was off) against its with-arm tasks since, labelled "since you switched it on" and graded as weaker evidence, with the period confounder always listed. The holdout's verdict wins when both have one, and a disagreement is flagged.
- **Cards explain themselves** (PRAC-19): "Needs 8 sessions without it; you have 3. 1 session in 5 runs without it on purpose.", what a typical effect needs, the sessions and tasks in each arm, the before/after result, the reviewer's findings, what parallel's % means, and states for off, not scored (SOLID) and the router, which has no holdout and says its numbers are a replay (PRAC-17).
- Dev scripts (not shipped): `scripts/practices-power.ts` (sessions a practice needs at 1 in 5, which set the minimums) and `scripts/practices-replay.ts` (the measures over real stores, distributions only).

## 2.0.0 (2026-12-10)

Wit becomes vendor-neutral: every AI coding product you use, one compare engine, and a Discover view that says what to try, keep, switch or drop. It absorbs a separate AI tool evaluation dashboard; REQUIREMENTS.md maps each of its requirements to Wit's (PKG-7).

### Added

- **Every AI product behind one port.** Claude Code's transcript reader is now the first adapter in a product registry, and Codex, Gemini CLI, Aider, GitHub Copilot and Cursor are read too. Every adapter passes one contract suite. Every usage row, tool run and prompt records the product that wrote it (store versions 11 and 12, so the store is read again once). Each product's sessions, prompts, replies, tokens and honest cost are summed per range.
- **A product lens** in the dashboard's scope bar: All, then each product, in fixed colour-blind-safe identity colours with names, kept in the URL. Cost and Setup narrow to one product. Views not split by product say so.
- **Every vendor's commits count as AI-written.** Co-Authored-By trailers from Claude, Copilot, Cursor, Codex, Gemini, Windsurf and Aider are recognised, with whether the commit touches tests.
- **AI products are detected** from the files they leave in the project and your home folder, with their scope and what their rule files add to every session. Setup ranks the most used tools, skills, agents, hooks and MCP servers across products.
- **What changed, and when.** One timeline joins additions, updates, removals and first uses with the tuner's changes and the practices switched on. Setup shows it, `wit_what_changed` serves it, and each change opens a before/after comparison.
- **A price book for every vendor.** OpenAI and Google list prices join Anthropic's. A model priced as its family is marked ≈, usage with no price is counted apart as unpriced (never $0), and `~/.claude/wit/prices.json` adds or overrides prices.
- **Targets** (`.claude/wit/goals.yml`, `wit targets [init]`): what good means for this project. They grade the health metrics they cover, and the Overview's headline opens with "3 of 5 targets met".
- **Discover**, a new view and `wit discover`. It finds needs in the project's own data and ranks Recommendations to remove, keep, reconsider, switch to or try a tool. Needs include the services a project depends on (a database, payments, deployment, monitoring) and 10,000+ tokens of standing context. Each Recommendation has an evidence grade (A–D), a trust score, a switching cost with its undo, and a value a month. One decision card leads, and the rest sit under More.
- **Scan** (`wit scan`, or the button after a dialog that names the hosts): Wit's only network call. It sends HTTPS GET to registry.modelcontextprotocol.io, registry.npmjs.org, api.npmjs.org and api.github.com with Wit's own topic words, and caches the answers 7 days. PRIV-5 is amended to allow exactly this.
- **Trials** (`wit trial start|end`, or the decision card): a tool is compared before and since it arrived, and after 14 days (or 5 sessions a side) the trial says keep, revert or inconclusive, with its confounders.
- **Benchmarks** (`.claude/wit/bench.json`, `wit bench [init | plan | run --yes]`, and the Discover view's Bench panel behind a confirm). Tasks and arms run in fresh clones outside the project on Claude Code, Codex, Gemini CLI or Aider (each arm with its own model, `permissions` and `env`), checked against the budget before every run, and are compared with the baseline. Runs start from the CLI and dashboard only; MCP can read the results.
- **Wit's own spend and budget** (`wit budget`, and the Cost view): what the judges, benchmark runs and scans cost, plus an estimate of Wit's tool results read in your sessions, with a rolling budget that warns at 80% and blocks benchmark runs when over.
- **A Compare drawer** opens from a metric's Why?, the scope bar, What changed and ⌘K ("compare Claude vs Codex", "before/after enabling X"). It compares two products, before/after a date, or sessions with and without a tool, per prompt and per commit (code files, tests, reverts), never per session, and shows each metric with its 90% interval, the confounders and a mixed flag, and it says "too early" plainly. Also `wit compare` and `wit_compare`.
- **A project switcher** (Switch… in the scope bar): sibling git projects, recent projects, your system's folder dialog and a pasted path, with the project kept in the URL.
- **`wit export`**: one offline HTML snapshot of the dashboard for 7, 30 and 90 days, with bench rounds and Compare for the top products and tools, your home folder shown as `~` and prompt text only with `--with-prompts`. It is written to `~/.claude/wit/exports/` unless you give `--out`.
- **`wit ask`**: the overview, the Coach and Discover as one compact JSON answer, for when the MCP server isn't loaded.
- **A 90-day range**, and a test that every Overview, Coach and Discover number follows the range unless it is listed as range-free with its reason.
- **The Coach** suggests up to three habits with a before→after each (and what doing it was worth when the difference is clear), heads the prompt list with the median cost and where the top 10% starts, and says on each prompt's card why it cost what it did.
- **An async SessionStart hook** records the toolset in the background, so changes are dated even when the dashboard isn't open.
- **Prompt clarity checks** (names the target, pastes the error, says what done looks like, one ask, not just "fix it", trims pasted logs) are folded into the Coach's skills, each prompt shows its **Cost size**, and **`/wit:coach`** rewrites a prompt in your own session for free.
- **TDD episodes** (test-first, red→green, verified) and **SOLID's free git layer** (files per commit, new-file share, large-file growth, 30-day AI survival) feed the practices.
- New read-only tools: `wit_products`, `wit_what_changed`, `wit_compare`, `wit_targets`, `wit_budget`, `wit_project_choices` and `wit_discover`, plus `wit_bench` (read-only). Changes (`wit_scan`, `wit_trial_start`, `wit_trial_end`, `wit_bench_run`, `wit_budget_set`, `wit_targets_init`, `wit_pick_folder`) are same-origin POSTs only.
- New commands: `/wit:discover`, `/wit:compare`, `/wit:bench`, `/wit:export` and `/wit:coach`.
- `docs/design-checklist.md`: hierarchy, density, copy and focus order, walked for every new surface.

### Changed

- **One compare engine behind every verdict.** Experiments, practice arms, Actions measuring, trials, benchmarks and Compare use a seeded bootstrap: a 90% interval of the change, a minimum effect worth calling one, and confounders always listed. Verdicts use Wit's labels: Helping, No difference, Hurting, Too early. The Mann–Whitney test is gone.
- The Overview's fourth key number is now Targets met. Dashboard views: Overview, Flow, Quality, Cost, Practices, Setup, Coach, Discover, Improvements and the Glossary.
- Live dashboard updates keep keyboard focus on the control you were on.
- An older tool's `goals.yml` and `bench.json` are read for one release when Wit's own files are missing.

## 1.5.2 (2026-12-09)

### Added

- **An "All practices" switch** above the Practices cards turns every practice on or off in one go, the model router included. It shows a half state when only some are on. Also `wit practices on all` and `wit practices off all`. A practice that can't be switched is reported and the rest still change.

### Fixed

- **The Router card now turns green when you switch the router on.** The page said "Router on", but the report behind it never read the router's own flag, so the card stayed off.

## 1.5.1 (2026-12-09)

### Changed

- **Practices cards collapse and expand.** Each card starts collapsed, showing a one-line gist (its verdict, the with and without numbers and what it has saved so far; for the router, what it would have saved, really saved and its reroute score), its on/off switch and a "Show details" button. Expanding it shows the full contrast, weekly trend and task details.
- **The router uses the same switch** as every other practice.

## 1.5.0 (2026-12-09)

Practices: switch working practices on and off, and see what each one does with and without it.

### Added

- **A Practices view** with one card and one switch for the model router and nine working practices: TDD, 100% coverage, a healthy testing pyramid, SOLID, fully met requirements, research first, plan first and clarify, a playable mockup before UI work, and parallel work. The Router's section moved here from Cost.
- **With vs without, measured.** While a practice is on, about one session in five runs without it, chosen by a stable hash and recorded (session and practice only, never prompt text). Each card compares the two on the practice's own measure and on corrected-after rate, rework, cost and time, with the number of tasks on each side and a verdict (Too early below ten tasks a side, then Helping, No clear difference or Hurting). "So far" shows dollars, minutes and what was avoided as ranges only once the difference is proven; before that it says there isn't enough data.
- **The rules.** The prompt hook adds each switched-on practice's one-line rule (in the same answer as the live model hint) for sessions in the "with" arm. No new hook and no network.
- **Three reviewer agents** (`practice-tests`, `practice-design`, `practice-requirements`, Sonnet, read-only) that check a finished diff and end with a `PRACTICE-VERDICT` line.
- **A blind SOLID judge**, only when you ask (`wit practices score` or the card's button): Claude (Sonnet, through your own login) scores a sample of recent coding tasks without being told which arm they were in. It sends code to Claude and spends tokens.
- `wit practices [status | on <id> | off <id> | score]`; `wit_practices` (API and MCP, read-only); `wit_practice_toggle` and `wit_practice_score` (the page's same-origin POST only). Requirements PRAC-1 to PRAC-12.

### Changed

- The Router section leaves the Cost view; the Practices view holds it (UI-8, ROUTE-10).
- The measures are worked out from the session itself, so they are proxies: coverage and requirements count tasks that end with a passing (coverage-measuring) test run after the last source edit and tests written, not per-task line coverage.

## 1.4.0 (2026-12-09)

The model router: an opt-in hook that sends each prompt to the cheapest model that can do it, with its numbers in the Cost view.

### Added

- **The router** (`router/route-prompt.py`), off until you switch it on. Free rules first (`!opus`, `!sonnet`, `!haiku`, `!main`, system messages, short follow-ups), then Haiku through `ANTHROPIC_API_KEY` or your own `claude -p`, then regex rules if Haiku is unavailable. A route to the model the session already runs on is dropped. The rules live in `router/rules.json`, shared with Wit's replay.
- **A Router section in the Cost view** (Show details): the on/off switch, what the router would have saved on every past prompt (router only, or with the session on Sonnet, by day or week), what it really saved, each reroute scored by what happened next, what it is learning, what to do next ranked by value per minute, and a table of every prompt with what it would have cost.
- `wit router [status | on | off | tune]`; `wit_router` (API and MCP, read-only); `wit_router_toggle` and `wit_router_tune` (the page's same-origin POST only). Turning it on adds the hook to your user settings after backing them up, and replaces an older standalone router entry.
- Requirements ROUTE-1 to ROUTE-10 and four Glossary metrics (`router.saved`, `router.wouldSave`, `router.score`, `router.followed`).

### Changed

- PRIV-5 allows the opt-in router's one call per prompt to Haiku; PRIV-4 notes its log keeps 80 masked characters of each prompt it routes.
- `npm run verify` also runs the router hook's Python tests at 100% branch coverage (`npm run test:router`).

## 1.3.0 (2026-12-08)

Actions: Wit's findings become things you can do, and its numbers get more trustworthy.

### Added

- **Actions.** Each finding comes with what to do, why (its evidence), a one-line principle linked to the Glossary, its impact ($ a week as a range, or prompt-score points), a confidence, and how: **Apply** (a config change you see as a diff first), **Copy** (a snippet or a template filled from your project) or **Practise** (a Coach tip). Ranked by impact × confidence ÷ effort with the backlog's formula.
- **Actions for what Wit already finds:** an agent too strong for its work gets `model:` (a built-in one like Explore gets a project agent of its name), a strong-by-design agent given light work gets a description that says what it is not for, light questions on Opus get a Sonnet default (or the live hint when a cheaper default is set), heavy tasks at low effort get an effort tip, a low context score gets a template with `@file` and the error, and few success checks get a `CLAUDE.md` line with your check command.
- **Do this next** on the Overview (the top 1–3), a "Fix this" button at the end of every "Why?", the full list with statuses (Suggested, Applied, Measuring, Worked, Didn't help, Dismissed) in Improvements, "Since you…" progress in the Coach and Cost views, and one line at SessionStart.
- **Apply and undo, safely.** Only Claude config files (`CLAUDE.md`, `settings.json`, `agents/*.md`, project or user), the exact bytes backed up under Wit's data home first, refused if the file changed since the diff, idempotent, undone exactly with `wit undo <id>` or the page. Never over MCP and never automatic: the page's same-origin POST or `wit apply <id>`.
- `wit actions`, `wit apply`, `wit undo`; `wit_actions` (API and MCP); `wit_model_feedback` and "This verdict is wrong" on prompt cards.
- Setup shows each agent's configured model (and where it's defined) beside the model it ran on.

### Changed

- **Edits made through the shell count:** `sed -i`, `>`/`>>`, `tee`, `mv`, `cp`, `rm`, `git apply` and `git checkout --`; where a script did the work, the files git saw committed during the task.
- **Savings are a range**, net of the cache a mid-session switch re-sends ("~$0.90–1.40/week").
- **The live hint follows `/model`:** it reads the latest model from the end of the transcript.
- **Demand cut-offs learn** from "This verdict is wrong" and from downgrades that were then corrected, within bounds; starting fresh resets them (applied Actions keep their backups).
- **Coaching rewrites are filled in:** your check command, a recent file and the failing test instead of `<test command>` and `@<similar file>`.
- Prompt cards say "Next time:" for the model suggestion.

## 1.2.0 (2026-12-08)

Model fit: did each prompt use the right model?

### Added

- **A verdict for every prompt.** Each prompt's task gets a demand (Light, Moderate, Heavy, Deep), worked out mostly from what happened (files, tool calls, folders, failures, test runs, agents, output), and a verdict against the model that did it: Right-sized, Overpowered (with what the suggested model would have cost) or Underpowered (only with evidence: a correction next, three or more failed tool calls, or a redo on a stronger model; a hard task at low effort is told to raise the effort). High effort or fast mode on a light task is noted.
- **Agents judged on their own work**, with a Setup table of whether each agent type's model fits what it does.
- **In the Coach:** a Model fit key number (14 days, weighted by cost, calibrating until 10 prompts), a model row on each prompt card, a model dot in the timeline, a routing playbook from your own history, and model fit in the weekly focus rotation. A cheaper model is never suggested for a kind of task where your cheaper runs were corrected.
- **In Cost:** an Avoidable spend key number whose "Why?" lists the most overpowered prompts, right-sized cost per model, and a verdict per task.
- **In Improvements:** "Route questions to Haiku", "Default this project to Sonnet" and per-agent `model:` suggestions, each with its weekly saving. The Overview's weekly sentence names the saving.
- `wit_model_fit` over the API and MCP; `wit prompts` prints model fit's sentence; four Glossary entries (`model.fit`, `model.demand`, `model.underpowered`, `model.avoidable`); ⌘K entries.
- **An opt-in live hint** (`WIT_MODEL_HINT=on`): one line when a short question goes to Opus or Fable, from regexes only, within the hook budget.

### Changed

- Each reply's effort and fast mode are stored. The store's schema version is 10: the first read after upgrading rebuilds it from the transcripts.
- The SessionStart tip about Opus is data-backed: it shows only when most prompts here are light questions. The prompt marker carries a light-question flag (never the text).
- The Coach and Cost views keep four key numbers: Model fit replaces Personal best (still in the weekly recap) and Avoidable spend replaces Developer hours saved (still in Improvements).

## 1.1.1
- Prompt Coach: opinion questions ("is X better than Y?", "your honest opinion") get their own intent and are no longer asked for a file, a test or a scope. "will", "would", "has" and "have" now start a question.

## 1.1.0 (2026-12-06)

The Prompt Coach: Wit scores, teaches and tracks your prompting.

### Added

- **Coach view.** A sixth dashboard view, "How well am I prompting, and what's my next step up?": a 14-day prompt score (calibrating until 10 prompts), six skills with mastery levels, exactly one focus tip with a before/after from your own prompts, a weekly recap, and the prompt timeline. Open a prompt for one strength, one gap and a minimal rewrite with the missing part highlighted.
- **Rule-based scoring for every prompt, past ones included.** Skills count only where they fit the prompt's intent (a question is never asked for a test to run). Near-duplicate boilerplate earns no credit; corrections and failing tool runs count against a prompt.
- **On-demand judge.** "Show a better version" (`wit_prompt_judge`) asks Claude Haiku through your own `claude` CLI, shows the token cost first, never runs from a hook, and is cached for 24 hours.
- **"This tip is wrong"** (`wit_prompt_feedback`) makes that kind of tip count less.
- **Start fresh.** `wit prompts reset [--keep-past]` and a "Start fresh" button (with a confirm dialog) delete the project's prompt scores and prompt text; a reset point keeps them from coming back on a store rebuild.
- **Quiet milestones.** A new personal best, a mastery level-up and a first success check each show once as a small toast; the Overview shows the Coach's sentence once a week. No streaks, points or leaderboards.
- `wit prompts`, `wit_prompts` (API and MCP), 11 new metric definitions in the Glossary, and ⌘K entries ("how's my prompting", "prompt coach", "start fresh").
- A `UserPromptSubmit` hook that records only a marker (hashed session, prompt size), never the text.

### Changed

- **Prompts are stored in full** (up to 8 KB, secrets masked) in the local per-project store, so the Coach can score them; every other view still shows 160-character excerpts. PRIV-4 and PRIV-5 are updated: prompts never appear in metrics, logs or hook output, and the only new outbound call is your own `claude` CLI, when you ask the judge.
- The web server takes the Coach's changes only as a same-origin POST with Wit's header, never as a GET.
- The store's schema version is 9: the first read after upgrading rebuilds it from the transcripts, which scores your past prompts.

### Fixed

- The web server's timers no longer keep the process alive when its port is already taken.

## 1.0.0 (2026-12-05)

One Wit: the token optimizer, the live dashboard and CI and delivery analysis are now a single plugin, a single codebase and a single data home.

### Highlights

- **One product.** The former standalone dashboard and CI-analysis projects are folded into Wit. One plugin, one CLI (`wit`), one MCP server (`wit`), one data folder (`~/.claude/wit/`).
- **TypeScript only.** The token optimizer's hooks and tuner were ported from Python; everything runs on Node 24 built-ins (23.6+), with no dependencies.
- **A clearer dashboard.** Five intent-led views, each answering one question (Overview, Flow, Quality, Cost, Setup), plus Improvements and a Glossary. Headline numbers first, drivers on click, full tables under Details, and a ⌘K palette to jump anywhere.
- **Metric definitions.** Every number has a definition, formula, source, unit and good/bad bands in one registry (`src/core/definitions.ts`), served by `wit_definitions`, shown in the Glossary view and generated into [docs/glossary.md](docs/glossary.md).
- **CI and delivery analysis.** With `"gh": true` in `.claude/wit.json`: CI critical paths, bottleneck stages, heat maps and trends (`wit_ci`), alongside DORA metrics.
- **Improvements, guardrails and experiments.** A scored improvement backlog, `wit guard` against weakened tests, and before/after experiments with verdicts (`wit_improvements`).
- **Requirements by domain.** [REQUIREMENTS.md](REQUIREMENTS.md) uses stable domain IDs (`HOOK-1`, `PRIV-2`, …; old R-numbers mapped in [docs/requirements-map.md](docs/requirements-map.md)), and every test is tagged with the requirements it verifies.
- **100% coverage, verified locally.** Line, branch and function coverage at 100%; `npm run verify` runs every check on your machine, with an opt-in pre-push hook (`npm run hooks:install`). There is no hosted CI.
- **Clearer docs.** A rewritten README and plain-language requirements.

### Breaking changes

- **MCP tool names** are now `wit_*` (for example `wit_overview`, `wit_dora`). Update any prompts or configs that named the old tools.
- **CLI** is `wit` (`wit serve`, `wit report`, `wit init`, …).
- **Environment variables** are `WIT_*` (`WIT_HOME`, `WIT_DB`, `WIT_LOG_DIR`, `WIT_PROJECT`, `WIT_PORT`). The previous names still work as a fallback for this release only and will be removed in the next one.

### Data migration

- Dashboard stores move to `~/.claude/wit/db/` and hook logs to `~/.claude/wit/logs/<project>/`. Data from earlier releases (the old app-data folder, and log folders in the git directory or `.claude/`) is copied over once, the first time it's needed. Nothing is overwritten, and the old folders are left in place for you to delete.
- Token optimizer data stays in `~/.claude/wit/` and needs no migration.
