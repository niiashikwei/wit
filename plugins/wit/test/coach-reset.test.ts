// The Prompt Coach over the store: ingest scoring and backfill, the report, the judge, feedback and starting fresh (COACH-2–COACH-10).
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { CALIBRATION, coached, coachReport, feedback, getState, judge, resetPoint, resetPrompts, savePrompt, sentence } from "../src/analyze/coach.ts";
import { ingest } from "../src/collect/ingest.ts";
import { openStore } from "../src/core/store.ts";
import { askJudge, claudeRunner, estimateTokens, parseJudged, REPLY_TOKENS, RUBRIC, sentTokens, setJudgeRunner } from "../src/improve/promptJudge.ts";
import { costOf } from "../src/core/pricing.ts";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { main } from "../src/surfaces/cli.ts";
import { slug } from "../src/core/paths.ts";
import { readSpend } from "../src/core/budget.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 12);
const GOOD = (i: number) => `Fix the off-by-one in \`parseRange()\` in src/collect/parse${i}.ts: TypeError at parse.ts:${i}:4. Only change parse${i}.ts; don't touch the tests. Run npm test and it should pass.`;
const MID = (i: number) => `Add a CSV export to the report page number ${i} with the same columns as the table`;

// The judge records Wit's own spend (BUD-2) in the data home: never the real one.
const savedHome = process.env.WIT_HOME;
before(() => {
  process.env.WIT_HOME = mkdtempSync(join(tmpdir(), "wit-coach-home-"));
});
after(() => {
  setJudgeRunner();
  if (savedHome === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = savedHome;
});

function store() {
  return openStore(":memory:");
}

/** Prompts from oldest to newest, one a minute apart in one session unless given. */
function fill(db: DatabaseSync, texts: string[], from: number, session = "s1") {
  texts.forEach((t, i) => savePrompt(db, session, from + i * 60_000, t));
}

// @req COACH-4
test("the report calibrates for 10 prompts, then gives a 14-day score, its change and a sentence", () => {
  const db = store();
  assert.equal(coachReport(db, NOW).sentence, "No prompts scored yet. Your next prompt in this project starts the Coach.");
  fill(db, [MID(1), MID(2), "yes"], NOW - 3600_000);
  let r = coachReport(db, NOW);
  assert.equal(r.calibrating, true);
  assert.equal(r.score, null);
  assert.equal(r.scored, 2, "a reply isn't scored");
  assert.equal(r.sentence, `Calibrating (2/${CALIBRATION}): a few more prompts and the Coach has a score.`);
  // Older prompts (15–27 days ago) set the earlier fortnight; recent ones the current.
  fill(db, Array.from({ length: 12 }, (_, i) => MID(i + 10)), NOW - 27 * DAY, "old");
  fill(db, Array.from({ length: 12 }, (_, i) => GOOD(i)), NOW - 2 * DAY + 3600_000, "new");
  r = coachReport(db, NOW);
  assert.equal(r.calibrating, false);
  assert.ok(r.score! >= 70, String(r.score));
  assert.ok(r.change! > 0, String(r.change));
  assert.equal(r.band, r.score! >= 85 ? "Sharp" : "Solid");
  assert.match(r.sentence, new RegExp(`^Prompting is ${r.band} \\(${r.score}\\) and up ${r.change} this fortnight\\.`));
  assert.equal(r.days.length, 14);
  assert.deepEqual([r.days.at(-1)!.prompts, r.days.at(-2)!.prompts, r.days.at(-3)!.prompts], [2, 12, 0]);
  assert.ok(r.best! >= r.score! - 1);
  assert.equal(r.successCheckRate, 12 / 14);
  assert.equal(r.prompts.length, 27);
  assert.equal(r.prompts[0]!.session, "s1", "newest first");
  assert.equal(coachReport(db, NOW, { limit: 2 }).prompts.length, 2);
  assert.equal(coachReport(db, NOW, { limit: 999 }).prompts.length, 27);
});

// @req COACH-5
test("mastery per skill, one focus tip with a before/after from your history, and a prompt in full", () => {
  const db = store();
  fill(db, Array.from({ length: 9 }, (_, i) => `Fix the crash in src/api/server${i}.ts when the body is empty`), NOW - DAY);
  fill(db, [GOOD(99)], NOW - DAY / 2, "s2");
  const r = coachReport(db, NOW);
  const success = r.skills.find((s) => s.skill === "success")!;
  assert.equal(success.samples, 10);
  assert.equal(r.weakest!.skill, "success");
  assert.equal(r.focus!.skill, "success");
  assert.match(r.focus!.tip, /how to check it worked/);
  assert.deepEqual(r.focus!.example, { before: "Fix the crash in src/api/server8.ts when the body is empty", added: " Then run `<test command>` and confirm <expected result>.", note: null });
  assert.equal(r.focus!.good, GOOD(99), "a time you got it right");
  assert.match(r.sentence, /Next step up: success checks\./);
  assert.ok(r.skills.find((s) => s.skill === "examples")!.samples === 0 && r.skills.find((s) => s.skill === "examples")!.score === null);
  // One prompt in full.
  const p = r.prompts.find((x) => x.session === "s2")!;
  const one = coachReport(db, NOW, { session: "s2", at: p.at }).selected!;
  assert.equal(one.text, GOOD(99));
  assert.equal(one.verify, true);
  assert.equal(one.gap, null);
  assert.ok(one.judgeTokens > 300);
  assert.equal(coachReport(db, NOW, { session: "s2", at: 1 }).selected, null);
  assert.equal(coachReport(db, NOW).selected, null);
});

// @req COACH-2
test("a correction or interrupt next counts against the prompt, and so does tool churn", () => {
  const db = store();
  savePrompt(db, "s", NOW - 600_000, "Add a CSV export to the report page with the same columns as the table");
  savePrompt(db, "s", NOW - 500_000, "no, I meant the summary page instead of the report page here");
  savePrompt(db, "s", NOW - 400_000, "Add a PDF export to the summary page with the same columns as the table");
  for (let i = 0; i < 3; i++)
    db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values (?, 'tool', 'Bash', ?, ?, 'error')").run(`e${i}`, "s/agent-x", NOW - 390_000 + i);
  // A correction much later isn't about this prompt.
  savePrompt(db, "t", NOW - 10 * 3600_000, "Add a CSV export to the report page with the same columns as the table now");
  savePrompt(db, "t", NOW - 3600_000, "no wait, also add one for the summary page with the same columns as before");
  const [late, , first, , third] = coached(db);
  assert.equal(late!.corrected, false);
  assert.equal(first!.corrected, true);
  assert.deepEqual(first!.skills.fit!.hits, ["corrected"]);
  const plain = coached(store());
  assert.equal(plain.length, 0);
  const clean = store();
  savePrompt(clean, "s", 1, "Add a PDF export to the summary page with the same columns as the table");
  assert.equal(third!.score, coached(clean)[0]!.score! - 4, "three failed tool calls before the next prompt");
  const card = coachReport(db, NOW, { session: "s", at: first!.at }).selected!;
  assert.equal(card.corrected, true);
  assert.equal(card.skills.find((k) => k.skill === "fit")!.score, 60);
});

// @req COACH-3
test("near-duplicate prompts are caught across the store, and only scored prompts are remembered for it", () => {
  const db = store();
  const text = "Implement the export button. Only change the toolbar; don't touch the API. Run npm test and confirm it passes.";
  // A store with scores already in it (read back once, then kept in memory).
  db.prepare("insert into prompts (session, at, text) values ('x', 1, ?)").run(text);
  db.prepare("insert into prompt_scores (session, at, intent, score, skills_json) values ('x', 1, 'feature', 80, '{}')").run();
  savePrompt(db, "s", 10, text);
  savePrompt(db, "s", 10, text); // read twice: stored once
  for (let i = 0; i < 31; i++) savePrompt(db, "s", 100 + i, `${MID(i)} and also change the colour to ${i} shades of grey please`);
  savePrompt(db, "s", 200, "yes");
  const rows = coached(db);
  assert.equal(rows.find((r) => r.at === 10)!.repeated, true);
  assert.equal(rows.filter((r) => r.at === 10).length, 1);
  assert.equal(rows.find((r) => r.at === 200)!.score, null);
  assert.equal(coachReport(db, NOW, { session: "s", at: 10 }).selected!.repeated, true);
});

// @req COACH-10
test("milestones: a new personal best, mastery level-ups and a first success check; no streaks or points", () => {
  const db = store();
  fill(db, Array.from({ length: 10 }, (_, i) => MID(i)), NOW - 5 * DAY);
  fill(db, Array.from({ length: 10 }, (_, i) => GOOD(i)), NOW - 2 * DAY, "s2");
  const r = coachReport(db, NOW);
  const kinds = new Set(r.moments.map((m) => m.kind));
  assert.ok(kinds.has("best") && kinds.has("level") && kinds.has("first"), JSON.stringify(r.moments));
  assert.ok(r.moments.some((m) => /is now (Practising|Proficient|Mastered)\./.test(m.text)));
  assert.ok(r.moments.length <= 10);
  assert.ok(r.moments.every((m, i) => i === 0 || r.moments[i - 1]!.at >= m.at), "newest first");
  // The weekly recap: the biggest gain this week over last, the best and next week's focus.
  assert.equal(r.recap.weekOf, "2026-11-30");
  assert.equal(r.recap.best, r.best);
  const db2 = store();
  fill(db2, Array.from({ length: 6 }, (_, i) => `Fix the crash in src/api/server${i}.ts when the body is empty`), NOW - 10 * DAY);
  fill(db2, Array.from({ length: 6 }, (_, i) => GOOD(i)), NOW - DAY, "s2");
  const g = coachReport(db2, NOW);
  assert.equal(g.recap.gain!.skill, "success");
  assert.ok(g.recap.gain!.delta >= 3);
  assert.match(g.sentence, /Biggest gain: success checks\./);
  const top = store();
  fill(top, Array.from({ length: 6 }, (_, i) => GOOD(i)), NOW - DAY);
  assert.equal(coachReport(top, NOW).weakest, null, "every skill at 85 or more: nothing to focus on");
  assert.equal(coachReport(top, NOW).focus, null);
  // Nothing in the report counts days in a row, ranks people or totals points.
  assert.doesNotMatch(JSON.stringify(Object.keys(r)), /streak|leader|points|rank/i);
});

// @req COACH-8 BUD-2
test("the judge runs only when asked, through claude -p with Haiku, and is cached for 24 hours", () => {
  const db = store();
  savePrompt(db, "s", NOW - 1000, MID(1));
  let calls = 0;
  setJudgeRunner((input) => {
    calls++;
    assert.match(input, /Intent: feature/);
    assert.match(input, /Add a CSV export/);
    return 'Sure: {"score": 140, "strength": "clear", "gap": "no check", "rewrite": "Add a CSV export… Run npm test."}';
  });
  const a = judge(db, "s", NOW - 1000, NOW);
  assert.deepEqual([a.cached, a.score, a.rewrite], [false, 100, "Add a CSV export… Run npm test."]);
  assert.ok(readSpend().some((x) => x.part === "judge" && x.at === NOW && x.usd! > 0), "the judging is recorded as Wit's own spend");
  assert.deepEqual(readSpend().filter((x) => x.part === "judge").map((x) => [x.tokens, x.est]), [[estimateTokens(MID(1)), true]], "with its tokens, an estimate (BUD-7)");
  const b = judge(db, "s", NOW - 1000, NOW + 1000);
  assert.deepEqual([b.cached, calls], [true, 1], "asked again within a day: no second spend");
  judge(db, "s", NOW - 1000, NOW + 2 * DAY);
  assert.equal(calls, 2);
  assert.equal(coachReport(db, NOW, { session: "s", at: NOW - 1000 }).selected!.judged!.rewrite, "Add a CSV export… Run npm test.");
  assert.throws(() => judge(db, "s", 1, NOW), /No such prompt/);
  const judgePrompt = (text: string, intent: string) => parseJudged(askJudge(text, intent));
  setJudgeRunner(() => "no json here");
  assert.throws(() => judgePrompt("x", "fix"), /didn't answer with JSON/);
  setJudgeRunner(() => '{"score": "high"}');
  assert.throws(() => judgePrompt("x", "fix"), /incomplete/);
  setJudgeRunner(() => '{"score": 50, "rewrite": "better", "strength": 3}');
  assert.deepEqual(judgePrompt("x", "fix"), { score: 50, strength: "", gap: "", rewrite: "better" });
  assert.equal(estimateTokens("abcd"), estimateTokens("") + 1);
  // The real runner: a fake `claude` on the path that echoes its arguments.
  const bin = mkdtempSync(join(tmpdir(), "wit-claude-"));
  const fake = join(bin, "claude");
  writeFileSync(fake, '#!/bin/sh\ncat >/dev/null\necho "{\\"args\\": \\"$*\\"}"\n');
  chmodSync(fake, 0o755);
  assert.equal(JSON.parse(claudeRunner("hi", fake)).args, "-p --model haiku");
  const failing = join(bin, "failing");
  writeFileSync(failing, "#!/bin/sh\necho nope >&2\nexit 3\n");
  chmodSync(failing, 0o755);
  assert.throws(() => claudeRunner("hi", failing), /exited with 3: nope/);
  assert.throws(() => claudeRunner("hi", join(bin, "missing")), /Couldn't run .*Install Claude Code/);
  // With nothing set, the CLI on the path (none here).
  const path = process.env.PATH;
  process.env.PATH = mkdtempSync(join(tmpdir(), "wit-nopath-"));
  assert.throws(() => claudeRunner("hi"), /Couldn't run claude/);
  process.env.PATH = path;
  process.env.WIT_CLAUDE_BIN = fake;
  setJudgeRunner();
  assert.throws(() => judgePrompt("x", "fix"), /incomplete/, "the default runner is the CLI");
  delete process.env.WIT_CLAUDE_BIN;
});

// @req COACH-8 BUD-2
test("an answer the judge cannot use is still recorded as spend, and a judge that never ran is not", () => {
  const db = store();
  savePrompt(db, "s", NOW - 1000, MID(2));
  const lines = () => readSpend().filter((x) => x.part === "judge");
  const had = lines().length;
  const judged = () => (db.prepare("select judged from prompt_scores where session = 's' and at = ?").get(NOW - 1000) as { judged: string | null }).judged;
  // The model answered, in prose: billed, so recorded, though there is nothing to show or cache.
  setJudgeRunner(() => "no json here");
  assert.throws(() => judge(db, "s", NOW - 1000, NOW + 5, "proj"), /didn't answer with JSON/);
  assert.deepEqual(lines().slice(had).map((x) => [x.at, x.count, x.tokens, x.est, x.project]), [[NOW + 5, 1, estimateTokens(MID(2)), true, "proj"]]);
  assert.ok(lines().at(-1)!.usd! > 0);
  assert.equal(judged(), null, "an answer that can't be used is not cached: trying again asks again");
  // It answered with JSON that has no rewrite: recorded too.
  setJudgeRunner(() => '{"score": "high"}');
  assert.throws(() => judge(db, "s", NOW - 1000, NOW + 6), /incomplete/);
  assert.deepEqual(lines().slice(had).map((x) => x.at), [NOW + 5, NOW + 6]);
  // The CLI could not be run (missing, signed out, timed out): no answer, and nothing recorded.
  setJudgeRunner(() => {
    throw new Error("Couldn't run claude: spawnSync claude ENOENT");
  });
  assert.throws(() => judge(db, "s", NOW - 1000, NOW + 7), /Couldn't run claude/);
  assert.equal(lines().length, had + 2, "a judge that never ran spent nothing");
  // A usable answer after the failures: one more line, and it is cached.
  setJudgeRunner(() => '{"score": 70, "rewrite": "better"}');
  assert.equal(judge(db, "s", NOW - 1000, NOW + 8).rewrite, "better");
  assert.equal(lines().length, had + 3);
  assert.equal(JSON.parse(judged()!).rewrite, "better");
});

// @req BUD-2 BUD-7
test("the judge's dollars are the text sent at the input price plus the reply's allowance at the output price, each counted once", () => {
  const db = store();
  const text = MID(3);
  savePrompt(db, "s", NOW - 1000, text);
  setJudgeRunner(() => '{"score": 70, "rewrite": "better"}');
  judge(db, "s", NOW - 1000, NOW + 9);
  const line = readSpend().filter((x) => x.part === "judge").at(-1)!;
  assert.equal(line.at, NOW + 9);
  assert.equal(REPLY_TOKENS, 300);
  assert.equal(sentTokens(text), Math.ceil((RUBRIC.length + text.length) / 4), "the rubric and the prompt at about 4 characters a token");
  assert.equal(estimateTokens(text), sentTokens(text) + REPLY_TOKENS, "the tokens shown before judging are the text sent plus the reply's allowance");
  assert.equal(line.tokens, estimateTokens(text));
  // Haiku 4.5 at list price: $1 a million in, $5 a million out. The allowance is output only.
  assert.equal(line.usd, (sentTokens(text) * 1 + REPLY_TOKENS * 5) / 1e6);
  assert.equal(line.usd, costOf("claude-haiku-4-5", { tokensIn: estimateTokens(text) - 300, tokensOut: 300, tokensCached: 0 }));
});

// @req COACH-9
test("'this tip is wrong' makes that skill count less, within bounds, dismisses the tip and logs why", () => {
  const db = store();
  savePrompt(db, "s", NOW - 1000, "Fix the crash in src/api/server.ts when the body is empty");
  const before = coached(db)[0]!.score!;
  const f = feedback(db, "s", NOW - 1000, "success", NOW);
  assert.equal(f.weight, 0.9);
  assert.ok(coached(db)[0]!.score! > before, "the gap's skill counts less");
  const card = coachReport(db, NOW, { session: "s", at: NOW - 1000 }).selected!;
  assert.equal(card.dismissed, true);
  for (let i = 0; i < 20; i++) feedback(db, "s", NOW - 1000, "success", NOW);
  assert.equal(JSON.parse(getState(db, "weights")!).success, 0.5, "never under half");
  const history = JSON.parse(getState(db, "history")!);
  assert.equal(history.length, 21);
  assert.match(history[0].reason, /marked wrong on a prompt from 2026-12-06/);
  assert.throws(() => feedback(db, "s", 1, "vibes", NOW), /No skill vibes/);
  for (let i = 0; i < 40; i++) feedback(db, "s", NOW - 1000, "fit", NOW);
  assert.equal(JSON.parse(getState(db, "history")!).length, 50);
});

// @req COACH-7
test("starting fresh deletes scores, tuning and prompt text, and a rebuild can't bring them back", () => {
  const db = store();
  fill(db, [MID(1), MID(2)], NOW - DAY);
  feedback(db, "s1", NOW - DAY, "success", NOW);
  const r = resetPrompts(db, NOW);
  assert.deepEqual(r, { resetAt: NOW, forget: true, scores: 2, texts: 2 });
  assert.equal(getState(db, "weights"), null);
  assert.deepEqual(resetPoint(db), { at: NOW, forget: true });
  assert.equal(coachReport(db, NOW).scored, 0);
  assert.equal(coachReport(db, NOW).resetAt, NOW);
  assert.equal((db.prepare("select count(*) as n from prompts where text is not null").get() as { n: number }).n, 0);
  // Read again (a rebuilt store reads every transcript): kept without text, unscored.
  savePrompt(db, "s1", NOW - 3 * DAY, MID(3));
  assert.equal((db.prepare("select text from prompts where at = ?").get(NOW - 3 * DAY) as { text: string | null }).text, null);
  savePrompt(db, "s1", NOW + 1000, MID(4));
  assert.equal(coachReport(db, NOW + 2000).scored, 1, "new prompts are scored again");
  // Keeping past text: only the scores go.
  const keep = store();
  fill(keep, [MID(1)], NOW - DAY);
  assert.deepEqual(resetPrompts(keep, NOW, { forget: false }), { resetAt: NOW, forget: false, scores: 1, texts: 0 });
  savePrompt(keep, "s1", NOW - 2 * DAY, MID(9));
  assert.equal((keep.prepare("select text from prompts where at = ?").get(NOW - 2 * DAY) as { text: string }).text, MID(9));
  assert.equal(coachReport(keep, NOW).scored, 0);
});

/** A project with one transcript holding `prompts`; returns its root and the transcripts folder. */
function projectWith(prompts: string[], t0: number) {
  const tmp = mkdtempSync(join(tmpdir(), "wit-coach-"));
  const root = join(tmp, "proj");
  mkdirSync(root);
  const dir = join(tmp, "projects", slug(root));
  mkdirSync(dir, { recursive: true });
  const lines = prompts.map((text, i) => JSON.stringify({ type: "user", sessionId: "s", cwd: root, timestamp: new Date(t0 + i * 60_000).toISOString(), message: { role: "user", content: text } }));
  writeFileSync(join(dir, "s.jsonl"), lines.join("\n") + "\n");
  return { root, projects: join(tmp, "projects"), file: join(dir, "s.jsonl") };
}

// @req COACH-6
test("past prompts are backfilled from transcripts with their full text, and new ones scored as they arrive", () => {
  const long = `${GOOD(1)} ${"more detail ".repeat(40)}`;
  const { root, projects, file } = projectWith([long, "yes"], Date.now() - DAY);
  const db = store();
  ingest(db, { root, projectsDir: projects, logDirs: [] });
  const rows = coached(db);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.text.length, long.trim().replace(/\s+/g, " ").length, "the whole prompt, not a 160-character excerpt");
  writeFileSync(file, JSON.stringify({ type: "user", sessionId: "s", cwd: root, timestamp: new Date().toISOString(), message: { role: "user", content: MID(5) } }) + "\n", { flag: "a" });
  ingest(db, { root, projectsDir: projects, logDirs: [] });
  assert.equal(coached(db).length, 3);
  // Other views still see the short excerpt.
  const tasks = answer("wit_tasks", { range: "7d", project: root }, { root }) as { list: { prompt: string }[] };
  assert.ok(Array.isArray(tasks.list));
});

// @req COACH-7 COACH-11 MODEL-7 BUD-16
test("wit_prompts and the CLI show the Coach; reset works from the CLI and isn't offered over MCP", async () => {
  const { root, projects } = projectWith([MID(1), "no, I meant the summary page instead of that one", MID(2)], Date.now() - 3600_000);
  const p = project(root, { db: ":memory:", projectsDir: projects });
  const out: string[] = [];
  const io = { log: (l: string) => out.push(l), error: (l: string) => out.push(l), status: () => {} };
  await main(["prompts", "--project", root], io);
  assert.match(out.at(-1)!, /^Calibrating \(3\/10\)/);
  assert.match(out.at(-1)!.split("\n")[1]!, /^(Model fit|Calibrating|No prompts with a model)/, "then model fit's sentence");
  // Calibrated with a focus: the CLI names it.
  for (let i = 0; i < 12; i++) savePrompt(p.db, "s9", Date.now() - 1000 * (i + 5), `Fix the crash in src/api/server${i}.ts when the body is empty`);
  await main(["prompts", "--project", root], io);
  assert.match(out.at(-1)!, /^Prompting is .*\n(Model fit|Calibrating|No prompts with a model).*\nThis week's focus, Success check: /);
  await main(["prompts", "reset", "--keep-past", "--project", root], io);
  assert.match(out.at(-1)!, /^Started fresh: deleted 15 prompt scores\. Prompts from before now won't come back\.$/);
  await main(["prompts", "reset", "--project", root], io);
  assert.match(out.at(-1)!, /deleted 0 prompt scores and the text of 15 prompts/);
  const tool = TOOLS.find((t) => t.name === "wit_prompts_reset")!;
  assert.deepEqual([tool.write, tool.mcp], [true, false]);
  assert.equal((tool.run(p, { forget: "false" }, Date.now()) as { forget: boolean }).forget, false);
  assert.equal((answer("wit_prompts", {}, { root }) as { scored: number }).scored, 0);
  await main(["prompts", "--project", root], io);
  assert.match(out.at(-1)!, /^No prompts scored yet\. Your next prompt in this project starts the Coach\.\n/);
  // The judge through the API, with a stand-in for the CLI.
  const t9 = Date.now() + 5000;
  savePrompt(p.db, "s9", t9, MID(7));
  setJudgeRunner(() => '{"score": 70, "rewrite": "better"}');
  const j = TOOLS.find((t) => t.name === "wit_prompt_judge")!.run(p, { session: "s9", at: t9 }, Date.now()) as { rewrite: string };
  assert.equal(j.rewrite, "better");
  assert.equal(readSpend().filter((x) => x.part === "judge").at(-1)!.project, slug(root), "the tool tags the judge's spend with its project (BUD-16)");
  setJudgeRunner();
});

// @req COACH-7 DATA-19
test("a reset that deletes prompt text names each damaged store Wit set aside, which may still hold prompts, and deletes none; one that keeps the text, or with none set aside, says nothing of them", async () => {
  const { root, projects } = projectWith([MID(1)], Date.now() - 3600_000);
  const home = mkdtempSync(join(homedir(), "aside-"));
  const db = join(home, "p.db");
  const p = project(root, { db, projectsDir: projects });
  const out: string[] = [];
  const io = { log: (l: string) => out.push(l), error: (l: string) => out.push(l), status: () => {} };
  const reset = async (...flags: string[]) => (await main(["prompts", "reset", ...flags, "--project", root], io), out.at(-1)!);
  const ask = (input = {}) => TOOLS.find((t) => t.name === "wit_prompts_reset")!.run(p, input, NOW) as Record<string, unknown>;
  const plain = /^Started fresh: deleted \d+ prompt scores?(?: and the text of \d+ prompts?)?\. Prompts from before now won't come back\.$/;
  assert.match(await reset(), plain, "nothing set aside");
  assert.deepEqual(Object.keys(ask()), ["resetAt", "forget", "scores", "texts"]);
  writeFileSync(`${db}.broken`, "old");
  const shown = `~/${basename(home)}/p.db.broken`;
  const one = `Still on disk: ${shown}. Wit set this file aside when the store was damaged, and it may still hold prompts; deleting it clears them.`;
  const [first, second] = (await reset()).split("\n");
  assert.match(first!, plain);
  assert.equal(second, one);
  assert.deepEqual([ask().setAside, ask().note], [[shown], one]);
  writeFileSync(`${db}.broken-2`, "older");
  assert.equal(ask().note, `Still on disk: ${shown}, ${shown}-2. Wit set these files aside when the store was damaged, and they may still hold prompts; deleting them clears them.`);
  assert.match(await reset("--keep-past"), plain, "the text is kept: nothing was promised");
  assert.deepEqual(Object.keys(ask({ forget: false })), ["resetAt", "forget", "scores", "texts"]);
  assert.deepEqual([existsSync(`${db}.broken`), existsSync(`${db}.broken-2`)], [true, true], "Wit deletes neither");
});

// @req COACH-2
test("the Coach's sentence names the biggest gain, else the weakest skill, else just the band", () => {
  assert.match(sentence(20, false, 74, 6, "success", "context"), /up 6 this fortnight\. Biggest gain: success checks\.$/);
  assert.match(sentence(20, false, 74, null, null, "context"), /Next step up: context\.$/);
  assert.equal(sentence(20, false, 90, null, null, null), "Prompting is Sharp (90).");
  assert.match(sentence(20, false, 60, -4, null, null), / and down 4 this fortnight\.$/, "a fall reads down, whatever the date the suite runs on");
});
