/**
 * `wit export` (SNAP-1..5): one offline HTML page, the dashboard with this project's answers
 * embedded (for 7, 30 and 90 days, with bench rounds and Compare for the top products and tools), to keep or share. Your home folder is shown as `~`; prompt text is left out unless you
 * pass `--with-prompts`. The page needs no server: its views read the embedded answers.
 *
 * History (SNAP-5) is asked outside the `{}` loop, by `evolutionSnapshot`: a range (the default, or
 * `--from`/`--to`) filled first within a time cap, then its page, frames, each step's state and the
 * L0–L2 focus keys, each under `snapshotKey` from its resolved inputs; the authors tool (PRIV-8) only
 * with `--with-authors`, and `wit_replay_status` (PRAC-31) never.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { TOOLS } from "./api.js";
import { AUTHORS_MAX } from "./evolution.js";
import { HIDDEN, tildeHome, withoutPrompts } from "../core/privacy.js";
import { exportedBlame,                                    toMarkdown } from "../analyze/history/markdown.js";

/** Tools answered for the snapshot: every read-only one the dashboard reads, with its defaults. */
export const SNAPSHOT_TOOLS = [
  "wit_definitions", "wit_inventory", "wit_overview", "wit_live", "wit_coverage", "wit_tokens", "wit_health", "wit_dora", "wit_tests", "wit_tasks",
  "wit_resources", "wit_quality", "wit_status", "wit_ci", "wit_improvements", "wit_prompts", "wit_model_fit", "wit_router", "wit_practices", "wit_actions",
  "wit_products", "wit_targets", "wit_budget", "wit_timeline", "wit_what_changed", "wit_discover", "wit_compare", "wit_bench",
  "wit_overhead", "wit_codebase", "wit_briefing",
];
/** Tools whose answers follow the range: kept for 7, 30 and 90 days (SNAP-4). */
export const RANGED_TOOLS = ["wit_briefing", "wit_overview", "wit_tokens", "wit_tasks", "wit_prompts", "wit_discover", "wit_products", "wit_budget", "wit_compare"];
const SNAP_RANGES                     = [["7d", 7], ["30d", 30], ["90d", 90]];
const DAYS_RANGE                         = { 7: "7d", 30: "30d", 90: "90d" };
/** How many of Compare's tools, by evidence, a snapshot compares with and without. */
const TOP_TOOLS = 3;

/**
 * The key an answer is kept under, the same as the page's own (web/src/lens.js): the tool, then
 * Compare's question, then the range unless it is the default 7 days. One without a range has one.
 */
export function snapshotKey(tool        , input                         )         {
  if (tool === "wit_evolution_authors") return tool;
  if (EVOLUTION_KEYED.includes(tool)) return evolutionKey(tool, input);
  if (tool === "wit_items") return `wit_items?kind=${input.kind ?? "hook"}`;
  if (!RANGED_TOOLS.includes(tool)) return tool;
  const q = tool !== "wit_compare" ? "" : input.at ? `?at=${input.at}` : input.mode === "tool" || input.tool ? `?tool=${input.tool ?? ""}` : input.a || input.b ? `?a=${input.a ?? ""}&b=${input.b ?? ""}` : "";
  const range = (input.range                      ) ?? (input.days === undefined ? "7d" : (DAYS_RANGE[Number(input.days)] ?? `${input.days}d`));
  return `${tool}${q}${range === "7d" ? "" : `@${range}`}`;
}

/** History's tools a snapshot keys by their resolved inputs (SNAP-5); the authors tool has one answer. */
const EVOLUTION_KEYED = ["wit_evolution", "wit_evolution_page", "wit_evolution_frames"];
const DETAIL_DEFAULT                         = { wit_evolution: "compact", wit_evolution_page: "page" };
/** A History answer's key: the tool, its range's SHAs, then (but for the frames) its detail, `at` and `focus`. */
function evolutionKey(tool        , input                         )         {
  const range = `${tool}?from=${input.from ?? ""}&to=${input.to ?? ""}`;
  if (tool === "wit_evolution_frames") return range;
  const enc = (v         ) => encodeURIComponent(String(v));
  return `${range}&detail=${input.detail || DETAIL_DEFAULT[tool]}${input.at ? `&at=${enc(input.at)}` : ""}${input.focus ? `&focus=${enc(input.focus)}` : ""}`;
}

