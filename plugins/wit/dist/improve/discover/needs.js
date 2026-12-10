/**
 * What a project could use more of (DISC-4), each told from its own data and files, with the
 * evidence and the words a listing must use to fit; a need an installed tool already meets isn't
 * raised. Topics are Wit's own fixed vocabulary: a project's files only pick which apply, and
 * nothing from the project itself is ever sent to a registry. Each kind of need is one entry.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gitOut } from "../../collect/git.js";
import {              } from "./listing.js";
import { matchScore } from "./judge.js";

                               
                                           
                     
                                                                      
                            
                                                     
                            
 

/** The facts Discover reads, from the project's top folder and its git remote. */
export function projectFacts(root        )               {
  let files           = [];
  try {
    files = readdirSync(root);
  } catch {
    /* an unreadable folder has no facts */
  }
  const read = (f        ) => {
    try {
      return readFileSync(join(root, f), "utf8");
    } catch {
      return "";
    }
  };
  const deps = new Set        ();
  try {
    const pkg = JSON.parse(read("package.json"));
    for (const k of ["dependencies", "devDependencies"]) for (const d of Object.keys(pkg[k] ?? {})) deps.add(d);
  } catch {
    /* no package.json */
  }
  for (const line of read("requirements.txt").split("\n")) {
    const m = line.trim().match(/^([A-Za-z0-9_.-]+)/);
    if (m) deps.add(m[1] .toLowerCase());
  }
  for (const m of read("go.mod").matchAll(/^\s*(?:require\s+)?([\w.-]+\.[a-z]+\/[\w./-]+)\s+v/gm)) deps.add(m[1] );
  const remote = gitOut(root, ["remote", "get-url", "origin"]).trim();
  const host = remote.match(/^(?:https?:\/\/|git@|ssh:\/\/git@)([^/:]+)/)?.[1] ?? null;
  return { files: new Set(files), dependencies: deps, remoteHost: host };
}

                           
             
                
                  
                
 
export const LANGUAGES             = [
  { id: "typescript", label: "TypeScript", files: ["tsconfig.json"], lsp: ["typescript"] },
  { id: "javascript", label: "JavaScript", files: ["package.json"], lsp: ["typescript", "javascript"] },
  { id: "python", label: "Python", files: ["pyproject.toml", "requirements.txt", "setup.py", "Pipfile"], lsp: ["pyright", "python"] },
  { id: "go", label: "Go", files: ["go.mod"], lsp: ["gopls"] },
  { id: "rust", label: "Rust", files: ["Cargo.toml"], lsp: ["rust-analyzer", "rust"] },
  { id: "java", label: "Java", files: ["pom.xml", "build.gradle"], lsp: ["jdtls"] },
  { id: "ruby", label: "Ruby", files: ["Gemfile"], lsp: ["ruby"] },
];
export const detectLanguages = (f              ) => {
  const found = LANGUAGES.filter((l) => l.files.some((n) => f.files.has(n)));
  return found.some((l) => l.id === "typescript") ? found.filter((l) => l.id !== "javascript") : found;
};

                              
                      
                                             
                      
                                                
                
                    
                                                                 
                                                      
                                                                            
                                                 
               
 

                       
             
                
                   
                                                                
                   
                                                              
                    
 

const fmt = (n        ) => n.toLocaleString("en-US");
const pct = (n        ) => `${Math.round(n * 100)}%`;
const FRONT_ENDS = ["react", "vue", "svelte", "next", "nuxt", "@angular/core", "solid-js"];
const BROWSER_TESTS = ["@playwright/test", "playwright", "cypress", "puppeteer", "webdriverio"];
const HOSTS                                                = { "github.com": { id: "github", label: "GitHub" }, "gitlab.com": { id: "gitlab", label: "GitLab" }, "bitbucket.org": { id: "bitbucket", label: "Bitbucket" } };

export const NEEDS                                                     = [
  {
    id: "language-server",
    detect: (ctx) =>
      ctx.reads < 50 ? [] : detectLanguages(ctx.facts).map((l) => ({
        id: `language-server:${l.id}`, label: `A ${l.label} language server`,
        evidence: `The agent read and searched files ${fmt(ctx.reads)} times in the last ${ctx.days} days; a ${l.label} language server answers "where is this defined, and what uses it" without reading whole files.`,
        topics: ["lsp"], terms: [["lsp", "language server"], l.lsp],
      })),
  },
  {
    id: "tdd",
    detect: (ctx) => {
      const t = ctx.testFirst;
      return t.value === null || t.value >= t.target ? [] : [{ id: "tdd", label: "Test-first habits", evidence: `Tests came before the code in ${pct(t.value)} of changes in the last ${ctx.days} days, against your ${pct(t.target)} target.`, topics: ["tdd"], terms: [["tdd", "test-driven", "test driven"]] }];
    },
  },
  {
    id: "code-review",
    detect: (ctx) => (ctx.aiCommits < 5 ? [] : [{ id: "code-review", label: "A review step", evidence: `${fmt(ctx.aiCommits)} AI-assisted commits in the last ${ctx.days} days; a review step catches problems before they land.`, topics: ["review"], terms: [["code review", "pr review", "pull request", "pull requests", "code reviewer"]] }]),
  },
  {
    id: "code-host",
    detect: (ctx) => {
      const host = HOSTS[ctx.facts.remoteHost ?? ""];
      return host ? [{ id: `code-host:${host.id}`, label: `${host.label} from the agent`, evidence: `Your code is on ${host.label} (from the git remote): issues, pull requests and CI are a tool call away.`, topics: [host.id], terms: [[host.id]] }] : [];
    },
  },
  {
    id: "browser-tests",
    detect: (ctx) => {
      const deps = [...ctx.facts.dependencies];
      const front = deps.find((d) => FRONT_ENDS.includes(d));
      if (!front || deps.some((d) => BROWSER_TESTS.includes(d))) return [];
      return [{ id: "browser-tests", label: "A browser for the agent", evidence: `It's a web front end (${front}) with no browser tests; a browser tool lets the agent see and check what it built.`, topics: ["playwright", "browser"], terms: [["playwright", "puppeteer", "browser automation", "browser testing", "browser"]] }];
    },
  },
  {
    id: "cache",
    detect: (ctx) => {
      const c = ctx.cache;
      if (!c || c.rate >= 0.5 || c.tokens < 1_000_000) return [];
      return [{ id: "cache", label: "A warmer prompt cache", evidence: `Only ${pct(c.rate)} of input was served from cache in the last ${ctx.days} days; uncached input costs about ten times a cache read.`, topics: ["prompt cache"], terms: [["prompt cache", "prompt caching"], ["cold", "expire", "warm", "keep", "keeps"]] }];
    },
  },
];

/** Every need the project has that nothing installed meets: by an installed tool's name, or its listing fitting the need. */
export function detectNeeds(ctx             )         {
  const installed = ctx.installed.map((t) => ({ name: t.label, listing: ctx.listings.find((l) => l.toolId === t.id) }));
  const met = (n      ) => installed.some((t) => matchScore({ name: t.name, summary: "", keywords: [] }, n.terms) > 0 || (t.listing !== undefined && matchScore(t.listing, n.terms) > 0));
  return NEEDS.flatMap((r) => r.detect(ctx)).filter((n) => !met(n));
}
