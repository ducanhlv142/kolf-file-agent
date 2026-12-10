# KOLF File Agent

**Intelligent File & Project Management Platform**

KOLF File Agent is a local-first desktop agent that understands documents and project context, proposes a safe filing plan, and executes approved file operations with an audit trail and undo support.

> **Current status:** M00 architecture baseline is documented. M01 desktop foundation is implemented in source; Windows runtime verification is pending. The current app is a foundation shell, not yet a file organizer.

## Product principles

1. **Local-first:** original files and the primary workspace database remain on the user's device by default.
2. **AI plans, deterministic code executes:** model output is untrusted input. A policy engine validates every proposed action before the file engine can run it.
3. **Provider-neutral:** GPT, Claude and local models are adapters behind one provider contract. No provider is mandatory for basic file management.
4. **Human oversight:** uncertain, destructive, cross-boundary or conflicting actions require explicit approval.
5. **Reversible by design:** every operation is journaled; moves and renames have a recovery manifest.
6. **Privacy by default:** document contents are not sent to cloud services unless the user explicitly enables and authorizes that provider and task.

## Initial target

- Desktop-first; Windows is the first supported platform.
- Personal workspace first, with architecture that can later support teams and managed deployments.
- Initial document formats: DOCX, PDF, XLSX, PPTX, TXT, Markdown, CSV and common images through optional OCR.
- Initial operations: inspect, classify, propose folders, create folders, copy, move and rename. Delete and overwrite are not autonomous operations.

## Repository layout

```text
apps/
  desktop/              # Electron + React + Vite desktop application
    src/main/           # Electron main process
    src/preload/        # Narrow, typed renderer bridge
    src/renderer/       # React user interface
    src/shared/         # Shared contracts and security helpers
packages/               # Shared domain packages (introduced by later modules)
workers/                # Isolated document parsing/OCR workers (later modules)
infrastructure/         # Packaging, scripts and database migrations (later modules)
docs/                   # Product, architecture, security and delivery specifications
```

## Development setup

Requirements: Windows 11, Node.js 22+, Git and pnpm 10.4.1.

```powershell
corepack enable
corepack prepare pnpm@10.4.1 --activate
pnpm install
pnpm dev
```

Quality checks:

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Or run all checks with `pnpm check`.

See [Development Setup](docs/operations/DEVELOPMENT_SETUP.md) for details.

## Current implementation boundary

M01 exposes only an application health/version check to the renderer. It does not expose arbitrary filesystem access, shell execution or credentials. Folder selection and root permissions are implemented before file watching or any file mutation is introduced.

The next milestone is M02 — local agent runtime and permissions. The current app must not be used to automatically move or organize real files yet.

## Documentation

- [Product brief](docs/00_PRODUCT_BRIEF.md)
- [Product requirements](docs/01_PRODUCT_REQUIREMENTS.md)
- [System architecture](docs/02_SYSTEM_ARCHITECTURE.md)
- [Data model](docs/03_DATA_MODEL.md)
- [AI provider contracts](docs/04_AI_PROVIDER_CONTRACTS.md)
- [Security and privacy](docs/05_SECURITY_PRIVACY.md)
- [Roadmap](docs/06_ROADMAP.md)
- [Acceptance criteria](docs/07_ACCEPTANCE_CRITERIA.md)
- [AI usage and cost model](docs/08_AI_USAGE_AND_COST.md)
- [M01 implementation plan](docs/operations/M01_IMPLEMENTATION_PLAN.md)
- [Windows development setup](docs/operations/DEVELOPMENT_SETUP.md)
- [Architecture decision records](docs/adr/)

## Milestone status

| Milestone | Status |
|---|---|
| M00 — Product and architecture baseline | Complete (specifications) |
| M01 — Repository and desktop foundation | Implemented in source; Windows verification pending |
| M02 — Local agent runtime and permissions | Next |
| M03 — File watcher and intake queue | Planned |
| M04+ — File intelligence, AI and safe automation | Planned |

## Non-goals for the first MVP

- Replacing Google Drive, OneDrive, SharePoint or a full enterprise DMS.
- Editing CAD/BIM source files or guaranteeing conversion fidelity for proprietary formats.
- Uploading entire workspaces to a KOLF cloud service by default.
- Autonomous deletion, overwriting or permission changes.
- Mobile clients before the desktop workflow is stable.

## License and repository visibility

No open-source license or redistribution rights have been selected. Repository visibility is controlled by the GitHub owner settings; do not commit credentials, personal documents or local workspace data.