/** wit_items answers one kind at a time. */
const ITEM_KINDS = ["hook", "rule", "skill", "agent", "tool"];
// Shared with History's Markdown, from the one place they live.
export { exportedBlame, HIDDEN, tildeHome, withoutPrompts };

                                                                     
/** What a snapshot asks History for: the range (default the default range), authors, and the fill before it, with its time cap. */
                           
                
              
                        
                                                                                      
                     
                                                                                     
                             
                 
                     
                                       
  
/** What WIT_SNAPSHOT says of History: the default range's refs, and the reading state when the cap passed first. */
                                                                                                                                            

/** The most bytes of History answers before the focus keys stop (the range's own are always kept). */
export const EVOLUTION_MAX = 4 * 1024 * 1024;
/** How long an export waits for its range's fill. */
export const HISTORY_CAP_MS = 120_000;

                                                                                                                                                                                                                                                                                                                          
const bytesOf = (v         ) => Buffer.byteLength(String(JSON.stringify(v)));

/**
 * The page answer for the range asked (the default when none), its fill run while `fill` is given, the
 * range isn't read yet and the cap hasn't passed, with each step's percent to `progress`; History
 * that can't be read (ready false with no retry: an empty repo, a failed fill) is answered at once,
 * and one being rebuilt (ready false with a retry) is filled like one being read.
 */
export async function filledPage(ask     , opts              = {})                                      {
  const asked = { ...(opts.from ? { from: opts.from } : {}), ...(opts.to ? { to: opts.to } : {}) };
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.capMs ?? HISTORY_CAP_MS);
  let page = (await ask("wit_evolution_page", asked))        ;
  while (!blockedPage(page) && page.readiness !== "complete" && opts.fill && now() < deadline) {
    opts.progress?.(percent(page));
    await opts.fill();
    page = (await ask("wit_evolution_page", asked))        ;
  }
  return page;
}
/** History that can't be read, and won't be by waiting: ready false with no retry. */
const blockedPage = (e      ) => e.ready === false && e.retry_after_s == null;
/** Of a page not read in full, how much History has read: its horizon's percent. */
export const percent = (e      ) => (e.horizon?.total ? Math.floor((100 * e.horizon.filled) / e.horizon.total) : 0);

/**
 * History's answers for a snapshot (SNAP-5): the page for the range asked (the default when none),
 * after filling it while `fill` is given and the cap hasn't passed; then, under its echoed SHAs, the
 * compact answer, Markdown, the small multiples, the frames, the state at B and at each frame's
 * commit, the authors of those commits with `withAuthors`, and the focus keys (each L1 module's state
 * and Seesoft, then each of its files' Seesoft) until EVOLUTION_MAX. Bounded blame reads as an
 * export's. History that can't be read keeps its page under the tool's name; one still being read
 * when the cap passes keeps nothing but its percent.
 */
