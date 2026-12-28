/**
 * Practices › By practice and Tools (2.16 §1): which tools carry which practice, what each practice's
 * own tools cost in waiting at your rate netted against what it saved, every tool with its numbers
 * and its warning, and the practices that need a look. Pure: it is given what the store, the items
 * and the report already read.
 */
import { HOOK_BUDGET_MS, missedImprovementId, slowHookImprovementId } from "../improve/improvements.js";
import { agentPatternId, overpowered } from "./modelFit.js";

                                       
                                        

/** A practice as the tools need it. */
                                
             
                
              
                       
                      
                              
                                                                             
                       
 

/** A tool as defined (an item of `itemsView`). */
                          
             
             
               
               
                        
                          
              
                    
                                                                     
                  
                                                                      
                         
 

                             
                             
                  
                                                                                                                                            
                                                                    
                                                               
                                                                                                                                                
                                                                                            
                                                                 
                                 
                                                                                             
                                                      
                      
                     
                                                                  
                                                                                                                         
                                                                    
                                                                                   
 

const bare = (name        ) => name.replace(/^wit:/, "");

/**
 * The practices a tool carries: Wit's prompt hook carries every rule and its subagent hook every
 * subagent rule; a reviewer agent its practices; any other tool those its name matches.
 */
export function carriersOf(def                                          , practices                          )                                                          {
  if (def.group === "wit") {
    const ids =
      def.kind === "hook" && def.name === "user_prompt"
        ? practices.filter((p) => p.rule).map((p) => p.id)
        : def.kind === "hook" && def.name === "subagent_start"
          ? practices.filter((p) => p.subagentRule).map((p) => p.id)
          : def.kind === "agent"
            ? practices.filter((p) => p.agent === bare(def.name)).map((p) => p.id)
            : [];
    return { practices: ids, matched: ids.length ? "wit" : null };
  }
  const ids = practices.filter((p) => p.names?.test(def.name)).map((p) => p.id);
  return { practices: ids, matched: ids.length ? "name" : null };
}

const round2 = (x        ) => Math.round(x * 100) / 100;
const mid = (r                  ) => (r[0] + r[1]) / 2;
/** A length of time in its plainest unit: 41 s, 6.2 s, 12 min, 2.6 h. */
export function plainTime(ms        ) {
  if (ms >= 3_600_000) return `${Math.round(ms / 360_000) / 10} h`;
  if (ms >= 60_000) return `${Math.round(ms / 60_000)} min`;
  const s = ms / 1000;
  return `${s < 10 ? Math.round(s * 10) / 10 : Math.round(s)} s`;
}

                                                                                             

/** Why a tool needs a look, and the improvement that says what to do, when there is one. */
function warnOf(kind      , name        , hook                                         , cov                                            , fit                                       )              {
  const event = hook?.event?.split(":")[0];
  const budget = event ? HOOK_BUDGET_MS[event] : undefined;
  if (kind === "hook" && budget && hook .p95 != null && hook .p95 > budget)
    return { code: "slow", reason: `p95 ${plainTime(hook .p95)}, over its ${plainTime(budget)} budget`, item: slowHookImprovementId({ ...hook , name }, budget) };
  if (cov?.status === "missed") return { code: "missed", reason: `missed ${cov.missed} task${cov.missed === 1 ? "" : "s"}`, item: missedImprovementId({ ...cov, kind }) };
  if (fit && overpowered(fit)) return { code: "overpowered", reason: `overpowered${fit.model ? ` (${fit.model})` : ""}`, item: agentPatternId(fit) };
  return null;
}

/** Every tool as defined, with what ran and nothing defined here as built in: its numbers, status, carriers and warning; and the shared carriers apart from each practice's own. */
export function toolRows(x            ) {
  const hookBy = new Map(x.hooks.map((h) => [h.name, h]));
  const skillBy = new Map(x.skills.map((s) => [s.name, s]));
  const agentBy = new Map(x.agents.map((a) => [a.name, a]));
  const covBy = new Map(x.coverage.map((c) => [`${c.kind}:${c.name}`, c]));
  const fitBy = new Map(x.fit.map((f) => [f.type, f]));
  const defined = new Set(x.defs.map((d) => `${d.kind}:${bare(d.name)}`));
  // What ran without a definition here: built in, or set somewhere Wit doesn't read; shown with the home folder's.
  const builtIn            = [
    ...x.agents.filter((a) => !defined.has(`agent:${a.name}`)).map((a) => ({ id: `agent:builtin:${a.name}`, kind: "agent"         , name: a.name, group: "home"         , on: true, readOnly: true })),
    ...x.skills.filter((s) => s.runs > 0 && !defined.has(`skill:${s.name}`)).map((s) => ({ id: `skill:builtin:${s.name}`, kind: "skill"         , name: s.name, group: "home"         , on: true, readOnly: true })),
  ];
  const tools = [...x.defs, ...builtIn].map((d) => {
    const name = bare(d.name);
    const hook = d.kind === "hook" ? hookBy.get(d.name) : undefined;
    const skill = d.kind === "skill" ? skillBy.get(d.name) : undefined;
    const agent = d.kind === "agent" ? agentBy.get(name) : undefined;
    const cov = covBy.get(`${d.kind}:${name}`);
    const runs = hook?.runs ?? skill?.runs ?? agent?.runs ?? 0;
    const status = !d.on ? "off" : (cov?.status ?? (runs > 0 ? "active" : "idle"));
    const carried = carriersOf(d, x.practices);
    const given = cov?.hinted ?? 0;
    return {
      id: d.id,
      kind: d.kind,
      name: d.name,
      group: d.group,
      event: d.event ?? null,
      on: d.on,
      readOnly: d.readOnly,
      expect: d.expect ?? null,
      locked: d.locked ?? null,
      builtIn: builtIn.includes(d),
      practices: carried.practices,
      matched: carried.matched,
      runs,
      p95: hook?.p95 ?? agent?.p95 ?? null,
      blocks: hook?.outcomes.block ?? 0,
      overrides: hook?.workedAround ?? 0,
      status,
      misses: cov?.misses ?? [],
      hints: d.kind === "skill" && given ? { given, followed: Math.max(0, given - (skill?.hintedNotLoaded ?? 0)) } : null,
      waitMs: d.kind === "hook" ? (x.byHook[d.name] ?? 0) : 0,
      warn: warnOf(d.kind, name, hook, cov, d.kind === "agent" ? fitBy.get(name) : undefined),
    };
  });
  const shared = tools.filter((t) => t.practices.length > 1);
  const own = Object.fromEntries(x.practices.map((p) => [p.id, tools.filter((t) => t.practices.length === 1 && t.practices[0] === p.id)]))                                            ;
  return { tools, shared, own };
}
                                                                

