/**
 * The summary's path classes (ARCH-27, ARCH-38, ARCH-41): which of API, Data and Infra a changed file belongs to. A leaf,
 * so the summary and its entity sections (entity-summary.ts) both read it without importing one another. Every class
 * is the layout universe's (code/universe.ts), the one its reader reads, so the files a section lists and names an
 * event by are those its readers claim; the one exception is a file under .github/workflows that isn't YAML, Infra by
 * file as 2.13 counted it, which no reader reads and the Map doesn't draw.
 */
import { pathClassOf } from "../code/universe.ts";

/** A path class: one of the summary's file sections. */
export type PathClass = "api" | "data" | "infra";

/** Anything in a workflows folder, as 2.13 counted Infra; its YAML files are the universe's workflows. */
const WORKFLOWS = /(^|\/)\.github\/workflows\//;

/**
 * A file's path class: the universe's class's section (openapi.*; SQL, Prisma, migrations folders, Liquibase, Drizzle;
 * workflows, Dockerfiles, compose, .tf, Helm and Kustomize), else infra for any other file in a workflows folder, or none.
 */
export function pathClass(path: string): PathClass | null {
  return pathClassOf(path)?.section ?? (WORKFLOWS.test(path) ? "infra" : null);
}
