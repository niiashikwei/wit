/**
 * The project's own settings for Wit's SDLC views, from an optional `.claude/wit.json`. Every key
 * is optional and has a default that works for most repositories; unknown keys are ignored and a
 * value of the wrong type falls back to its default, so a typo never breaks the dashboard.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

                                 
               
                                                                                                 
                 
 

                            
     
                                                                                                
                                                           
                                                                                               
                                            
     
                 
                                                                                     
                           
                                                                                  
                            
                                                                                                  
              
                                                          
                        
                                                                                            
                             
                                                                                        
                                   
                                                         
                                     
                                                               
                                    
                                          
                        
                                                                      
                        
                                                                      
                                   
                                                                                                   
                                
                                                                                                                 
                                                             
                                                                                                                                   
                                   
 

/**
 * A layering rule: no file matching `from` may import a file matching `mustNot` (globs, as globRe reads
 * them). `id` (non-empty, at most 64 characters) names it for History and mutes, so editing its globs
 * keeps its breaks' identity; without one its id is a hash of its text (architecture.ts's ruleIds).
 */
                            
               
                  
              
 

                                 
               
                                     
             
                    
                           
 

export const DEFAULTS            = {
  deploy: "auto",
  mainBranch: null,
  gh: false,
  incidentLabel: "incident",
  failureWindowHours: 72,
  layers: {},
  features: {},
  coverageReports: [],
  testReports: [],
  sampleSeconds: 5,
  ciStages: {},
  experiments: [],
  architecture: { depth: null, rules: [] },
  history: { background: true },
};

const isGlobMap = (v         )                                =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.values(v).every((g) => Array.isArray(g) && g.every((x) => typeof x === "string"));

/** Merges a parsed wit.json over the defaults, keeping only values of the right shape. */
export function normalise(raw         )            {
  const c                          = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw         ) : {};
  const out            = { ...DEFAULTS };
  if (typeof c.deploy === "string" && /^(auto|main|tag:.+|gh-deployments|gh-workflow:.+)$/.test(c.deploy))
    out.deploy = c.deploy;
  if (typeof c.mainBranch === "string" && c.mainBranch) out.mainBranch = c.mainBranch;
  if (typeof c.gh === "boolean") out.gh = c.gh;
  if (typeof c.incidentLabel === "string" && c.incidentLabel) out.incidentLabel = c.incidentLabel;
  if (typeof c.failureWindowHours === "number" && c.failureWindowHours > 0)
    out.failureWindowHours = c.failureWindowHours;
  if (isGlobMap(c.layers)) out.layers = c.layers;
  if (isGlobMap(c.features)) out.features = c.features;
  if (Array.isArray(c.coverageReports))
    out.coverageReports = c.coverageReports.flatMap((r) =>
      typeof r === "string"
        ? [{ path: r }]
        : r && typeof r === "object" && typeof r.path === "string"
          ? [{ path: r.path, ...(typeof r.layer === "string" ? { layer: r.layer } : {}) }]
          : [],
    );
  if (Array.isArray(c.testReports)) out.testReports = c.testReports.filter((r) => typeof r === "string");
  if (typeof c.sampleSeconds === "number" && c.sampleSeconds >= 1) out.sampleSeconds = c.sampleSeconds;
  if (c.ciStages && typeof c.ciStages === "object" && !Array.isArray(c.ciStages))
    out.ciStages = Object.fromEntries(Object.entries(c.ciStages).filter(([, v]) => typeof v === "string" && v));
  if (Array.isArray(c.experiments))
    out.experiments = c.experiments.flatMap((e)                   =>
      e && typeof e === "object" && typeof e.name === "string" && typeof e.at === "string" && e.name && e.at
        ? [{ name: e.name, at: e.at, ...(typeof e.workflow === "string" ? { workflow: e.workflow } : {}), ...(e.metric === "tokens" ? { metric: "tokens"          } : {}) }]
        : [],
    );
  out.architecture = architectureOf(c.architecture);
  out.history = historyOf(c.history);
  return out;
}

/** `architecture`: a whole depth from 1 to 20, and rules with both globs, each keeping a valid id; a fresh object every time. */
function architectureOf(v         )                            {
  const a                          = v && typeof v === "object" && !Array.isArray(v) ? (v         ) : {};
  const depth = Number.isInteger(a.depth) && (a.depth          ) >= 1 && (a.depth          ) <= 20 ? (a.depth          ) : null;
  const rules = (Array.isArray(a.rules) ? a.rules : []).flatMap((r)              =>
    r && typeof r === "object" && typeof r.from === "string" && typeof r.mustNot === "string" && r.from && r.mustNot
      ? [{ from: r.from, mustNot: r.mustNot, ...(typeof r.id === "string" && r.id && r.id.length <= 64 ? { id: r.id } : {}) }]
      : [],
  );
  return { depth, rules };
}

/** `history`: `background` a boolean, on unless set to false; a fresh object every time. */
function historyOf(v         )                       {
  const h                          = v && typeof v === "object" && !Array.isArray(v) ? (v         ) : {};
  return { background: h.background !== false };
}

/** The project's settings: `.claude/wit.json` over the defaults. */
export function loadConfig(root        )            {
  try {
    return normalise(JSON.parse(readFileSync(join(root, ".claude", "wit.json"), "utf8")));
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * A glob as a regular expression over forward-slash paths: `**` any folders, `*` within one
 * folder, `?` one character, `{a,b}` either. A glob without a slash matches the file name anywhere.
 */
export function globRe(glob        )         {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i] ;
    if (ch === "*" && glob[i + 1] === "*") {
      const slash = glob[i + 2] === "/";
      re += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else if (ch === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) re += "\\{";
      else {
        re += `(?:${glob.slice(i + 1, end).split(",").map(escape).join("|")})`;
        i = end;
      }
    } else re += escape(ch);
  }
  return new RegExp(glob.includes("/") ? `^${re}$` : `(?:^|/)${re}$`);
}
const escape = (s        ) => s.replace(/[.+^$()|[\]\\]/g, "\\$&");

export const matches = (path        , globs          ) => globs.some((g) => globRe(g).test(path));
