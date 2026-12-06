# Requirement ID map

REQUIREMENTS.md moved from numbered IDs (R1–R88) to domain IDs. Every old ID maps to exactly one new ID; none were dropped or merged. `DEF-1`–`DEF-5` are new.

| Old | New | Domain |
|---|---|---|
| R1 | HOOK-1 | Hooks: context shaping and the read guard |
| R2 | HOOK-2 | Hooks: context shaping and the read guard |
| R3 | HOOK-3 | Hooks: context shaping and the read guard |
| R4 | HOOK-4 | Hooks: context shaping and the read guard |
| R5 | HOOK-5 | Hooks: context shaping and the read guard |
| R6 | PRIV-1 | Privacy |
| R7 | PRIV-2 | Privacy |
| R8 | PRIV-3 | Privacy |
| R9 | TUNE-1 | Self-tuning |
| R10 | TUNE-2 | Self-tuning |
| R11 | TUNE-3 | Self-tuning |
| R12 | TUNE-5 | Self-tuning |
| R13 | SAVE-1 | Savings |
| R14 | SAVE-2 | Savings |
| R15 | IMPR-7 | Improvements |
| R16 | COST-1 | Tokens and cost |
| R17 | HOOK-6 | Hooks: context shaping and the read guard |
| R18 | PERF-1 | Performance and storage limits |
| R19 | PERF-2 | Performance and storage limits |
| R20 | PERF-3 | Performance and storage limits |
| R21 | PKG-1 | Packaging and project rules |
| R22 | TUNE-4 | Self-tuning |
| R23 | DATA-1 | Data home and ingest |
| R24 | DATA-2 | Data home and ingest |
| R25 | UI-1 | Dashboard, CLI and MCP surfaces |
| R26 | UI-2 | Dashboard, CLI and MCP surfaces |
| R27 | IMPR-1 | Improvements |
| R28 | COST-2 | Tokens and cost |
| R29 | UI-5 | Dashboard, CLI and MCP surfaces |
| R30 | PRIV-4 | Privacy |
| R31 | PRIV-5 | Privacy |
| R32 | UI-7 | Dashboard, CLI and MCP surfaces |
| R33 | UI-6 | Dashboard, CLI and MCP surfaces |
| R34 | PKG-2 | Packaging and project rules |
| R35 | DATA-3 | Data home and ingest |
| R36 | FLOW-1 | Flow and delivery |
| R37 | DATA-4 | Data home and ingest |
| R38 | DATA-5 | Data home and ingest |
| R39 | QUAL-1 | Quality |
| R40 | COST-3 | Tokens and cost |
| R41 | DATA-6 | Data home and ingest |
| R42 | QUAL-2 | Quality |
| R43 | QUAL-3 | Quality |
| R44 | UI-3 | Dashboard, CLI and MCP surfaces |
| R45 | QUAL-4 | Quality |
| R46 | DATA-7 | Data home and ingest |
| R47 | DATA-8 | Data home and ingest |
| R48 | COST-4 | Tokens and cost |
| R49 | FLOW-2 | Flow and delivery |
| R50 | DATA-9 | Data home and ingest |
| R51 | COST-5 | Tokens and cost |
| R52 | COST-6 | Tokens and cost |
| R53 | FLOW-3 | Flow and delivery |
| R54 | DATA-10 | Data home and ingest |
| R55 | FLOW-4 | Flow and delivery |
| R56 | FLOW-5 | Flow and delivery |
| R57 | FLOW-6 | Flow and delivery |
| R58 | COST-7 | Tokens and cost |
| R59 | QUAL-8 | Quality |
| R60 | FLOW-7 | Flow and delivery |
| R61 | FLOW-8 | Flow and delivery |
| R62 | DATA-12 | Data home and ingest |
| R63 | COST-8 | Tokens and cost |
| R64 | UI-4 | Dashboard, CLI and MCP surfaces |
| R65 | COST-9 | Tokens and cost |
| R66 | COST-10 | Tokens and cost |
| R67 | IMPR-6 | Improvements |
| R68 | COST-11 | Tokens and cost |
| R69 | DATA-11 | Data home and ingest |
| R70 | UPD-1 | Self-update |
| R71 | UPD-2 | Self-update |
| R72 | UPD-3 | Self-update |
| R73 | PKG-3 | Packaging and project rules |
| R74 | PKG-4 | Packaging and project rules |
| R75 | CI-1 | CI analysis |
| R76 | CI-2 | CI analysis |
| R77 | CI-3 | CI analysis |
| R78 | CI-4 | CI analysis |
| R79 | CI-5 | CI analysis |
| R80 | QUAL-5 | Quality |
| R81 | IMPR-2 | Improvements |
| R82 | IMPR-3 | Improvements |
| R83 | QUAL-6 | Quality |
| R84 | QUAL-7 | Quality |
| R85 | IMPR-4 | Improvements |
| R86 | IMPR-5 | Improvements |
| R87 | SAVE-3 | Savings |
| R88 | CI-6 | CI analysis |

## The former CI-analysis project

Requirements ported from the former CI-analysis project, by its IDs:

| Former ID | Wit ID |
|---|---|
| R-02.1, R-02.2 | CI-1 (was R75) |
| R-02.6 | CI-2 (was R76) |
| R-08.1 | CI-3 (was R77) |
| R-08.2 | CI-4 (was R78) |
| R-06.2 | CI-5 (was R79) |
| R-08.3 | QUAL-5 (was R80) |
| R-01.1, R-01.3, R-01.5 | IMPR-2 (was R81) |
| R-01.2, R-01.4 | IMPR-3 (was R82) |
| R-03.1, R-03.2 | QUAL-6 (was R83) |
| R-03.3 | QUAL-7 (was R84) |
| R-03.5, R-09.1–R-09.3 | IMPR-4 (was R85) |
| R-09.4 | IMPR-5 (was R86) |
| R-06.4 | SAVE-3 (was R87) |
| R-06.5 | CI-6 (was R88) |

Not carried over: R-02.3 and R-02.4 (Wit's report parsers cover them), R-02.5 (Wit skips a failed `gh` call and tries again), R-03.4 (mutation score), R-04, R-05, R-06.1, R-06.3, R-06.6, R-07, and R-10 (PKG-4 covers traceability).
