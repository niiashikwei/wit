/**
 * Mute and Unmute (ARCH-31, §4 Mute, §6): the write tools `wit_mute` and `wit_unmute`, a same-origin
 * POST with Wit's header from the page alone (write, never over MCP, never in a snapshot), each one
 * undoing the other. A flag is named as Now shows it (its rule id, subject paths and symbol) or as
 * History shows it (its fid, and for a mute the commit it is held at, whose files give its key). A
 * change raises inputs_version (in the same transaction) and tells History (`event: history`); one
 * that changed nothing does neither. A mute of a flag that isn't there is refused (409).
 */
import { mutesOfFid, muteTarget } from "../analyze/history/mutes.js";
import { nowFlags } from "../analyze/mutes.js";
import { emitHistory } from "../collect/signal.js";
import { readHistory } from "../core/historyAccess.js";
import { addMute, keyText,               readMutes, removeMutes } from "../core/mutes.js";
import { getMeta } from "../core/store.js";
import { FID, SHA } from "./evolution.js";
import { PROJECT_PROP,                         } from "./project.js";

/** A text the key may hold: at most `max` characters, no NUL or line break. */
const text = (v         , max        ) => typeof v === "string" && v.length > 0 && v.length <= max && !/[\0\n]/.test(v);

/** A flag as asked for: by its key as Now shows it, or by its fid (and, to mute it, the commit it is held at) as History does. */
                                                                          

/** A write's input, checked: `Invalid: …` naming what it takes when it isn't. */
export function askedOf(input                         )        {
  if (input.fid !== undefined) {
    if (typeof input.fid !== "string" || !FID.test(input.fid)) throw new Error("Invalid: fid is a flag's fid, from History's answer");
    if (input.at !== undefined && !(typeof input.at === "string" && SHA.test(input.at))) throw new Error("Invalid: at is the commit the flag is held at (7 to 64 hex characters)");
    return { fid: input.fid, at: (input.at                      ) ?? null };
  }
  if (!text(input.rule, 200)) throw new Error("Invalid: rule is the flag's rule id, or give fid");
  const paths = input.paths;
  if (!Array.isArray(paths) || !paths.length || paths.length > 100 || !paths.every((p) => text(p, 1000))) throw new Error("Invalid: paths is the flag's subject paths, 1 to 100 of them");
  for (const k of ["owner", "name"])
    if (input[k] !== undefined && input[k] !== null && !text(input[k], 300)) throw new Error(`Invalid: ${k} is the flag's symbol ${k}, at most 300 characters`);
  return { key: { rule: input.rule          , paths: paths            , owner: (input.owner                             ) ?? null, name: (input.name                             ) ?? null } };
}

/** The key and sha a mute is kept under: Now's flag at HEAD, or History's flag at its commit (muteTarget); `Refused: …` when it isn't there. */
function target(p         , asked       )                                       {
  if ("key" in asked) {
    const k = keyText(asked.key);
    const now = nowFlags(p.db, p.cfg);
    if (![...now.held, ...now.muted].some((f) => keyText(f.key) === k)) throw new Error(`Refused: ${asked.key.rule} in ${asked.key.paths.join(", ")} isn't a flag in Now: read the page again`);
    return { key: asked.key, sha: getMeta(p.db, "git:head") };
  }
  const { fid, at } = asked;
  if (at === null) throw new Error("Invalid: at is the commit the flag is held at, with fid");
  const found = readHistory(p.root, (db) => muteTarget(db, p.db, readMutes(p.db), fid, at)) ?? "History hasn't read this project yet";
  if (typeof found === "string") throw new Error(`Refused: ${found}`);
  return found;
}

/** The keys an unmute takes away: Now's by key; History's every mute resolving to the fid. */
function muted(p         , asked       )            {
  if ("key" in asked) return [asked.key];
  return readHistory(p.root, (db) => mutesOfFid(db, p.db, readMutes(p.db), asked.fid)) ?? [];
}

/** After a change: History told when it changed, and Now's flags as they are now. */
function done(p         , changed         ) {
  if (changed) emitHistory(p.root);
  return { changed, now: nowFlags(p.db, p.cfg) };
}

const PROPS = {
  project: PROJECT_PROP,
  rule: { type: "string", maxLength: 200, description: "Now: the flag's rule id (a layer break's is layer-break:<the layering rule's id>)." },
  paths: { type: "array", items: { type: "string", maxLength: 1000 }, minItems: 1, maxItems: 100, description: "Now: the flag's subject paths (a cycle's in order, a break's from then to; modules for a module cycle)." },
  owner: { type: "string", maxLength: 300, description: "Now: the symbol's owner, for a function's flag." },
  name: { type: "string", maxLength: 300, description: "Now: the symbol's name, for a function's flag." },
  fid: { type: "string", pattern: FID.source, description: "History: the flag's fid." },
};

export const MUTE_TOOLS         = [
  {
    name: "wit_mute",
    write: true,
    mcp: false,
    description: "Mutes a flag: it still counts (\"3 (1 muted)\") but stops colouring the map. Name it as Now shows it (rule, paths, owner, name) or as History does (fid and at, the commit it is held at). Kept in the main store by its rule, paths and symbol, so it survives renames and History rebuilds. Undo with wit_unmute.",
    inputSchema: { type: "object", properties: { ...PROPS, at: { type: "string", pattern: SHA.source, description: "History: the commit the flag is held at." } } },
    run: (p, input, now) => {
      const { key, sha } = target(p, askedOf(input));
      const changed = addMute(p.db, key, sha, now);
      const mute = readMutes(p.db).find((m) => keyText(m) === keyText(key)) ;
      return { ...done(p, changed), mute };
    },
  },
  {
    name: "wit_unmute",
    write: true,
    mcp: false,
    description: "Unmutes a flag wit_mute muted, named as Now shows it (rule, paths, owner, name) or as History does (fid): it colours the map again.",
    inputSchema: { type: "object", properties: PROPS },
    run: (p, input) => done(p, removeMutes(p.db, muted(p, askedOf(input)))),
  },
];