export async function evolutionSnapshot(ask     , opts              = {})                                                                     {
  const first = await filledPage(ask, opts);
  if (blockedPage(first)) return { answers: { wit_evolution_page: first }, meta: { refs: {}, history: null } };
  if (first.readiness !== "complete") return { answers: {}, meta: { refs: {}, history: { reading: percent(first) } } };
  const range = first.range ;
  const base = { from: range.from .sha, to: range.to .sha };
  const A = range.from .tag ?? range.from .sha.slice(0, 7);
  const answers                          = {};
  let bytes = 0;
  const put = (name        , input                         , v         ) => {
    const a = exportedBlame(v, A);
    answers[snapshotKey(name, input)] = a;
    bytes += bytesOf(a);
    return a                       ;
  };
  const one = async (name        , input                         ) => {
    try {
      return put(name, input, await ask(name, input));
    } catch (e) {
      return put(name, input, { error: (e         ).message });
    }
  };
  put("wit_evolution_page", base, first);
  await one("wit_evolution", base);
  for (const detail of ["markdown", "multiples"]) await one("wit_evolution_page", { ...base, detail });
  const shas           = (await one("wit_evolution_frames", base)).frames?.sha ?? [];
  await one("wit_evolution", { ...base, detail: "state" });
  for (const at of shas) await one("wit_evolution", { ...base, detail: "state", at });
  if (opts.withAuthors && shas.length) await one("wit_evolution_authors", { shas: shas.slice(0, AUTHORS_MAX).join(",") });
  // The focus keys: L1 (each module's state and Seesoft), then L2 (each of their files' Seesoft), while under the cap.
  const files           = [];
  for (const focus of opts.focuses ?? []) {
    if (bytes > EVOLUTION_MAX) break;
    await one("wit_evolution", { ...base, detail: "state", focus });
    const s = await one("wit_evolution_page", { ...base, detail: "seesoft", focus });
    files.push(...((s.seesoft?.files ?? [])                      ).map((f) => f.path));
  }
  for (const focus of files) {
    if (bytes > EVOLUTION_MAX) break;
    await one("wit_evolution_page", { ...base, detail: "seesoft", focus });
  }
  return { answers, meta: { refs: { default: { ...base, label: range.label ?? null } }, history: null } };
}

/**
 * `wit export --md` (SNAP-6): the page's summary as an export's Markdown, "History was still being
 * read: k%" first when the cap passed before the range was read; History that can't be read says why.
 */
export function exportMarkdown(page      , ex                                               = {})         {
  const reading = page.readiness === "complete" || blockedPage(page) ? null : percent(page);
  if (page.summary) return toMarkdown(page.summary, undefined, { ...ex, exported: true, reading });
  return blockedPage(page) ? `History has nothing to show: ${page.reason}\n` : `History was still being read: ${reading}%\n`;
}

/** What a waiting session asks, left out of a briefing's critical items (its title names the session, not the ask). */
export function briefingWithoutAsks(v         )          {
  const b = v                                                 ;
  if (!Array.isArray(b.items)) return v;
  return { ...b, items: b.items.map((x) => (x.rule === "waiting" ? { ...x, why: "a session asks you" } : x)) };
}

/**
 * `wit export --md`: the range filled as a snapshot's is, then its summary as exportMarkdown writes it,
 * each flag's commit with its author (`withAuthors`, from the authors tool) and its prompt excerpt
 * (`withPrompts`, from `excerpt`); and the range's label for the CLI to name.
 */
export async function markdownExport(ask     , opts                                                                                  )                                         {
  const page = await filledPage(ask, opts);
  const summary = page.summary                       ;
  // Each flag's commit and each by-file change's (API, Data, Infra).
  const flagged = (summary?.findings ?? []).flatMap((f) => (f.commit ? [f.commit.sha] : []));
  const commits = [...new Set([...flagged, ...(summary?.sections ?? []).flatMap((s) => (s.files ?? []).map((f) => f.sha))])];
  const by12 = (m                               ) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.slice(0, 12), v]));
  const authors                                = {};
  // The authors tool takes at most AUTHORS_MAX SHAs an ask.
  for (let i = 0; opts.withAuthors && i < commits.length; i += AUTHORS_MAX)
    Object.assign(authors, ((await ask("wit_evolution_authors", { shas: commits.slice(i, i + AUTHORS_MAX).join(",") }))                                              ).authors);
  const excerpts = opts.withPrompts ? Object.fromEntries(commits.map((c) => [c, opts.excerpt(c)])) : {};
  return { md: exportMarkdown(page, { authors: by12(authors), excerpts: by12(excerpts) }), label: page.range?.label ?? "(not read yet)" };
}

