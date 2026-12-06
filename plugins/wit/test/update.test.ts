// Updates: telling the person a newer Wit is out, and installing it (UPD-1, UPD-2, UPD-3).
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN, UPDATE, type Json, Wit, tempDir, waitFor } from "./hooks-helpers.ts";

const INSTALLED: string = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;
const NEXT = INSTALLED.split(".").map((p, i, a) => (i === a.length - 1 ? String(Number(p) + 1) : p)).join(".");

/** A stand-in for the claude command: logs its arguments, fails on request, "refreshes" the marketplace. */
const FAKE_CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2).join(" ");
fs.appendFileSync(process.env.FAKE_LOG, args + "\\n");
const fail = process.env.FAKE_FAIL || "";
if (fail && args.includes(fail)) { process.stderr.write("boom: " + fail); process.exit(1); }
if (args.startsWith("plugin marketplace update") && process.env.FAKE_LATEST)
  fs.writeFileSync(process.env.FAKE_FILE, JSON.stringify({ name: "wit", version: process.env.FAKE_LATEST }));
`;

class Up extends Wit {
  market = tempDir("wit-market-");
  remote: string;
  log: string;

  constructor() {
    super();
    delete this.env.WIT_UPDATE_CHECK;
    const cfg = this.env.CLAUDE_CONFIG_DIR!;
    const other = tempDir("other-market-");
    mkdirSync(join(this.market, ".claude-plugin"), { recursive: true });
    mkdirSync(join(this.market, "plugins", "wit", ".claude-plugin"), { recursive: true });
    mkdirSync(join(cfg, "plugins"), { recursive: true });
    writeFileSync(join(this.market, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "wit", plugins: [{ name: "wit", source: "./plugins/wit" }] }));
    this.remote = join(this.market, "plugins", "wit", ".claude-plugin", "plugin.json");
    this.setRemote(INSTALLED);
    writeFileSync(
      join(cfg, "plugins", "known_marketplaces.json"),
      JSON.stringify({
        official: { source: { source: "github", repo: "x/y" }, installLocation: other },
        wit: { source: { source: "github", repo: "o/wit" }, installLocation: this.market },
      }),
    );
    this.log = join(this.work, "claude.log");
    const fake = join(this.work, "claude");
    writeFileSync(fake, FAKE_CLAUDE);
    chmodSync(fake, 0o755);
    Object.assign(this.env, { WIT_CLAUDE_BIN: fake, FAKE_LOG: this.log, FAKE_FILE: this.remote });
  }

  setRemote(version: string) {
    writeFileSync(this.remote, JSON.stringify({ name: "wit", version }));
  }

  update(args: string[] = [], env: Json = {}): Json {
    return JSON.parse(this.run(UPDATE, args, { env }).stdout);
  }

  calls(): string[] {
    try {
      return readFileSync(this.log, "utf8").split("\n").filter(Boolean);
    } catch {
      return [];
    }
  }

  state(): Json {
    return JSON.parse(readFileSync(join(this.home, "update.json"), "utf8"));
  }

  writeState(s: Json) {
    writeFileSync(join(this.home, "update.json"), JSON.stringify(s));
  }

  start(env: Json = {}): [string, string] {
    const out = this.hook("session_start", { session_id: "s1", cwd: this.work }, env)!;
    return [out.systemMessage ?? "", out.hookSpecificOutput.additionalContext];
  }
}

const now = () => Date.now() / 1000;

// @req UPD-1
test("the check refreshes the marketplace through Claude Code, then reads its version", () => {
  const u = new Up();
  const s = u.update(["check"], { FAKE_LATEST: NEXT });
  assert.deepEqual([s.installed, s.latest, s.newer, s.marketplace], [INSTALLED, NEXT, true, "wit"]);
  assert.ok(!("error" in s));
  assert.deepEqual(u.calls(), ["plugin marketplace update wit"]);
  // Once a day: a second check reads what it remembered; --force asks again.
  u.update(["check"]);
  assert.equal(u.calls().length, 1);
  u.update(["check", "--force"]);
  assert.equal(u.calls().length, 2);
});

// @req UPD-1
test("the check without the claude command reads the local copy", () => {
  const u = new Up();
  u.setRemote(NEXT);
  delete u.env.WIT_CLAUDE_BIN;
  const s = u.update(["check"], { PATH: tempDir("empty-path-") });
  assert.deepEqual([s.latest, s.newer], [NEXT, true]);
  assert.ok(!("error" in s));
});

// @req UPD-1
test("update failures are recorded and never raised", () => {
  const u = new Up();
  let s = u.update(["check"], { FAKE_FAIL: "marketplace" });
  assert.match(s.error, /plugin marketplace update failed: boom/);
  assert.equal(s.latest, INSTALLED, "the local copy is still read");
  s = u.update(["check", "--force"], { WIT_CLAUDE_BIN: join(u.work, "missing") });
  assert.match(s.error, /FileNotFoundError/);
  writeFileSync(u.remote, JSON.stringify({ name: "wit" }));
  s = u.update(["check", "--force"]);
  assert.equal(s.error, "the marketplace has no version for Wit");
  rmSync(join(u.env.CLAUDE_CONFIG_DIR!, "plugins", "known_marketplaces.json"));
  s = u.update(["check", "--force"]);
  assert.equal(s.error, "Wit's marketplace wasn't found");
});

// @req UPD-1
test("versions compare by number and odd ones are never newer", () => {
  const u = new Up();
  for (const [latest, newer] of [
    [NEXT, true],
    [INSTALLED, false],
    ["0.0.1", false],
    ["v99.0.0", true],
    ["abc", false],
    [`${INSTALLED}.1`, true],
  ] as const) {
    u.setRemote(latest);
    assert.equal(u.update(["check", "--force"]).newer, newer, latest);
  }
});

// @req UPD-1
test("update status and its off switches", () => {
  const u = new Up();
  const s = u.update(["status"]);
  assert.deepEqual([s.installed, s.newer, s.settings], [INSTALLED, false, { check: true, auto: false }]);
  assert.deepEqual(u.update([], { WIT_UPDATE_CHECK: "off" }).settings, { check: false, auto: false });
  u.setTuning({ update: { check: false, auto: true } });
  assert.deepEqual(u.update(["status"]).settings, { check: false, auto: false }, "no check, no automatic update");
});

// @req UPD-2
test("session start tells the person and Claude about a newer Wit", () => {
  const u = new Up();
  u.writeState({ checked_at: now(), latest: NEXT });
  const [msg, ctx] = u.start();
  assert.ok(msg.includes(`Wit ${NEXT} is out (you have ${INSTALLED})`));
  assert.match(msg, /\/wit:update/);
  assert.ok(ctx.includes(`A newer Wit (${NEXT}`));
  assert.deepEqual(u.calls(), [], "a fresh check isn't repeated");
});

// @req UPD-2
test("nothing is said when up to date or switched off", () => {
  const u = new Up();
  u.writeState({ checked_at: now(), latest: INSTALLED });
  let [msg, ctx] = u.start();
  assert.doesNotMatch(msg, /Wit/);
  assert.doesNotMatch(ctx, /newer Wit/);
  u.writeState({ checked_at: now(), latest: NEXT });
  [msg] = u.start({ WIT_UPDATE_CHECK: "off" });
  assert.doesNotMatch(msg, /Wit/);
});

// @req UPD-2
test("a stale check runs in the background without holding up the session", async () => {
  const u = new Up();
  u.env.FAKE_LATEST = NEXT;
  u.writeState({ checked_at: 0 });
  u.start();
  assert.ok(await waitFor(() => u.state().latest === NEXT));
  const [msg] = u.start();
  assert.ok(msg.includes(`Wit ${NEXT} is out`));
});

// @req UPD-2
test("the update notice joins the savings message", () => {
  const u = new Up();
  u.writeState({ checked_at: now(), latest: NEXT });
  u.setTuning({ savings: { last_30d: 50000, last_session: 1000, sessions: 3 } });
  const [msg] = u.start();
  assert.equal(msg.split("\n").length, 2);
});

// @req UPD-3
test("apply updates through Claude Code and asks for a restart", () => {
  const u = new Up();
  const s = u.update(["apply"], { FAKE_LATEST: NEXT });
  assert.deepEqual(u.calls(), ["plugin marketplace update wit", "plugin update wit@wit"]);
  assert.deepEqual([s.applied.ok, s.applied.version, s.applied.error], [true, NEXT, null]);
  const [msg, ctx] = u.start();
  assert.ok(msg.includes(`Wit ${NEXT} is installed: restart Claude Code`));
  assert.doesNotMatch(ctx, /newer Wit/);
});

// @req UPD-3
test("a failed update is reported with how to retry", () => {
  const u = new Up();
  const s = u.update(["apply"], { FAKE_LATEST: NEXT, FAKE_FAIL: "plugin update" });
  assert.equal(s.applied.ok, false);
  assert.match(s.applied.error, /plugin update wit@wit failed: boom/);
  const [msg, ctx] = u.start();
  assert.ok(msg.includes(`Wit couldn't update itself to ${NEXT}`));
  assert.match(ctx, /\/wit:update/);
});

