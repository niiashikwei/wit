/**
 * The agent, skill and hook switches in the Practices view (PRAC-23..PRAC-27). Three groups: the
 * items Wit's own plugin brings, the project's (its .claude/ and plugins enabled for it) and the
 * home folder's (~/.claude and plugins installed for you), which are shown and never changed.
 *
 * On or off is read the way Claude Code reads it: a skill is off when a `permissions.deny` rule
 * `Skill(name)` matches it, an agent when `Agent(name)` (or its old name `Task(name)`) does, in
 * the project's settings.json, its settings.local.json or your user settings.json, which Claude
 * Code merges (any deny wins). A plugin's items are off when `enabledPlugins` turns the plugin
 * off. A project hook is off when Wit moved it into `.claude/wit-disabled-hooks.json`; one of
 * Wit's own hooks when it is listed in `.claude/wit.json`'s `disabled_hooks` (the hook skips).
 *
 * Switching writes only the project's files, through apply.ts (backup, check, undo): a deny rule
 * added or taken out of `.claude/settings.json`, a hook's exact entry moved to the stash and back
 * to the same place, or a name in `disabled_hooks`. Switching back while nothing else changed
 * puts the exact bytes back.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { frontmatter } from "../collect/agentDefs.js";
import { hookName, installedPluginList } from "../collect/inventory.js";
import { claudeHome, witHome } from "../core/paths.js";
import {                   editSettings } from "../improve/actions.js";
import { applyFiles,                            hash, undoAction } from "./apply.js";

                                                  
                                                   

                       
                                                                     
             
                 
                   
                                                                                                           
               
                                                                                     
               
                 
                   
                   
              
                                          
                    
                                                                         
                        
                                                                                                                              
                
                                                    
                    
                                                                                 
                   
                                                                                                       
                 
                                      
              
 

                             
                 
                
                    
               
             
                
                                                            
 

/** Wit's stash of switched-off project hooks, in the project's .claude/. */
export const STASH = "wit-disabled-hooks.json";
/** Wit's own plugin folder (the same from src/surfaces and dist/surfaces). */
export const WIT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Wit's hooks that record what happens (sessions, tool calls, prompts, the toolset). */
const CAPTURE = new Set(["session_start", "post_tool", "user_prompt", "session_end", "snapshot"]);
const KIND_LABEL                           = { hook: "Hooks", skill: "Skills", agent: "Agents" };
const GROUP_LABEL                            = { wit: "Wit", project: "This project", home: "Home directory" };
const GROUP_NOTE                            = {
  wit: "The hooks, skills and agents Wit's plugin brings. Off for this project only: Wit's hooks skip, its skills and agents get a deny rule.",
  project: "Defined in this project's .claude/ folder, or by a plugin enabled for it. Off adds a deny rule to .claude/settings.json, or moves a hook into .claude/wit-disabled-hooks.json.",
  home: "Set in your home folder: they affect every project. Shown on or off here, never changed: change them in ~/.claude yourself.",
};
const NOTE = "Every switch is backed up and can be undone (switch it back, or `wit undo item:<id>`). Changes take effect in your next session.";

