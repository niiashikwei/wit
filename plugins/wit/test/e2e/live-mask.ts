/**
 * What a snapshot of Practices › Machine leaves out: the page samples the computer running the test, so
 * its numbers (with their byte units), free disk's grade and Matrix's count of the graded signals are
 * that computer's, not the frozen store's.
 */
import { BAND_WORD } from "../../web/src/paradigms/shared.js";

const GRADES = Object.values(BAND_WORD as Record<string, string>).join("|");
const DISK = new RegExp(`(Free disk #%) (?:${GRADES})`, "g");

export const maskLive = (s: string): string =>
  s.replace(/\d[\d.,]*( ?[KMGT]?B\b)?/g, "#").replace(DISK, "$1 (graded)").replace(/(# signals?) · .*/g, "$1 · (tally)");
