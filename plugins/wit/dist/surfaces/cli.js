#!/usr/bin/env node
/**
 * wit: a live dashboard of how a project's Claude Code hooks, skills, agents and tokens are
 * running. Works for any project in any language: it reads Claude Code's own files.
 *
 *   wit [serve] [--port 4673] [--project <dir>] [--open]   the dashboard at http://localhost:4673
 *   wit mcp [--project <dir>]                               the MCP server (stdio)
 *   wit report [--range 7d] [--project <dir>]               a text summary
 *   wit quality [--range 7d] [--project <dir>]              the Code analysis section, as text
 *   wit init [--dry-run | --undo] [--project <dir>]         time every hook run
 *   wit init --pre-push [--undo]                            run `npm run verify` before each git push
 *   wit ingest [--project <dir>]                            read new transcripts now
 *   wit snapshot [--project <dir>]                          record the toolset when it changed (the SessionStart hook)
 *   wit projects                                            projects with transcripts
 *   wit audit [dir]                                         token-waste audit of a project (JSON)
 *   wit tokens                                              the token optimizer's usage metrics (JSON)
 *   wit guard [--project <dir>]                             fail if the staged diff weakens tests
 *   wit prompts [reset [--keep-past]] [--project <dir>]     the Prompt Coach; reset starts it fresh
 *   wit actions | apply <id> | undo <id> [--force]          what to do next; apply/undo a config change
 *   wit router [status | on | off | tune]                   the opt-in model router
 *   wit practices [status | on <id> | off <id> | score]     the working practices, switched and measured
 *   wit items [list | on <id> | off <id>]                    the hooks, skills and agents, switched for this project
 *   wit targets | budget | compare | export                 targets, Wit's own budget, compare, snapshot
 *   wit discover | scan | trial | bench                     Discover, trials and benchmarks (commands.ts)
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { actionsView, answer, applyOne,                project, refresh, refreshSdlc, toggleOne, undoOne } from "./api.js";
import { readSnapshots } from "../collect/snapshots.js";
import { audit, tokenReport } from "./audit.js";
import { guard } from "./guard.js";
import { init } from "./init.js";
import { prePush } from "./prepush.js";
import { serveMcp, VERSION } from "./mcp.js";
import { count, noun } from "../core/count.js";
import { env, listProjects, projectRoot } from "../core/paths.js";
import { serveWeb } from "./server.js";
import { runMore } from "./commands.js";
import { routerSummary, setRouter, syncRouter } from "./router.js";
import { practicesSummary, setAllPractices, setPractice } from "./practices.js";
import { itemsSummary, itemsView } from "./items.js";
                                                               
                                                         

const HELP = `wit ${VERSION}: a live dashboard of your Claude Code hooks, skills, agents and tokens

Usage:
  wit [serve] [--port 4673] [--project <dir>] [--open]
  wit mcp [--project <dir>]
  wit report [--range 1h|today|7d|30d|90d|all] [--project <dir>]
  wit quality [--range 7d]            code analysis: hotspots, complexity, patch coverage, test pyramid
  wit init [--dry-run | --undo] [--project <dir>]
  wit ingest [--project <dir>]
  wit snapshot [--project <dir>]      record what the project has set up, when it changed
  wit projects
  wit audit [dir]
  wit tokens
  wit guard [--project <dir>]         exit 1 if the staged diff skips tests or removes assertions
  wit init --pre-push [--undo]        run \`npm run verify\` before every git push (opt-in)
  wit prompts [--project <dir>]       how well you prompt, and your next step up
  wit prompts reset [--keep-past]     delete this project's prompt scores and text and start fresh
  wit actions                         what to do next, ranked, with each one's id
  wit apply <id>                      show an action's diff and make it (backed up first)
  wit undo <id> [--force]             put the file back exactly as it was
  wit router [status|on|off|tune]     the opt-in model router: what it saved and would have saved; switch it; let it learn
  wit practices [status|on|off|score] the working practices: switch each, and how it does with and without
  wit items [list|on|off <id>]        every hook, skill and agent for this project, on or off; switch Wit's and the project's
  wit targets [init]                  your targets and how many are met; init writes .claude/wit/goals.yml
  wit budget [<dollars> [period]|off] what Wit itself spends, and a budget for it
  wit ask [--range 7d]                the overview, prompts and recommendations as one small JSON answer
  wit compare [<a> <b> | --tool <id> | --at <date>] one AI product against another, a tool with and without, or before and after a moment
  wit export [--out f] [--with-prompts] [--with-authors] [--from <ref> --to <ref>]
                                      one offline HTML page of this project's dashboard, with History's range
                                      (default the default range; filled first, for up to 2 minutes)
  wit export --md [--from --to] [--out f] [--with-prompts] [--with-authors]
                                      History's summary of the range as Markdown
  wit discover                 Recommendations: what to remove, keep, reconsider, switch to or try
  wit scan                     ask the public registries (MCP registry, npm, GitHub) for the Catalogue
  wit trial start <id> | end <id> keep|revert   trial a tool the Catalogue suggests
  wit bench [init | plan | run --yes]           benchmark arms on your own tasks

The project defaults to the git repository you're in (its main checkout), else this folder.`;

export function parseArgs(argv          ) {
  const flags                                   = {};
  const rest           = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ;
    if (!a.startsWith("--")) {
      rest.push(a);
      continue;
    }
    const [k, v] = a.slice(2).split("=", 2)                                ;
    if (v !== undefined) flags[k] = v;
    else if (argv[i + 1] && !argv[i + 1] .startsWith("--") && ["port", "project", "range", "at", "out", "days", "round", "tool", "from", "to"].includes(k))
      flags[k] = argv[++i] ;
    else flags[k] = true;
  }
  return { cmd: rest[0] ?? "serve", args: rest.slice(1), flags };
}

const pct = (n        ) => `${Math.round(n * 100)}%`;
const num = (n        ) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1000)}k` : String(n);

/** A plain-text summary: the headline numbers, where the tokens went, the top improvements. */
export function report(root        , range = "7d")         {
  const o = answer("wit_overview", { range }, { root })       ;
  const t = answer("wit_tokens", { range }, { root })       ;
  const k = o.kpis;
  const lines = [
    `Wit: ${root} (${range})`,
    "",
    `Sessions ${k.sessions} · hook runs ${num(k.hookRuns)} (p95 ${k.hookP95 ?? "–"} ms) · blocks ${k.blocks} · skill loads ${k.skillLoads} · agent runs ${k.agentRuns}`,
    `Hints followed ${k.hints ? pct(k.hintsConverted / k.hints) : "–"} (${k.hintsConverted}/${k.hints})`,
    `Tokens: work ${pct(t.shares.work)} · orchestration ${pct(t.shares.orchestration)} · replies ${pct(t.shares.replies)} of ${num(t.totals.work.new + t.totals.orchestration.new + t.totals.replies.new)} new`,
    "",
    "Next improvements:",
    ...o.improvements
      .slice(0, 10)
      .map((i     , n        ) => `${n + 1}. ${i.title} (ROI ${i.roi})\n   ${i.evidence}\n   → ${i.how}`),
  ];
  if (!o.improvements.length) lines.push("   None: nothing in the numbers needs attention.");
  return lines.join("\n");
}