const readText = (f        )                => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const json = (f        )                      => {
  try {
    const v = JSON.parse(readText(f) ?? "");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
const short = (s        ) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const sortBy =                             (xs     ) => xs.sort((a, b) => a.name.localeCompare(b.name));

/** A home-folder path as ~/…, when it is under your home. */
function tilde(f        )         {
  const rel = relative(homedir(), f);
  return rel.startsWith("..") ? f : `~/${rel}`;
}

// ---------------------------------------------------------------- what defines what

               
                 
               
                                   
               
               
                 
                   
                   
                                                                                 
                                                                    
                    
                  
 

/** Skills (a folder with SKILL.md, or a command file) and agents under a .claude-like folder. */
function skillsAndAgents(dir        , prefix        , show                       )        {
  const skills = new Map             ();
  const ls = (d        ) => (existsSync(d) && statSync(d).isDirectory() ? readdirSync(d).sort() : []);
  for (const d of ls(join(dir, "skills"))) {
    const f = join(dir, "skills", d, "SKILL.md");
    if (existsSync(f)) skills.set(d, { kind: "skill", name: `${prefix}${d}`, path: f, file: show(f) });
  }
  for (const c of ls(join(dir, "commands")))
    if (c.endsWith(".md") && !skills.has(c.slice(0, -3))) skills.set(c.slice(0, -3), { kind: "skill", name: `${prefix}${c.slice(0, -3)}`, path: join(dir, "commands", c), file: show(join(dir, "commands", c)) });
  const agents        = [];
  for (const a of ls(join(dir, "agents"))) {
    if (!a.endsWith(".md")) continue;
    const f = join(dir, "agents", a);
    agents.push({ kind: "agent", name: `${prefix}${frontmatter(readText(f) ).name || a.slice(0, -3)}`, path: f, file: show(f) });
  }
  return [...sortBy([...skills.values()]), ...sortBy(agents)];
}

/** Every command hook in a settings (or hooks.json) object, in the file's order. */
function hooksIn(settings                     , file        , show        , name                             )        {
  const out        = [];
  const events = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  for (const [event, groups] of Object.entries(events))
    (Array.isArray(groups) ? groups : []).forEach((g     , gi        ) =>
      (Array.isArray(g?.hooks) ? g.hooks : []).forEach((h     , hi        ) => {
        if (typeof h?.command !== "string") return;
        out.push({ kind: "hook", name: name(h.command), path: file, file: show, event, ...(typeof g.matcher === "string" ? { matcher: g.matcher } : {}), command: h.command, at: { file, event, group: gi, hook: hi } });
      }),
    );
  return out;
}

/** Wit's hooks are one script run with a handler name: that name is the hook's. */
const witHookName = (command        ) => command.match(/run\.js"?\s+(\w+)/)?.[1] ?? hookName(command);

                      
             
               
                
                
               
                                              
                                     
                                                                 
                   
                             
 
function readStash(root        )               {
  const s = json(join(root, ".claude", STASH));
  return (Array.isArray(s.hooks) ? s.hooks : []).filter((e     ) => e && typeof e.id === "string" && typeof e.file === "string" && typeof e.event === "string" && typeof e.entry?.command === "string" && e.groupRest instanceof Object);
}

                  
               
                     
               
                   
 
/** Installed plugins, each once by name, and whether it is enabled for this project rather than for you. */
function plugins(root        , home        , projectEnabled                         )           {
  const seen = new Set        ();
  const out           = [];
  for (const p of installedPluginList(join(home, "plugins"))) {
    const name = String(json(join(p.path, ".claude-plugin", "plugin.json")).name ?? basename(p.path));
    if (seen.has(name)) continue;
    seen.add(name);
    const project = (p.key != null && p.key in projectEnabled) || ((p.scope === "project" || p.scope === "local") && p.projectPath === root);
    out.push({ name, key: p.key, root: p.path, project });
  }
  return out;
}

// ---------------------------------------------------------------- deny rules

                
               
                                                 
                
                
 
const RULE = /^(\w+)(?:\((.*)\))?$/;
/** The deny rules that turn this skill or agent off, each with whether Wit can take it out (an exact rule in the project). */
function denials(rules        , kind                   , name        ) {
  const tools = kind === "skill" ? ["Skill"] : ["Agent", "Task"];
  const out                                = [];
  for (const r of rules) {
    const m = RULE.exec(r.rule.trim());
    if (!m || !tools.includes(m[1] )) continue;
    const arg = m[2];
    const prefix = arg?.endsWith(" *") ? arg.slice(0, -2) : null;
    if (arg === undefined || arg === name || (prefix != null && (name === prefix || name.startsWith(`${prefix}:`)))) out.push({ ...r, exact: arg === name && !r.home });
  }
  return out;
}
const denyOf = (s                     )           => (Array.isArray(s.permissions?.deny) ? s.permissions.deny.filter((x         ) => typeof x === "string") : []);

// ---------------------------------------------------------------- the report

                 
                   
                
                  
                
 
const filesOf = (root        )        => ({
  settings: join(root, ".claude", "settings.json"),
  local: join(root, ".claude", "settings.local.json"),
  witJson: join(root, ".claude", "wit.json"),
  stash: join(root, ".claude", STASH),
});
const expectOf = (files          ) => hash(files.map((f) => readText(f) ?? "\u0000none").join("\u0001"));

/** Every item in its group, with on or off read from the project's, its local and your settings. */
export function itemsReport(root        , home = claudeHome(), witRoot = WIT_ROOT) {
  const f = filesOf(root);
  const proj = json(f.settings);
  const local = json(f.local);
  const user = json(join(home, "settings.json"));
  const rules         = [
    ...denyOf(proj).map((rule) => ({ rule, where: ".claude/settings.json", home: false })),
    ...denyOf(local).map((rule) => ({ rule, where: ".claude/settings.local.json", home: false })),
    ...denyOf(user).map((rule) => ({ rule, where: "your home folder's settings.json", home: true })),
  ];
  const enabledIn = (s                     ) => (s.enabledPlugins && typeof s.enabledPlugins === "object" ? (s.enabledPlugins                           ) : {});
  // Local over project over user, as Claude Code reads enabledPlugins.
  const enabled = { ...enabledIn(user), ...enabledIn(proj), ...enabledIn(local) };
  const pluginOn = (name        , key               ) => {
    const k = key ?? Object.keys(enabled).find((x) => x.split("@")[0] === name);
    return k == null || !(k in enabled) || enabled[k] !== false;
  };
  const all = plugins(root, home, { ...enabledIn(proj), ...enabledIn(local) });
  const witKey = all.find((p) => p.name === "wit")?.key ?? null;
  const disabledWit = new Set((Array.isArray(json(f.witJson).disabled_hooks) ? json(f.witJson).disabled_hooks : []).filter((x         ) => typeof x === "string"));

  const defs                                                          = [];
  const add = (group           , list       , plugin                = null) => list.forEach((def) => defs.push({ group, def, plugin }));
  // Wit's own.
  const witShow = (p        ) => `wit: ${relative(witRoot, p)}`;
  add("wit", hooksIn(json(join(witRoot, "hooks", "hooks.json")), join(witRoot, "hooks", "hooks.json"), witShow(join(witRoot, "hooks", "hooks.json")), witHookName));
  add("wit", skillsAndAgents(witRoot, "wit:", witShow));
  // The project's.
  const pshow = (p        ) => relative(root, p);
  add("project", hooksIn(proj, f.settings, ".claude/settings.json", hookName));
  add("project", hooksIn(local, f.local, ".claude/settings.local.json", hookName));
  add("project", readStash(root).map((s) => ({ kind: "hook", name: hookName(s.entry.command), path: s.file, file: pshow(s.file), event: s.event, ...(typeof s.groupRest.matcher === "string" ? { matcher: s.groupRest.matcher } : {}), command: s.entry.command, stashed: true, id: s.id })       ));
  add("project", skillsAndAgents(join(root, ".claude"), "", pshow));
  // The home folder's.
  add("home", hooksIn(user, join(home, "settings.json"), tilde(join(home, "settings.json")), hookName));
  add("home", skillsAndAgents(home, "", tilde));
  // Plugins: Wit's installed copy is Wit's group already.
  for (const p of all) {
    if (p.name === "wit") continue;
    const group = p.project ? "project" : "home";
    const show = (x        ) => `plugin ${p.name}: ${relative(p.root, x)}`;
    const hj = join(p.root, "hooks", "hooks.json");
    add(group, hooksIn(json(hj), hj, show(hj), (c) => `${p.name}:${hookName(c)}`), p);
    add(group, skillsAndAgents(p.root, `${p.name}:`, show), p);
  }
  // Ids: kind, group and where it is defined; a hook also by its event, matcher and command.
  const ids = new Map                ();
  const firstGroup = new Map                   ();
  const groupsOf = new Map                        ();
  for (const { group, def } of defs) {
    if (def.kind === "hook") continue;
    const k = `${def.kind}:${def.name}`;
    if (!firstGroup.has(k)) firstGroup.set(k, group);
    groupsOf.set(k, (groupsOf.get(k) ?? new Set()).add(group));
  }
  const items         = defs.map(({ group, def, plugin }) => {
    const where = def.kind === "hook" ? `${def.path}|${def.event}|${def.matcher ?? ""}|${def.command}` : `${def.path}|${def.name}`;
    const seen = ids.get(`${group}${where}`) ?? 0;
    ids.set(`${group}${where}`, seen + 1);
    const base = group === "wit" ? relative(witRoot, where) : group === "project" ? relative(root, where) : where;
    const id = (def                         ).id ?? `${def.kind}:${group}:${short(seen ? `${base}#${seen}` : base)}`;
    let on = true;
    let locked                = null;
    let off = "";
    let writes           = [];
    const pluginName = group === "wit" ? "wit" : plugin?.name;
    if (pluginName && !pluginOn(pluginName, group === "wit" ? witKey : plugin .key)) {
      on = false;
      locked = `The ${pluginName} plugin is off in enabledPlugins: switch it on with /plugin first.`;
    }
    if (def.kind === "hook") {
      if (group === "wit") {
        if (disabledWit.has(def.name)) on = false;
        off = "Off: Wit's hook skips in this project (listed in .claude/wit.json's disabled_hooks).";
        writes = [f.witJson];
      } else if (plugin) {
        locked ??= "A plugin's hook: switch the whole plugin off or on with /plugin.";
        off = "A plugin's hook goes with its plugin.";
      } else {
        if (def.stashed) on = false;
        off = "Off: Wit moves this exact entry into .claude/wit-disabled-hooks.json; on puts it back where it was.";
        writes = [def.at?.file ?? def.path, f.stash];
      }
    } else {
      const d = denials(rules, def.kind, def.name);
      if (d.length) on = false;
      const stuck = d.find((x) => !x.exact);
      if (stuck && !locked) locked = `Turned off by \`${stuck.rule}\` in ${stuck.where}: change that rule by hand${stuck.home ? "; Wit doesn't change your home folder" : ""}.`;
      off = `Off: Wit adds the deny rule \`${def.kind === "skill" ? "Skill" : "Agent"}(${def.name})\` to .claude/settings.json.`;
      writes = [f.settings, f.local];
    }
    const k = `${def.kind}:${def.name}`;
    const also = def.kind === "hook" ? [] : [...groupsOf.get(k) ].filter((g) => g !== group);
    return {
      id,
      kind: def.kind,
      group,
      name: def.name,
      file: def.file,
      ...(def.event ? { event: def.event } : {}),
      ...(def.matcher ? { matcher: def.matcher } : {}),
      ...(def.command ? { command: def.command } : {}),
      on,
      readOnly: group === "home",
      locked: group === "home" ? null : locked,
      used: def.kind === "hook" || firstGroup.get(k) === group,
      also,
      capture: group === "wit" && def.kind === "hook" && CAPTURE.has(def.name),
      expect: expectOf(writes),
      off,
      _writes: writes,
      _def: def,
    }        ;
  });
  const groups               = (["project", "wit", "home"]               ).map((key) => {
    const mine = items.filter((i) => i.group === key);
    return {
      key,
      label: GROUP_LABEL[key],
      readOnly: key === "home",
      note: GROUP_NOTE[key],
      on: mine.filter((i) => i.on).length,
      total: mine.length,
      kinds: (["hook", "skill", "agent"]              ).map((kind) => ({ kind, label: KIND_LABEL[kind], items: mine.filter((i) => i.kind === kind).map(publicItem) })),
    };
  });
  return { groups, on: items.filter((i) => i.on).length, total: items.length, note: NOTE, _items: items };
}

/** The report as the page and the tools see it: no private fields. */
export function itemsView(root        , home = claudeHome(), witRoot = WIT_ROOT) {
  const { _items, ...rest } = itemsReport(root, home, witRoot);
  return rest;
}

/** An item without the private fields the switch uses. */
function publicItem(i      )       {
  const { _writes, _def, ...rest } = i                                                ;
  return rest;
}
                                                     

// ---------------------------------------------------------------- switching

const editJson = (file        , text               , edit                                  )         => {
  const after = editSettings(text, edit);
  if (after == null) throw new Error(`Refused: ${file} is not valid JSON, so Wit won't edit it.`);
  return after;
};

/** The file changes that switch a skill or agent: a deny rule in, or every exact project rule out. */
function denyChanges(it       , on         , f       )               {
  const rule = `${it.kind === "skill" ? "Skill" : "Agent"}(${it.name})`;
  if (!on) {
    const before = readText(f.settings);
    return [{ file: f.settings, before, after: editJson(f.settings, before, (s) => ((s.permissions ??= {}).deny = [...(Array.isArray(s.permissions.deny) ? s.permissions.deny : []), rule])) }];
  }
  const out               = [];
  for (const file of [f.settings, f.local]) {
    const before = readText(file);
    const s = json(file);
    const gone = denials(denyOf(s).map((r) => ({ rule: r, where: "", home: false })), it.kind                     , it.name).map((d) => d.rule);
    if (!gone.length) continue;
    out.push({ file, before, after: editJson(file, before, (x) => (x.permissions.deny = x.permissions.deny.filter((r         ) => !gone.includes(r          )))) });
  }
  return out;
}

/** The file changes that switch one of Wit's own hooks: its name in or out of disabled_hooks. */
function witHookChanges(it       , on         , f       )               {
  const before = readText(f.witJson);
  const after = editJson(f.witJson, before, (s) => {
    const list           = (Array.isArray(s.disabled_hooks) ? s.disabled_hooks : []).filter((x        ) => x !== it.name);
    if (!on) list.push(it.name);
    if (list.length) s.disabled_hooks = list;
    else delete s.disabled_hooks;
  });
  return [{ file: f.witJson, before, after }];
}

/** The file changes that move a project hook into the stash (off) or back to its place (on). */
function hookChanges(it       , on         , f       )               {
  const stashBefore = readText(f.stash);
  const stash = readStash(dirname(dirname(f.stash)));
  if (!on) {
    const at = it._def.at ;
    const before = readText(at.file);
    let entry                      = {};
    let groupRest                          = {};
    let removed = false;
    const after = editJson(at.file, before, (s) => {
      const groups = s.hooks[at.event];
      const { hooks, ...rest } = groups[at.group];
      groupRest = rest;
      [entry] = hooks.splice(at.hook, 1);
      if (!hooks.length) ((removed = true), groups.splice(at.group, 1));
      if (!groups.length) delete s.hooks[at.event];
    });
    const add             = { id: it.id, file: at.file, event: at.event, group: at.group, hook: at.hook, groupRest, removed, entry };
    return [{ file: at.file, before, after }, { file: f.stash, before: stashBefore, after: `${JSON.stringify({ note: "Hooks Wit switched off for this project (the Practices view). Switch them on there to put them back.", hooks: [...stash, add] }, null, 2)}\n` }];
  }
  const e = stash.find((x) => x.id === it.id) ;
  const before = readText(e.file);
  const after = editJson(e.file, before, (s) => {
    const hooks = (s.hooks ??= {});
    const groups        = (hooks[e.event] ??= []);
    const g = groups[e.group];
    if (!e.removed && g?.matcher === e.groupRest.matcher) g.hooks.splice(Math.min(e.hook, g.hooks.length), 0, e.entry);
    else groups.splice(Math.min(e.group, groups.length), 0, { ...e.groupRest, hooks: [e.entry] });
  });
  const rest = stash.filter((x) => x !== e);
  const stashAfter = rest.length ? `${JSON.stringify({ ...json(f.stash), hooks: rest }, null, 2)}\n` : null;
  return [{ file: e.file, before, after }, { file: f.stash, before: stashBefore, after: stashAfter }];
}

/** Notes a switch in Wit's data home: when, which project, which item, on or off, which files. */
function history(root        , now        , id        , on         , files          ) {
  const dir = join(witHome(), "items");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "history.jsonl"), `${JSON.stringify({ ts: Math.floor(now / 1000), root, id, on, files })}\n`);
}

                                        
                   
 

/**
 * Switches one item on or off for the project. Refuses a home-folder item, an unknown id, a
 * locked item and files changed since `expect` was read. Switching back while the files are as
 * Wit left them restores their exact bytes (the undo path); otherwise it edits just that item.
 */
export function toggleItem(id        , on         , ctx           , expect         )                                                                                                                                                {
  const r = itemsReport(ctx.root, ctx.home, ctx.witRoot);
  const it = r._items.find((x) => x.id === id)                     ;
  if (!it) throw new Error(`Unknown item "${id}". See \`wit items list\`.`);
  if (it.group === "home") throw new Error(`Refused: ${it.name} is set in your home folder (${it.file}). Wit only shows it; change it there yourself.`);
  const none = { state: ctx.state, id, on, changed: false, files: []            , restored: null, warning: null };
  if (it.on === on) return none;
  if (it.locked) throw new Error(`Refused: ${it.locked}`);
  if (expect && expect !== it.expect) throw new Error(`Refused: ${it.file} changed since you saw it. Look again first.`);
  const warning = !on && it.capture ? `Wit stops collecting what ${it.name} records (${it.event}) in this project until you switch it back on.` : null;
  const key = `item:${id}`;
  const rec = ctx.state.items[key];
  if (rec?.status === "applied" && rec.on === !on && rec.wroteFiles && Object.entries(rec.wroteFiles).every(([file, text]) => readText(file) === text)) {
    const u = undoAction(key, ctx);
    const files = Object.keys(rec.wroteFiles);
    history(ctx.root, ctx.now, id, on, files);
    return { state: u.state, id, on, changed: true, files, restored: "bytes", warning };
  }
  const f = filesOf(ctx.root);
  const changes = it.kind !== "hook" ? denyChanges(it, on, f) : it.group === "wit" ? witHookChanges(it, on, f) : hookChanges(it, on, f);
  const a = applyFiles(key, changes, ctx, { on });
  const files = changes.map((c) => c.file);
  history(ctx.root, ctx.now, id, on, files);
  return { state: a.state, id, on, changed: true, files, restored: "edit", warning };
}

/** The text `wit items list` prints: each group, then one line per item. */
export function itemsSummary(r                                                         )         {
  const out           = [];
  for (const g of r.groups) {
    out.push(`${g.label}${g.readOnly ? " (read-only)" : ""}: ${g.on} of ${g.total} on`);
    for (const k of g.kinds)
      for (const i of k.items)
        out.push(`  ${i.on ? "[on] " : "[off]"} ${i.kind.padEnd(5)} ${i.name.padEnd(24)} ${i.id}  ${i.file}${i.locked ? `\n         locked: ${i.locked}` : ""}`);
  }
  out.push(r.note);
  return out.join("\n");
}
