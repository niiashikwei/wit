// The hooks' Python-compatible edges, run in-process: the formats and rounding existing users' data
// was written with, and inputs of the wrong shape (PRIV-1, TUNE-3, TUNE-5, IMPR-7, COST-1, HOOK-6, UPD-1).
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as py from "../src/hooks/compat.ts";
import { commandFamily, expandUser, fmtTokens, home } from "../src/hooks/store.ts";
import { buildTips, main as tune, retune, summarizeTranscript } from "../src/hooks/tuner.ts";
import { main as update, newer, versionTuple } from "../src/hooks/update.ts";
import { tokenReport } from "../src/surfaces/audit.ts";
import { type Json, Wit, tempDir } from "./hooks-helpers.ts";

/** Points the in-process modules at a fresh data home for one test. */
function isolated() {
  const w = new Wit();
  const saved = { WIT_HOME: process.env.WIT_HOME, HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, PATH: process.env.PATH };
  Object.assign(process.env, { WIT_HOME: w.home, HOME: w.env.HOME, CLAUDE_CONFIG_DIR: w.env.CLAUDE_CONFIG_DIR });
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  return { w, restore };
}

// @req PRIV-1
test("Python's JSON spacing, ASCII escaping, str() and repr() are reproduced", () => {
  assert.equal(py.pyDumps({ a: [1, 2.5, "é😀", null, true], b: { c: undefined, d: {} } }), '{"a": [1, 2.5, "\\u00e9\\ud83d\\ude00", null, true], "b": {"d": {}}}');
  assert.equal(py.pyDumps(undefined), "null");
  assert.equal(py.pyCompact({ s: "ü" }), '{"s":"\\u00fc"}');
  assert.equal(py.pyIndent({ a: [] }), '{\n  "a": []\n}');
  assert.deepEqual([null, true, false, "x", 3, [1]].map(py.pyStr), ["None", "True", "False", "x", "3", "[1]"]);
  assert.equal(py.pyRepr(["a", "it's", 'q"\'', "t\\\n\r\t"]), `['a', "it's", 'q"\\'', 't\\\\\\n\\r\\t']`);
  assert.equal(py.pyLen("a😀"), 2);
  assert.deepEqual(py.lines("a\nb"), ["a\n", "b"]);
  assert.deepEqual(py.lines(""), []);
  assert.equal(py.pyText(Buffer.from("a\r\nb\rc")), "a\nb\nc");
});

// @req PRIV-1 HOOK-6
test("Python's types, truthiness and numbers are reproduced", () => {
  assert.deepEqual([undefined, [], "s", true, 1, 1.5, {}].map(py.pyType), ["NoneType", "list", "str", "bool", "int", "float", "dict"]);
  assert.throws(() => py.get([], "k"), /'list' object has no attribute 'get'/);
  assert.equal(py.get({ k: null }, "k", 1), null);
  assert.deepEqual([[], [0], {}, { a: 1 }, "", 0, "x"].map(py.truthy), [false, true, false, true, false, false, true]);
  assert.deepEqual([3, true, false].map(py.num), [3, 1, 0]);
  assert.throws(() => py.num("3"), /unsupported operand/);
  assert.deepEqual([" 800 ", 800.9, true].map(py.pyInt), [800, 800, 1]);
  assert.throws(() => py.pyInt("8x"));
  assert.equal(py.floorDiv(-1, 4), -1);
});

// @req SAVE-2
test("rounding ties go to even, as Python formats them", () => {
  assert.deepEqual([2.25, 2.35, 2.15, 0.125, -2.25].map((x) => py.pyFixed(x, 1)), ["2.2", "2.4", "2.1", "0.1", "-2.2"]);
  assert.deepEqual([0.5, 1.5, 2.5].map((x) => py.pyFixed(x, 0)), ["0", "2", "2"]);
  assert.equal(py.pyPct(0.625), "62%");
  assert.equal(py.pyRound(0.0005, 3), 0.001);
  assert.deepEqual([999, 2250, 12350].map(fmtTokens), ["999", "2.2k", "12.3k"]);
});

// @req PRIV-1
test("the data home expands ~ and command families need a string", () => {
  const { restore } = isolated();
  try {
    assert.equal(expandUser("~"), process.env.HOME);
    assert.equal(expandUser("~/x"), `${process.env.HOME}/x`);
    assert.equal(expandUser("/abs"), "/abs");
    delete process.env.WIT_HOME;
    assert.equal(home(), `${process.env.HOME}/.claude/wit`);
    const h = process.env.HOME;
    delete process.env.HOME;
    assert.equal(expandUser("~/x"), "/x");
    process.env.HOME = h;
    assert.throws(() => commandFamily(5), /strip/);
  } finally {
    restore();
  }
});

