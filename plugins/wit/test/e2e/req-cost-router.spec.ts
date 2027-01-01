/**
 * The model router (ROUTE-6..8, ROUTE-10), in headless Chrome on a frozen store: the rich cost
 * sessions (req-cost-seed.ts) plus an Opus session whose ten summaries the router sent to Haiku (its
 * decision log in Wit's data home): two corrected next, two followed by a Haiku agent, the rest
 * ignored; beside them an override and a system message kept on the main model. The Practices view's
 * Router card (its switch, what it would have saved, the lists, the record and every prompt), what
 * it learns, and its read and write tools over the local HTTP API. Skips with a message when no
 * Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-router
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, request } from "@playwright/test";
import { countOf, fmtMoney, fmtNum } from "../../web/src/format.js";
import { routerBuckets } from "../../web/src/views.js";
import { apiQuiet, NOW, settle, uiTest, type Page } from "./fixtures.ts";
import { answers, kpi, rowsOf, sectionOf, squash, view } from "./req-cost-helpers.ts";
import { HAIKU, OPUS, PAY1, HEAVY, FAM, UNK, promptTimes, projectsDir, richSessions, writeSession, type Session } from "./req-cost-seed.ts";

const MODULES = ["logging", "metrics", "config", "router", "cache", "queue", "auth", "cli", "store", "parser"];
const summary = (m: string) => `summarize the ${m} module`;
/** Ten summaries on Opus: the first two corrected next, the next two handed to a Haiku agent. */
const RT: Session = {
  id: "rt",
  branch: "main",
  start: NOW - 6 * 3_600_000,
  turns: MODULES.flatMap((m, i) => [
    { prompt: summary(m), replies: [{ model: OPUS, in: 3000, out: 800, read: 40_000, ...(i === 2 || i === 3 ? { tools: [{ name: "Task", input: { subagent_type: "scout", description: "read", prompt: "read it" }, agent: `h${i}` }] } : { text: "Summary." }) }] },
    ...(i < 2 ? [{ prompt: `no, the other ${m} module`, replies: [{ model: OPUS, in: 1000, out: 300, read: 41_000, text: "That one." }] }] : []),
  ]),
  agents: [2, 3].map((i) => ({ id: `h${i}`, type: "scout", replies: [{ model: HAIKU, in: 2000, out: 400, read: 5000, text: "Read." }] })),
};
const OVERRIDE = "!sonnet refactor the parser module carefully";

