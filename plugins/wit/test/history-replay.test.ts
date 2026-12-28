// Replay TDD in History's panel (PRAC-31, web/src/history/replay.js): the panel's section for the commit at the
// playhead, the dialog's body from wit_replay_status, a run in words, the argv as a shell reads it, and the watch that
// reads a run's status until it ends. Pure: fetch and timers are passed in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createReplayDialog, createReplayWatch, RP_NETWORK, rpArgvText, rpDialog, rpLimitWords, rpPanel, rpRefusedWords, rpRunWords } from "../web/src/history/replay.js";

const SHA = "a1b2c3d4e5f6".padEnd(40, "0");
const HASH = "f".repeat(64);
const run = (o: Record<string, unknown> = {}) => ({ sha: SHA, commandHash: HASH, lockfileHash: "", verdict: null, red: null, green: null, tests: null, startedAt: 1, endedAt: null, state: "running", seq: 1, ...o });
const status = (o: Record<string, unknown> = {}) => ({ sha: SHA, argv: ["node", "--test", "--test-reporter-destination=<tmp>/junit.xml", "test/a.test.mjs"], argvHash: HASH, folder: "/home/me/.wit/replays/-work-proj", timeoutS: 600, runnable: true, why: null, run: null, ...o });
const BAD = '"><img src=x onerror=alert(1)>';

// @req PRAC-31
test("the argv as one line a shell reads: plain words as they are, <tmp> left as the placeholder it is, anything else single-quoted (a quote inside closed and escaped), an empty word as ''", () => {
  assert.equal(rpArgvText(["node", "--test", "--test-reporter-destination=<tmp>/junit.xml", "test/a.test.mjs"]), "node --test --test-reporter-destination=<tmp>/junit.xml test/a.test.mjs");
  assert.equal(rpArgvText(["node", "-e", "setInterval(() => {}, 9)"]), "node -e 'setInterval(() => {}, 9)'");
  assert.equal(rpArgvText(["echo", "it's", "", "a>b", "$HOME", "x@y:1,2%+="]), `echo 'it'\\''s' '' 'a>b' '$HOME' x@y:1,2%+=`);
});

// @req PRAC-31
test("the time limit in words, for each of the two runs: seconds under a minute and when not whole minutes, else minutes, else hours; one is singular", () => {
  assert.equal(rpLimitWords(600), "10 minutes for each of the two runs");
  assert.equal(rpLimitWords(60), "1 minute for each of the two runs");
  assert.equal(rpLimitWords(45), "45 seconds for each of the two runs");
  assert.equal(rpLimitWords(1), "1 second for each of the two runs");
  assert.equal(rpLimitWords(90), "90 seconds for each of the two runs");
  assert.equal(rpLimitWords(3600), "1 hour for each of the two runs");
  assert.equal(rpLimitWords(7200), "2 hours for each of the two runs");
});

// @req PRAC-31
test("a run in words: running, stopped, failed, and done with its verdict and counts (none when nothing ran); a refusal as the status line says it", () => {
  assert.equal(rpRunWords(run()), "Replaying a1b2c3d's tests…");
  assert.equal(rpRunWords(run({ state: "cancelled" })), "The replay of a1b2c3d was stopped.");
  assert.equal(rpRunWords(run({ state: "failed" })), "The replay of a1b2c3d failed before it gave a verdict.");
  assert.equal(rpRunWords(run({ state: "done", verdict: "red-then-green", red: 2, green: 2, tests: 2 })), "Replayed a1b2c3d: red-then-green (2 tests: 2 red against its parent, 2 green at the commit).");
  assert.equal(rpRunWords(run({ state: "done", verdict: "tests already passed without the change", red: 0, green: 1, tests: 1 })), "Replayed a1b2c3d: tests already passed without the change (1 test: 0 red against its parent, 1 green at the commit).");
  assert.equal(rpRunWords(run({ state: "done", verdict: "not runnable: dependencies differ", red: 0, green: 0, tests: 0 })), "Replayed a1b2c3d: not runnable: dependencies differ.");
  assert.equal(rpRefusedWords("Refused: the replay command changed: read the dialog again"), "Couldn't start the replay: Refused: the replay command changed: read the dialog again.");
  assert.equal(rpRefusedWords(undefined), "Couldn't start the replay: try again.");
  assert.equal(rpRefusedWords("HTTP 500", "stop"), "Couldn't stop the replay: HTTP 500.");
});