/** What `wit export` says of History: the range it holds, or that it was still being read. */
export const historyNote = (m               ) => (m.history ? `, History still being read (${m.history.reading}%)` : m.refs.default ? `, with History ${m.refs.default.label}` : "");

/** The refs map's tags (SNAP-5): each tag's commit (an annotated tag's peeled), none when git couldn't read them. */
export const tagRefs = (refs                                                                         ) => Object.fromEntries((refs?.tags ?? []).map((t) => [t.name, t.peeled ?? t.sha]));

/** The modules the codebase answer names at the system level: History's L1 focus keys. */
const modulesOf = (v         ) => ((v                                    ).modules ?? []).map((m) => m.path).filter(Boolean);

/**
 * Every snapshot answer, by tool (wit_items by `wit_items?kind=…`), a tool that fails keeping its error;
 * and, beside them, History's meta (its refs and reading state) for exportPage and historyNote.
 */
export async function snapshot(ask     , opts                                          = {})                                                                     {
  const out                          = {};
  const one = async (key        , name        , input                         ) => {
    try {
      const a = await ask(name, input);
      out[key] = opts.withPrompts ? a : withoutPrompts(name === "wit_briefing" ? briefingWithoutAsks(a) : a);
    } catch (e) {
      out[key] = { error: (e         ).message };
    }
  };
  // The page reads the briefing in full (every item, past the 8 KB cut MCP keeps to).
  const ask1 = (name        , input                         ) => one(snapshotKey(name, input), name, name === "wit_briefing" ? { ...input, full: "1" } : input);
  for (const name of SNAPSHOT_TOOLS.filter((n) => TOOLS.some((t) => t.name === n))) await ask1(name, RANGED_TOOLS.includes(name) ? { range: "7d", days: 7 } : {});
  for (const kind of ITEM_KINDS) await ask1("wit_items", { kind });
  // The same answers over 30 and 90 days, and Compare's tool mode with its top tools for each range (SNAP-4).
  for (const [range, days] of SNAP_RANGES) {
    if (range !== "7d") for (const name of RANGED_TOOLS) await ask1(name, { range, days });
    await ask1("wit_compare", { days, mode: "tool" });
    const tools = (out[snapshotKey("wit_compare", { days, mode: "tool" })]                                ).tools ?? [];
    for (const t of tools.slice(0, TOP_TOOLS)) await ask1("wit_compare", { days, mode: "tool", tool: t.id });
  }
  // History, outside the {} loop (SNAP-5), its L1 focus keys the codebase's modules.
  const evo = await evolutionSnapshot(ask, { ...opts, focuses: modulesOf(out.wit_codebase) });
  for (const [k, v] of Object.entries(evo.answers)) out[k] = opts.withPrompts ? v : withoutPrompts(v);
  return { answers: out, meta: evo.meta };
}

/**
 * The offline page: the dashboard with the answers embedded before its own script runs; History's meta
 * (SNAP-5, `evolution`) gives the refs map the page resolves through, and its reading state.
 */
export function exportPage(data                         , meta                                                                                                      , page = readFileSync(join(import.meta.dirname, "..", "..", "web", "dashboard.html"), "utf8"), home = homedir())         {
  const { evolution = { refs: {}, history: null }, ...told } = meta;
  const answers = { wit_projects: [{ root: meta.project, sessions: 0, lastAt: meta.at }], ...data };
  const json = tildeHome(JSON.stringify({ ...told, refs: { ...meta.refs, ...evolution.refs }, history: evolution.history, answers }), home).replace(/</g, "\\u003c");
  const tag = `<script>window.WIT_SNAPSHOT = ${json};</script>`;
  return page.includes("</head>") ? page.replace("</head>", () => `${tag}\n</head>`) : `${tag}\n${page}`;
}
