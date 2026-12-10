/**
 * The catalogs Discover reads (DISC-2), each an adapter behind one shape (`CatalogSource`):
 * on this machine, the AI products Wit knows and the plugins of the Claude Code marketplaces you
 * added; over the network, only when you Scan, the official MCP registry and npm (packages tagged
 * mcp), and GitHub for a repository's stars, archive flag, last push and licence.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listing,               normalizeRepo } from "../../improve/discover/listing.js";
                                        

/** A public registry, asked only by a scan. */
                                
             
                
                                             
 

const isObject = (x         )                           => typeof x === "object" && x !== null;
const timeOf = (raw         ) => {
  const t = typeof raw === "string" ? Date.parse(raw) : NaN;
  return Number.isNaN(t) ? null : t;
};
const strings = (xs         )           => (Array.isArray(xs) ? xs.filter((x)              => typeof x === "string") : []);

/** Every topic's results, each listing once; throws only when every topic failed. */
export async function perTopic(topics          , ask                                       )                     {
  const found = new Map                 ();
  const errors            = [];
  for (const topic of topics)
    try {
      for (const item of await ask(topic)) if (!found.has(item.id)) found.set(item.id, item);
    } catch (e) {
      errors.push(e);
    }
  if (topics.length && errors.length === topics.length) throw errors[0];
  return [...found.values()];
}

// ---------------------------------------------------------------- on this machine

const PRODUCTS = [
  { family: "claude-code", name: "Claude Code", summary: "Anthropic's coding agent, in the terminal, IDEs and the desktop app.", publisher: "Anthropic", homepage: "https://claude.com/claude-code", repository: "https://github.com/anthropics/claude-code", license: null, install: ["npm install -g @anthropic-ai/claude-code"], uninstall: ["npm uninstall -g @anthropic-ai/claude-code"] },
  { family: "codex", name: "Codex CLI", summary: "OpenAI's coding agent, in the terminal and the Codex app.", publisher: "OpenAI", homepage: "https://developers.openai.com/codex", repository: "https://github.com/openai/codex", license: "Apache-2.0", install: ["npm install -g @openai/codex"], uninstall: ["npm uninstall -g @openai/codex"] },
  { family: "gemini-cli", name: "Gemini CLI", summary: "Google's open-source coding agent for the terminal.", publisher: "Google", homepage: "https://github.com/google-gemini/gemini-cli", repository: "https://github.com/google-gemini/gemini-cli", license: "Apache-2.0", install: ["npm install -g @google/gemini-cli"], uninstall: ["npm uninstall -g @google/gemini-cli"] },
  { family: "aider", name: "Aider", summary: "Open-source pair programming in the terminal, with the model of your choice.", publisher: "Aider-AI", homepage: "https://aider.chat", repository: "https://github.com/aider-ai/aider", license: "Apache-2.0", install: ["python -m pip install aider-install", "aider-install"], uninstall: ["uv tool uninstall aider-chat"] },
  { family: "cursor", name: "Cursor", summary: "An AI code editor built on VS Code, with an agent.", publisher: "Anysphere", homepage: "https://cursor.com", repository: null, license: null, install: ["Download Cursor from https://cursor.com"], uninstall: ["Remove the Cursor app"] },
  { family: "copilot", name: "GitHub Copilot", summary: "GitHub's AI assistant and agent in VS Code and other editors.", publisher: "GitHub", homepage: "https://github.com/features/copilot", repository: null, license: null, install: ["In VS Code, install the GitHub Copilot Chat extension"], uninstall: ["Uninstall the GitHub Copilot Chat extension"] },
];

/** The AI products Wit can read, as listings. */
export const productListings = ()            =>
  PRODUCTS.map((p) => listing({ id: `product:${p.family}`, kind: "product", name: p.name, source: "ai-products", summary: p.summary, publisher: p.publisher, homepage: p.homepage, repository: p.repository, install: p.install, uninstall: p.uninstall, toolId: `product:${p.family}`, signals: { license: p.license, remote: false, verifiedPublisher: true } }));

/** Marketplaces that review a plugin before listing it, known by name or by the repository they come from. */
                                      
               
               
 
export const REVIEWED_MARKETPLACES                        = [{ name: "claude-plugins-official", repo: "anthropics/claude-plugins-official" }];

/** The plugins of every Claude Code marketplace added on this machine (its local copy); those of a reviewed marketplace count as reviewed. */
export function marketplaceListings(configDir        , reviewedMarkets                        = REVIEWED_MARKETPLACES)            {
  const read = (f        ) => {
    try {
      return JSON.parse(readFileSync(f, "utf8"));
    } catch {
      return null;
    }
  };
  const known = read(join(configDir, "plugins", "known_marketplaces.json"));
  const out            = [];
  for (const [market, m] of Object.entries(isObject(known) ? known : {})) {
    const loc = isObject(m) && typeof m.installLocation === "string" ? m.installLocation : null;
    const doc = loc ? read(join(loc, ".claude-plugin", "marketplace.json")) : null;
    const official = reviewedMarkets.some((r) => market === r.name || (isObject(m) && m.source?.repo === r.repo));
    for (const p of Array.isArray(doc?.plugins) ? doc.plugins : []) {
      if (!isObject(p) || typeof p.name !== "string") continue;
      const src = isObject(p.source) ? p.source : null;
      out.push(listing({
        id: `plugin:${market}/${p.name}`, kind: "plugin", name: p.name, source: "claude-marketplaces",
        summary: typeof p.description === "string" ? p.description : "", keywords: strings(p.keywords),
        publisher: typeof p.author?.name === "string" ? p.author.name : null,
        repository: normalizeRepo(src?.repo ? `https://github.com/${src.repo}` : src?.url),
        homepage: typeof p.homepage === "string" ? p.homepage : null,
        install: [`claude plugin install ${p.name}@${market}`], uninstall: [`claude plugin uninstall ${p.name}@${market}`],
        toolId: `plugin:${p.name}`,
        signals: { reviewed: official ? true : null, pinned: typeof src?.sha === "string" ? true : null, license: typeof p.license === "string" ? p.license : null },
      }));
    }
  }
  return out;
}