/** The Code analysis section of `wit_quality` as short text: what is missing says why, never a zero. */
export function codeSummary(c                             )         {
  const not = (reason                    ) => `not measured (${reason})`;
  const lines = [`Code analysis (approximate): ${count(c.filesScanned, "file")} scanned, ${c.filesSkipped} skipped${c.pending ? `, ${c.pending} still to scan` : ""}`];
  lines.push(`Hotspots: ${c.hotspots.length || "none"}`);
  for (const h of c.hotspots.slice(0, 5))
    lines.push(`  ${h.path}: relative churn ${+h.relativeChurn.toFixed(2)}, max cyclomatic ${h.maxCyclomatic}, coverage ${h.coverage == null ? "not measured" : pct(h.coverage)}`);
  const x = c.complexity;
  if (x.over10Share == null) lines.push(`Complexity: ${not(x.reason)}`);
  else {
    lines.push(`Complexity: ${count(x.functions, "function")}, ${pct(x.over10Share)} over ${x.limit} · p50 ${x.p50} · p90 ${x.p90} · max ${x.max}`);
    for (const w of x.worst.slice(0, 3)) lines.push(`  worst: ${w.path}:${w.line} ${w.name} (cyclomatic ${w.cyclomatic}, cognitive ${w.cognitive})`);
  }
  const pc = c.patchCoverage;
  lines.push(
    pc.value == null
      ? `Patch coverage: ${not(pc.reason)}`
      : `Patch coverage: ${pct(pc.value)} of ${pc.measuredLines} changed lines measured (estimated from file-level coverage; ${count(pc.changedLines, "line")} changed)`,
  );
  const py = c.pyramid;
  lines.push(
    py.unitShare == null
      ? `Test pyramid: ${not(py.reason)}`
      : `Test pyramid: ${count(py.tests, "test")} · ${py.layers.map((l) => `${l.layer} ${pct(l.share )}`).join(" · ")} (${py.inversion ? "differs from the classic pyramid" : "classic"})`,
  );
  for (const n of c.notes) lines.push(`- ${n}`);
  return lines.join("\n");
}