// @req TUNE-5 HOOK-6
test("transcript records of the wrong shape stop the summary, as before", () => {
  const { w, restore } = isolated();
  try {
    const tr = join(w.work, "t.jsonl");
    const usage = { input_tokens: 1, output_tokens: true };
    const rows: Json[] = [
      { type: "assistant", message: { id: 7, usage } },
      { type: "assistant", message: { id: true, usage } },
      { type: "assistant", uuid: "u", message: { usage, model: null } },
      { type: "assistant", message: { usage } },
      { type: "assistant", message: { usage } }, // no id or uuid: counted once
    ];
    writeFileSync(tr, rows.map((r) => JSON.stringify(r)).join("\n"));
    summarizeTranscript(tr, "x", "y");
    const s = w.events().find((e) => e.e === "session")!;
    assert.equal(s.turns, 4);
    assert.deepEqual(s.models, { "?": 3, null: 1 });
    writeFileSync(tr, JSON.stringify({ type: "assistant", message: { id: {}, usage } }));
    assert.throws(() => summarizeTranscript(tr, "x", "y"), /unhashable/);
    writeFileSync(tr, "5\n");
    assert.throws(() => summarizeTranscript(tr, "x", "y"), /no attribute 'get'/);
    summarizeTranscript("", "x", "y");
  } finally {
    restore();
  }
});

// @req TUNE-3 TUNE-4
test("retuning and tips over unusual events", () => {
  const { w, restore } = isolated();
  try {
    const t: Json = { read_guard: { mode: "warn", max_lines: 800 }, bash: { noisy_bytes: 1, noisy_families: {} } };
    assert.throws(() => retune(t, [{ e: "session" }]), /KeyError/);
    assert.deepEqual(retune({ ...t, read_guard: { mode: "off" } }, []), []);
    // a tie for the biggest tool keeps the first one, as Python's max() did
    assert.match(buildTips([{ e: "tool", t: "A", b: 5 }, { e: "tool", t: "B", b: 5 }, { e: "tool", b: 1 }])[0]!, /^`A` produces 45%/);
    assert.match(buildTips([{ e: "tool", t: "A", b: 1 }, { e: "tool", t: "B", b: 9 }])[0]!, /`B` produces 90%/);
    w.setTuning({ history: "nope" });
    assert.throws(() => tune([]), /history must be a list/);
    w.setTuning({});
    assert.equal(tune(["--cwd=/x", "--session"]), null);
    assert.match(tune([], true)!, /"applied"/);
  } finally {
    restore();
  }
});

// @req UPD-1
test("version numbers and update settings of the wrong shape", () => {
  const { w, restore } = isolated();
  try {
    assert.deepEqual(versionTuple(" v1.2.3 "), [1, 2, 3]);
    assert.equal(versionTuple(null), null);
    assert.equal(newer("1.2", "1.2"), false);
    assert.equal(newer("1.2.0", "1.2"), true);
    writeFileSync(join(w.home, "tuning.json"), JSON.stringify({ update: [1] }));
    assert.throws(() => update(["auto", "on"]), /not an object/);
    mkdirSync(join(w.env.CLAUDE_CONFIG_DIR!, "plugins"), { recursive: true });
    writeFileSync(join(w.env.CLAUDE_CONFIG_DIR!, "plugins", "known_marketplaces.json"), "[]");
    writeFileSync(join(w.home, "tuning.json"), "{}");
    assert.throws(() => update(["check", "--force"]), /'list' object/);
    // No PATH at all, then a claude on PATH that can't run.
    writeFileSync(join(w.env.CLAUDE_CONFIG_DIR!, "plugins", "known_marketplaces.json"), JSON.stringify({ m: { installLocation: w.work } }));
    mkdirSync(join(w.work, ".claude-plugin"));
    writeFileSync(join(w.work, ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [{ name: "wit", source: "." }] }));
    delete process.env.PATH;
    assert.equal(JSON.parse(update(["check", "--force"])).error, "the marketplace has no version for Wit");
    const bin = tempDir("bin-");
    mkdirSync(join(bin, "claude")); // a folder named claude is skipped
    const bin2 = tempDir("bin-");
    writeFileSync(join(bin2, "claude"), "not a program");
    chmodSync(join(bin2, "claude"), 0o755);
    process.env.PATH = `${bin}:${bin2}`;
    assert.match(JSON.parse(update(["check", "--force"])).error, /plugin marketplace update: OSError|failed/);
  } finally {
    restore();
  }
});

// @req COST-1
test("the token report keys and history of unusual shapes", () => {
  const { w, restore } = isolated();
  try {
    w.appendEvents({ e: "tool", b: 2000 }, { e: "tool", t: 5, b: 1000 }, { e: "saved", tok: 3 }, { e: "guard" });
    w.setTuning({ history: "x" });
    const rep = JSON.parse(tokenReport());
    assert.deepEqual(Object.keys(rep.top_tool_outputs_kb).sort(), ["5", "null"]);
    assert.deepEqual(rep.tokens_saved_estimate.by_kind, { null: 3 });
    assert.deepEqual(rep.guard_outcomes, { "None:None": 1 });
    assert.equal(rep.recent_tuning_changes, "x");
    assert.deepEqual(rep.tokens, { in: 0, cr: 0, cc: 0 });
    assert.equal(rep.cache_hit_rate, null);
    writeFileSync(join(w.home, "metrics.jsonl"), Buffer.from([0xff, 0x0a]));
    assert.throws(() => tokenReport());
  } finally {
    restore();
  }
});
