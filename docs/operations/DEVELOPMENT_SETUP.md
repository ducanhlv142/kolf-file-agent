# Development setup
Windows 11, Git, Node 22 LTS (22.16 or newer), pnpm 10.4.1.
From repo root: `corepack enable`, `corepack prepare pnpm@10.4.1 --activate`, `pnpm install`, `pnpm dev`.
Checks: `pnpm check`. A lockfile must be generated and committed after a successful install before frozen CI is enabled. M01 smoke test: window opens, navigate every page, click runtime check, verify version/platform. No filesystem permissions or model credentials needed. If Corepack is unavailable, install pnpm 10.4.1 using npm.