/* node:coverage disable */
// Starts the OS browser: tests pass their own `open` rather than launch one.
function openBrowser(url        ) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  spawn(cmd, [url], { stdio: "ignore", detached: true, shell: process.platform === "win32" }).unref();
}
/* node:coverage enable */

/** Where the CLI writes and what it starts; tests pass their own. */
                     
                              
                                
                                                         
                                 
                              
                               
                               
                                
 

const defaultIo = ()     => ({
  log: console.log.bind(console),
  error: console.error.bind(console),
  status: process.stderr.write.bind(process.stderr),
  open: openBrowser,
  exit: (code) => {
    process.exitCode = code;
  },
  input: process.stdin,
  output: process.stdout,
});

/** Runs one command. `serve` resolves to the web server, once it's listening. */
export async function main(argv = process.argv.slice(2), io              = {}) {
  const { log, error, status, open, exit, input, output } = { ...defaultIo(), ...io };
  const { cmd, args, flags } = parseArgs(argv);
  if (flags.version) return log(VERSION);
  if (flags.help || cmd === "help") return log(HELP);
  const root = projectRoot(
    typeof flags.project === "string" ? flags.project : (process.env.CLAUDE_PROJECT_DIR ?? process.cwd()),
  );
  // An update reaches a router that is already installed at Wit's next start (ROUTE-9, ROUTE-12).
  const updateRouter = () => {
    const r = syncRouter(Date.now());
    if (r.settings) status(`Updated the router's hook in ${r.settings} (backup: ${r.backup}).\n`);
  };
  switch (cmd) {
    case "serve": {
      updateRouter();
      const port = Number(flags.port ?? env("PORT") ?? 4673);
      const p = project(root);
      const t = Date.now();
      status(`Reading ${root}'s transcripts…\n`);
      const n = refresh(p, 0);
      status(`Read ${count(n, "line")} in ${Date.now() - t} ms\n`);
      // Every view of every open page reads the slow answers again and again: they are shared for 10 s and warmed (PERF-5).
      const server = await serveWeb({ root, port, cacheMs: 10_000, warm: true });
      const url = `http://localhost:${port}/`;
      log(`Wit is live at ${url} (Ctrl+C to stop)`);
      if (flags.open) open(url);
      return server;
    }
    case "mcp":
      // Only its files: settings.json changes when you start the dashboard or run `wit router`, not with each session.
      syncRouter(Date.now(), { entry: false });
      return serveMcp(root, input, output);
    case "report":
      return log(report(root, typeof flags.range === "string" ? flags.range : "7d"));
    case "quality": {
      const q = answer("wit_quality", { range: flags.range }, { root })                                         ;
      return log(codeSummary(q.code));
    }
    case "snapshot": {
      // The SessionStart hook's background job: opening the project records the toolset when it changed (INV-2).
      const p = project(root);
      return log(`Checked the toolset of ${p.root}: ${count(readSnapshots(p.db).length, "snapshot")}.`);
    }
    case "ingest": {
      const t = Date.now();
      const n = refresh(project(root), 0);
      return log(`Read ${count(n, "new line")} in ${Date.now() - t} ms`);
    }
    case "audit":
      return log(audit(args[0] ?? root));
    case "tokens":
      return log(tokenReport());
    case "guard": {
      const g = guard(root);
      for (const line of g.lines) (g.code ? error : log)(line);
      if (g.code) exit(g.code);
      return;
    }
    case "prompts": {
      if (args[0] === "reset") {
        const r = answer("wit_prompts_reset", { forget: !flags["keep-past"] }, { root })                                                                     ;
        return log(`Started fresh: deleted ${count(r.scores, "prompt score")}${r.forget ? ` and the text of ${count(r.texts, "prompt")}` : ""}. Prompts from before now won't come back.${r.note ? `\n${r.note}` : ""}`);
      }
      const c = answer("wit_prompts", {}, { root })                                                                                                      ;
      return log(`${c.sentence}\n${c.modelFit.sentence}${c.focus ? `\nThis week's focus, ${c.focus.label}: ${c.focus.tip}` : ""}`);
    }
    case "actions": {
      const p = project(root);
      refresh(p, 0);
      refreshSdlc(p);
      const v = actionsView(p, Date.now());
      if (!v.actions.length) return log("Nothing to do next: no finding has an action yet.");
      for (const a of v.actions)
        log(`${a.status === "suggested" ? "•" : `[${a.status}]`} ${a.what} (${a.impact.text}) · ${a.do}${a.do === "apply" ? `: wit apply ${a.id}` : ""}\n  ${a.why}\n  ${a.principle}${a.result ? `\n  ${a.result.text}` : ""}${a.do !== "apply" && a.snippet ? `\n  ${a.snippet.split("\n").join("\n  ")}` : ""}`);
      return;
    }
    case "apply":
    case "undo": {
      const id = args[0];
      if (!id) {
        error(`Usage: wit ${cmd} <id> (see \`wit actions\`)`);
        return exit(2);
      }
      const p = project(root);
      refresh(p, 0);
      refreshSdlc(p);
      try {
        if (cmd === "undo") {
          const r = undoOne(p, id, Date.now(), !!flags.force);
          return log(r.restored === "bytes" ? `Restored ${r.file} exactly as it was.` : `Removed ${r.file}, which Wit had created.`);
        }
        const a = actionsView(p, Date.now()).actions.find((x) => x.id === id);
        if (a?.change) log(`${a.change.file}\n${a.change.diff}`);
        const r = applyOne(p, id, Date.now());
        return log(r.result === "already" ? `Already in place: ${r.file}.` : `Applied to ${r.file}. Backup: ${r.backup}. Undo with \`wit undo ${id}\`.`);
      } catch (e) {
        error((e         ).message);
        return exit(1);
      }
    }
    case "router": {
      const sub = args[0] ?? "status";
      const p = project(root);
      refresh(p, 0);
      try {
        // On installs it anew, and names the backup itself.
        if (sub !== "on") updateRouter();
        if (sub === "on" || sub === "off") {
          const r = setRouter(sub === "on", Date.now());
          return log(r.enabled ? `Router on. Hook installed in ${r.settings}${r.backup ? ` (backup: ${r.backup})` : ""}.` : "Router off.");
        }
        if (sub === "tune") {
          const r = answer("wit_router_tune", {}, { root })                                                           ;
          return log([`Confidence threshold ${r.min_conf.toFixed(2)}, ${count(r.examples, "precedent")}.`, ...r.notes].join("\n"));
        }
        if (sub !== "status") {
          error("Usage: wit router [status | on | off | tune]");
          return exit(2);
        }
        return log(routerSummary(answer("wit_router", {}, { root })                                   ));
      } catch (e) {
        error((e         ).message);
        return exit(1);
      }
    }
    case "practices": {
      const sub = args[0] ?? "status";
      const p = project(root);
      refresh(p, 0);
      try {
        if (sub === "on" || sub === "off") {
          if (!args[1]) {
            error("Usage: wit practices [status | on <id> | off <id> | score]");
            return exit(2);
          }
          if (args[1] === "all") {
            const a = setAllPractices(sub === "on", Date.now());
            for (const x of a.errors) error(`${x.id}: ${x.message}`);
            log(`All practices ${a.on ? "on" : "off"}${a.errors.length ? `, except ${a.errors.map((x) => x.id).join(", ")}` : ""}.`);
            return a.errors.length ? exit(1) : undefined;
          }
          const r = setPractice(args[1], sub === "on", Date.now());
          return log(`${r.id} ${r.on ? "on" : "off"}${r.changed ? "" : " (no change)"}.`);
        }
        if (sub === "score") {
          const r = answer("wit_practice_score", {}, { root })                                                               ;
          return log(`SOLID: scored ${count(r.judged, "task")}, skipped ${r.skipped}.${r.blocked ? ` Stopped: ${r.blocked}` : ""}`);
        }
        if (sub !== "status") {
          error("Usage: wit practices [status | on <id> | off <id> | score]");
          return exit(2);
        }
        return log(practicesSummary(answer("wit_practices", {}, { root })                                      ));
      } catch (e) {
        error((e         ).message);
        return exit(1);
      }
    }
    case "items": {
      const sub = args[0] ?? "list";
      const usage = () => (error("Usage: wit items [list | on <id> | off <id>]"), exit(2));
      if (sub === "list") return log(itemsSummary((answer("wit_practices", {}, { root })                                           ).items));
      if ((sub !== "on" && sub !== "off") || !args[1]) return usage();
      try {
        const p = project(root);
        const name = itemsView(p.root).groups.flatMap((g) => g.kinds.flatMap((k) => k.items)).find((i) => i.id === args[1])?.name ?? args[1];
        const r = toggleOne(p, args[1], sub === "on", Date.now());
        if (r.warning) error(r.warning);
        if (!r.changed) return log(`${name} is ${sub} already.`);
        return log(`${name} ${sub} in this project (${r.files.join(", ")}). Takes effect in your next session. Undo: wit undo item:${r.id}`);
      } catch (e) {
        error((e         ).message);
        return exit(1);
      }
    }
    case "projects":
      for (const p of listProjects())
        log(`${new Date(p.lastAt).toISOString().slice(0, 10)}  ${String(p.sessions).padStart(5)} ${noun(p.sessions, "session").padEnd(8)}  ${p.root}`);
      return;
    case "init":
      if (flags["pre-push"]) {
        const r = prePush(root, { undo: !!flags.undo, dryRun: !!flags["dry-run"] });
        for (const line of r.lines) (r.code ? error : log)(line);
        if (r.code) exit(r.code);
        return;
      }
      for (const line of init(root, {
        undo: !!flags.undo,
        dryRun: !!flags["dry-run"],
        timer: join(import.meta.dirname, "..", "..", "hooks", "wit-time.sh"),
      }))
        log(line);
      return;
    default:
      // Progress (an export's History fill) only to a terminal or a caller's own io: a command Claude runs answers with nothing on stderr.
      if (await runMore(cmd, args, flags, root, { log, error, exit, status: io.status !== undefined || process.stderr.isTTY ? status : undefined })) return;
      error(`Unknown command ${cmd}\n\n${HELP}`);
      exit(2);
  }
}

// Runs only when started as a program, never when a test imports it.
/* node:coverage ignore next */
if (import.meta.main) main();
