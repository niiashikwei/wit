# Changelog

## 1.0.0 (2026-12-05)

One Wit: the token optimizer, the live dashboard and CI and delivery analysis are now a single plugin, a single codebase and a single data home.

### Highlights

- **One product.** The former standalone dashboard and CI-analysis projects are folded into Wit. One plugin, one CLI (`wit`), one MCP server (`wit`), one data folder (`~/.claude/wit/`).
- **TypeScript only.** The token optimizer's hooks and tuner were ported from Python; everything runs on Node 24 built-ins (23.6+), with no dependencies.
- **A clearer dashboard.** Five intent-led views, each answering one question (Overview, Flow, Quality, Cost, Setup), plus Improvements and a Glossary. Headline numbers first, drivers on click, full tables under Details, and a ⌘K palette to jump anywhere.
- **Metric definitions.** Every number has a definition, formula, source, unit and good/bad bands in one registry (`src/core/definitions.ts`), served by `wit_definitions`, shown in the Glossary view and generated into [docs/glossary.md](docs/glossary.md).
- **CI and delivery analysis.** With `"gh": true` in `.claude/wit.json`: CI critical paths, bottleneck stages, heat maps and trends (`wit_ci`), alongside DORA metrics.
- **Improvements, guardrails and experiments.** A scored improvement backlog, `wit guard` against weakened tests, and before/after experiments with verdicts (`wit_improvements`).
- **Requirements by domain.** [REQUIREMENTS.md](REQUIREMENTS.md) uses stable domain IDs (`HOOK-1`, `PRIV-2`, …; old R-numbers mapped in [docs/requirements-map.md](docs/requirements-map.md)), and every test is tagged with the requirements it verifies.
- **100% coverage, verified locally.** Line, branch and function coverage at 100%; `npm run verify` runs every check on your machine, with an opt-in pre-push hook (`npm run hooks:install`). There is no hosted CI.
- **Clearer docs.** A rewritten README and plain-language requirements.

### Breaking changes

- **MCP tool names** are now `wit_*` (for example `wit_overview`, `wit_dora`). Update any prompts or configs that named the old tools.
- **CLI** is `wit` (`wit serve`, `wit report`, `wit init`, …).
- **Environment variables** are `WIT_*` (`WIT_HOME`, `WIT_DB`, `WIT_LOG_DIR`, `WIT_PROJECT`, `WIT_PORT`). The previous names still work as a fallback for this release only and will be removed in the next one.

### Data migration

- Dashboard stores move to `~/.claude/wit/db/` and hook logs to `~/.claude/wit/logs/<project>/`. Data from earlier releases (the old app-data folder, and log folders in the git directory or `.claude/`) is copied over once, the first time it's needed. Nothing is overwritten, and the old folders are left in place for you to delete.
- Token optimizer data stays in `~/.claude/wit/` and needs no migration.
