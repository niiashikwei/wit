/**
 * What a project has set up for Claude Code, wherever it comes from: hook scripts wired in the
 * project's, its local and your user settings; skills and agents in the project's .claude/, your
 * ~/.claude/ and installed plugins. Coverage and the improvements compare it with what ran.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { claudeHome } from "../core/paths.js";
import {              PRODUCT_LABEL } from "./products/port.js";

                                                  
                          
                  
                                                                                             
                                
                   
                   
                                                                                       
                                      
                                                     
                                
                                                                                 
                                      
     
                                                                                               
                                                                                               
                                                                                            
     
                                         
 

                           
               
                                                
                  
                           
 

const json = (f        )                      => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return {};
  }
};

/** `bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/after-edit.sh` → `after-edit`; `npx prettier …` → `npx`. */
export function hookName(command        )         {
  return (
    command.match(/([\w.-]+)\.(sh|ts|js|mjs|cjs|py|rb)\b/)?.[1] ??
    basename(command.trim().split(/\s+/)[0] ?? "hook")
  );
}

/** Hook scripts in one settings file's `hooks`, with the event each is wired to. */
function hooksIn(settings                     )                     {
  const out                     = [];
  for (const [event, groups] of Object.entries(settings.hooks ?? {}))
    for (const g of Array.isArray(groups) ? groups : [])
      for (const h of Array.isArray(g?.hooks) ? g.hooks : [])
        if (typeof h?.command === "string") out.push([hookName(h.command), event]);
  return out;
}

/** One settings file's hooks, in order, by event. */
function slotsIn(settings                     , into                            ) {
  for (const [event, groups] of Object.entries(settings.hooks ?? {}))
    for (const g of Array.isArray(groups) ? groups : [])
      for (const h of Array.isArray(g?.hooks) ? g.hooks : [])
        (into[event] ??= []).push({
          name: typeof h?.command === "string" ? hookName(h.command) : `${h?.type ?? "other"} hook`,
          matcher: typeof g?.matcher === "string" ? g.matcher : "",
          timeoutMs: typeof h?.timeout === "number" ? h.timeout * 1000 : null,
        });
}

/** Skill folders (with SKILL.md) and agent files (.md) under a .claude-like folder. */
function skillsAndAgents(dir        , prefix = "") {
  const skills                     = [];
  const agents           = [];
  const sd = join(dir, "skills");
  if (existsSync(sd))
    for (const d of readdirSync(sd))
      if (existsSync(join(sd, d, "SKILL.md"))) skills.push([`${prefix}${d}`, join(sd, d, "SKILL.md")]);
  const ad = join(dir, "agents");
  if (existsSync(ad))
    for (const f of readdirSync(ad)) if (f.endsWith(".md")) agents.push(`${prefix}${f.slice(0, -3)}`);
  return { skills, agents };
}

/** Installed plugins: folders under ~/.claude/plugins with a .claude-plugin/plugin.json, a few levels down. */
function pluginRoots(base        , depth = 5)           {
  if (!existsSync(base) || depth < 0) return [];
  if (existsSync(join(base, ".claude-plugin", "plugin.json"))) return [base];
  const out           = [];
  for (const d of readdirSync(base)) {
    const p = join(base, d);
    if (d.startsWith(".") || !statSync(p).isDirectory()) continue;
    out.push(...pluginRoots(p, depth - 1));
  }
  return out;
}

/** One installed plugin: its folder, its `name@marketplace` key and install scope when the install list names them. */
                                  
               
                     
                       
                             
 

/**
 * Installed plugins only, not every plugin a marketplace offers: the install paths in
 * installed_plugins.json, else what's under cache/ and synced/ (marketplaces/ holds the catalogues).
 */
export function installedPluginList(base        )                    {
  const listed = json(join(base, "installed_plugins.json")).plugins;
  if (listed && typeof listed === "object") {
    const found = Object.entries(listed)
      .flatMap(([key, v]) => (Array.isArray(v) ? v : [v]).map((e     ) => ({ key, e })))
      .filter(({ e }) => typeof e?.installPath === "string" && existsSync(e.installPath))
      .map(({ key, e }) => ({ path: e.installPath          , key, scope: typeof e.scope === "string" ? e.scope : null, projectPath: typeof e.projectPath === "string" ? e.projectPath : null }));
    if (found.length) return found;
  }
  return [...pluginRoots(join(base, "cache")), ...pluginRoots(join(base, "synced"))].map((path) => ({ path, key: null, scope: null, projectPath: null }));
}

/** The installed plugins' folders. */
export const installedPlugins = (base        )           => installedPluginList(base).map((p) => p.path);

