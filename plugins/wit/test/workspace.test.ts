// The project switcher's choices: siblings, recent projects, a pasted path and the native folder dialog (UI-15).
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { onPath, parsePicked, pastedPath, pickerCommand, pickFolder, projectChoices, runProcess, setPickerDeps, siblings } from "../src/collect/workspace.ts";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { tmp } from "./sdlc-helpers.ts";

function family() {
  const base = realpathSync(tmp());
  for (const n of ["app", "lib", "notes", ".hidden", "core"]) mkdirSync(join(base, n, n === "notes" ? "x" : ".git"), { recursive: true });
  return { base, app: join(base, "app") };
}

// @req UI-15
test("siblings are the git repositories next to the project; recent ones exist and aren't this one; home shows as ~", () => {
  const { base, app } = family();
  assert.deepEqual(siblings(app).map((s) => s.name), ["core", "lib"]);
  assert.deepEqual(siblings(join(base, "missing", "x")), [], "an unreadable parent has none");
  const c = projectChoices(app, [{ root: app, sessions: 1, lastAt: 2 }, { root: join(base, "lib"), sessions: 3, lastAt: 1 }, { root: join(base, "gone"), sessions: 1, lastAt: 0 }], base);
  assert.deepEqual(c.current, { root: app, name: "app", shown: "~/app" });
  assert.deepEqual(c.siblings.map((s) => s.shown), ["~/core", "~/lib"]);
  assert.deepEqual(c.recent.map((r) => [r.shown, r.sessions]), [["~/lib", 3]]);
  // Every recent project that still exists, newest first as listed: no cap.
  const lots = Array.from({ length: 15 }, (_, i) => ({ root: base, sessions: i, lastAt: 100 - i }));
  assert.equal(projectChoices(app, lots, base).recent.length, 15);
  assert.equal(projectChoices("/x/y", [], "/home/me").current.shown, "/x/y");
});

// @req UI-15
test("a pasted path must be a full path to a folder", () => {
  const { base, app } = family();
  assert.deepEqual(pastedPath(` ${app} `), { root: app });
  assert.deepEqual(pastedPath("~/app", base), { root: app });
  assert.deepEqual(pastedPath("~", base), { root: base });
  assert.match((pastedPath("code/app") as any).error, /full path/);
  assert.match((pastedPath("~/nope", base) as any).error, /~\/nope is not a folder/);
  writeFileSync(join(base, "file"), "");
  assert.match((pastedPath(join(base, "file")) as any).error, /is not a folder/);
});

// @req UI-15
test("the folder dialog's command for each platform, or none", () => {
  const yes = () => true, no = () => false;
  assert.equal(pickerCommand("darwin", no, "/a")!.cmd, "osascript");
  assert.equal(pickerCommand("darwin", no, "/a")!.args.at(-1), "/a");
  assert.equal(pickerCommand("darwin", no, null)!.args.at(-1), "end run");
  assert.deepEqual(pickerCommand("win32", no, null)!.env, { WIT_START: "" });
  assert.deepEqual(pickerCommand("win32", no, "C:\\a")!.env, { WIT_START: "C:\\a" });
  assert.deepEqual(pickerCommand("linux", yes, "/a")!.args.at(-1), "--filename=/a/");
  assert.equal(pickerCommand("linux", yes, null)!.args.length, 3);
  assert.deepEqual(pickerCommand("linux", (c) => c === "kdialog", null)!.args.slice(0, 2), ["--getexistingdirectory", "."]);
  assert.equal(pickerCommand("linux", (c) => c === "kdialog", "/a")!.args[1], "/a");
  assert.equal(pickerCommand("linux", no, null), null);
  assert.equal(parsePicked("/Users/me/app/\n"), "/Users/me/app");
  assert.equal(parsePicked("/"), "/");
  assert.equal(parsePicked("  "), null);
  assert.equal(onPath("node", { PATH: process.execPath.replace(/\/node$/, "") }), true);
  assert.equal(onPath("node", {}), false);
  assert.equal(typeof onPath("definitely-not-a-command"), "boolean");
});

// @req UI-15
test("the dialog runs through a swappable runner; the real one starts a process and reads its output", async () => {
  assert.deepEqual(await runProcess(process.execPath, ["-e", "process.stdout.write('/x/')"]), { code: 0, stdout: "/x/" });
  assert.equal((await runProcess(process.execPath, ["-e", "process.exit(3)"], { A: "1" })).code, 1);
  const seen: string[] = [];
  setPickerDeps({ platform: "linux", has: (c) => c === "zenity", run: async (cmd) => (seen.push(cmd), { code: 0, stdout: "/picked/\n" }) });
  try {
    assert.deepEqual(await pickFolder("/start"), { root: "/picked" });
    setPickerDeps({ platform: "linux", has: () => true, run: async () => ({ code: 1, stdout: "" }) });
    assert.deepEqual(await pickFolder(null), { root: null }, "cancelled");
    setPickerDeps({ platform: "linux", has: () => false, run: async () => assert.fail("no dialog to run") });
    assert.match((await pickFolder(null)).error!, /paste the path/);
    const { app } = family();
    const p = project(app, { db: ":memory:", projectsDir: tmp() });
    setPickerDeps({ platform: "darwin", has: () => false, run: async () => ({ code: 0, stdout: `${app}\n` }) });
    assert.deepEqual(await TOOLS.find((t) => t.name === "wit_pick_folder")!.run(p, {}, 0), { root: app });
    const c = answer("wit_project_choices", { path: "relative" }, { root: app }) as any;
    assert.equal(c.current.root, app);
    assert.match(c.pasted.error, /full path/);
    assert.equal("pasted" in (answer("wit_project_choices", {}, { root: app }) as any), false);
  } finally {
    setPickerDeps();
  }
  assert.deepEqual(seen, ["zenity"]);
});
