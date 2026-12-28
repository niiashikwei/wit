/**
 * What changed, and when (TIME-1..TIME-3) end to end. The toolset's snapshots live in the store and
 * can't be read again from anywhere, and the e2e server's frozen clock takes only one snapshot, so this
 * file keeps the store in a file seeded with earlier snapshots (a first one, a batch of skills added
 * and then removed, a skill updated from 1.0 to 1.1, an agent removed, a skill removed and added back
 * on the same day, a hook gaining a version) and serves it with the same serve.ts under the same
 * frozen clock, which adds its own snapshot of the project as it is. The tuner's history and a
 * practice switched on sit in Wit's data home. Practices › Products lists the timeline newest first, each
 * change a click from its before/after comparison; the local HTTP API returns it, at most 200
 * events, optionally only the last n days. Expected text comes from the tool's own answer.
 *
 * Run: npm run build && npx playwright test req-flow-timeline
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../src/core/store.ts";
import { fmtDate } from "../../web/src/format.js";
import { openPage, ready, uiTest, type Suite } from "./fixtures.ts";
import { DAY, HOUR } from "../sim/time.ts";
import { NOW } from "./req-flow-seed.ts";

const E2E = import.meta.dirname;
type Item = { id: string; label: string; scope: string; version: string | null };
const item = (id: string, version: string | null = null): Item => ({ id, label: id.split(":")[1]!, scope: "project", version });
const FIRST = [item("skill:lint", "1.0"), item("agent:old-helper"), item("product:claude-code")];
const BULK = Array.from({ length: 205 }, (_, i) => item(`skill:bulk-${String(i).padStart(3, "0")}`));
/** The snapshots before the server's own, oldest first. */
const SNAPSHOTS: [number, Item[]][] = [
  [NOW - 30 * DAY, FIRST],
  [NOW - 20 * DAY, [...FIRST, ...BULK]],
  [NOW - 10 * DAY, FIRST],
  [NOW - 5 * DAY, [item("skill:lint", "1.1"), item("skill:format"), item("hook:guard"), item("product:claude-code")]],
  [NOW - 5 * DAY + HOUR, [item("skill:lint", "1.1"), item("hook:guard"), item("product:claude-code")]],
  [NOW - 5 * DAY + 2 * HOUR, [item("skill:lint", "1.1"), item("skill:format"), item("hook:guard"), item("product:claude-code")]],
  [NOW - 2 * DAY, [item("skill:lint", "1.1"), item("skill:format"), item("hook:guard", "2.0"), item("product:claude-code")]],
];
const TUNED_AT = NOW - 3 * DAY;
const PRACTICE_AT = NOW - DAY;