// @req UPD-3
test("apply does nothing when up to date or without claude", () => {
  const u = new Up();
  let s = u.update(["apply"]);
  assert.deepEqual([s.applied.ok, s.applied.skipped], [true, "already up to date"]);
  assert.deepEqual(u.calls(), ["plugin marketplace update wit"]);
  u.setRemote(NEXT);
  delete u.env.WIT_CLAUDE_BIN;
  s = u.update(["apply"], { PATH: tempDir("empty-path-") });
  assert.equal(s.applied.error, "the claude command isn't on PATH");
});

// @req UPD-3
test("automatic updates run in the background at session start", async () => {
  const u = new Up();
  assert.deepEqual(u.update(["auto", "on"]), { check: true, auto: true });
  assert.equal(u.tuning().update.auto, true);
  u.env.FAKE_LATEST = NEXT;
  u.writeState({ checked_at: now(), latest: NEXT });
  const [msg, ctx] = u.start();
  assert.ok(msg.includes(`Wit is updating from ${INSTALLED} to ${NEXT} in the background`));
  assert.doesNotMatch(ctx, /newer Wit/);
  assert.ok(await waitFor(() => u.calls().includes("plugin update wit@wit")));
  assert.ok(await waitFor(() => !!u.state().applied?.ok));
  assert.deepEqual(u.update(["auto", "off"]), { check: true, auto: false });
  assert.equal(u.update([], { WIT_AUTO_UPDATE: "on" }).settings.auto, true);
  u.update(["auto", "on"]);
  assert.equal(u.update([], { WIT_AUTO_UPDATE: "off" }).settings.auto, false);
});
