/**
 * Setup's inventory and the definitions API end to end (INV-1, INV-3, DEF-4): AI products found from
 * the files they leave in the project and the home folder, with their scope and what their rule files
 * add to every session; one Most used ranking across products and kinds; and `wit_definitions` over
 * Wit's local HTTP API (the registry, one metric with its related ones, one view's, an unknown id
 * refused). The seed adds Cursor's rules and a CLAUDE.md to the project and Gemini CLI's rules to the
 * home folder only. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-coach-setup
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { fmtAgo, fmtNum } from "../../web/src/format.js";
import { answersFor, NOW, openPage, uiTest, type Suite } from "./fixtures.ts";

const RULES = { cursor: "Prefer small functions.\n".repeat(20), claude: "Run npm run verify before done.\n".repeat(25), gemini: "Answer briefly.\n".repeat(50) };
const test = uiTest("wit-req-setup", {
  extra: (root, tmp) => {
    writeFileSync(join(root, ".cursorrules"), RULES.cursor);
    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, "CLAUDE.md"), RULES.claude);
    mkdirSync(join(tmp, "home", ".gemini"), { recursive: true });
    writeFileSync(join(tmp, "home", ".gemini", "GEMINI.md"), RULES.gemini);
  },
});

type Found = { family: string; label: string; scope: string; markers: string[]; standingTokens: number };
type Products = { found: Found[]; ranking: { kind: string; name: string; products: string[]; uses: number; lastAt: number }[] };
// Practices › Products (Setup's, 2.16) reads products over its default 7 days.
const products = (S: Suite) => answersFor(S, [["wit_products", { days: 7 }]])[0] as Products;

// @req INV-1
test("Practices › Products lists the AI products found from their files: in the project, or the home folder only for all projects, each with about a token per four characters of its rule files", async ({ S }) => {
  const d = products(S);
  const by = (f: string) => d.found.find((x) => x.family === f)!;
  // From the files alone: Claude Code and Cursor in the project, Gemini CLI only in the home folder.
  assert.deepEqual([by("claude-code").scope, by("cursor").scope, by("gemini-cli").scope], ["project", "project", "user"]);
  assert.equal(by("cursor").standingTokens, Math.round(RULES.cursor.length / 4));
  assert.equal(by("claude-code").standingTokens, Math.round(RULES.claude.length / 4));
  assert.equal(by("gemini-cli").standingTokens, Math.round(RULES.gemini.length / 4));
  assert.deepEqual(by("cursor").markers, [".cursorrules", ".cursor"]);
  assert.deepEqual(by("gemini-cli").markers, ["~/.gemini", "~/.gemini/GEMINI.md"]);
  assert.equal(d.found.some((f) => f.family === "windsurf"), false, "nothing found, nothing listed");
  const { page, errors } = await openPage(S, "#practices?pic=products");
  await page.waitForSelector("#prod-h", { state: "attached", timeout: 20_000 });
  const items = await page.$$eval('section[aria-labelledby="prod-h"] ul.plain li', (l) => l.map((x) => (x.textContent ?? "").replace(/\s+/g, " ").trim()));
  assert.deepEqual(items, [
    `Claude Code This project · about ${fmtNum(Math.round(RULES.claude.length / 4))} tokens of rules in every session`,
    `Cursor This project · set up, no sessions yet · about ${fmtNum(Math.round(RULES.cursor.length / 4))} tokens of rules in every session`,
    `Gemini CLI Home folder · all projects · set up, no sessions yet · about ${fmtNum(Math.round(RULES.gemini.length / 4))} tokens of rules in every session`,
  ]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req INV-3
test("Most used: one ranking of the tools, skills, agents, hooks and MCP servers used in the range, each with the products that used it, its uses and when last used", async ({ S }) => {
  const d = products(S);
  // The seed's two sessions: the ship skill 8 times, the reviewer agent 4.
  assert.deepEqual(d.ranking.map((r) => [r.kind, r.name, r.products, r.uses]), [["skill", "ship", ["claude-code"], 8], ["agent", "reviewer", ["claude-code"], 4]]);
  const { page, errors } = await openPage(S, "#practices?pic=products");
  await page.waitForSelector("#rank-h", { state: "attached", timeout: 20_000 });
  const sec = 'section[aria-labelledby="rank-h"]';
  assert.deepEqual(await page.$$eval(`${sec} thead th`, (t) => t.map((x) => x.textContent)), ["Rank", "Name", "Kind", "Used from", "Uses", "Last used"], "the rank column, then the rest");
  const rows = await page.$$eval(`${sec} tbody tr`, (r) => r.map((x) => [...x.children].map((c) => (c.textContent ?? "").trim())));
  assert.deepEqual(rows, d.ranking.map((r, i) => [String(i + 1), r.name, r.kind === "skill" ? "Skill" : "Agent", "Claude Code", fmtNum(r.uses), fmtAgo(r.lastAt, NOW)]));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DEF-4
test("wit_definitions over the HTTP API: the whole registry, one metric with its related metrics, one view's metrics; an unknown id is an error", async ({ S, request }) => {
  const api = `${S.base}api/wit_definitions`;
  const all = await (await request.get(api)).json();
  assert.equal(all.definitions.length, DEFINITIONS.length);
  assert.deepEqual(all.definitions.map((x: { id: string }) => x.id), DEFINITIONS.map((x) => x.id));
  const one = await (await request.get(`${api}?id=practices.gain`)).json();
  assert.equal(one.definition.id, "practices.gain");
  assert.deepEqual(one.related.map((r: { id: string }) => r.id), one.definition.related);
  assert.deepEqual(one.definition.related, ["practices.on", "practices.adherence", "router.saved"]);
  for (const r of one.related) assert.ok(r.name && r.definition, `${r.id} comes whole`);
  const coach = await (await request.get(`${api}?view=coach`)).json();
  assert.ok(coach.definitions.length > 0);
  assert.deepEqual(coach.definitions.map((x: { id: string }) => x.id), DEFINITIONS.filter((x) => x.view === "coach").map((x) => x.id));
  assert.ok(coach.definitions.some((x: { id: string }) => x.id === "coach.promptScore"));
  const bad = await request.get(`${api}?id=no.such.metric`);
  assert.equal(bad.status(), 500);
  assert.deepEqual(await bad.json(), { error: "No metric no.such.metric" });
});