const base = uiTest("wit-flow-time", {
  extra: (_root, tmp) => {
    // The tuner's history and a practice switched on, in Wit's data home.
    mkdirSync(join(tmp, "data", "practices"), { recursive: true });
    writeFileSync(join(tmp, "data", "tuning.json"), JSON.stringify({ history: [{ ts: TUNED_AT / 1000, change: "read_guard.mode: warn -> nudge", reason: "full reads of big files kept coming back" }] }));
    writeFileSync(join(tmp, "data", "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: PRACTICE_AT } }));
    // The store, in a file, with the earlier snapshots.
    const db = openStore(join(tmp, "time.db"));
    const put = db.prepare("insert into inventory_snapshots (at, items) values (?, ?)");
    for (const [at, items] of SNAPSHOTS) put.run(at, JSON.stringify([...items].sort((a, b) => a.id.localeCompare(b.id))));
    db.close();
  },
});

/** This file's own server: the fixture's project with the store in the seeded file. */
const test = base.extend<{ T: Suite }, { own: { base: string } }>({
  own: [async ({ served }, use) => {
    if (!served.root) return use({ base: "" });
    const env = { ...served.env, WIT_DB: join(served.tmp, "time.db") };
    const child: ChildProcess = spawn(process.execPath, ["--no-warnings", "--import", join(E2E, "clock.ts"), join(E2E, "serve.ts")], { env, stdio: ["ignore", "pipe", "pipe"] });
    const port = await new Promise<number>((ok, fail) => {
      let out = "";
      child.stdout!.on("data", (c) => { out += c; const m = out.match(/port (\d+)/); if (m) ok(Number(m[1])); });
      child.once("exit", (code) => fail(new Error(`the timeline server exited (${code}) before listening`)));
    });
    await use({ base: `http://localhost:${port}/` });
    child.kill();
  }, { scope: "worker" }],
  T: async ({ S, own }, use) => use({ ...S, base: own.base }),
});

type Ev = { at: number; kind: string; id: string; label: string; detail: string | null };
const WORD: Record<string, string> = { added: "Added", updated: "Updated", removed: "Removed", "first-use": "First used", tuned: "Tuned", "practice-on": "Practice on" };
const api = async (T: Suite, q = "") => (await (await fetch(`${T.base}api/wit_what_changed${q}`)).json()) as { events: Ev[]; total: number };

// @req TIME-1 TIME-3
test("Practices › Products lists what was added, updated (with the version change, ? when unknown) and removed, and first uses, newest first, one event for the same change twice a day; each opens its before/after", async ({ T }) => {
  const { events, total } = await api(T);
  // Between snapshots: lint 1.0 → 1.1, the hook's version unknown → 2.0, old-helper removed, format added once on its day.
  const find = (kind: string, label: string) => events.filter((e) => e.kind === kind && e.label === label);
  assert.deepEqual(find("updated", "lint").map((e) => [e.at, e.detail]), [[NOW - 5 * DAY, "1.0 → 1.1"]]);
  assert.deepEqual(find("updated", "guard").map((e) => [e.at, e.detail]), [[NOW - 2 * DAY, "? → 2.0"]]);
  assert.deepEqual(find("removed", "old-helper").map((e) => e.at), [NOW - 5 * DAY]);
  assert.deepEqual(find("added", "format").map((e) => e.at), [NOW - 5 * DAY]);
  // Removed an hour after it was added, then again by the server's own snapshot of the project as it is now.
  assert.deepEqual(find("removed", "format").map((e) => e.at), [NOW, NOW - 5 * DAY + HOUR]);
  // The first snapshot starts the history: nothing is "added" by it.
  assert.ok(!events.some((e) => e.at === NOW - 30 * DAY));
  // First uses of the skill, the agent and Claude Code, from the seeded sessions.
  assert.deepEqual(events.filter((e) => e.kind === "first-use").map((e) => e.id).sort(), ["agent:reviewer", "product:claude-code", "skill:ship"]);
  // Newest first.
  assert.deepEqual(events.map((e) => e.at), [...events.map((e) => e.at)].sort((a, b) => b - a));

  const { page, errors } = await openPage(T, "#practices?pic=products");
  await page.waitForSelector("ol.changes li");
  const shown = await page.$$eval("ol.changes li", (ls) => ls.map((l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(shown, events.slice(0, 30).map((e) => `${WORD[e.kind]} ${e.label}${e.detail ? ` ${e.detail}` : ""} ${fmtDate(e.at)} Before/after`));
  assert.ok(shown.includes(`Updated lint 1.0 → 1.1 ${fmtDate(NOW - 5 * DAY)} Before/after`));
  assert.ok(shown.includes(`Updated guard ? → 2.0 ${fmtDate(NOW - 2 * DAY)} Before/after`));
  assert.equal(shown.filter((s) => s.startsWith("Added format ")).length, 1);
  assert.match(await page.$eval("#chg-h", (h) => (h.closest("section") as HTMLElement).innerText), new RegExp(`${total - 30} older changes not shown\\.`));

  // A change opens its before/after comparison, anchored at that moment.
  const lint = events.find((e) => e.kind === "updated" && e.label === "lint")!;
  await page.click(`ol.changes button[data-act="compare-at"][data-at="${lint.at}"][data-label="Updated lint"]`);
  await page.waitForFunction((at) => decodeURIComponent(location.hash).includes(`compare=at:${at}`) && !document.getElementById("drawer")!.hidden, lint.at);
  const drawer = await page.$eval("#drawer", (d) => (d as HTMLElement).innerText);
  assert.match(drawer, /Updated lint/);
  assert.equal(await page.$eval('#drawer [data-mode="at"]', (b) => b.getAttribute("aria-pressed")), "true");
  assert.equal(await page.$eval("#cmp-at", (i) => (i as HTMLInputElement).value), fmtDate(lint.at));
  assert.deepEqual(errors, []);
});

// @req TIME-2 TUNE-3
test("the tuner's changes to the hooks, with their reasons, and the practices switched on join the same timeline", async ({ T }) => {
  const { events } = await api(T);
  const tuned = events.find((e) => e.kind === "tuned")!;
  const practice = events.find((e) => e.kind === "practice-on")!;
  assert.deepEqual([tuned.at, tuned.label, tuned.detail], [TUNED_AT, "read_guard.mode: warn -> nudge", "full reads of big files kept coming back"]);
  assert.deepEqual([practice.at, practice.label], [PRACTICE_AT, "tdd"]);
  // In time order among the toolset's own changes.
  const i = (e: Ev) => events.indexOf(e);
  const guard = events.find((e) => e.kind === "updated" && e.label === "guard")!;
  assert.ok(i(practice) < i(guard) && i(guard) < i(tuned), "practice (1 day ago), guard (2 days), tuner (3 days)");
  const { page, errors } = await openPage(T, "#practices?pic=products");
  await page.waitForSelector("ol.changes li");
  const shown = await page.$$eval("ol.changes li", (ls) => ls.map((l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.ok(shown.includes(`Tuned read_guard.mode: warn -> nudge full reads of big files kept coming back ${fmtDate(TUNED_AT)} Before/after`));
  assert.ok(shown.includes(`Practice on tdd ${fmtDate(PRACTICE_AT)} Before/after`));
  assert.ok(shown.indexOf(`Practice on tdd ${fmtDate(PRACTICE_AT)} Before/after`) < shown.findIndex((s) => s.startsWith("Tuned ")));
  // ⌘K's question finds it.
  await page.evaluate(() => { location.hash = "#cost"; });
  await ready(page, "cost");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type("what changed");
  await page.waitForFunction(() => [...document.querySelectorAll("#pal li")].some((l) => l.textContent?.includes("What changed, and when?")));
  for (let n = 0; n < 6 && !(await page.$eval("#pal li[aria-selected=true]", (l) => l.textContent?.includes("What changed, and when?"))); n++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await ready(page, "practices");
  assert.match(await page.evaluate(() => location.hash), /^#practices\?pic=products/, "what changed is Practices › Products' (2.16)");
  await page.waitForSelector("ol.changes li");
  assert.deepEqual(errors, []);
});

// @req TIME-3
test("wit_what_changed over the HTTP API: newest first, at most 200 events with the full count, and only the last n days when asked", async ({ T, request }) => {
  const r = await request.get(`${T.base}api/wit_what_changed`);
  assert.ok(r.ok());
  const all = (await r.json()) as { events: Ev[]; total: number };
  // 205 skills added and then removed, the later changes and first uses: more than 200 in all.
  assert.ok(all.total > 410, `${all.total} events`);
  assert.equal(all.events.length, 200);
  assert.deepEqual(all.events.map((e) => e.at), [...all.events.map((e) => e.at)].sort((a, b) => b - a));
  const last3 = (await (await request.get(`${T.base}api/wit_what_changed?days=3`)).json()) as { events: Ev[]; total: number };
  assert.ok(last3.events.length > 0 && last3.events.every((e) => e.at >= NOW - 3 * DAY));
  assert.equal(last3.total, last3.events.length);
  assert.deepEqual(last3.events, all.events.filter((e) => e.at >= NOW - 3 * DAY));
  assert.ok(last3.events.some((e) => e.kind === "tuned") && !last3.events.some((e) => e.label === "lint" && e.kind === "updated"));
});