const test = uiTest("wit-req-router", {
  extra: (root, tmp) => {
    richSessions(root, tmp, [PAY1, HEAVY, FAM, UNK]);
    writeSession(projectsDir(root, tmp), root, RT);
    const times = promptTimes(RT);
    const lines = RT.turns.flatMap((t, i) => (MODULES.some((m) => t.prompt === summary(m)) ? [{ ts: new Date(times[i]!).toISOString(), source: "llm", route: "haiku", prompt: t.prompt, confidence: 0.8, reason: "a summary", ms: 3000 }] : []));
    lines.push({ ts: new Date(NOW - 5 * 3_600_000).toISOString(), source: "template", route: "main", prompt: "<task-notification> done", confidence: 1, reason: "", ms: 0 });
    lines.push({ ts: new Date(NOW - 5 * 3_600_000).toISOString(), source: "override", route: "sonnet", prompt: OVERRIDE, confidence: 1, reason: "", ms: 0 });
    mkdirSync(join(tmp, "data", "router"), { recursive: true });
    writeFileSync(join(tmp, "data", "router", "route.jsonl"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  },
});

type Router = {
  enabled: boolean; prompts: number; spend: number;
  would: Record<"a" | "b", { all: number; week: number }>;
  real: { saved: number; rerouted: number };
  quality: { n: number; avg: number | null; good: number; mixed: number; poor: number; followed: number };
  days: { day: string; spend: number; a: number; b: number }[];
  record: { at: number; text: string; routedTo: string; wouldHave: string; source: string; score: number; grade: string; notes: string[] }[];
  rows: { at: number; text: string; model: string | null; actual: number; route: string; source: string; estA: number; estB: number; saveA: number; saveB: number }[];
  levers: { title: string; value: number | null; unit: string; minutes: number; roi: number }[];
  doing: { title: string; why: string; status: string; score: number }[];
  tuning: { min_conf: number; examples: { prompt: string; route: string }[]; notes: string[] };
};
const ROUTE_LABEL: Record<string, string> = { main: "Main model", haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };

/** The Practices view with the Router card opened. */
async function routerCard(S: Parameters<typeof view>[0]) {
  const o = await view(S, "#practices");
  const card = o.page.locator("article.pr-card[data-id=router]");
  await card.locator(".pr-more").click();
  await expect(card.locator(".pr-detail")).toBeVisible();
  return { o, card, page: o.page };
}

// @req ROUTE-10
test("The Router card: what it would have saved (router only or with Sonnet, by day or week), the record, and every prompt filterable by route and by saving", async ({ S }) => {
  const { o, card, page } = await routerCard(S);
  const [r] = answers<Router>(S, o, "wit_router");
  const pct = (n: number) => `${Math.round((100 * Math.max(0, n)) / r.spend)}%`;
  const tiles = async (sc: "a" | "b") => {
    assert.deepEqual(await kpi(card, "Would have saved"), { value: fmtMoney(Math.max(0, r.would[sc].all)), sub: `${pct(r.would[sc].all)} of ${fmtMoney(r.spend)} across ${fmtNum(r.prompts)} prompts`, status: "" }, sc);
    assert.equal((await kpi(card, "Last 7 days")).value, fmtMoney(Math.max(0, r.would[sc].week)), sc);
  };
  // Router + Sonnet by default, then router only: the figures follow the choice.
  await tiles("b");
  assert.deepEqual(await kpi(card, "Really saved"), { value: fmtMoney(Math.max(0, r.real.saved)), sub: `${r.real.rerouted} reroutes the router made`, status: "" });
  assert.equal((await kpi(card, "Reroute score")).value, `${r.quality.avg}/100`);
  await card.getByRole("button", { name: "Router only" }).click();
  await tiles("a");
  // By week: the chart's bars are the days grouped into weeks starting on Monday.
  await card.getByRole("button", { name: "Week", exact: true }).click();
  const weeks = routerBuckets(r.days, "a", "week");
  await expect(card.locator(".chart")).toContainText(weeks[weeks.length - 1]!.label);
  await card.getByRole("button", { name: "Router + Sonnet" }).click();
  await tiles("b");
  // The record: every reroute, newest first, scored by what happened next.
  const record = await rowsOf(sectionOf(card, "Where the router sent your prompts").locator("table"));
  assert.deepEqual(record.map((x) => [x[1], x[2], x[3], x[5], x[6]]), r.record.map((x) => [x.text, ROUTE_LABEL[x.routedTo], ROUTE_LABEL[x.wouldHave], `${{ good: "✓", mixed: "!", poor: "✕" }[x.grade]} ${x.score} ${x.grade}`, x.notes.join("; ")]));
  assert.equal(r.record.length, MODULES.length);
  // Every prompt, biggest saving first; narrowed to the Haiku route, then to savings of a cent or more.
  const every = sectionOf(card, "Every prompt, and what it would have cost");
  const shown = async () => (await rowsOf(every.locator("table"))).map((x) => [x[1], x[3], x[5], x[6]]);
  const want = (rows: Router["rows"]) => rows.slice(0, 25).map((x) => [x.text, fmtMoney(x.actual), fmtMoney(x.estB), fmtMoney(Math.max(0, x.saveB))]);
  const sorted = [...r.rows].sort((a, b) => b.saveB - a.saveB || b.at - a.at);
  assert.deepEqual(await shown(), want(sorted));
  await expect(every.locator(".eyebrow")).toHaveText(`${countOf(r.rows.length, "prompt")} · biggest saving first`);
  await every.getByRole("group", { name: "Replayed route" }).getByRole("button", { name: "Haiku" }).click();
  const haiku = sorted.filter((x) => x.route === "haiku");
  await expect(every.locator(".eyebrow")).toHaveText(`${countOf(haiku.length, "prompt")} · biggest saving first`);
  assert.deepEqual(await shown(), want(haiku));
  await every.getByRole("group", { name: "Replayed route" }).getByRole("button", { name: "All" }).click();
  await every.getByRole("button", { name: "Only where it would have saved $0.01 or more" }).click();
  const saving = sorted.filter((x) => x.saveB >= 0.01);
  await expect(every.locator(".eyebrow")).toHaveText(`${countOf(saving.length, "prompt")} · biggest saving first`);
  assert.deepEqual(await shown(), want(saving));
  // Its numbers have registry definitions.
  await page.goto(`${S.base}#glossary`);
  for (const id of ["router.saved", "router.wouldSave", "router.score", "router.followed"]) await expect(page.locator(`#g-${id.replace(".", "-")}`)).toBeAttached();
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req ROUTE-10
test("The Router card's switch turns the router on (its hook added to Claude Code's settings, its flag set) and off again", async ({ S }) => {
  const { o, card, page } = await routerCard(S);
  const sw = card.getByRole("switch", { name: "Model router" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  const flag = join(S.env.WIT_HOME!, "router", "enabled");
  const settings = join(S.env.CLAUDE_CONFIG_DIR!, "settings.json");
  assert.equal(existsSync(flag), false);
  // The switch opens its toggle panel first (2.16, PRAC-38); Confirm switches it.
  await sw.click();
  await page.click("#pr-panel-router [data-act=practice-confirm]");
  await expect(page.locator("#toast")).toHaveText("Router on. It starts with your next prompt.");
  await expect(page.locator("article.pr-card[data-id=router]").getByRole("switch", { name: "Model router" })).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  assert.equal(existsSync(flag), true);
  const hooks = JSON.parse(readFileSync(settings, "utf8")).hooks.UserPromptSubmit as { hooks: { command: string }[] }[];
  assert.ok(hooks.some((h) => h.hooks.some((x) => x.command.includes(join(S.env.WIT_HOME!, "router", "route-prompt.py")))));
  await page.locator("article.pr-card[data-id=router]").getByRole("switch", { name: "Model router" }).click();
  await page.click("#pr-panel-router [data-act=practice-confirm]");
  await expect(page.locator("#toast")).toHaveText("Router off.");
  await expect(page.locator("article.pr-card[data-id=router]").getByRole("switch", { name: "Model router" })).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  assert.equal(existsSync(flag), false);
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req ROUTE-7
test("What to do next is ranked by value per minute, and what the router does to improve itself by impact", async ({ S }) => {
  const { o, card, page } = await routerCard(S);
  const [r] = answers<Router>(S, o, "wit_router");
  const next = (await sectionOf(card, "What to do next").locator("li b").allInnerTexts()).map(squash);
  assert.deepEqual(next, r.levers.map((l) => l.title));
  const rois = r.levers.map((l) => l.roi);
  assert.deepEqual(rois, [...rois].sort((a, b) => b - a), "by value per minute");
  // What the seed calls for: most spend on Opus, hints ignored, a slow classifier, and correcting routes; Haiku answered, so no log-in.
  assert.deepEqual([...next].sort(), ["Correct bad routes with !opus / !sonnet / !haiku / !main", "Decide whether routing hints should be enforced", "Run your sessions on Sonnet", "Set ANTHROPIC_API_KEY so the classifier calls the API directly"]);
  const doing = await sectionOf(card, "What it is doing to improve itself").locator("li").allInnerTexts();
  assert.deepEqual(doing.map(squash), r.doing.map((d) => `${d.status === "active" ? "✓" : "!"} ${d.status} ${d.title} ${d.why}`));
  assert.deepEqual(r.doing.map((d) => d.score), [80, 60, 40, 20], "by impact");
  assert.deepEqual(o.errors, []);
  await page.close();
});

// @req ROUTE-6
test("The router learns: overrides and poorly scored reroutes become examples, and with 2 of 10 downward Haiku reroutes poor the threshold tightens by 0.05; tuning writes it", async ({ S }) => {
  const { o, card, page } = await routerCard(S);
  const [r] = answers<Router>(S, o, "wit_router");
  // The two corrected summaries scored poor; with 10 downward Haiku reroutes that is 20%, over 15%.
  assert.equal(r.record.filter((x) => x.source === "llm" && x.grade === "poor").length, 2);
  assert.deepEqual(r.tuning.notes, [
    "Learned 3 labelled examples (1 from your overrides, 2 from poorly scored reroutes); Haiku now sees the latest 3 as precedents.",
    "Confidence threshold 0.70 → 0.75 (20% of 10 downward reroutes scored poor).",
  ]);
  const section = sectionOf(card, "What it is doing to improve itself");
  await expect(section.locator("p.note")).toHaveText(r.tuning.notes.join(" "));
  await expect(section.locator("li", { hasText: "Learns from your overrides" })).toContainText("active");
  await expect(section.locator("li", { hasText: "Tunes its confidence threshold" })).toContainText("Currently 0.75");
  await page.close();
  // Tuning (a same-origin POST, as the dashboard and `wit router tune` do it) writes the threshold and the precedents.
  const api = await request.newContext({ baseURL: S.base });
  const res = await api.post("api/wit_router_tune", { data: {}, headers: { "x-wit": "1" } });
  assert.equal(res.status(), 200);
  assert.deepEqual(await res.json(), { min_conf: 0.75, examples: 3, notes: r.tuning.notes });
  const tuning = JSON.parse(readFileSync(join(S.env.WIT_HOME!, "router", "tuning.json"), "utf8"));
  assert.equal(tuning.min_conf, 0.75);
  assert.deepEqual(tuning.examples.map((e: { prompt: string; route: string }) => [e.prompt, e.route]), [["refactor the parser module carefully", "sonnet"], [summary("logging"), "sonnet"], [summary("metrics"), "sonnet"]]);
  await api.dispose();
  // Learned once: the next look starts from 0.75 and has nothing new to learn.
  const again = await routerCard(S);
  const [r2] = answers<Router>(S, again.o, "wit_router");
  assert.equal(r2.tuning.notes.some((n) => n.startsWith("Learned")), false);
  await expect(sectionOf(again.card, "What it is doing to improve itself").locator("li", { hasText: "Tunes its confidence threshold" })).toContainText("Currently 0.80");
  assert.deepEqual([...o.errors, ...again.o.errors], []);
  await again.page.close();
});

// @req ROUTE-8
test("wit_router is read-only over HTTP and MCP; switching and tuning are POST-only from Wit's own page and never on MCP", async ({ S }) => {
  const api = await request.newContext({ baseURL: S.base });
  const read = await api.get("api/wit_router");
  assert.equal(read.status(), 200);
  assert.equal(((await read.json()) as Router).enabled, false);
  assert.equal(existsSync(join(S.env.WIT_HOME!, "router", "enabled")), false, "reading changed nothing");
  for (const name of ["wit_router_toggle", "wit_router_tune"]) {
    assert.equal((await api.get(`api/${name}?on=true`)).status(), 405, `${name}: GET`);
    assert.equal((await api.post(`api/${name}`, { data: { on: true } })).status(), 403, `${name}: no header`);
    assert.equal((await api.post(`api/${name}`, { data: { on: true }, headers: { "x-wit": "1", origin: "https://evil.example" } })).status(), 403, `${name}: another site`);
  }
  assert.equal(existsSync(join(S.env.WIT_HOME!, "router", "enabled")), false, "nothing switched");
  const { TOOLS } = await import("../../src/surfaces/api.ts");
  const by = (n: string) => (TOOLS as { name: string; write?: boolean; mcp?: boolean }[]).find((t) => t.name === n)!;
  assert.deepEqual([by("wit_router").write ?? false, by("wit_router").mcp ?? true], [false, true]);
  for (const n of ["wit_router_toggle", "wit_router_tune"]) assert.deepEqual([by(n).write, by(n).mcp], [true, false], n);
  await api.dispose();
});