export function inventory(root        , home = claudeHome())                                                      {
  const where                        = {};
  const hookEvents                         = {};
  const skillChars                         = {};
  const skills = new Set        ();
  const agents = new Set        ();
  const add = (scope       , found                                    ) => {
    for (const [s, file] of found.skills) {
      skills.add(s);
      where[`skill:${s}`] ??= scope;
      // Bytes stand in for characters: skills are mostly plain text.
      skillChars[s] ??= statSync(file).size;
    }
    for (const a of found.agents) {
      agents.add(a);
      where[`agent:${a}`] ??= scope;
    }
  };
  const hooks = new Set        ();
  const wire = (scope       , pairs                    ) => {
    for (const [h, event] of pairs) {
      hooks.add(h);
      where[`hook:${h}`] ??= scope;
      hookEvents[h] ??= event;
    }
  };
  const project = join(root, ".claude");
  const hookOrder                             = {};
  slotsIn(json(join(project, "settings.json")), hookOrder);
  slotsIn(json(join(project, "settings.local.json")), hookOrder);
  wire("project", hooksIn(json(join(project, "settings.json"))));
  wire("project", hooksIn(json(join(project, "settings.local.json"))));
  add("project", skillsAndAgents(project));
  wire("user", hooksIn(json(join(home, "settings.json"))));
  add("user", skillsAndAgents(home));
  // Uniquely named: the Skill tool names a plugin's skill "plugin:skill".
  const seenPlugins = new Set        ();
  for (const p of installedPlugins(join(home, "plugins"))) {
    const name = String(json(join(p, ".claude-plugin", "plugin.json")).name ?? basename(p));
    if (seenPlugins.has(name)) continue;
    seenPlugins.add(name);
    add("plugin", skillsAndAgents(p, `${name}:`));
    wire("plugin", hooksIn(json(join(p, "hooks", "hooks.json"))));
    slotsIn(json(join(p, "hooks", "hooks.json")), hookOrder);
  }
  slotsIn(json(join(home, "settings.json")), hookOrder);
  const rules                         = {};
  for (const [k, v] of Object.entries(json(join(project, "process.json"))))
    if (!k.startsWith("_")) rules[k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] =
      typeof v === "string" ? v : String((v       )?.mode ?? "block");
  return {
    hooks: [...hooks],
    rules,
    skills: [...skills],
    agents: [...agents],
    skillChars,
    where,
    hookEvents,
    hookOrder,
  };
}

// ---------------------------------------------------------------- AI products

/** The files an AI product leaves behind, in the project and in the user's home folder. */
                                 
                 
                                                                              
                         
                                                                      
                           
                                                                                
                        
                                                                                        
                      
 

/** Adding a product to detect is one more entry here. */
export const PRODUCT_MARKERS                   = [
  { family: "claude-code", projectRules: ["CLAUDE.md"], projectMarkers: [".claude"], homeMarkers: [".claude"], homeRules: [".claude/CLAUDE.md"] },
  { family: "cursor", projectRules: [".cursorrules"], projectMarkers: [".cursor"], homeMarkers: [".cursor"], homeRules: [] },
  { family: "windsurf", projectRules: [".windsurfrules"], projectMarkers: [".windsurf"], homeMarkers: [".codeium/windsurf"], homeRules: [".codeium/windsurf/memories/global_rules.md"] },
  { family: "codex", projectRules: ["AGENTS.md"], projectMarkers: [".codex"], homeMarkers: [".codex"], homeRules: [".codex/AGENTS.md"] },
  { family: "gemini-cli", projectRules: ["GEMINI.md"], projectMarkers: [".gemini"], homeMarkers: [".gemini"], homeRules: [".gemini/GEMINI.md"] },
  { family: "aider", projectRules: ["CONVENTIONS.md"], projectMarkers: [".aider.conf.yml", ".aider.chat.history.md"], homeMarkers: [".aider.conf.yml"], homeRules: [] },
  { family: "copilot", projectRules: [".github/copilot-instructions.md"], projectMarkers: [".github/instructions"], homeMarkers: [".config/github-copilot"], homeRules: [] },
];

/** An AI product found set up: in the project, or only in the user's home (and so in every project). */
                               
                 
                
                            
                                                              
                    
                                                                                               
                         
 

const text = (f        )                => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};

/** The AI products a project uses, from the files they leave behind. */
export function detectProducts(root        , home         = homedir(), markers                   = PRODUCT_MARKERS)                 {
  const found                 = [];
  for (const p of markers) {
    const seen           = [];
    let chars = 0;
    const rules = (base        , files          , show                       ) => {
      for (const f of files) {
        const t = text(join(base, f));
        if (t === null) continue;
        seen.push(show(f));
        chars += t.length;
      }
    };
    rules(root, p.projectRules, (f) => f);
    for (const f of p.projectMarkers) if (existsSync(join(root, f))) seen.push(f);
    const inProject = seen.length > 0;
    for (const f of p.homeMarkers) if (existsSync(join(home, f))) seen.push(`~/${f}`);
    rules(home, p.homeRules, (f) => `~/${f}`);
    if (seen.length) found.push({ family: p.family, label: PRODUCT_LABEL[p.family], scope: inProject ? "project" : "user", markers: seen, standingTokens: Math.round(chars / 4) });
  }
  return found;
}
