/**
 * The Practices view's requirements end to end in headless Chrome: the view's question, key numbers
 * and grouped cards (the Router's among them, not in Cost); a card collapsing and expanding; one
 * switch writing state.json and history.jsonl in Wit's data home; the switch over every practice
 * with its half state and a router that can't be switched; SOLID's free git layer and its blind
 * judge, run only when asked (a stand-in `claude` that counts its calls); the router's card making no
 * with/without claim; and the write tools refusing a GET or a request without Wit's header. The seed
 * adds sessions with a SOLID arm that edited the project's files, and a Claude settings file that
 * isn't valid JSON. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-coach-practices
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fmtPct } from "../../web/src/format.js";
import { PRACTICE_GROUPS } from "../../web/src/views.js";
import { practicesHeadline } from "../../web/src/practices.js";
import { answersFor, axe, openPage, uiTest, type Page, type Suite } from "./fixtures.ts";
import { ago, writeSession } from "./req-coach-seed.ts";

const test = uiTest("wit-req-prac", {
  extra: (root, tmp) => {
    // Three sessions with a recorded SOLID arm, each editing one source file: two that exist, one gone.
    const edit = (file: string) => [{ name: "Edit", input: { file_path: join(root, file), old_string: "a", new_string: "b" } }];
    writeSession(root, tmp, "p1", [{ at: ago(30), prompt: "tidy f0 so it reads better", tools: edit("f0.ts") }]);
    writeSession(root, tmp, "p2", [{ at: ago(28), prompt: "tidy f1 so it reads better", tools: edit("f1.ts") }]);
    writeSession(root, tmp, "p3", [{ at: ago(26), prompt: "tidy the gone file", tools: edit("gone.ts") }]);
    const dir = join(tmp, "data", "practices");
    mkdirSync(dir, { recursive: true });
    const arm = (s: string, a: string, at: number) => JSON.stringify({ ts: Math.floor(at / 1000), s, id: "solid", arm: a });
    writeFileSync(join(dir, "arms.jsonl"), [arm("p1", "with", ago(31)), arm("p2", "without", ago(29)), arm("p3", "with", ago(27))].join("\n") + "\n");
    // The router can't be switched while Claude's settings file isn't valid JSON.
    mkdirSync(join(tmp, "claude"), { recursive: true });
    writeFileSync(join(tmp, "claude", "settings.json"), "{ not json");
    // The SOLID judge's stand-in: counts each call and scores every file the same.
    const bin = join(tmp, "fake-claude.sh");
    writeFileSync(bin, `#!/bin/sh\ncat > /dev/null\necho x >> "${join(tmp, "solid-calls")}"\necho '{"S":80,"O":70,"L":90,"I":60,"D":50}'\n`);
    chmodSync(bin, 0o755);
    process.env.WIT_CLAUDE_BIN = bin;
  },
});
test.afterAll(() => { delete process.env.WIT_CLAUDE_BIN; });

type Card = { id: string; label: string; group: string; on: boolean; state: string; verdict: string; with: number | null; without: number | null; proxies: Record<string, number | null> | null; needsScore: boolean; nWith: number; nWithout: number };
type Practices = { on: number; total: number; adherence: number | null; gain: { usd: number }; cards: Card[] };
const practices = (S: Suite) => answersFor(S, [["wit_practices", {}]])[0] as Practices;
const dir = (S: Suite) => join(S.env.WIT_HOME!, "practices");
const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const card = (id: string) => `#v-practices .pr-card[data-id="${id}"]`;
/** Posts a change as the page does: same origin, Wit's header. */
const post = (page: Page, tool: string, body: object) =>
  page.evaluate(async ([t, b]) => { const r = await fetch(`/api/${t}`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, [tool, body] as const);
const switchOf = (page: Page, id: string) => page.$eval(`${card(id)} .pr-head .pr-sw`, (b) => b.getAttribute("aria-checked"));
/** A practice's switch as the page has it since 2.16 (PRAC-38): the click opens its toggle panel, Confirm switches it. */
async function flip(page: Page, id: string) {
  await page.click(`${card(id)} .pr-head .pr-sw`);
  await page.waitForSelector(`#pr-panel-${id}[role=dialog]`, { state: "attached", timeout: 20_000 });
  await page.click(`#pr-panel-${id} [data-act=practice-confirm]`);
}

// @req PRAC-10
test("the Practices view asks its question, shows four key numbers and one card per practice grouped Cost, Testing, Design, Requirements, Process; the Router's card is here, not in Cost", async ({ S }) => {
  const d = practices(S);
  const { page, errors } = await openPage(S, "#practices");
  assert.match(await page.evaluate(() => document.body.innerText), /Are my practices and tools helping\?/);
  assert.deepEqual(await page.$$eval("#sum-practices .num", (n) => n.map((x) => (x as HTMLElement).dataset.metric)), ["practices.on", "practices.adherence", "practices.gain", "router.wouldSave"]);
  assert.equal(await page.$eval('#sum-practices [data-metric="practices.on"] .num-val', (v) => v.textContent), `${d.on} of ${d.total}`);
  const page7 = await page.evaluate(() => fetch("/api/wit_practices?range=7d").then((r) => r.json()));
  assert.equal(await page.$eval("#sum-practices .headline", (h) => h.textContent), practicesHeadline("cards", { wit_practices: page7 }), "what they're worth, net, over the page's range (2.16)");
  const groups = await page.$$eval("#v-practices .pr-group", (g) => g.map((x) => ({ name: x.querySelector("h2")!.textContent, ids: [...x.querySelectorAll(".pr-card")].map((c) => (c as HTMLElement).dataset.id) })));
  assert.deepEqual(groups.map((g) => g.name), PRACTICE_GROUPS.filter((g) => d.cards.some((c) => c.group === g)));
  assert.deepEqual(groups.map((g) => g.name), ["Cost", "Testing", "Design", "Requirements", "Process"]);
  assert.deepEqual(groups.flatMap((g) => g.ids), d.cards.map((c) => c.id), "one card per practice");
  assert.deepEqual(groups[0]!.ids, ["router"]);
  // The Router's section is in its card, and has left the Cost view.
  await page.click(`${card("router")} .pr-more`);
  await page.waitForSelector(`${card("router")} .pr-router .rt, ${card("router")} .pr-router section, ${card("router")} .pr-router table`, { state: "attached" });
  await page.goto(S.base + "#cost?details=1", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#sum-cost .headline", { state: "attached" });
  assert.equal(await page.$("#v-cost .pr-router, #v-cost [data-act=router-toggle]"), null, "no router in Cost");
  assert.deepEqual(errors, []);
  await page.close();
});

// The judge samples tasks only while SOLID was on or never switched (PRAC-29): this runs before any switch below.
// @req PRAC-15 PRAC-9
test("SOLID's free git layer shows on its card from the last 30 days' commits; the blind judge runs only on Score now, skips an unreadable task for good, and then the card has scores", async ({ S, request }) => {
  const calls = join(S.tmp, "solid-calls");
  const before = practices(S).cards.find((c) => c.id === "solid")!;
  // The seed's four commits, each a new one-line source file: 1 file a commit, every added line in a new file, none in a large file, nothing redone.
  assert.deepEqual(before.proxies, { commits: 4, filesPerCommit: 1, newFileShare: 1, largeFileGrowth: 0, survivalAi: null, survivalOther: 1 });
  assert.deepEqual([before.state, before.needsScore], ["not-scored", true]);
  const { page, errors, requests } = await openPage(S, "#practices");
  const gist = await page.$eval(`${card("solid")} .pr-gist`, (g) => (g as HTMLElement).innerText);
  assert.match(gist, /Not scored yet/);
  await page.click(`${card("solid")} .pr-more`);
  await page.waitForSelector(`${card("solid")}.open .pr-proxies`, { state: "attached" });
  const p = before.proxies!;
  assert.equal(await page.$eval(`${card("solid")} .pr-proxies .eyebrow`, (e) => e.textContent), "From git, last 30 days (4 commits)");
  assert.equal(await page.$eval(`${card("solid")} .pr-proxies .note`, (e) => e.textContent), `1 source file per commit (median) · ${fmtPct(p.newFileShare)} of added lines in new files · ${fmtPct(p.largeFileGrowth)} into files already 400+ lines · Not redone within 30 days: AI –, others ${fmtPct(p.survivalOther)}`);
  assert.match(await page.$eval(`${card("solid")} .pr-detail`, (d) => (d as HTMLElement).innerText), /Not scored yet\. SOLID needs a blind judge to read a sample of your tasks\. Scoring sends diffs to Claude and spends tokens\./);
  assert.ok(!existsSync(calls) && !requests.some((u) => u.includes("wit_practice_score")), "nothing scored until asked");
  // Score now: two readable tasks judged, the gone file's task skipped and recorded.
  await page.click(`${card("solid")} [data-act=practice-score]`);
  await page.waitForFunction(() => document.getElementById("toast")?.textContent === "Scored.", undefined, { timeout: 30_000 });
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 2, "Claude asked once per readable task");
  const judged = lines(join(dir(S), "solid.jsonl"));
  assert.deepEqual(judged.map((j) => [j.session, j.arm, j.score ?? null, j.skipped ?? null]).sort(), [["p1", "with", 70, null], ["p2", "without", 70, null], ["p3", "with", null, "unreadable"]]);
  // Asked again: nothing new to judge, the skipped one isn't tried again.
  const again = await post(page, "wit_practice_score", {});
  assert.deepEqual([again.body.judged, again.body.skipped], [0, 0]);
  assert.equal(lines(join(dir(S), "solid.jsonl")).length, 3);
  const scored = practices(S).cards.find((c) => c.id === "solid")!;
  assert.deepEqual([scored.needsScore, scored.with, scored.without, scored.nWith, scored.nWithout], [false, 70, 70, 1, 1]);
  await page.waitForFunction((sel) => !document.querySelector(`${sel} [data-act=practice-score]`), card("solid"), { timeout: 20_000 });
  assert.match(await page.$eval(`${card("solid")} .pr-detail`, (d) => d.textContent ?? ""), /From git, last 30 days \(4 commits\)/, "the git layer stays beside the scores");
  assert.equal((await request.get(`${S.base}api/wit_practice_score`)).status(), 405);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-13 PRAC-17
test("cards start collapsed with a one-line gist and Show details; expanded they show the full contrast and collapse again; the router's gist and card make no with/without claim", async ({ S }) => {
  const d = practices(S);
  const { page, errors } = await openPage(S, "#practices");
  const states = await page.$$eval("#v-practices .pr-card", (c) => c.map((x) => [(x as HTMLElement).dataset.id, x.classList.contains("open"), (x.querySelector(".pr-detail") as HTMLElement).hidden, !!x.querySelector(".pr-gist .pr-more")]));
  assert.deepEqual(states, d.cards.map((c) => [c.id, false, true, true]), "every card starts collapsed, with Show details");
  // The router's gist: would have saved, really saved, reroute score; never Too early.
  const router = d.cards.find((c) => c.id === "router")!;
  assert.deepEqual([router.state, router.verdict === "early"], ["counterfactual", true]);
  const rg = await page.$eval(`${card("router")} .pr-gist`, (g) => (g as HTMLElement).innerText.replace(/\s+/g, " "));
  assert.match(rg, /^Would have saved \$[\d.]+ Really saved \$[\d.]+ Reroute score (–|\d+\/100)/);
  assert.doesNotMatch(rg, /Too early|With .* vs without/);
  // Expand TDD by its header button: the full contrast; the switch still works while collapsed.
  await page.click(`${card("tdd")} .pr-exp`);
  await page.waitForFunction((sel) => document.querySelector(sel)?.classList.contains("open"), card("tdd"));
  assert.equal(await page.$eval(`${card("tdd")} .pr-exp`, (b) => b.getAttribute("aria-expanded")), "true");
  const body = await page.$eval(`${card("tdd")} .pr-detail`, (b) => b.textContent ?? "");
  // Off with nothing measured: it says how measuring would start, and claims nothing.
  for (const t of ["No measurements yet.", "Off. Switch it on to start measuring: 1 session in 5 will run without it on purpose, to compare against.", "Not enough data to claim a gain yet", "Corrected after", "Rework", "Cost / task", "Duration", "Weekly: with vs without", "Details: the tasks behind these numbers", "Hide details"]) assert.ok(body.includes(t), t);
  assert.equal(await page.$(`${card("tdd")} .pr-gist`), null, "no gist while open");
  assert.deepEqual(await axe(page), []);
  await page.click(`${card("tdd")} .pr-less`);
  await page.waitForFunction((sel) => !document.querySelector(sel)?.classList.contains("open"), card("tdd"));
  assert.ok(await page.$(`${card("tdd")} .pr-gist .pr-more`), "collapsed again, with its gist");
  // The router's card, open: a replay, no holdout.
  await page.click(`${card("router")} .pr-more`);
  await page.waitForFunction((sel) => document.querySelector(sel)?.classList.contains("open"), card("router"));
  assert.match(await page.$eval(`${card("router")} .pr-detail`, (b) => (b as HTMLElement).innerText), /No holdout: the router handles every prompt while it is on, so this card shows what each prompt would have cost under today's rules \(a replay\), not a with\/without contrast\./);
  assert.equal(await page.$(`${card("router")} .pr-bars`), null, "no with/without bars");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-2 PRAC-11
test("a practice's switch writes state.json (renamed over) and one history line; repeating changes nothing; an unknown id is refused naming the known ones; the write tools take only a POST with Wit's header, reading is a GET", async ({ S, request }) => {
  const { page, errors } = await openPage(S, "#practices");
  assert.equal(await switchOf(page, "tdd"), "false");
  await flip(page, "tdd");
  await page.waitForFunction((sel) => document.querySelector(`${sel} .pr-head .pr-sw`)?.getAttribute("aria-checked") === "true", card("tdd"), { timeout: 20_000 });
  assert.equal(await page.$eval("#toast", (t) => t.textContent), "Practice on.");
  const state = JSON.parse(readFileSync(join(dir(S), "state.json"), "utf8"));
  assert.deepEqual(Object.keys(state), ["tdd"]);
  assert.equal(state.tdd.on, true);
  assert.ok(Number.isInteger(state.tdd.since));
  assert.deepEqual(readdirSync(dir(S)).filter((f) => f.endsWith(".tmp")), [], "written beside and renamed over: no half file left");
  const h1 = lines(join(dir(S), "history.jsonl"));
  assert.deepEqual(h1.map((h) => [h.id, h.on]), [["tdd", true]]);
  assert.equal(h1[0].ts, state.tdd.since);
  assert.equal(practices(S).cards.find((c) => c.id === "tdd")!.on, true, "the report reads it");
  // The same switch again changes nothing.
  const again = await post(page, "wit_practice_toggle", { id: "tdd", on: true });
  assert.deepEqual([again.status, again.body.changed], [200, false]);
  assert.equal(lines(join(dir(S), "history.jsonl")).length, 1);
  // An unknown id is refused, naming the known ones.
  const bad = await post(page, "wit_practice_toggle", { id: "nope", on: true });
  assert.equal(bad.status, 500);
  errors.splice(errors.indexOf("Failed to load resource: the server responded with a status of 500 (Internal Server Error)"), 1);
  assert.match(bad.body.error, /^Unknown practice "nope"\. Known: router, tdd, coverage, pyramid, solid, requirements, research, plan, mockup, parallel\.$/);
  // Off again from the page: a second history line.
  await flip(page, "tdd");
  await page.waitForFunction((sel) => document.querySelector(`${sel} .pr-head .pr-sw`)?.getAttribute("aria-checked") === "false", card("tdd"), { timeout: 20_000 });
  assert.deepEqual(JSON.parse(readFileSync(join(dir(S), "state.json"), "utf8")), {});
  assert.deepEqual(lines(join(dir(S), "history.jsonl")).map((h) => [h.id, h.on]), [["tdd", true], ["tdd", false]]);
  // PRAC-11: reading is a GET; switching or scoring only a same-origin POST with Wit's header.
  assert.equal((await request.get(`${S.base}api/wit_practices`)).status(), 200);
  for (const tool of ["wit_practice_toggle", "wit_practices_all", "wit_practice_score"]) {
    assert.equal((await request.get(`${S.base}api/${tool}?id=tdd&on=true`)).status(), 405, `${tool} as a GET`);
    assert.equal((await request.post(`${S.base}api/${tool}`, { data: { id: "tdd", on: true } })).status(), 403, `${tool} without the header`);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(dir(S), "state.json"), "utf8")), {}, "none of them changed anything");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-14
test("Turn the other n on turns on the practices that are off, never a half switch; a router that can't be switched is reported and the rest still change; the Router card shows its own flag", async ({ S }) => {
  const settings = join(S.tmp, "claude", "settings.json");
  const { page, errors } = await openPage(S, "#practices");
  const all = () => page.$eval("#v-practices .pr-all", (b) => [(b.querySelector(".meta") as HTMLElement).textContent, b.querySelector("[data-act=practice-all]")?.textContent ?? null]);
  const total = practices(S).total;
  assert.deepEqual(await all(), [`0 of ${total} are on.`, `Turn the other ${total} on`]);
  assert.equal(await page.$("#v-practices .pr-all [role=switch]"), null, "no mixed-state switch");
  // One on, by its own switch: the button counts the rest.
  await flip(page, "plan");
  await page.waitForFunction((n) => document.querySelector("#v-practices .pr-all [data-act=practice-all]")?.textContent === `Turn the other ${n - 1} on`, total, { timeout: 20_000 });
  // The rest on, but the router's settings file isn't valid JSON: it is reported, the rest change.
  await page.click("#v-practices .pr-all [data-act=practice-all]");
  await page.waitForFunction((n) => document.querySelector("#v-practices .pr-all .meta")?.textContent === `${n - 1} of ${n} are on.`, total, { timeout: 20_000 });
  assert.equal(await page.$eval("#toast", (t) => t.textContent), `Done, except router: Refused: ${settings} is not valid JSON, so Wit won't edit it.`);
  assert.deepEqual(await all(), [`${total - 1} of ${total} are on.`, "Turn the other 1 on"]);
  assert.equal(await switchOf(page, "router"), "false", "the Router card shows the router's own flag: still off");
  const after = practices(S);
  assert.deepEqual(after.cards.filter((c) => !c.on).map((c) => c.id), ["router"]);
  assert.equal(readFileSync(settings, "utf8"), "{ not json", "the file Wit refused to edit is untouched");
  // With a valid settings file, the router switches too: everything on, and no button left.
  writeFileSync(settings, "{}");
  await page.click("#v-practices .pr-all [data-act=practice-all]");
  await page.waitForFunction((n) => document.querySelector("#v-practices .pr-all .meta")?.textContent === `All ${n} practices are on.`, total, { timeout: 20_000 });
  assert.equal(await page.$("#v-practices .pr-all [data-act=practice-all]"), null);
  assert.equal(await switchOf(page, "router"), "true");
  assert.match(readFileSync(settings, "utf8"), /route-prompt/, "the router's hook is in Claude's settings");
  assert.deepEqual(errors, []);
  await page.close();
});