const usdAt = (x                                , ms        ) => round2((ms / 3_600_000) * x.usdPerHour);

/** What each practice's own hooks cost in waiting at your rate, against the task time it saved (its tokens apart). */
export function practiceCosts(x            , own                        ) {
  return Object.fromEntries(
    x.practices.map((p) => {
      const hooks = own[p.id] .filter((t) => t.kind === "hook");
      const waitMs = hooks.reduce((s, t) => s + t.waitMs, 0);
      const gain = x.cards.find((c) => c.id === p.id)?.gain ?? null;
      const timeUsd = gain ? round2((mid(gain.minutes) / 60) * x.usdPerHour) : 0;
      const waitUsd = usdAt(x, waitMs);
      return [p.id, { waitMs, waitUsd, timeUsd, tokensUsd: gain ? round2(mid(gain.usd)) : 0, netUsd: timeUsd > 0 ? round2(timeUsd - waitUsd) : null, minutes: gain?.minutes ?? null, why: !hooks.length ? ("no-hooks"         ) : waitMs === 0 ? ("no-wait"         ) : null }];
    }),
  );
}
                                                                    

/** The page's net: the task time saved (each task once) at your rate, less the waits of the on practices' tools, shared carriers included. */
export function pageNet(x            , tools        ) {
  const onIds = new Set(x.practices.filter((p) => p.on).map((p) => p.id));
  const spentOn = tools
    .filter((t) => t.waitMs > 0 && t.practices.some((id) => onIds.has(id)))
    .sort((a, b) => b.waitMs - a.waitMs)
    .map((t) => ({ name: t.name, waitMs: t.waitMs, usd: usdAt(x, t.waitMs), practices: t.practices }));
  const gainedUsd = round2((x.gainMinutes / 60) * x.usdPerHour);
  const spentUsd = round2(spentOn.reduce((s, t) => s + t.usd, 0));
  return { gainedUsd, spentUsd, netUsd: round2(gainedUsd - spentUsd), spentOn };
}

/** The on practices that need a look: a net loss (naming its longest-waiting hook) or a warned tool of its own, with the reasons. */
export function practiceNeeds(x            , own                        , cost                              ) {
  return x.practices
    .filter((p) => p.on)
    .map((p) => {
      const c = cost[p.id] ;
      const top = own[p.id] .filter((t) => t.waitMs > 0).sort((a, b) => b.waitMs - a.waitMs)[0];
      const reasons = [
        ...(c.netUsd !== null && c.netUsd < 0 ? [`its tools cost more than it saves: net ≈−$${Math.round(-c.netUsd)} (${top .name} waits ≈${plainTime(top .waitMs)})`] : []),
        ...own[p.id] .filter((t) => t.warn).map((t) => `${t.name}: ${t.warn .reason}`),
      ];
      return { id: p.id, label: p.label, reasons };
    })
    .filter((n) => n.reasons.length);
}

/** The rules that blocked or warned in the range, with how often each was worked around. */
export const ruleRows = (x                           ) =>
  x.rules
    .map((r) => ({ name: r.name, blocks: r.outcomes.block ?? 0, warns: r.outcomes.warn ?? 0, around: r.workedAround, lastAt: r.lastAt }))
    .filter((r) => r.blocks + r.warns > 0);
/** Each MCP server (its tools as one, "mcp__github__*" read "github") and built-in tool that ran in the range. */
export const mcpRows = (x                         ) =>
  x.mcp.map((t) => {
    const mcp = t.name.startsWith("mcp__");
    return { name: t.name, label: mcp ? t.name.split("__")[1]  : t.name, kind: mcp ? ("MCP"         ) : ("built-in"         ), runs: t.runs, p95: t.p95, status: "active"         , lastAt: t.lastAt };
  });

/** Practices › By practice's and Tools' answer: the tools, the shared carriers, each practice's own and their cost, the page's net, what needs a look, the rules and MCP tools, and the tools' counts by kind and status (rules and MCP tools are counted from their own lists). */
export function practiceTools(x            ) {
  const { tools, shared, own } = toolRows(x);
  const cost = practiceCosts(x, own);
  const rules = ruleRows(x);
  const mcp = mcpRows(x);
  const count = (f                     ) => tools.reduce((m                        , t) => ({ ...m, [f(t)]: (m[f(t)] ?? 0) + 1 }), {});
  return {
    tools,
    shared,
    own,
    cost,
    net: pageNet(x, tools),
    needs: practiceNeeds(x, own, cost),
    rules,
    mcp,
    counts: { kind: count((t) => t.kind), status: count((t) => t.status) },
  };
}
