# KOLF File Agent

Intelligent File & Project Management Platform. Windows-first, local-first, multi-AI, smart automation.

M00 documented. M01 Windows CI passed (interactive smoke pending). M02 Windows CI passed (interactive smoke pending). M03 Windows CI passed (interactive smoke pending). M04 Windows CI passed (interactive smoke pending). M05 Windows CI passed (interactive smoke pending). M06 Windows CI passed (interactive smoke pending). M07 local FTS5 search and project-context retrieval implemented; Windows CI passed. M08 GPT/Claude/Ollama provider adapters and secure local configuration implemented; M09 deterministic task-profile routing, budget preflight and usage ledger implemented; Windows CI passed (16 test files, 136 tests; live provider and GUI smoke pending). M10 classification and M11 folder planning passed Windows CI (173 tests at M11). M12 read-only policy evaluation passed Windows CI (21 files, 195 tests). M13 fixture-only copy/move/rename passed Windows CI (22 files, 221 tests). M14 fixture journal/recovery/undo passed Windows CI after lint correction; production locked. M15 Windows CI passed (24 files, 261 tests). M16 Windows CI passed (25 files, 273 tests); cloud account and issuer unconfigured. M17 fixture team/sync protocol Windows CI passed (26 files, 291 tests); no live sync. M18 Windows unsigned alpha packaging and packaged-app smoke implemented; verification pending. Live model accuracy and GUI smoke remain pending. No document content is sent automatically and no user-file mutation is enabled.

## Run
Node.js 22+, Git and pnpm 10.4.1:
```powershell
corepack enable
corepack prepare pnpm@10.4.1 --activate
pnpm install
pnpm dev
```
Checks: `pnpm check` (typecheck, lint, test, build).
[Setup and smoke test](docs/operations/DEVELOPMENT_SETUP.md) · [M01 scope](docs/operations/M01_IMPLEMENTATION_PLAN.md) · [M02 scope](docs/operations/M02_IMPLEMENTATION.md) · [M03 scope](docs/operations/M03_IMPLEMENTATION.md) · [M04 scope](docs/operations/M04_IMPLEMENTATION.md) · [M05 scope](docs/operations/M05_IMPLEMENTATION.md) · [M06 scope](docs/operations/M06_IMPLEMENTATION.md) · [M07 scope](docs/operations/M07_IMPLEMENTATION.md) · [M08 scope](docs/operations/M08_IMPLEMENTATION.md) · [M09 scope](docs/operations/M09_IMPLEMENTATION.md) · [M10 scope](docs/operations/M10_IMPLEMENTATION.md) · [M11 scope](docs/operations/M11_IMPLEMENTATION.md) · [M12 scope](docs/operations/M12_IMPLEMENTATION.md) · [M13 scope](docs/operations/M13_IMPLEMENTATION.md) · [M14 scope](docs/operations/M14_IMPLEMENTATION.md) · [M15 scope](docs/operations/M15_IMPLEMENTATION.md) · [M16 scope](docs/operations/M16_IMPLEMENTATION.md) · [M17 scope](docs/operations/M17_IMPLEMENTATION.md) · [M18 scope](docs/operations/M18_IMPLEMENTATION.md)

## Specifications
[Product](docs/00_PRODUCT_BRIEF.md) · [Requirements](docs/01_PRODUCT_REQUIREMENTS.md) · [Architecture](docs/02_SYSTEM_ARCHITECTURE.md) · [Data model](docs/03_DATA_MODEL.md) · [Provider contracts](docs/04_AI_PROVIDER_CONTRACTS.md) · [Security](docs/05_SECURITY_PRIVACY.md) · [Roadmap](docs/06_ROADMAP.md) · [Acceptance](docs/07_ACCEPTANCE_CRITERIA.md) · [AI costs](docs/08_AI_USAGE_AND_COST.md)

No license selected. Never commit credentials or user documents.
