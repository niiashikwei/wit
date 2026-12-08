/**
 * Agent definitions and the model each is configured to run on: the `model:` line of each agent
 * file's frontmatter, from the project's .claude/agents, your ~/.claude/agents and installed
 * plugins. A project agent takes the place of a user agent of the same name (plugin agents are
 * named `plugin:agent`, so nothing overrides them). Setup compares this with what each agent ran on.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { claudeHome } from "../core/paths.ts";
import { type Tier, tierOf } from "../core/pricing.ts";
import { installedPlugins, type Scope } from "./inventory.ts";

export interface AgentDef {
  name: string;
  scope: Scope;
  file: string;
  /** The `model:` value as written ("haiku", "inherit", a model id), or null when there is none. */
  model: string | null;
  /** Its tier, null for none, "inherit" or a name Wit doesn't know. */
  tier: Tier | null;
  description: string | null;
  /** Names it took the place of: a project agent over a user one. */
  overrides: Scope | null;
}

/** The frontmatter's simple `key: value` lines; empty without a leading `---` block. */
export function frontmatter(text: string): Record<string, string> {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out: Record<string, string> = {};
  if (!m) return out;
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) out[kv[1]!] = kv[2]!.trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function read(dir: string, scope: Scope, prefix = ""): AgentDef[] {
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
export function agentDefs(root: string, home = claudeHome()): AgentDef[] {
  const out = new Map<string, AgentDef>();
  const seen = new Set<string>();
  const plugins: AgentDef[] = [];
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
export function defFor(defs: AgentDef[], type: string): AgentDef | null {
  return defs.find((d) => d.name === type) ?? defs.find((d) => d.name.endsWith(`:${type}`)) ?? null;
}
