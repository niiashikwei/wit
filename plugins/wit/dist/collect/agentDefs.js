/**
 * Agent definitions and the model each is configured to run on: the `model:` line of each agent
 * file's frontmatter, from the project's .claude/agents, your ~/.claude/agents and installed
 * plugins. A project agent takes the place of a user agent of the same name (plugin agents are
 * named `plugin:agent`, so nothing overrides them). Setup compares this with what each agent ran on.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { claudeHome } from "../core/paths.js";
import {            tierOf } from "../core/pricing.js";
import { installedPlugins,            } from "./inventory.js";

                           
               
               
               
                                                                                                    
                       
                                                                       
                    
                             
                                                                     
                          
 

/** The frontmatter's simple `key: value` lines; empty without a leading `---` block. */
export function frontmatter(text        )                         {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out                         = {};
  if (!m) return out;
  for (const line of m[1] .split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) out[kv[1] ] = kv[2] .trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function read(dir        , scope       , prefix = "")             {
  const ad = join(dir, "agents");
  if (!existsSync(ad)) return [];
  return readdirSync(ad)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const file = join(ad, f);
      const fm = frontmatter(readFileSync(file, "utf8"));
      const model = fm.model || null;
      return { name: `${prefix}${fm.name || f.slice(0, -3)}`, scope, file, model, tier: tierOf(model), description: fm.description || null, overrides: null };
    });
}

/** Every agent definition the project sees, the one that wins for each name. */
export function agentDefs(root        , home = claudeHome())             {
  const out = new Map                  ();
  const seen = new Set        ();
  const plugins             = [];
  for (const p of installedPlugins(join(home, "plugins"))) {
    let name = basename(p);
    try {
      name = String(JSON.parse(readFileSync(join(p, ".claude-plugin", "plugin.json"), "utf8")).name ?? name);
    } catch {
      /* the folder's name */
    }
    if (seen.has(name)) continue;
    seen.add(name);
    plugins.push(...read(p, "plugin", `${name}:`));
  }
  for (const d of [...plugins, ...read(home, "user"), ...read(join(root, ".claude"), "project")]) {
    const was = out.get(d.name);
    out.set(d.name, was ? { ...d, overrides: was.scope } : d);
  }
  return [...out.values()];
}

/** The definition an agent type ran as: its exact name, else the plugin agent of that name. */
export function defFor(defs            , type        )                  {
  return defs.find((d) => d.name === type) ?? defs.find((d) => d.name.endsWith(`:${type}`)) ?? null;
}
