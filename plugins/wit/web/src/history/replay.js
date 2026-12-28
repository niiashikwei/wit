// Replay TDD in History's panel (PRAC-31, plan §7): the section for the commit at the playhead (Replay, or the run in
// flight with Stop), the dialog's body from wit_replay_status (the command as a shell reads it, the folder, the time
// limit for each of the two runs, and that the command runs as written and may reach the network), a run in words,
// and the watch that reads a run's status until it ends. The shell draws the section only where the page can change
// things (canChange: never in a snapshot or the desktop app). Pure: fetch and timers are passed in
// (test/history-replay.test.ts). Names carry an rp prefix: the page bundle shares one scope.
import { esc } from "../format.js";

/** What the dialog says of the command, word for word (PRAC-31, C3). */
export const RP_NETWORK = "Your test command runs as written and may reach the network.";
/** The placeholder the server shows for a run's own output folder (src/analyze/replay-command.ts's TMP). */
const RP_TMP = "<tmp>";
/** How often a running replay's status is read, in ms (a failed read waits twice as long). */
const RP_EVERY = 1000;
/** Failed reads in a row after which the watch gives up (the project switched, the server gone). */
const RP_TRIES = 10;

/** A commit's short SHA. */
const rpShort = (sha) => String(sha).slice(0, 7);
const rpPlural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * An argv as one line a shell reads: a word of plain characters as it is (the `<tmp>` placeholder counting as plain:
 * it is no redirection but where the run's own folder goes), anything else single-quoted, a quote inside closed,
 * escaped and opened again; an empty word as ''.
 */
export function rpArgvText(argv) {
  const plain = (w) => w !== "" && w.split(RP_TMP).every((part) => /^[\w@%+=:,./-]*$/.test(part));
  return argv.map((w) => (plain(w) ? w : `'${w.replace(/'/g, "'\\''")}'`)).join(" ");
}

/** The time limit in words: whole hours, else whole minutes, else seconds; it bounds each of the two runs (the parent, then the commit). */
export function rpLimitWords(s) {
  const words = s % 3600 === 0 ? rpPlural(s / 3600, "hour") : s % 60 === 0 ? rpPlural(s / 60, "minute") : rpPlural(s, "second");
  return `${words} for each of the two runs`;
}

/** A run in words: running, stopped, failed, or done with its verdict and, when tests ran, how many were red against the parent and green at the commit. */
export function rpRunWords(run) {
  const s = rpShort(run.sha);
  if (run.state === "running") return `Replaying ${s}'s tests…`;
  if (run.state === "cancelled") return `The replay of ${s} was stopped.`;
  if (run.state === "failed") return `The replay of ${s} failed before it gave a verdict.`;
  const counts = run.tests ? ` (${rpPlural(run.tests, "test")}: ${run.red} red against its parent, ${run.green} green at the commit)` : "";
  return `Replayed ${s}: ${run.verdict}${counts}.`;
}

/** A refused or failed start (or stop) as the stage's status line says it. */
export const rpRefusedWords = (message, what = "start") => `Couldn't ${what} the replay: ${message || "try again"}.`;

/**
 * The panel's section for the commit at the playhead, r { sha (the strip's), subject (masked by the server, or null),
 * run (the newest run the page knows of, or null) }: the commit, then Replay (a button opening the dialog) with this
 * commit's last run under it; while a run is in flight, of any commit (one per project), it in words and Stop instead.
 */
export function rpPanel(r) {
  const head = `<h4 id="rp-h">Commit <code>${esc(rpShort(r.sha))}</code></h4>${r.subject ? `<p class="meta rp-subj">${esc(r.subject)}</p>` : ""}`;
  let body;
  if (r.run?.state === "running") body = `<p class="rp-run">${esc(rpRunWords(r.run))}</p><button type="button" id="rp-stop" class="btn">Stop the replay</button>`;
  else {
    const mine = r.run && String(r.run.sha).startsWith(r.sha) ? `<p class="rp-run">${esc(rpRunWords(r.run))}</p>` : "";
    body = `<button type="button" class="btn" data-replay="${esc(r.sha)}" aria-haspopup="dialog">Replay its tests…</button>${mine}`;
  }
  return `<section class="rp" aria-labelledby="rp-h">${head}${body}</section>`;
}

/**
 * The dialog's body for wit_replay_status's answer `st` (null while it is read), o { sha (the commit asked for), error
 * (a failed read's message) } → { html, run: null (nothing to run) | { label, again } }. Runnable, it names the
 * command, the folder and the time limit and says the command may reach the network; a finished run of this command
 * is named, and Run asks again. A run in flight, a commit it can't replay or a failed read offer no Run.
 */
export function rpDialog(st, o) {
  const title = `<h2 id="replay-h">Replay ${esc(rpShort(st?.sha ?? o.sha))}'s tests?</h2>`;
  const say = (text, cls = "") => ({ html: `${title}<p id="replay-d"${cls ? ` class="${cls}"` : ""}>${esc(text)}</p>`, run: null });
  if (o.error !== undefined) return say(`Couldn't read the command: ${o.error || "try again"}.`);
  if (!st) return say("Reading the command…", "meta");
  if (st.run?.state === "running") return say(`${rpRunWords(st.run)} Stop it from History's panel.`);
  if (!st.runnable) return say(st.why === "no tests" ? "This commit changed no test file, so there is nothing to replay." : `Wit can't replay this commit: ${String(st.why).replace(/^not runnable: /, "")}.`);
  const kept = st.run?.state === "done" && st.run.commandHash === st.argvHash ? st.run : null;
  const what = `<dl class="rp-what"><dt>Command</dt><dd><code id="rp-argv">${esc(rpArgvText(st.argv))}</code></dd><dt>Folder</dt><dd><code id="rp-folder">${esc(st.folder)}</code></dd><dt>Time limit</dt><dd id="rp-limit">${esc(rpLimitWords(st.timeoutS))}</dd></dl>`;
  const last = kept ? `<p class="meta rp-last">${esc(rpRunWords(kept))} Running it again replaces that result.</p>` : "";
  const html = `${title}<p id="replay-d">Wit runs this commit's tests against its parent's code, then at the commit, each in a fresh clone with no repository hooks. ${RP_NETWORK}</p>${what}${last}`;
  return { html, run: kept ? { label: "Run again", again: true } : { label: "Run the tests", again: false } };
}

/**
 * The watch: opts { fetch({ sha }) → Promise of wit_replay_status's answer, schedule(fn, ms) → cancel, onRun(run|null)
 * each answer, onEnd(run|null) once it isn't running }. watch(sha) reads the commit's status at once and every
 * second while its run runs (a failed read again after two; after RP_TRIES in a row it forgets the run and stops);
 * watching again or stop() drops the earlier watch.
 */
export function createReplayWatch(opts) {
  let token = 0;
  let cancel = null;
  function stop() {
    token++;
    cancel?.();
    cancel = null;
  }
  function watch(sha) {
    stop();
    const me = token;
    let failed = 0;
    const read = () =>
      opts.fetch({ sha }).then(
        (st) => {
          if (me !== token) return;
          failed = 0;
          const run = st?.run ?? null;
          opts.onRun(run);
          if (run?.state === "running") cancel = opts.schedule(read, RP_EVERY);
          else opts.onEnd(run);
        },
        () => {
          if (me !== token) return;
          if (++failed < RP_TRIES) cancel = opts.schedule(read, 2 * RP_EVERY);
          else {
            opts.onRun(null);
            opts.onEnd(null);
          }
        },
      );
    read();
  }
  return { watch, stop };
}

/**
 * The dialog's life, its effects passed in: opts { status(sha) → Promise of wit_replay_status's answer, show({ html,
 * run }), watch(sha) }. open(sha) shows "reading", then the commit's status (watching a run in flight, so the panel
 * offers Stop), or the failed read; confirm() is the run's input for the status shown ({ sha, argvHash, again }), null
 * when it offered no Run; dismiss() closes it. An answer for a dialog closed or opened again since is dropped.
 */
export function createReplayDialog(opts) {
  let token = 0;
  let st = null;
  let sha = null;
  async function open(ref) {
    const me = ++token;
    sha = ref;
    st = null;
    opts.show(rpDialog(null, { sha }));
    try {
      const got = await opts.status(sha);
      if (me !== token) return;
      st = got;
      opts.show(rpDialog(st, { sha }));
      if (st.run?.state === "running") opts.watch(st.sha);
    } catch (e) {
      if (me === token) opts.show(rpDialog(null, { sha, error: e?.message ?? "" }));
    }
  }
  function confirm() {
    const run = st ? rpDialog(st, { sha }).run : null;
    return run ? { sha: st.sha, argvHash: st.argvHash, again: run.again } : null;
  }
  function dismiss() {
    token++;
    st = null;
  }
  return { open, confirm, dismiss };
}
