// Untrusted strings (prompts, file and branch names, commands, registry listings, errors) reach the
// page only as text: escaped into markup or set as textContent, never as markup of their own (PKG-10).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { savePrompt } from "../src/analyze/coach.ts";
import { DEFINITIONS } from "../src/core/definitions.ts";
import * as lens from "../web/src/lens.js";
import * as nav from "../web/src/nav.js";
import * as views from "../web/src/views.js";
import * as delivery from "../web/src/code/delivery.js";

const DAY = 86_400_000;
const NOW = Date.now();
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-untrusted-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  delete process.env.CLAUDE_PROJECT_DIR;
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

const BAD = '"><img src=x onerror=alert(1)>';
/** Fields whose value picks from Wit's own fixed words (a status, a kind): poisoning them only tests the fallbacks. */
const FIXED = new Set(["kind", "status", "verdict", "unit", "band", "intent", "level", "scope", "outcome", "direction", "mode", "grade", "family", "product", "category", "tier", "period", "demand", "per", "state", "type", "gap", "skill", "trend", "effort", "risk", "area", "shape", "day", "weekOf", "at", "sort", "grouping", "id"]);
const poison = (v: unknown, key = ""): unknown => {
  if (typeof v === "string") return FIXED.has(key) ? v : `${v}${BAD}`;
  if (Array.isArray(v)) return v.map((x) => poison(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x, k)]));
  return v;
};

function seeded() {
  const root = join(tmp, "app");
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { pg: "1", react: "1" } }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const p = project(root, { db: ":memory:", projectsDir: join(tmp, "none") });
  const run = p.db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (let d = 1; d <= 12; d++) {
    const s = `s${d}`, t = NOW - d * DAY;
    savePrompt(p.db, s, t, d % 2 ? `Fix <b>the</b> crash in src/a${d}.ts; done when npm test passes` : "fix it <script>");
    p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, 'claude-sonnet-4-5', 900, 90, 9000)").run(s, `${s}m`, t + 1000);
    run.run(`${s}t`, "tool", "Bash", "npm test <x>", s, t + 1100, 30, d % 4 ? "ok" : "error", "npm test <x>");
    run.run(`${s}h`, "hook", "guard<x>", "PreToolUse", s, t + 1200, 12, d % 3 ? "ok" : "block", null);
    run.run(`${s}k`, "skill", "tdd<x>", null, s, t + 1300, null, "ok", null);
    run.run(`${s}g`, "agent", "scout<x>", null, s, t + 1400, 900, "ok", null);
  }
  return p;
}

// @req PKG-10
test("every view renders poisoned strings from every tool as text, never as markup", () => {
  const p = seeded();
  const data: Record<string, unknown> = {};
  for (const t of TOOLS.filter((t) => !t.write)) {
    try {
      // The briefing as the dashboard reads it: in full (its rules and stages are only in that).
      data[t.name] = poison(t.run(p, t.name === "wit_compare" ? { mode: "tool" } : t.name === "wit_briefing" ? { full: true } : {}, NOW));
    } catch {
      /* a tool that needs more input than this; the others cover its renderer */
    }
  }
  const outputs: [string, string][] = [];
  const add = (name: string, f: () => unknown) => {
    let html: unknown;
    try {
      html = f();
    } catch (e) {
      throw new Error(`${name}: ${(e as Error).message}`);
    }
    if (typeof html === "string") outputs.push([name, html]);
  };
  const d = data as Record<string, any>;
  for (const v of nav.VIEWS) add(`summary:${v.key}`, () => nav.renderSummary(v.key, d, DEFINITIONS as any[], { details: true, metric: null, discover: { dismissed: [], now: NOW } }));
  const pairs: [string, () => unknown][] = [
    ["products", () => lens.renderProducts(d.wit_products)],
    ["changes", () => lens.renderChanges(d.wit_what_changed)],
    ["trials", () => lens.renderTrials(d.wit_discover.trials)],
    ["needs", () => lens.renderNeeds(d.wit_discover.needs)],
    ["bench", () => lens.renderBench(d.wit_bench)],
    ["compare", () => lens.renderCompare(d.wit_compare, { tools: d.wit_compare.tools })],
    ["switcher", () => lens.renderSwitcher(d.wit_project_choices)],
    ["improvements", () => nav.renderImprovements(d.wit_improvements)],
    ["actions", () => nav.renderActions(d.wit_actions)],
    ["glossary", () => nav.renderGlossary(poison(DEFINITIONS))],
    ["health", () => views.renderHealth(d.wit_health)],
    ["ci", () => views.renderCi(d.wit_ci)],
    ["delivery", () => delivery.renderDelivery({ wit_dora: d.wit_dora, wit_ci: d.wit_ci, wit_quality: d.wit_quality }, "")],
    ["tests", () => views.renderTests(d.wit_tests)],
    ["tokens", () => views.renderTokens(d.wit_tasks)],
    ["ranking", () => lens.renderRanking(d.wit_products, NOW)],
    ["ai", () => views.renderAI(d.wit_quality, d.wit_tasks)],
    ["status", () => views.renderStatus(d.wit_status, NOW)],
    ["quality", () => views.renderQuality(d.wit_quality)],
    ["churn", () => views.renderChurnHotspots(d.wit_quality)],
    ["resources", () => views.renderResources(d.wit_resources)],
    ["agentFit", () => views.renderAgentFit(d.wit_model_fit)],
    ["coach", () => views.renderCoach(d.wit_prompts, { now: NOW, selected: (poison(TOOLS.find((t) => t.name === "wit_prompts")!.run(p, { session: "s1", at: NOW - DAY }, NOW)) as any).selected })],
    ["router", () => views.renderRouter(d.wit_router)],
    ["practices", () => views.renderPractices(d.wit_practices, { routerData: d.wit_router, routerHtml: views.renderRouter(d.wit_router) })],
  ];
  for (const [name, f] of pairs) add(name, f);
  assert.ok(outputs.length >= 30, `rendered ${outputs.length} views`);
  const leaks = outputs.filter(([, html]) => /<img|<script|<b>the/i.test(html)).map(([name, html]) => `${name}: …${html.slice(Math.max(0, html.search(/<img|<script|<b>the/i) - 80), html.search(/<img|<script|<b>the/i) + 40)}…`);
  assert.deepEqual(leaks, [], "untrusted text became markup");
  assert.ok(outputs.some(([, html]) => html.includes("&lt;img src=x onerror=alert(1)&gt;")), "the poison reached the page, as text");
});

// @req PKG-10
test("the page script sets untrusted text with textContent or esc(), and never with insertAdjacentHTML, outerHTML or document.write", () => {
  const dir = join(import.meta.dirname, "..", "web", "src");
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((x) => /\.(js|html)$/.test(x));
  assert.ok(files.some((f) => f.startsWith("history/")) && files.some((f) => f.startsWith("code/")), "every folder of the page script, not only the top");
  for (const f of files) {
    const src = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(src, /insertAdjacentHTML|\.outerHTML\s*=|document\.write\(/, f);
  }
});
