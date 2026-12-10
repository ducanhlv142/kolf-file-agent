# KOLF File Agent

Intelligent File & Project Management Platform. Windows-first, local-first, multi-AI, smart automation.

M00 documented. M01 Windows CI passed (interactive smoke pending). M02 Windows CI passed (interactive smoke pending). M03 Windows CI passed (interactive smoke pending). M04 bounded SHA-256 and duplicate detection implemented in source; CI and Windows smoke pending. Raw bytes are read only to hash; no document parsing, file mutations or AI connections yet.

## Run
Node.js 22+, Git and pnpm 10.4.1:
```powershell
corepack enable
corepack prepare pnpm@10.4.1 --activate
pnpm install
pnpm dev
```
Checks: `pnpm check` (typecheck, lint, test, build).
[Setup and smoke test](docs/operations/DEVELOPMENT_SETUP.md) · [M01 scope](docs/operations/M01_IMPLEMENTATION_PLAN.md) · [M02 scope](docs/operations/M02_IMPLEMENTATION.md) · [M03 scope](docs/operations/M03_IMPLEMENTATION.md) · [M04 scope](docs/operations/M04_IMPLEMENTATION.md)

## Specifications
[Product](docs/00_PRODUCT_BRIEF.md) · [Requirements](docs/01_PRODUCT_REQUIREMENTS.md) · [Architecture](docs/02_SYSTEM_ARCHITECTURE.md) · [Data model](docs/03_DATA_MODEL.md) · [Provider contracts](docs/04_AI_PROVIDER_CONTRACTS.md) · [Security](docs/05_SECURITY_PRIVACY.md) · [Roadmap](docs/06_ROADMAP.md) · [Acceptance](docs/07_ACCEPTANCE_CRITERIA.md) · [AI costs](docs/08_AI_USAGE_AND_COST.md)

No license selected. Never commit credentials or user documents.