// @req PRAC-31
test("the panel's section for the commit at the playhead: its short SHA and subject, Replay as a button that opens the dialog; a run of this commit said under it; a run in flight, of any commit, said with Stop in place of Replay", () => {
  const idle = rpPanel({ sha: SHA.slice(0, 12), subject: "feat: <sub>", run: null });
  assert.match(idle, /^<section class="rp" aria-labelledby="rp-h"><h4 id="rp-h">Commit <code>a1b2c3d<\/code><\/h4><p class="meta rp-subj">feat: &lt;sub&gt;<\/p>/);
  assert.match(idle, /<button type="button" class="btn" data-replay="a1b2c3d4e5f6" aria-haspopup="dialog">Replay its tests…<\/button>/);
  assert.ok(!idle.includes("rp-run"));
  assert.ok(!rpPanel({ sha: SHA.slice(0, 12), subject: null, run: null }).includes("rp-subj"), "no subject, no line");
  const done = rpPanel({ sha: SHA.slice(0, 12), subject: "feat", run: run({ state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 }) });
  assert.match(done, /data-replay=.*<p class="rp-run">Replayed a1b2c3d: red-then-green \(1 test: 1 red against its parent, 1 green at the commit\)\.<\/p>/);
  const other = rpPanel({ sha: "0123456789ab", subject: "feat", run: run({ state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 }) });
  assert.ok(!other.includes("rp-run"), "another commit's finished run isn't this commit's");
  const flying = rpPanel({ sha: "0123456789ab", subject: "feat", run: run() });
  assert.match(flying, /<p class="rp-run">Replaying a1b2c3d's tests…<\/p><button type="button" id="rp-stop" class="btn">Stop the replay<\/button><\/section>$/);
  assert.ok(!flying.includes("data-replay"), "one run per project: no second Replay while one runs");
});

// @req PRAC-31
test("the dialog: while read, reading; then the command, folder and time limit with the network sentence and Run the tests; a finished run of this command kept is named, with Run again; a run in flight, a commit it can't replay or a failed read offer no Run", () => {
  const reading = rpDialog(null, { sha: SHA.slice(0, 12) });
  assert.equal(reading.run, null);
  assert.match(reading.html, /^<h2 id="replay-h">Replay a1b2c3d's tests\?<\/h2><p id="replay-d" class="meta">Reading the command…<\/p>$/);
  const ready = rpDialog(status(), { sha: SHA.slice(0, 12) });
  assert.deepEqual(ready.run, { label: "Run the tests", again: false });
  assert.equal(RP_NETWORK, "Your test command runs as written and may reach the network.");
  assert.match(ready.html, /<p id="replay-d">Wit runs this commit's tests against its parent's code, then at the commit, each in a fresh clone with no repository hooks\. Your test command runs as written and may reach the network\.<\/p>/);
  assert.match(ready.html, /<dt>Command<\/dt><dd><code id="rp-argv">node --test --test-reporter-destination=&lt;tmp&gt;\/junit\.xml test\/a\.test\.mjs<\/code><\/dd>/);
  assert.match(ready.html, /<dt>Folder<\/dt><dd><code id="rp-folder">\/home\/me\/\.wit\/replays\/-work-proj<\/code><\/dd><dt>Time limit<\/dt><dd id="rp-limit">10 minutes for each of the two runs<\/dd>/);
  assert.ok(!ready.html.includes("rp-last"));
  const kept = rpDialog(status({ run: run({ state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 }) }), { sha: SHA.slice(0, 12) });
  assert.deepEqual(kept.run, { label: "Run again", again: true });
  assert.match(kept.html, /<p class="meta rp-last">Replayed a1b2c3d: red-then-green \(1 test: 1 red against its parent, 1 green at the commit\)\. Running it again replaces that result\.<\/p>$/);
  const stale = rpDialog(status({ run: run({ state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1, commandHash: "e".repeat(64) }) }), { sha: SHA.slice(0, 12) });
  assert.deepEqual(stale.run, { label: "Run the tests", again: false }, "a run of another command isn't this one's");
  assert.ok(!stale.html.includes("rp-last"));
  const stopped = rpDialog(status({ run: run({ state: "cancelled" }) }), { sha: SHA.slice(0, 12) });
  assert.deepEqual(stopped.run, { label: "Run the tests", again: false }, "only a finished run is kept");
  const flying = rpDialog(status({ run: run() }), { sha: SHA.slice(0, 12) });
  assert.equal(flying.run, null);
  assert.match(flying.html, /<p id="replay-d">Replaying a1b2c3d's tests… Stop it from History's panel\.<\/p>$/);
  const none = rpDialog(status({ argv: null, runnable: false, why: "no tests" }), { sha: SHA.slice(0, 12) });
  assert.equal(none.run, null);
  assert.match(none.html, /<p id="replay-d">This commit changed no test file, so there is nothing to replay\.<\/p>$/);
  const deps = rpDialog(status({ runnable: false, why: "not runnable: dependencies differ" }), { sha: SHA.slice(0, 12) });
  assert.equal(deps.run, null);
  assert.match(deps.html, /<p id="replay-d">Wit can't replay this commit: dependencies differ\.<\/p>$/);
  const failed = rpDialog(null, { sha: SHA.slice(0, 12), error: "Invalid: no commit abc in this project" });
  assert.equal(failed.run, null);
  assert.match(failed.html, /<p id="replay-d">Couldn't read the command: Invalid: no commit abc in this project\.<\/p>$/);
  assert.match(rpDialog(null, { sha: SHA.slice(0, 12), error: "" }).html, /Couldn't read the command: try again\./);
});

// @req PRAC-31 PKG-10
test("untrusted text (the command, folder, subject, verdict, reason, error) reaches the panel and dialog only escaped", () => {
  const html = [
    rpPanel({ sha: SHA.slice(0, 12), subject: BAD, run: run({ state: "done", verdict: BAD, tests: 0 }) }),
    rpDialog(status({ argv: ["node", BAD], folder: BAD, run: run({ state: "done", verdict: BAD, tests: 0 }) }), { sha: SHA.slice(0, 12) }).html,
    rpDialog(status({ runnable: false, why: BAD }), { sha: SHA.slice(0, 12) }).html,
    rpDialog(null, { sha: SHA.slice(0, 12), error: BAD }).html,
  ].join("");
  assert.ok(!html.includes("<img"), html);
});

// @req PRAC-31
test("the watch reads a commit's status until its run ends: each answer to onRun, the end once to onEnd; a failed read is tried again; watching again or stopping drops what an earlier watch had in flight", async () => {
  const answers: unknown[] = [];
  let fail = 0;
  const timers: { fn: () => void; ms: number; off: boolean }[] = [];
  const seen: unknown[] = [];
  const ended: unknown[] = [];
  const asked: string[] = [];
  const w = createReplayWatch({
    fetch: async (args: { sha: string }) => {
      asked.push(args.sha);
      if (fail-- > 0) throw new Error("busy");
      return answers.shift();
    },
    schedule: (fn: () => void, ms: number) => {
      const t = { fn, ms, off: false };
      timers.push(t);
      return () => { t.off = true; };
    },
    onRun: (r: unknown) => seen.push(r),
    onEnd: (r: unknown) => ended.push(r),
  });
  const tick = async () => { const t = timers.shift()!; assert.ok(!t.off); t.fn(); await new Promise((r) => setTimeout(r, 0)); return t.ms; };
  answers.push(status({ run: run() }), status({ run: run({ state: "done", verdict: "red-then-green" }) }));
  w.watch(SHA);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(seen.length, 1);
  assert.equal(await tick(), 1000, "read again a second later while it runs");
  assert.deepEqual(ended.map((r) => (r as { state: string }).state), ["done"]);
  assert.equal(seen.length, 2);
  assert.equal(timers.length, 0, "no more reads once it ended");
  // A failed read is tried again, slower.
  fail = 1;
  answers.push(status({ run: null }));
  w.watch(SHA);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await tick(), 2000);
  assert.deepEqual(seen.at(-1), null, "no run: nothing to say but that");
  assert.equal(ended.at(-1), null);
  // stop() cancels a pending read; an empty answer is no run.
  answers.push(status({ run: run() }));
  w.watch(SHA);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(timers.length, 1);
  w.stop();
  assert.ok(timers.shift()!.off, "stop cancels the pending read");
  w.watch(SHA);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([seen.at(-1), ended.at(-1)], [null, null]);
  // Watching again (or stopping) drops the earlier watch's answer and its timer.
  let late: (v: unknown) => void = () => {};
  const slow = createReplayWatch({ fetch: () => new Promise((r) => { late = r; }), schedule: (fn: () => void) => { timers.push({ fn, ms: 0, off: false }); return () => {}; }, onRun: (r: unknown) => seen.push(r), onEnd: (r: unknown) => ended.push(r) });
  const n = seen.length;
  slow.watch(SHA);
  slow.stop();
  late(status({ run: run() }));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(seen.length, n, "a stopped watch says nothing");
  const rejects: ((e: unknown) => void)[] = [];
  let scheduled = 0;
  const flaky = createReplayWatch({ fetch: () => new Promise((_, no) => { rejects.push(no); }), schedule: () => { scheduled++; return () => {}; }, onRun: () => assert.fail("never"), onEnd: () => assert.fail("never") });
  flaky.watch(SHA);
  flaky.watch(SHA);
  rejects[0]!(new Error("gone"));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(scheduled, 0, "an earlier watch's failed read isn't tried again");
  assert.deepEqual(asked.slice(0, 2), [SHA, SHA], "each read asks for the commit watched");
});

// @req PRAC-31
test("the dialog's life: open shows reading, then the commit's status (a run in flight watched); a failed read is said; Run gives the run's input (the status's SHA, the argv's hash it showed, again when a finished run is kept), and nothing when it offered no Run; an answer for a dialog closed or opened since is dropped", async () => {
  const shown: { html: string; run: unknown }[] = [];
  const watched: string[] = [];
  const pending: { sha: string; ok: (v: unknown) => void; no: (e: unknown) => void }[] = [];
  const dlg = createReplayDialog({
    status: (sha: string) => new Promise((ok, no) => pending.push({ sha, ok, no })),
    show: (d: { html: string; run: unknown }) => shown.push(d),
    watch: (sha: string) => watched.push(sha),
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  assert.equal(dlg.confirm(), null, "nothing read, nothing to run");
  void dlg.open(SHA.slice(0, 12));
  assert.match(shown.at(-1)!.html, /Reading the command…/);
  assert.equal(pending[0]!.sha, SHA.slice(0, 12));
  pending[0]!.ok(status());
  await flush();
  assert.deepEqual(shown.at(-1)!.run, { label: "Run the tests", again: false });
  assert.deepEqual(watched, []);
  assert.deepEqual(dlg.confirm(), { sha: SHA, argvHash: HASH, again: false });
  void dlg.open(SHA.slice(0, 12));
  pending[1]!.ok(status({ run: run({ state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 }) }));
  await flush();
  assert.deepEqual(dlg.confirm(), { sha: SHA, argvHash: HASH, again: true }, "Run again");
  void dlg.open(SHA.slice(0, 12));
  pending[2]!.ok(status({ run: run() }));
  await flush();
  assert.deepEqual(watched, [SHA], "a run in flight is watched, so the panel offers Stop");
  assert.equal(dlg.confirm(), null, "no Run while one runs");
  void dlg.open(SHA.slice(0, 12));
  pending[3]!.no({ message: "Invalid: no commit" });
  await flush();
  assert.match(shown.at(-1)!.html, /Couldn't read the command: Invalid: no commit\./);
  assert.equal(dlg.confirm(), null);
  void dlg.open(SHA.slice(0, 12));
  pending[4]!.no(undefined);
  await flush();
  assert.match(shown.at(-1)!.html, /Couldn't read the command: try again\./);
  // Closed before its answer came, or opened again since: the late answer (or failure) shows nothing.
  void dlg.open(SHA.slice(0, 12));
  dlg.dismiss();
  const n = shown.length;
  pending[5]!.ok(status());
  void dlg.open("0123456789ab");
  void dlg.open("0123456789ab");
  pending[6]!.no(new Error("late"));
  await flush();
  assert.equal(shown.length, n + 2, "only the new dialogs' reading lines");
  assert.equal(dlg.confirm(), null, "the dismissed dialog's status is not what Run runs");
});

// @req PRAC-31
test("the watch gives up after ten failed reads in a row (the project switched, the server gone): it forgets the run, so the panel offers Replay again, and reads no more; a read that lands starts the count again", async () => {
  const timers: (() => void)[] = [];
  const seen: unknown[] = [];
  const ended: unknown[] = [];
  let fails = 0;
  let calls = 0;
  const w = createReplayWatch({
    fetch: async () => {
      calls++;
      if (calls === 5) return status({ run: run() });
      fails++;
      throw new Error("Invalid: no commit");
    },
    schedule: (fn: () => void) => { timers.push(fn); return () => {}; },
    onRun: (r: unknown) => seen.push(r),
    onEnd: (r: unknown) => ended.push(r),
  });
  w.watch(SHA);
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 0));
    if (!timers.length) break;
    timers.shift()!();
  }
  assert.equal(calls, 15, "4 failed, 1 landed, then ten failed reads in a row end it");
  assert.equal(fails, 14);
  assert.equal(timers.length, 0, "no more reads");
  assert.deepEqual(seen.map((r) => (r as { state?: string } | null)?.state ?? null), ["running", null]);
  assert.deepEqual(ended, [null]);
});