// ---------------------------------------------------------------- over the network, only when you Scan

export function mcpRegistry(get         , base = "https://registry.modelcontextprotocol.io")                {
  const toListing = (row         )                 => {
    if (!isObject(row) || !isObject(row.server) || typeof row.server.name !== "string") return null;
    const s = row.server, meta = row._meta?.["io.modelcontextprotocol.registry/official"];
    const short = s.name.split("/").pop() ;
    const pkg = (Array.isArray(s.packages) ? s.packages.filter(isObject) : [])[0];
    const remote = (Array.isArray(s.remotes) ? s.remotes.filter(isObject) : [])[0];
    const secrets = [...(pkg?.environmentVariables ?? []), ...(remote?.headers ?? [])].filter((e     ) => e?.isSecret).map((e     ) => String(e.name));
    const v = typeof pkg?.version === "string" ? pkg.version : null;
    const install = pkg?.registryType === "npm" ? [`claude mcp add ${short} -- npx -y ${pkg.identifier}${v ? `@${v}` : ""}`]
      : pkg?.registryType === "pypi" ? [`claude mcp add ${short} -- uvx ${pkg.identifier}${v ? `==${v}` : ""}`]
      : !pkg && remote ? [`claude mcp add --transport ${remote.type === "sse" ? "sse" : "http"} ${short} ${remote.url}`] : [];
    const ns = s.name.split("/")[0];
    return listing({
      id: `mcp:${s.name}`, kind: "mcp", name: typeof s.title === "string" ? s.title : s.name, source: "mcp-registry",
      summary: typeof s.description === "string" ? s.description : "",
      publisher: ns.startsWith("io.github.") ? ns.slice(10) : ns.split(".").reverse().join("."),
      repository: normalizeRepo(s.repository?.url), homepage: typeof s.websiteUrl === "string" ? s.websiteUrl : null,
      install, uninstall: [`claude mcp remove ${short}`], toolId: `mcp:${short}`, npm: pkg?.registryType === "npm" ? pkg.identifier : null,
      signals: { verifiedPublisher: true, pinned: pkg ? v !== null : null, remote: pkg ? false : remote ? true : null, secrets, archived: typeof meta?.status === "string" ? meta.status !== "active" : null, updatedAt: timeOf(meta?.updatedAt) },
    });
  };
  return {
    id: "mcp-registry",
    label: "MCP registry",
    list: (topics) => perTopic(topics, async (t) => {
      const doc      = await get(`${base}/v0/servers?search=${encodeURIComponent(t)}&limit=30&version=latest`);
      return (Array.isArray(doc?.servers) ? doc.servers : []).map(toListing).filter((l                )               => l !== null);
    }),
  };
}

export function npmSearch(get         , base = "https://registry.npmjs.org")                {
  const toListing = (o         )                 => {
    if (!isObject(o) || !isObject(o.package) || typeof o.package.name !== "string") return null;
    const p = o.package;
    const short = p.name.split("/").pop() ;
    const v = typeof p.version === "string" ? p.version : null;
    return listing({
      id: `mcp:npm:${p.name}`, kind: "mcp", name: p.name, source: "npm", summary: typeof p.description === "string" ? p.description : "", keywords: strings(p.keywords),
      publisher: typeof p.publisher?.username === "string" ? p.publisher.username : null, repository: normalizeRepo(p.links?.repository),
      homepage: typeof p.links?.homepage === "string" ? p.links.homepage : null,
      install: [`claude mcp add ${short} -- npx -y ${p.name}${v ? `@${v}` : ""}`], uninstall: [`claude mcp remove ${short}`], toolId: `mcp:${short}`, npm: p.name,
      signals: { pinned: v ? true : null, remote: false, license: typeof p.license === "string" ? p.license : null, downloadsMonthly: typeof o.downloads?.monthly === "number" ? o.downloads.monthly : null, updatedAt: timeOf(p.date) },
    });
  };
  return {
    id: "npm",
    label: "npm",
    list: (topics) => perTopic(topics, async (t) => {
      const doc      = await get(`${base}/-/v1/search?text=${encodeURIComponent(`${t} keywords:mcp`)}&size=20`);
      return (Array.isArray(doc?.objects) ? doc.objects : []).map(toListing).filter((l                )               => l !== null);
    }),
  };
}

/** Every registry a scan asks, as factories over the one allowed GET; a new one keeps the contract its test checks (DISC-8). */
export const SCAN_SOURCES                                      = [(get) => mcpRegistry(get), (get) => npmSearch(get)];

                            
                       
                           
                          
                         
 

/** GitHub's public API for one repository; null when it's gone (404) or not on GitHub. */
export function githubFacts(get         , base = "https://api.github.com") {
  return async (repository        )                            => {
    if (!repository.startsWith("https://github.com/")) return null;
    const r      = await get(`${base}/repos/${repository.slice(19)}`).catch((e) => {
      if (e?.status === 404) return null;
      throw e;
    });
    if (r === null) return null;
    const license = r.license?.spdx_id;
    return {
      stars: typeof r.stargazers_count === "number" ? r.stargazers_count : null,
      archived: typeof r.archived === "boolean" ? r.archived : null,
      pushedAt: timeOf(r.pushed_at),
      license: typeof license === "string" && license !== "NOASSERTION" ? license : null,
    };
  };
}
