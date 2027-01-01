/**
 * Wit's questions, shared by the MCP server and the web server: each brings the project's
 * store up to date (at most every couple of seconds), then answers. Read-only.
 */
import { headTree } from "../collect/headtree.js";
import { existsSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { ingest } from "../collect/ingest.js";
import { detectProducts, inventory } from "../collect/inventory.js";
import { recordSnapshot, toolset } from "../collect/snapshots.js";
import {
  coverage,
  item,
                
  items,
  live,
  overview,
             
             
  since,
  timeline,
  tokens,
  toolsTable,
} from "../analyze/metrics.js";
import { dbPath, listProjects, mainCheckout, projectRoot, slug } from "../core/paths.js";
import { unreadable } from "../core/damaged.js";
import { getMeta, mendStore, openStore, OVERLAY_SEQ, refuseUpgraded } from "../core/store.js";
import { keepBeforeDrop } from "./budget.js";
import { loadConfig } from "../core/config.js";
import { deployFor, ingestGit, readRefs } from "../collect/git.js";
import { runGit } from "../collect/gitrun.js";
import { afterIngest } from "../collect/ensure.js";
import { linkTasks } from "../collect/tasklink.js";
import { emitHistory } from "../collect/signal.js";
import { ingestGh } from "../collect/gh.js";
import { dora } from "../analyze/dora.js";
import { ingestReports } from "../collect/testreports.js";
import { allTests, discover,                                latestCoverage, pyramidNode, subjectOf, testHistory } from "../analyze/pyramid.js";
import {                tasksReport } from "../analyze/tasks.js";
import { diskSample, resources, sample } from "../analyze/resources.js";
import { generatedTest, quality } from "../analyze/quality.js";
import { codeAnalysis } from "../analyze/codeAnalysis.js";
import { codebase, codebaseForMcp,                    } from "../analyze/architecture.js";
import { mutedOnMap, nowFlags, withNowMutes } from "../analyze/mutes.js";
import { parseFocus } from "../analyze/focus.js";
                                                                  
import { BUDGET_MS, scanCode } from "../collect/codescan.js";
import { status } from "../analyze/status.js";
import { health } from "../analyze/health.js";
import { ciView } from "../analyze/ci.js";
import { backlog } from "../improve/backlog.js";
import { guardrails } from "../improve/guardrails.js";
import { experiment, hoursSaved } from "../improve/experiments.js";
import { loadTuning } from "../hooks/store.js";
import { definitionsView } from "../core/definitions.js";
import { coached, coachReport, feedback, getState, judge, modelCuts, modelFeedback, rewriteContext, setState } from "../analyze/coach.js";
import { agentDefs } from "../collect/agentDefs.js";
import {                                briefLine, buildActions, dismiss, doNext, emptyState, standingCheck } from "../improve/actions.js";
import { applyAction, hash, undoAction } from "./apply.js";
import { claudeHome } from "../core/paths.js";
import { h, home as hooksHome } from "../hooks/store.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { learn, routerReport } from "../analyze/router.js";
import { verifiedTasks } from "../analyze/practices.js";
import { judgeSolid } from "../improve/solidJudge.js";
import { setAllPractices, setPractice } from "./practices.js";
import { toggleItem } from "./items.js";
import { startFresh } from "./promptsReset.js";
import { practicesPage } from "./practicesPage.js";
import { MORE_TOOLS } from "./tools.js";
import { EVOLUTION_TOOLS } from "./evolution.js";
import { MUTE_TOOLS } from "./mutes.js";
import { REPLAY_TOOLS } from "./replay.js";
import { discoverTools, discoverView } from "./discover.js";
import { briefingOf, compactBriefing } from "../analyze/briefing.js";
import { ciMain, headGuardrails, readRates, reportGuardrails, spendWindows, testsOnMain } from "./briefing.js";
import { keptTargets } from "../analyze/targets.js";
import { isEnabled, routerInput, setRouter, writeTuning } from "./router.js";
import { idleProducts, improvements, judgedTasks, modelFit } from "./improvements.js";
import { PROJECT_PROP, productInput,                         } from "./project.js";

export { idleProducts, improvements, judgedTasks, modelFit } from "./improvements.js";
export { productInput,                         } from "./project.js";

const RANGES          = ["1h", "today", "7d", "30d", "90d", "all"];
const SORTS             = ["tokens", "cost", "duration", "recent"];
const KINDS = ["hook", "rule", "skill", "agent", "tool"]         ;
                                   

export function scopeOf(input                          = {})        {
  const range = RANGES.includes(input.range         ) ? (input.range         ) : "7d";
  const text = (v         ) => (typeof v === "string" && v.length > 0 && v.length < 200 ? v : null);
  const product = productInput(input.product);
  return { range, session: text(input.session), branch: text(input.branch), ...(product ? { product } : {}) };
}

/**
 * A project asked for that isn't an existing absolute folder (PRIV-6), a NUL byte in it included (no path holds one);
 * empty or none means the asker's own. The one check for the local server and for MCP: no store is opened for a refused one.
 */
export const badProject = (v         ) => typeof v === "string" && v !== "" && !(isAbsolute(v) && isFolder(v));
/** Whether a folder is there; a path the system won't look up (too long, a NUL byte, in a folder that can't be entered) is none. */
function isFolder(path        )          {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
export const BAD_PROJECT = "The project must be an existing folder, given as an absolute path.";

const open = new Map                 ();

/** The project at `root` (opened once and kept), or the default one. */
/** Each folder asked for and the project it belongs to, found once. */
const checkouts = new Map                ();

export function project(root                , opts                                        = {}) {
  // A sub-folder or worktree opens its repository's main checkout (UI-6).
  const asked = resolve(root ?? projectRoot());
  const r = checkouts.get(asked) ?? checkouts.set(asked, mainCheckout(asked)).get(asked) ;
  let p = open.get(r);
  if (p) current(p);
  else {
    const file = opts.db ?? dbPath(r);
    p = {
      root: r,
      db: openStore(file, slug(r), keepBeforeDrop),
      def: inventory(r),
      defAt: Date.now(),
      readAt: 0,
      projectsDir: opts.projectsDir,
      cfg: deployFor(loadConfig(r), readRefs(r), undefined),
      sdlcAt: 0,
      found: null,
      foundAt: 0,
      dbFile: file === ":memory:" ? null : file,
      dbInode: inodeOf(file),
    };
    open.set(r, p);
    const opened = p;
    mending(opened, () => recordToolset(opened, opened.defAt));
  }
  return p;
}

const inodeOf = (file        ) => statSync(file, { throwIfNoEntry: false })?.ino;

/**
 * Makes sure an open project's store is still the one at its path and still this Wit's to write, before
 * each question: another process may have set it aside and made a new one, or it was deleted (the project
 * then goes on with what is at the path, DATA-19), or a newer Wit may have upgraded it (refused, DATA-18).
 */
function current(p         )       {
  const file = p.dbFile;
  if (file && inodeOf(file) !== p.dbInode) reopen(p, file, () => openStore(file, slug(p.root), keepBeforeDrop));
  mending(p, () => refuseUpgraded(p.db));
}

/** Puts another store (the one now at `file`) in place of the project's, everything due to be read again. One that can't be opened now leaves the project to be opened afresh by the next question. */
function reopen(p         , file        , store                     )       {
  p.db.close();
  try {
    p.db = store();
  } catch (failed) {
    open.delete(p.root);
    throw failed;
  }
  p.dbInode = inodeOf(file);
  p.defAt = p.readAt = p.sdlcAt = 0;
  p.codeScanAt = undefined;
}

/**
 * Runs a read of the project, now or as a promise, and once more when it meets a damaged database:
 * the store is mended first (DATA-19), and everything is due to be read again. A store that can't be
 * mended now (it is busy, or a newer Wit's) leaves the project to be opened afresh by the next question.
 * `retry` is the second read, when more than `read` must be read into the new store.
 */
function mending   (p         , read         , retry = read)    {
  const again = (e         )    => {
    const file = p.dbFile;
    if (!file || !unreadable(e)) throw e;
    reopen(p, file, () => mendStore(file, slug(p.root), keepBeforeDrop, e));
    return retry();
  };
  try {
    const out = read();
    return out instanceof Promise ? (out.catch(again)     ) : out;
  } catch (e) {
    return again(e);
  }
}

/** Notes the toolset in the store when it changed since the last look (the timeline's source); says whether it did. */
function recordToolset(p         , at        )          {
  return recordSnapshot(p.db, at, toolset(p.def, detectProducts(p.root)));
}

/** Reads what's new, unless that was done in the last `minMs`, mending a damaged store it meets. Returns the lines read. */
export const refresh = (p         , minMs = 2000)         => mending(p, () => readAll(p, minMs));

function readAll(p         , minMs        )         {
  const now = Date.now();
  if (now - p.defAt > 60_000) {
    p.def = inventory(p.root);
    p.defAt = now;
    recordToolset(p, now);
  }
  if (now - p.readAt < minMs) return 0;
  p.readAt = now;
  return told(p, () => {
    const lines = ingest(p.db, { root: p.root, projectsDir: p.projectsDir, hookOrder: p.def.hookOrder });
    // Which commits each task's edits went into, from what both ingests have read (PRAC-7).
    linkTasks(p.db, p.root);
    return lines;
  });
}

/** Runs a read, then tells History (`event: history`) when it moved what the overlay reads (its overlay:seq). */
function told   (p         , read         )    {
  const before = getMeta(p.db, OVERLAY_SEQ);
  const out = read();
  if (getMeta(p.db, OVERLAY_SEQ) !== before) emitHistory(p.root);
  return out;
}

/**
 * Reads the SDLC sources: git history, test and coverage reports, and GitHub when opted in. At
 * most every 15 seconds (GitHub every 10 minutes); returns how many records it read. A damaged store
 * it meets is mended, and the transcripts read into the new one first: its caller may have read them already.
 */
export const refreshSdlc = (p         , now = Date.now(), minMs = 15_000)         =>
  mending(p, () => readSdlc(p, now, minMs), () => (readAll(p, 0), readSdlc(p, now, minMs)));

function readSdlc(p         , now        , minMs        )         {
  if (now - p.sdlcAt < minMs) return 0;
  p.sdlcAt = now;
  // Tags are read once here, then shared by the deploy rule and git ingest.
  const run = p.git ?? runGit;
  const refs = readRefs(p.root, run);
  p.cfg = deployFor(loadConfig(p.root), refs, p.cfg);
  const read = told(p, () => {
    const n = ingestGit(p.db, p.root, p.cfg, { refs, run }) + ingestReports(p.db, p.root, p.cfg, run) + ingestGh(p.db, p.root, p.cfg, now, p.gh);
    linkTasks(p.db, p.root);
    return n;
  });
  // History: a head-moved request when HEAD or the refs moved, then its filler when it has work (DATA-15).
  afterIngest(p.db, p.root, { run, refs, background: p.cfg.history.background });
  return read;
}

/** The tests in the project's source, found again at most once a minute. */
export function tests(p         , now = Date.now())              {
  if (!p.found || now - p.foundAt > 60_000) {
    p.found = discover(p.root);
    p.foundAt = now;
  }
  return p.found;
}

/** The testing pyramid at a path, with history, the slowest and flaky tests. */
/**
 * The Code tab's focus as wit_tests' scope (UI-34): a tidy folder or file path, a function's focus
 * (path#name) scoped to its file; none (the whole project) for anything empty, absolute-only or with `..`.
 */
export function testsScope(v         )                {
  if (typeof v !== "string") return null;
  const path = v.split("#")[0] .trim().replace(/^(\.\/)+/, "").replace(/^\/+|\/+$/g, "").slice(0, 500);
  return path && !path.split("/").includes("..") ? path : null;
}
const under = (scope        , file        ) => file === scope || file.startsWith(`${scope}/`);

export function testsView(p         , input                         , now        ) {
  const grouping           = input.grouping === "feature" ? "feature" : "layer";
  const path = typeof input.path === "string" && input.path ? input.path.split("|").slice(0, 6) : [];
  const scope = testsScope(input.scope);
  const found = allTests(p.db, p.root, p.cfg, tests(p, now));
  const full = latestCoverage(p.db);
  // Scoped: the code under it, and the tests under it or about that code by name (pyramid.ts's rule);
  // the layers' own reports cover the whole project, so they are left out.
  const code = scope ? [...full.files.keys()].filter((f) => under(scope, f)) : [];
  const named = new Set(code.map((f) => f.split("/").pop()));
  const all = scope ? found.filter((t) => under(scope, t.file) || named.has(subjectOf(t.file))) : found;
  const cov = scope ? { files: new Map(code.map((f) => [f, full.files.get(f) ])), byLayer: new Map() } : full;
  const view = pyramidNode(all, cov, grouping, path);
  const top = pyramidNode(all, cov, "layer", []).node;
  const reports = p.db.prepare("select path, kind, framework, layer, max(at) as at, count(*) as versions from test_reports group by path order by at desc").all();
  return {
    ...view,
    scope,
    pyramid: top,
    history: testHistory(p.db),
    slowest: all.filter((t) => t.durationMs != null).sort((a, b) => b.durationMs  - a.durationMs ).slice(0, 10).map((t) => ({ id: t.id, name: t.name, file: t.file, layer: t.layer, durationMs: t.durationMs })),
    flaky: all.filter((t) => t.flaky).slice(0, 20).map((t) => ({ id: t.id, name: t.name, file: t.file, layer: t.layer })),
    failing: all.filter((t) => t.status === "failed").slice(0, 20).map((t) => ({ id: t.id, name: t.name, file: t.file, layer: t.layer })),
    reports,
  };
}

/** What codeView depends on: the scanner (the write side) and its clock and settings, and the analysis (the
 *  read side). The product uses the defaults; tests pass fakes. */
                           
                        
                                                  
                      
                                                                                      
                
                                                                                            
                   
                               
 

export const CODE_DEPS           = { scan: scanCode, clock: Date.now, minMs: 15_000, budgetMs: BUDGET_MS, analyse: codeAnalysis };

/**
 * The Code analysis section of Quality (codeAnalysis.ts has the payload): scans what changed in the
 * tracked files first, at most every 15 seconds and within the collector's time budget, then reads the
 * store. A scan that fails leaves the store as it was, and the read answers from it.
 */
export function codeView(p         , range       , now        , deps                    = {}) {
  const d = { ...CODE_DEPS, ...deps };
  rescan(p, now, d);
  const pyramid = pyramidNode(allTests(p.db, p.root, p.cfg, tests(p, now)), latestCoverage(p.db), "layer", []);
  return d.analyse(p.db, { from: since(range, now), now, pyramid, generated: generatedTest(p.root) });
}

/** Scans what changed in the tracked files, at most once per `minMs` for the project (Quality's code section and the Code view share it). */
function rescan(p         , now        , d          ) {
  if (now - (p.codeScanAt ?? -Infinity) < d.minMs) return;
  p.codeScanAt = now;
  try {
    d.scan(p.db, p.root, { now: d.clock, budgetMs: d.budgetMs });
  } catch {
    // the store rolled the run back; the figures are the last scan's
  }
}

const LEVELS          = ["system", "module", "file", "function"];
/** The measures wit_codebase can colour and order by (`lens`); the page's treemap names the same ones (checked by a test). */
export const CODE_MEASURES                     = ["complexity", "churn", "coverage", "size"];
const MEASURES = CODE_MEASURES;

/** wit_codebase's question from its input: a known level and lens, a focus read by the grammar the page reads links
 *  by (focus.ts; "" when it is none), a depth from 1 to 20 (else null). */
export function codebaseScope(input                         )                                                         {
  const depth = Number(input.depth);
  return {
    level: LEVELS.find((l) => l === input.level),
    focus: parseFocus(input.focus)?.key ?? "",
    lens: MEASURES.find((m) => m === input.lens),
    depth: Number.isInteger(depth) && depth >= 1 && depth <= 20 ? depth : null,
  };
}

/** The Code view's answer (ARCH-9; architecture.ts has it): scans what changed first, like codeView, then reads the store. */
export function codebaseView(p         , input                         , now        , deps                    = {}) {
  rescan(p, now, { ...CODE_DEPS, ...deps });
  const generated = generatedTest(p.root);
  // Now's mutes (ARCH-31), from the main store alone, read only where the Map is drawn.
  let muted                                         ;
  const mutes = () => mutedOnMap((muted = nowFlags(p.db, p.cfg)));
  const a = codebase(p.db, p.root, codebaseScope(input), { ...codebaseOptions(p, input, now, generated), tree: () => headTree(p.root, { generated, run: p.git }), mutes });
  return muted ? withNowMutes(a, muted, p.cfg.architecture.rules) : a;
}

/** What codebase() reads for an input, but HEAD's tree and the mutes, which only the Map needs. */
const codebaseOptions = (p         , input                         , now        , generated                           ) => ({ from: since(scopeOf(input).range, now), now, architecture: p.cfg.architecture, generated });

/**
 * The Code view's figures without its Map (its key and metrics: what wit_briefing reads, OVER-1): the same scan
 * first, then no listing of HEAD's tree and no Map drawn, the larger part of the view's time on a big project.
 */
export function codebaseFigures(p         , input                         , now        ) {
  rescan(p, now, CODE_DEPS);
  return codebase(p.db, p.root, codebaseScope(input), codebaseOptions(p, input, now, generatedTest(p.root)));
}

/** Everything the health scorecard needs, computed once. */
export function healthView(p         , input                         , now        ) {
  const s = scopeOf(input);
  const d = dora(p.db, s.range, now, p.cfg);
  const t = tasksReport(p.db, { range: s.range }, now, { limit: 0 });
  const q = quality(p.db, p.root, s.range, now, t.totals);
  const tv = pyramidNode(allTests(p.db, p.root, p.cfg, tests(p, now)), latestCoverage(p.db), "layer", []).node;
  return {
    ...health(p.db, s.range, now, { dora: d, tasks: t, quality: q, tests: { node: tv }, pipeline: d.pipeline, ghOn: p.cfg.gh, targets: keptTargets(p.db, p.root, now).targets }),
    dora: { frequency: d.frequency, leadTime: d.leadTime, failureRate: d.failureRate, restore: d.restore, deploys: d.deploys, weeks: d.weeks, source: d.source },
    tokens: t.totals,
    pyramid: tv,
    ai: q.ai,
    improvements: improvements(p, now).slice(0, 5),
  };
}

/**
 * The briefing (OVER-1): every source the ranking reads, worked out once, then ranked by the pure
 * briefingOf, every item in full. Bands and the critical rules follow the range; dollars a month use
 * each source's own window (Improvements 7 days, actions 14, Discover 30). wit_briefing cuts it to 8 KB.
 */
export function briefingFull(p         , input                         , now        ) {
  const { range } = scopeOf(input);
  const d = dora(p.db, range, now, p.cfg);
  const t = tasksReport(p.db, { range }, now, { limit: 0 });
  const q = quality(p.db, p.root, range, now, t.totals);
  const tv = pyramidNode(allTests(p.db, p.root, p.cfg, tests(p, now)), latestCoverage(p.db), "layer", []).node;
  // The first code scan writes the store, which drops what is kept for answers asked together (PERF-5): it goes
  // before the kept reads (the targets report, the judged tasks), none of which reads what it writes.
  const code = codebaseFigures(p, { range }, now);
  const targets = keptTargets(p.db, p.root, now);
  const head = headGuardrails(p.root);
  const found = discoverView(p, { days: 30 }, now);
  return briefingOf(
    {
      range,
      status: status(p.db, now),
      health: health(p.db, range, now, { dora: d, tasks: t, quality: q, tests: { node: tv }, pipeline: d.pipeline, ghOn: p.cfg.gh, targets: targets.targets }),
      targets,
      improvements: improvements(p, now),
      actions: actions(p, now),
      discover: { recommendations: found.recommendations, trials: found.trials },
      guardrails: { results: [...reportGuardrails(p.db), ...head.results], sha: head.sha },
      tests: testsOnMain(p.db),
      ciMain: ciMain(p.db, p.cfg.ciStages),
      dora: { failureRate: d.failureRate, deploys: d.deploys },
      cost: spendWindows(p.db, now),
      code: { changeRisk: code.metrics?.changeRisk, cycles: code.key.cycles, ruleBreaks: code.key.ruleBreaks },
    },
    readRates(p.root),
    now,
  );
}

// ---------------------------------------------------------------- actions

const readText = (f        ) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
export const actionState = (p         )              => ({ ...emptyState(), ...JSON.parse(getState(p.db, "actions") ?? "{}") });
const saveActions = (p         , s             ) => setState(p.db, "actions", JSON.stringify(s));

/** What fills the Coach's rewrites, and whether the project has a standing check (its check command in CLAUDE.md). */
function coachContext(p         , now        ) {
  const fill = rewriteContext(p.db, p.root, now);
  return { fill, standing: standingCheck(p.root, readText, fill.testCommand) };
}

/** Every action for the project, worked out now. Verified tasks are read only when a check stands: nothing else measures by them. */
export function actions(p         , now        , home = claudeHome(), ctx = coachContext(p, now))           {
  const judged = judgedTasks(p, now);
  const { fill, standing } = ctx;
  return buildActions({
    now, root: p.root, home, fit: modelFit(p, now), judged, prompts: coached(p.db, { standing }), defs: agentDefs(p.root, home),
    fill, read: readText, state: actionState(p), standing, verified: standing ? verifiedTasks(p.db, now, p.root) : [],
  });
}

/** The actions with the "Do this next" few; writes the SessionStart brief line to Wit's data home. */
export function actionsView(p         , now        ) {
  const ctx = coachContext(p, now); // worked out once: it reads CLAUDE.md and the project's check command
  const list = actions(p, now, claudeHome(), ctx);
  const focus = coachReport(p.db, now, { limit: 1 }, {}, { standing: ctx.standing }).focus?.skill ?? null;
  const line = briefLine(list, focus);
  const dir = join(hooksHome(), "briefs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${h(p.root)}.txt`), line ?? "");
  return {
    actions: list.map((a) => ({ ...a, change: a.change ? { ...a.change, hash: hash(a.change.before) } : null })),
    next: doNext(list).map((a) => a.id),
    open: list.filter((a) => a.status === "suggested").length,
    brief: line,
  };
}

const find = (p         , id        , now        ) => {
  const a = actions(p, now).find((x) => x.id === id);
  if (!a) throw new Error(`No action ${id}`);
  return a;
};

/** Applies one action (the change you saw, checked against `expect`), with a backup. */
export function applyOne(p         , id        , now        , expect         , home = claudeHome()) {
  const r = applyAction(find(p, id, now), { root: p.root, home, now, state: actionState(p) }, expect);
  saveActions(p, r.state);
  return { id, result: r.result, file: r.file, backup: r.backup };
}

/** Undoes one applied action from its backup. */
export function undoOne(p         , id        , now        , force = false, home = claudeHome()) {
  const r = undoAction(id, { root: p.root, home, now, state: actionState(p) }, { force });
  saveActions(p, r.state);
  return { id, file: r.file, restored: r.restored };
}

/** Switches one item for the project, keeping its backup in the actions' record so `wit undo item:<id>` works. */
export function toggleOne(p         , id        , on         , now        , expect         , home = claudeHome()) {
  const { state, ...r } = toggleItem(id, on, { root: p.root, home, now, state: actionState(p) }, expect);
  saveActions(p, state);
  return r;
}

/** The Overview's headline against your targets (TARGET-4): how many are met, of those measured. */
export function targetsHeadline(p         , now        ) {
  const r = keptTargets(p.db, p.root, now);
  return { met: r.met, measured: r.measured, total: r.total, score: r.score, sentence: r.sentence, missed: r.targets.filter((t) => t.status === "missed").map((t) => t.label) };
}

/**
 * The ranked backlog with the quality guardrails and the before/after experiments: those set in
 * .claude/wit.json, plus one around `around` (a commit or date) when asked. Savings put the token
 * optimizer's tokens beside the developer hours adopted CI changes save.
 */
export function improvementsView(p         , input                         , now        ) {
  const text = (v         ) => (typeof v === "string" && v ? v : undefined);
  const g = guardrails(p.db, { diff: text(input.diff), declaredDuplicates: typeof input.declaredDuplicates === "number" ? input.declaredDuplicates : 0 });
  const specs = [...p.cfg.experiments];
  const around = text(input.around);
  if (around) specs.push({ name: `around ${around}`, at: around, ...(text(input.workflow) ? { workflow: text(input.workflow) } : {}), ...(input.metric === "tokens" ? { metric: "tokens"          } : {}) });
  const experiments = specs.map((s) => experiment(p.db, s, now, (t) => guardrails(p.db, { before: t }).results));
  return {
    backlog: backlog(improvements(p, now)),
    guardrails: g,
    experiments,
    savings: { tokens: loadTuning().savings ?? null, developerHours: hoursSaved(experiments, now) },
  };
}

const scopeProps = {
  range: { type: "string", enum: RANGES, description: "Time range; default 7d." },
  session: { type: "string", description: "Only this Claude Code session id." },
  branch: { type: "string", description: "Only this git branch." },
  product: { type: "string", description: "Only this AI product's sessions (claude-code, codex, gemini-cli, aider, copilot, cursor); default every product." },
  project: PROJECT_PROP,
};

/** Whether the asker wants the dashboard's whole answer, not the one cut down for an agent over MCP (a link's query gives "1"). */
const inFull = (input                         ) => input.full === true || input.full === "1";
const kindOf = (v         )       => (KINDS.includes(v        ) ? (v        ) : "hook");

export const TOOLS         = [
  {
    name: "wit_projects",
    description: "Every project Claude Code has transcripts for, newest first.",
    inputSchema: { type: "object", properties: {} },
    run: () => listProjects().filter((x) => existsSync(x.root)),
  },
  {
    name: "wit_live",
    description:
      "Sessions active in the last 10 minutes with what each is running, and the newest 50 hook, skill and agent runs.",
    inputSchema: {
      type: "object",
      properties: {
        session: scopeProps.session,
        branch: scopeProps.branch,
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => live(p.db, now, scopeOf(input)),
  },
  {
    name: "wit_briefing",
    description:
      "Start here: what matters most right now across every tab, and what it's worth, as one ranking. Critical items first by five rules in order (a session waiting on you, failing on main, a guardrail broken at HEAD, a missed target from your goals file, a bad health stage), each with its impact; then changes by expected dollars a month (value × how sure, each source in its own window, your time at your rate, $100/h by default); then what can't be priced, by band. Each item names where its evidence is, the Wit tool to open for it (open), who acts and how, its effort and undo. Keep is apart and in no sum. At most 8 KB: the first 5 items in full.",
    metrics: { "totals.critical": "briefing.critical", "flagged": "briefing.flagged", "totals.expectedUsdMonth": "briefing.valueUsdMonth" },
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project, full: { type: ["boolean", "string"], description: "true (or \"1\") for every item in full, past the 8 KB cut: the dashboard's read" } } },
    run: (p, input, now) => (inFull(input) ? briefingFull(p, input, now) : compactBriefing(briefingFull(p, input, now))),
  },
  {
    name: "wit_overview",
    metrics: { "kpis.sessions": "sessions.count", "kpis.hookRuns": "hooks.runs", "kpis.processMs": "hooks.time", "kpis.hookP95": "hooks.p95", "kpis.blocks": "hooks.blocks", "kpis.overrides": "hooks.overrides", "kpis.hintsConverted": "hints.followed", "kpis.skillLoads": "skills.loads", "kpis.agentRuns": "agents.runs", "kpis.agentTokens": "agents.tokens", "improvements[].score": "improvements.score", "improvements[].minutesPerWeek": "improvements.minutesPerWeek" },
    description:
      "Headline numbers for a range and scope (hook runs and time, blocks, hints followed, skill loads, agent runs and tokens), time per day, and wit_improvements' list, for the dashboard. For what to do next, ask wit_briefing: it is the one ranking across every tab.",
    inputSchema: { type: "object", properties: scopeProps },
    run: (p, input, now) => ({
      ...overview(p.db, scopeOf(input), now, p.def.skills),
      project: p.root,
      targets: targetsHeadline(p, now),
      improvements: improvements(p, now),
    }),
  },
  {
    name: "wit_items",
    description:
      "One table: every hook script, hook rule, skill, agent type or tool, with runs, p50/p95/max time and outcomes.",
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", enum: KINDS }, ...scopeProps },
      required: ["kind"],
    },
    run: (p, input, now) => {
      const kind = kindOf(input.kind);
      return kind === "tool"
        ? toolsTable(p.db, scopeOf(input), now)
        : items(p.db, kind            , scopeOf(input), now, p.def.skills);
    },
  },
  {
    name: "wit_item",
    description:
      "One hook, rule, skill or agent in detail: time histogram, runs per day, recent runs with what each was doing, and by session.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: KINDS.filter((k) => k !== "tool") },
        name: { type: "string" },
        ...scopeProps,
      },
      required: ["kind", "name"],
    },
    run: (p, input, now) => {
      const kind = kindOf(input.kind);
      return item(
        p.db,
        (kind === "tool" ? "hook" : kind)            ,
        String(input.name ?? ""),
        scopeOf(input),
        now,
      );
    },
  },
  {
    name: "wit_timeline",
    description:
      "One session's hooks, hints, skills and agents in the order they fired, nested agents under the one that started them. Without a session, the most recently active one.",
    inputSchema: {
      type: "object",
      properties: {
        session: scopeProps.session,
        range: scopeProps.range,
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => {
      const s = scopeOf({ range: "1h", ...input });
      return timeline(p.db, now, { session: s.session, range: s.range });
    },
  },
  {
    name: "wit_coverage",
    metrics: { "totals": "setup.coverage" },
    description:
      "Every hook, rule, skill and agent defined for the project (and any that ran without being defined there): how often it ran, how often its work came up without it, and active, missed, idle or off.",
    inputSchema: {
      type: "object",
      properties: { range: scopeProps.range, project: scopeProps.project },
    },
    run: (p, input, now) => coverage(p.db, now, p.def, scopeOf(input).range),
  },
  {
    name: "wit_tokens",
    metrics: { "totals": "tokens.new", "shares": "tokens.split", "estimated.hooks": "tokens.hookContext", "estimated.skills": "tokens.skillContext" },
    description:
      "Where the tokens went: new tokens and cached reads for work, orchestration and replies; by session (its own apart from its agents'), by agent type, per day; and the context hooks and skill loads add (estimates).",
    inputSchema: { type: "object", properties: scopeProps },
    run: (p, input, now) => tokens(p.db, scopeOf(input), now, p.def),
  },
  {
    name: "wit_health",
    metrics: { "score": "health.score", "dora.frequency": "dora.deployFrequency", "dora.leadTime": "dora.leadTime", "dora.failureRate": "dora.changeFailureRate", "dora.restore": "dora.timeToRestore", "tokens.tasks": "tasks.count", "tokens.cost": "cost.estimated", "tokens.costPerTask": "cost.perTask", "tokens.cacheHit": "tokens.cacheHitRate", "ai.share": "ai.commitShare", "pyramid.tests": "tests.count", "improvements[].score": "improvements.score", "stages[].metrics[id=review.prShare].value": "review.prShare", "stages[].metrics[id=review.agentApproval].value": "review.agentApproval", "stages[].metrics[id=review.landedReviewed].value": "review.landedReviewed" },
    description:
      "One SDLC scorecard: plan, code, review, test, build, deploy, operate and AI efficiency, each good, warn, bad or unknown with the numbers and thresholds behind it, plus headline DORA, token and test numbers.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    run: (p, input, now) => healthView(p, input, now),
  },
  {
    name: "wit_dora",
    metrics: { "frequency": "dora.deployFrequency", "leadTime": "dora.leadTime", "failureRate": "dora.changeFailureRate", "restore": "dora.timeToRestore", "deploys": "dora.deploys", "ci.passRate": "ci.passRate", "ci.p50": "ci.medianRun", "ci.runs": "ci.runs", "delivery.buildDurationP50": "ci.buildDuration", "delivery.buildSuccess": "ci.buildSuccess", "delivery.commitsToMainPerWeek": "git.commitsToMain", "pipeline.runs": "pipeline.runs", "pipeline.failRate": "pipeline.failRate", "pipeline.lostMs": "pipeline.lostTime", "cost.perDeploy": "cost.perDeploy" },
    description:
      "The four DORA metrics (deploy frequency, lead time for changes, change failure rate, time to restore) with their performance bands, weekly trend, recent deploys and CI pass rate. From git, or GitHub when opted in.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    // CI on main rides along for Code › Delivery's headline and alert (FLOW-14).
    run: (p, input, now) => ({ ...dora(p.db, scopeOf(input).range, now, p.cfg), ciMain: ciMain(p.db, p.cfg.ciStages) }),
  },
  {
    name: "wit_tests",
    metrics: { "node.tests": "tests.count", "node.failed": "tests.failingShare", "node.flaky": "tests.flaky", "node.durationMs": "tests.duration", "node.coverage": "coverage.lines", "pyramid": "tests.pyramidShape", "slowest": "tests.slowest", "flaky": "tests.flaky" },
    description:
      "The testing pyramid: tests by layer (unit, integration, e2e) → module → file → class → test, or by feature, with counts, results, time and coverage at each level; plus history, slowest, flaky and failing tests.",
    inputSchema: {
      type: "object",
      properties: {
        grouping: { type: "string", enum: ["layer", "feature"], description: "Group by layer (default) or feature." },
        path: { type: "string", description: "The node to open, its keys joined by |, e.g. unit|src/api. Empty for the whole pyramid." },
        scope: { type: "string", description: "The Code tab's focus: a folder or file (a function's path#name counts as its file). Keeps the tests under it or about code under it by name, and the coverage of code under it. Empty for the whole project." },
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => testsView(p, input, now),
  },
  {
    name: "wit_tasks",
    metrics: { "totals.tasks": "tasks.count", "totals.tokensNew": "tokens.new", "totals.tokensCached": "tokens.cached", "totals.cost": "cost.estimated", "totals.perTask": "tokens.perTask", "totals.costPerTask": "cost.perTask", "totals.cacheHit": "tokens.cacheHitRate", "totals.corrected": "process.corrections", "byCategory": "cost.byCategory", "byBranch": "cost.byBranch" },
    description:
      "Tokens and estimated cost per task (one prompt and everything it set off), by task category, by model and per day, with the task list sorted by tokens, cost, duration or recency.",
    inputSchema: {
      type: "object",
      properties: {
        ...scopeProps,
        sort: { type: "string", enum: SORTS, description: "Order of the task list; default tokens." },
        category: { type: "string", description: "Only tasks in this category." },
      },
    },
    run: (p, input, now) =>
      tasksReport(p.db, scopeOf(input), now, {
        root: p.root,
        sort: SORTS.includes(input.sort            ) ? (input.sort            ) : "tokens",
        category: typeof input.category === "string" && input.category ? input.category : null,
      }),
  },
  {
    name: "wit_resources",
    metrics: { "now": "resources.memory", "cpu": "resources.cpu", "machine.now": "resources.machineLoad", "machine.diskFree": "resources.freeDisk", "disk.latest": "resources.diskFootprint", "commands.test": "commands.testTime", "commands.build": "commands.buildTime" },
    description:
      "CPU and memory of Claude Code, its MCP servers, hooks and commands, and Wit itself; the machine's load, memory and free disk; the project's disk footprint; and the time test and build commands take.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    run: (p, input, now) => {
      const last = (p.db.prepare("select max(at) as t from resource_samples").get()                        ).t ?? 0;
      if (now - last >= p.cfg.sampleSeconds * 1000) sample(p.db, p.root, now);
      diskSample(p.db, p.root, now, p.dbFile);
      return resources(p.db, scopeOf(input).range, now);
    },
  },
  {
    name: "wit_quality",
    metrics: { "ai.share": "ai.commitShare", "rework.ai.rate": "ai.rework", "efficiency.tokensPerCommit": "cost.perCommit", "efficiency.cacheHit": "tokens.cacheHitRate", "efficiency.contextPerReply": "context.size", "efficiency.cacheReadCost": "context.rereadCost", "efficiency.reported": "cost.reported", "process.compactions": "process.compactions", "process.denials": "process.denials", "process.interrupts": "process.interrupts", "process.correctionRate": "process.corrections", "process.toolErrorRate": "process.toolErrorRate", "process.hookWaitPerPrompt": "hooks.waitPerPrompt", "process.apiErrors": "process.apiErrors", "process.silentTurns": "process.silentTurns", "waiting.totalMs": "wait.total", "waiting.p50": "wait.p50", "levers.context.overCapShare": "context.over200k", "levers.ci.cost": "levers.ciWatching", "levers.hooks": "levers.hotHooks", "orchestration.mainShare": "cost.mainShare", "reviewers": "reviewers.catchRate", "tests.all.ratio": "tests.ratio", "hotspots": "quality.hotspots", "changedCoverage.lines": "coverage.changedCode", "code.hotspots": "code.hotspots", "code.complexity.over10Share": "code.complexity", "code.patchCoverage.value": "code.patchCoverage", "code.pyramid.unitShare": "code.pyramidShape" },
    description:
      "Whether AI help pays off and code stays healthy: AI co-authored share, AI lines redone within 14 days, tokens and cost per commit and line, cache hits, cost levers (context size bands, CI watching, hooks on every call), corrections, denials, compactions, tool errors, test-to-code ratio, churn hotspots and coverage of changed code; and `code`, the static code analysis (approximate, token-based): hotspots (relative churn × cyclomatic complexity), the complexity distribution and worst functions, patch coverage (null with a reason when unmeasured) and the test pyramid's layers.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    run: (p, input, now) => {
      const s = scopeOf(input);
      const q = quality(p.db, p.root, s.range, now, tasksReport(p.db, { range: s.range }, now, { limit: 0 }).totals);
      return { ...q, code: codeView(p, q.range         , now) };
    },
  },
  {
    name: "wit_codebase",
    metrics: { "key.modules": "arch.modules", "key.cycles": "arch.cycles", "key.ruleBreaks": "arch.ruleBreaks", "key.hotspots": "code.hotspots", "modules[].instability": "arch.instability", "metrics.complexity": "code.complexity", "metrics.cognitive": "code.cognitive", "metrics.nesting": "code.nesting", "metrics.maintainability": "code.maintainability", "metrics.duplication.share": "code.duplication", "metrics.size.nloc": "code.size", "metrics.coverageLines": "coverage.lines", "metrics.coverageBranches": "coverage.branches", "metrics.churnPerWeek": "code.churn", "metrics.instability": "arch.instability", "metrics.coupling.median": "arch.coupling", "metrics.changeRisk.share": "code.changeRisk", "key.hubs": "arch.hubs", "key.orphans": "arch.orphans", "key.designBreaks": "code.designBreaks", "external[].files": "arch.externals", "metrics.testedness": "tests.testedness", "metrics.cohesion.share": "code.cohesion" },
    description:
      "The codebase's structure from Wit's code scan (approximate: imports read from tokens; dynamic loading, reflection and dependency injection aren't seen): at the system level the modules (folders at a depth giving 4 to 15) with files, size, complexity, churn, coverage, hotspots, fan-in, fan-out and instability; the dependency edges weighted by imports; import cycles; breaks of the layering rules in .claude/wit.json; ranked insights (cycles, rule breaks, untested hubs, hotspots in hubs, hubs, orphans, top packages); and external packages; at the system and a folder, the Map's files: HEAD's code and config files (SQL, Dockerfiles, workflows and the like) with their blob bytes, module, the scan's figures, the AI product of the newest commit that changed each, and its flags by family (single responsibility, likely; coupling and layering, import cycles, complexity and change risk, hotspot, observed); over MCP the Map is a summary: how many files, how many flagged, each family's count and the 50 files with the most observed flags (and the entities are counted by kind), unless full is given. Give a focus to open a folder (its parts), a file (imports and importers with lines, symbols, functions, churn, coverage, Claude's reads and edits) or a function (path#name, or path#Owner.name for a method), with its file as the file level gives it. A path is a file when the scan has that file, else a folder. An unknown focus answers an empty level with a note.",
    inputSchema: {
      type: "object",
      properties: {
        level: { type: "string", enum: LEVELS, description: "system, module, file or function; default from the focus." },
        focus: { type: "string", description: "A folder, a file, a function as path#name or a method as path#Owner.name, or an entity: api: or db: alone (the endpoints' or tables' root) or followed by its display key (api:GET /users; db:<namespace>.<table>[.<column>]) (at most 400 characters, no .. part); empty for the whole system." },
        lens: { type: "string", enum: MEASURES, description: "How modules are ordered: size (default), complexity, churn or coverage (least covered first)." },
        depth: { type: "number", description: "The module folder depth (1–20); default .claude/wit.json's architecture.depth, else chosen from the tree." },
        range: scopeProps.range,
        project: scopeProps.project,
        full: { type: ["boolean", "string"], description: "true (or \"1\") for every file of the Map, the entities and their graphs over MCP too: the dashboard's read" },
      },
    },
    run: (p, input, now) => codebaseView(p, input, now),
    mcpAnswer: (a, input = {}) => (inFull(input) ? a : codebaseForMcp(a)),
  },
  {
    name: "wit_status",
    metrics: { "waiting": "status.waiting", "inFlight": "status.running", "sessions": "status.sessionsWorking", "recent": "status.finished" },
    description:
      "Where things stand right now: sessions at work and their state, what each waits on the person for (questions, plans, go-aheads, failing sign-in), background commands, agents, monitors and CI still running with when each should finish (median and 90th percentile of the same kind of work before), and what finished in the last six hours.",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p, _input, now) => status(p.db, now),
  },
  {
    name: "wit_ci",
    metrics: { "runs": "ci.runs", "medianPathMs": "ci.criticalPath", "bottlenecks": "ci.bottleneckShare", "heatmap.minutes": "ci.stageMinutes" },
    description:
      "Where CI time goes, from GitHub Actions jobs read with gh: each run's critical path (jobs and runner waits someone waited on), stages ranked by critical-path minutes a week with share and trend, a stage × day heat map, and recent runs.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    run: (p, input, now) => ciView(p.db, scopeOf(input).range, now, p.cfg.ciStages),
  },
  {
    name: "wit_improvements",
    metrics: { "backlog.ranked[].score": "improvements.score", "guardrails.ok": "guardrails.ok", "experiments": "experiments.verdict", "savings.tokens": "savings.tokens", "savings.developerHours": "savings.developerHours" },
    description:
      "The improvement backlog, each scored as minutes saved a week × confidence ÷ (effort × (1 + change risk)) and ranked, CI bottlenecks included, items breaking the small-batch rule held with why; quality guardrails (coverage and test count hold, tests not weakened in a diff); before/after experiments with adopt, reject or inconclusive; and savings in tokens and developer hours.",
    inputSchema: {
      type: "object",
      properties: {
        around: { type: "string", description: "A commit sha or ISO date to compare CI run times (or tokens) before and after." },
        workflow: { type: "string", description: "Only this workflow's runs for the comparison." },
        metric: { type: "string", enum: ["ci", "tokens"], description: "What to compare; default ci." },
        diff: { type: "string", description: "A unified diff to check for skipped tests or removed assertions." },
        declaredDuplicates: { type: "number", description: "Exact duplicate tests the change removes on purpose." },
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => improvementsView(p, input, now),
  },
  {
    name: "wit_prompts",
    metrics: { "score": "coach.promptScore", "weakest": "coach.weakestSkill", "successCheckRate": "coach.successCheckRate", "scored": "coach.calibration", "best": "coach.personalBest", "skills[skill=context].score": "coach.skillContext", "skills[skill=success].score": "coach.skillSuccess", "skills[skill=specificity].score": "coach.skillSpecificity", "skills[skill=scope].score": "coach.skillScope", "skills[skill=examples].score": "coach.skillExamples", "skills[skill=fit].score": "coach.skillFit" },
    description:
      "The Prompt Coach: how well your prompts set Claude up, scored by rules for what each prompt was for (a 14-day score, calibrating until 10 prompts), six skills with mastery levels, up to three suggested habits with a before/after from your own history (the first is the week's focus), what prompts cost (median and top tenth), the prompt timeline with a strength, a gap and a minimal rewrite each, a weekly recap and milestones. Give session and at for one prompt in full, with why it cost what it did.",
    inputSchema: {
      type: "object",
      properties: {
        session: { type: "string", description: "With at: one prompt in full." },
        at: { type: "number", description: "The prompt's time (ms), with session." },
        limit: { type: "number", description: "How many recent prompts to list; default 40, at most 200." },
        range: { type: "string", enum: RANGES, description: "Narrows the prompt list, the cost median and top tenth, and the cost sizes; the score keeps its 14 days." },
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => {
      const { fill, standing } = coachContext(p, now);
      return coachReport(p.db, now, input, fill, { standing });
    },
  },
  {
    name: "wit_model_fit",
    metrics: { "score": "model.fit", "avoidable": "model.avoidable", "counts.under": "model.underpowered", "top[].demand": "model.demand" },
    description:
      "Model fit: whether each prompt ran on the right model for how demanding it turned out to be (Light, Moderate, Heavy, Deep, mostly from files edited, tool calls, failures, test runs and agents). A 14-day score weighted by cost, avoidable spend with the most overpowered prompts, underpowered prompts with their evidence, a routing playbook (which model for which kind of task, from your own history), whether each agent type's model fits its work, and patterns worth changing. Give session and at for one prompt's verdict.",
    inputSchema: {
      type: "object",
      properties: {
        session: { type: "string", description: "With at: one prompt's verdict." },
        at: { type: "number", description: "The prompt's time (ms), with session." },
        project: scopeProps.project,
      },
    },
    run: (p, input, now) => {
      const judged = judgedTasks(p, now);
      const one = typeof input.session === "string" && input.at != null ? judged.find((j) => j.task.session === input.session && j.task.at === Number(input.at)) : undefined;
      return { ...modelFit(p, now), cuts: modelCuts(p.db), selected: one ? { prompt: one.task.prompt, kind: one.kind, ...one.fit, agents: one.agents } : null };
    },
  },
  {
    name: "wit_model_feedback",
    write: true,
    description: "Marks a prompt's model-fit verdict as wrong: the demand boundary it sat on moves (an overpowered call marked wrong makes tasks like it read as harder), within bounds.",
    inputSchema: {
      type: "object",
      properties: { session: { type: "string" }, at: { type: "number" }, project: scopeProps.project },
      required: ["session", "at"],
    },
    run: (p, input, now) => {
      const one = judgedTasks(p, now).find((j) => j.task.session === input.session && j.task.at === Number(input.at));
      if (!one || one.fit.verdict === "unknown") throw new Error("No judged prompt there.");
      return modelFeedback(p.db, one.fit.demand, one.fit.verdict, now);
    },
  },
  {
    name: "wit_router",
    metrics: { "would.b.week": "router.wouldSave", "real.saved": "router.saved", "quality.avg": "router.score", "quality.followed": "router.followed" },
    description:
      "The model router (opt-in): what every past prompt would have cost had today's router handled it (router only, or with the session on Sonnet), what routing really saved, each real reroute scored by what happened next, what the router is learning, and what to do next ranked by value per minute. Read-only; turning the router on or off is only from the dashboard or `wit router`.",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p, _input, now) => routerReport(routerInput(p.db, now)),
  },
  {
    name: "wit_router_toggle",
    write: true,
    mcp: false,
    description: "Turns the model router on or off. On installs its hook into your Claude Code settings (backed up first); off removes its flag so it does nothing.",
    inputSchema: { type: "object", properties: { on: { type: "boolean" }, project: scopeProps.project }, required: ["on"] },
    run: (_p, input, now) => setRouter(input.on === true, now),
  },
  {
    name: "wit_router_tune",
    write: true,
    mcp: false,
    description: "Lets the router learn from your overrides and from poorly scored reroutes: updates its precedents and confidence threshold.",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p, _input, now) => {
      const r = routerReport(routerInput(p.db, now));
      writeTuning(r.tuning, r.tuning.notes, now);
      return { min_conf: r.tuning.min_conf, examples: r.tuning.examples.length, notes: r.tuning.notes };
    },
  },
  {
    name: "wit_practices",
    metrics: { on: "practices.on", adherence: "practices.adherence", "gain.usd": "practices.gain", "items.on": "practices.itemsOn", "verified.share": "tasks.verified" },
    description:
      "The working practices (TDD, coverage, testing pyramid, SOLID, requirements, research, plan, mockup, parallel work) and the router: each one's switch, how well tasks followed it, and with-versus-without contrast on its measure, cost, time, corrections and rework, with a verdict and what it saved in the range (default 30d) once the difference is proven; `verified`, the share (0–1) of fix and feature tasks that changed source with a passing run after their last source edit; `rate`, your hourly rate; and `tools`: which hooks, skills and agents carry each practice, what their waits cost at your rate against the time it saved, every tool with its runs, p95, blocks, status and why it needs a look, and the practices that need one.",
    inputSchema: { type: "object", properties: { range: scopeProps.range, project: scopeProps.project } },
    run: (p, input, now) => practicesPage(p, input.range === undefined ? "30d" : scopeOf(input).range, now, isEnabled()),
  },
  {
    name: "wit_item_toggle",
    write: true,
    mcp: false,
    description: "Switches one hook, skill or agent of Wit's or this project's on or off for the project (never one set in your home folder): a deny rule in .claude/settings.json, a hook moved into .claude/wit-disabled-hooks.json, or one of Wit's hooks listed in .claude/wit.json. Backed up first; `expect` is the hash the view showed.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, on: { type: "boolean" }, expect: { type: "string" }, project: scopeProps.project }, required: ["id", "on"] },
    run: (p, input, now) => toggleOne(p, String(input.id), input.on === true, now, typeof input.expect === "string" ? input.expect : undefined),
  },
  {
    name: "wit_practice_toggle",
    write: true,
    mcp: false,
    description: "Switches one working practice on or off. While on, its rule is added to your prompts, except in about one session in five that is held out to measure it.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, on: { type: "boolean" }, project: scopeProps.project }, required: ["id", "on"] },
    run: (_p, input, now) => setPractice(String(input.id), input.on === true, now),
  },
  {
    name: "wit_practices_all",
    write: true,
    mcp: false,
    description: "Switches every working practice, the model router included, on or off in one go.",
    inputSchema: { type: "object", properties: { on: { type: "boolean" }, project: scopeProps.project }, required: ["on"] },
    run: (_p, input, now) => setAllPractices(input.on === true, now),
  },
  {
    name: "wit_practice_score",
    write: true,
    mcp: false,
    description: "Asks Claude (Sonnet, through your own claude CLI login) to score the SOLID design of a sample of recent coding tasks without being told which had the practice. Spends tokens and sends code to Claude: only when asked.",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p, _input, now) => judgeSolid(p.db, now, p.root, undefined, slug(p.root)),
  },
  {
    name: "wit_actions",
    description:
      "What to do next: each finding as an Action with what to do, why (the evidence), its impact ($/week or prompt-score points) and confidence, how (apply a shown config diff, copy a snippet, or practise a tip), the metric that should move, and its status (suggested, applied, measuring, worked, didn't help, dismissed). Applying is only from the dashboard or `wit apply`, never over MCP.",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p, _input, now) => actionsView(p, now),
  },
  {
    name: "wit_action_apply",
    write: true,
    mcp: false,
    description: "Applies one Action's change to a Claude config file (project or user agents, settings.json, CLAUDE.md), backing the file up first. `expect` is the hash of the file as the diff showed it.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, expect: { type: "string" }, project: scopeProps.project }, required: ["id"] },
    run: (p, input, now) => applyOne(p, String(input.id), now, typeof input.expect === "string" ? input.expect : undefined),
  },
  {
    name: "wit_action_undo",
    write: true,
    mcp: false,
    description: "Undoes an applied Action: restores the file's exact bytes from Wit's backup (or removes a file Wit created).",
    inputSchema: { type: "object", properties: { id: { type: "string" }, project: scopeProps.project }, required: ["id"] },
    run: (p, input, now) => undoOne(p, String(input.id), now),
  },
  {
    name: "wit_action_dismiss",
    write: true,
    mcp: false,
    description: "Dismisses an Action with a reason: it is hidden, and its kind ranks lower from now on.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, reason: { type: "string" }, project: scopeProps.project }, required: ["id"] },
    run: (p, input, now) => {
      const a = find(p, String(input.id), now);
      saveActions(p, dismiss(actionState(p), a, typeof input.reason === "string" ? input.reason : "", now));
      return { id: a.id, status: "dismissed" };
    },
  },
  {
    name: "wit_prompt_judge",
    write: true,
    description:
      "Asks Claude (Haiku, through your own claude CLI login) to score one prompt against a fixed rubric and write a better version. Spends tokens: only when asked. Cached for 24 hours.",
    inputSchema: {
      type: "object",
      properties: { session: { type: "string" }, at: { type: "number" }, project: scopeProps.project },
      required: ["session", "at"],
    },
    run: (p, input, now) => judge(p.db, String(input.session), Number(input.at), now, slug(p.root)),
  },
  {
    name: "wit_prompt_feedback",
    write: true,
    description: "Marks a prompt's coaching tip as wrong: that skill counts a little less from now on, and the tip is dismissed.",
    inputSchema: {
      type: "object",
      properties: { session: { type: "string" }, at: { type: "number" }, skill: { type: "string" }, project: scopeProps.project },
      required: ["session", "at", "skill"],
    },
    run: (p, input, now) => feedback(p.db, String(input.session), Number(input.at), String(input.skill), now),
  },
  {
    name: "wit_prompts_reset",
    write: true,
    mcp: false,
    description: "Starts the Coach fresh for this project: deletes every prompt score, the Coach's tuning and (unless forget is false) the stored text of every prompt so far; files of a damaged store that Wit set aside may still hold some, and the answer names them (setAside, note). Can't be undone.",
    inputSchema: {
      type: "object",
      properties: { forget: { type: "boolean", description: "Also forget past prompts' text; default true." }, project: scopeProps.project },
    },
    run: (p, input, now) => startFresh(p, now, input.forget !== false && input.forget !== "false"),
  },
  {
    name: "wit_definitions",
    description:
      "What every number Wit shows means: name, plain-language definition, formula, data source, unit, which way is better, good/bad bands, related metrics and dashboard view (and, on Code, the View: pic tests or delivery, else the Map; on Practices, pic tools, products or machine, else By practice). Give an id (e.g. tokens.cacheHitRate) for one metric and its related ones, or a view (overview, code, cost, practices, coach, improvements; quality is an alias for the metrics on Code › Tests, flow for those on Code › Delivery, setup for those on Practices' Tools, Products and Machine, discover for Improvements').",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "One metric id, e.g. ci.medianRun." },
        view: { type: "string", enum: ["overview", "flow", "code", "cost", "practices", "coach", "improvements", "discover", "quality", "setup"], description: "Only this view's metrics; quality: the Tests View's, as the Quality tab was; flow: the Delivery View's, as the Flow tab was; setup: Practices' Tools, Products and Machine Views', as Setup's were; discover: Improvements', as Discover's are there now." },
      },
    },
    run: (_p, input) => definitionsView(input),
  },
  {
    name: "wit_inventory",
    description:
      "What the project has set up: hook scripts and their events, rules, skills with their sizes, agents, and where each is defined (project, user, plugin).",
    inputSchema: { type: "object", properties: { project: scopeProps.project } },
    run: (p) => ({ root: p.root, ...p.def }),
  },
  ...MORE_TOOLS,
  ...discoverTools(),
  ...EVOLUTION_TOOLS,
  ...MUTE_TOOLS,
  ...REPLAY_TOOLS,
];

/**
 * Brings the project's store up to date, then answers one question. `sdlcNow` and `sdlcMinMs` are the
 * SDLC sources' read throttle's clock and window (Date.now() and 15 s when none): a server passes its own.
 */
export function answer(
  name        ,
  input                          = {},
  opts                                                                        = {},
) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  const root = typeof input.project === "string" && input.project ? input.project : opts.root;
  if (name === "wit_definitions") return tool.run(null         , input, Date.now());
  if (name === "wit_projects") return tool.run(null         , input, Date.now());
  // Every other tool reads a project: one that isn't an existing absolute folder is refused before a store is opened for it.
  if (badProject(input.project)) throw new Error(`Invalid: ${BAD_PROJECT}`);
  const p = project(root);
  const ask = () => {
    refresh(p);
    refreshSdlc(p, opts.sdlcNow, opts.sdlcMinMs);
    return tool.run(p, input, opts.now ?? Date.now());
  };
  // A change is never run twice: the next read that meets the damage mends the store.
  return tool.write ? ask() : mending(p, ask);
}
