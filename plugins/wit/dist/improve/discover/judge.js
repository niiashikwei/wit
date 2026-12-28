/**
 * How Discover judges a listing it hasn't seen used (DISC-3): how far to trust it, how good the
 * evidence for it is, what switching to it takes, and how well it fits a need. Each is a registry.
 */
                                            

const DAY = 86_400_000;
const fmt = (n        ) => Math.round(n).toLocaleString("en-US");
const daysSince = (at        , now        ) => Math.round((now - at) / DAY);
const OPEN_SOURCE = /^(MIT|ISC|0BSD|Unlicense|Apache-2\.0|BSD-[23]-Clause|MPL-2\.0|EPL-2\.0|(L|A)?GPL-[23]\.0(-only|-or-later)?)$/i;

                                                      

                             
             
                
                 
                                                    
                                                
 

export const TRUST_CHECKS               = [
  { id: "reviewed", label: "Reviewed before listing", weight: 3, test: (l) => l.signals.reviewed },
  { id: "publisher", label: "Publisher verified", weight: 2, test: (l) => l.signals.verifiedPublisher },
  { id: "pinned", label: "Installs a fixed version", weight: 2, test: (l) => l.signals.pinned },
  { id: "source", label: "Public source code", weight: 2, test: (l) => (l.repository ? true : l.kind === "product" ? null : false) },
  { id: "license", label: "Open-source licence", weight: 1, test: (l) => (l.signals.license === null ? null : OPEN_SOURCE.test(l.signals.license)) },
  { id: "maintained", label: "Changed in the last 6 months", weight: 2, test: (l, now) => (l.signals.updatedAt === null ? null : daysSince(l.signals.updatedAt, now) <= 180) },
  { id: "active", label: "Not archived or deprecated", weight: 2, test: (l) => (l.signals.archived === null ? null : !l.signals.archived) },
  { id: "local", label: "Runs on this machine", weight: 1, test: (l) => (l.signals.remote === null ? null : !l.signals.remote) },
  { id: "secrets", label: "Needs no secrets", weight: 1, test: (l) => (l.signals.secrets === null ? null : l.signals.secrets.length === 0) },
];

                        
                                                                                     
                
                
                                                               
 

export function trustOf(l         , now        , checks               = TRUST_CHECKS)        {
  let passed = 0, total = 0, known = 0;
  const out = checks.map((c) => {
    const r = c.test(l, now);
    total += c.weight;
    if (r) passed += c.weight;
    if (r !== null) known++;
    return { id: c.id, label: c.label, status: (r === null ? "unknown" : r ? "pass" : "fail")                };
  });
  return { score: Math.round((100 * passed) / total), known, checks: out };
}

                                          

export const GRADES                                    = [
  { grade: "A", label: "Measured here" },
  { grade: "B", label: "Tried here" },
  { grade: "C", label: "Widely used" },
  { grade: "D", label: "Claims only" },
];
export const gradeLabel = (g       ) => GRADES.find((x) => x.grade === g) .label;
export const evidence = (grade       , basis        ) => ({ grade, label: gradeLabel(grade), basis });
/** Said of evidence from before and after a moment only: different periods, so never measured here (A). */
export const WEAKER = "weaker evidence";
/** A trial's length in days: the briefing counts a running trial's day against it, and trials.ts ends one by it. */
export const TRIAL_DAYS = 14;
export const beforeAfter = (basis        ) => ({ grade: "B"         , label: `${gradeLabel("B")} · ${WEAKER}`, basis });

/** For a listing not yet used here: widely used (C) when reviewed, or much downloaded or starred and kept up; claims only (D) otherwise. */
export function gradeListing(l         , now        ) {
  const s = l.signals;
  if (s.archived) return evidence("D", "Archived or deprecated, so how widely it was used says little now.");
  const keptUp = s.updatedAt !== null && daysSince(s.updatedAt, now) <= 365;
  const reasons = [
    s.reviewed ? "reviewed before listing" : null,
    keptUp && (s.downloadsMonthly ?? 0) >= 1000 ? `${fmt(s.downloadsMonthly )} downloads a month` : null,
    keptUp && (s.stars ?? 0) >= 100 ? `${fmt(s.stars )} stars` : null,
  ].filter((r) => r !== null);
  if (reasons.length) return evidence("C", `Widely used: ${reasons.join(", ")}. Nothing measured here yet.`);
  return evidence("D", "Only its own description: no review, little use, and nothing measured here yet.");
}

                                                        
export const EFFORTS                                                 = [
  { id: "minute", label: "a minute", hours: 0.02 },
  { id: "hour", label: "an hour", hours: 1 },
  { id: "day", label: "a day", hours: 8 },
  { id: "days", label: "days", hours: 24 },
];
export const effortOf = (l         )         => (l.kind === "product" ? "days" : l.kind === "mcp" && l.signals.secrets?.length ? "hour" : "minute");

const words = (s        ) => ` ${s.toLowerCase().replace(/[^a-z0-9#+]+/g, " ").trim()} `;
const has = (text        , term        ) => text.includes(words(term));

/** How well a listing fits: every group must appear; its name counts 3, a keyword 2, its summary 1. Zero when a group is missing. */
export function matchScore(l                                                , groups            )         {
  const name = words(l.name), summary = words(l.summary), keywords = l.keywords.map(words);
  let total = 0;
  for (const group of groups) {
    const best = Math.max(...group.map((t) => (has(name, t) ? 3 : keywords.some((k) => has(k, t)) ? 2 : has(summary, t) ? 1 : 0)));
    if (!best) return 0;
    total += best;
  }
  return total;
}
