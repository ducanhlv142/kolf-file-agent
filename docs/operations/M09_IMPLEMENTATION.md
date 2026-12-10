# M09 — AI Router & Budget Manager

## Scope delivered
- Three explicit task profiles: Local-only, Standard, Complex.
- Local-only is hard-pinned to Ollama. Standard and Complex routes are user-selected, one provider per profile.
- Manual profile selection only; automatic document classification is M10.
- No silent provider fallback or escalation.
- Cloud calls require provider enablement, explicit cloud consent, positive daily and monthly USD budgets, and a price entry for the exact model.
- User-maintained input/output USD rates per million tokens; no hard-coded or guessed price catalogue.
- Preflight estimate uses input characters / 3, selected output token cap and a 25% safety margin.
- Usage ledger records metadata and token/cost information only. No prompts, document text, file paths or API keys.
- Failed requests after dispatch create a conservative estimated-cost entry because the provider may have processed part of the request.
- Ollama is zero API cost in the ledger; local compute resources are not monetized.

## Budget semantics
Budgets reset by the computer's local calendar day and month. Cloud routing is blocked when either budget is unset, when exact model pricing is missing, or when preflight plus a 25% margin exceeds the remaining daily/monthly budget. Actual usage can exceed estimates and the cap for the request already in flight; subsequent requests are blocked. This is a guardrail, not a provider billing guarantee.

## Manual smoke
1. Configure and enable Ollama in AI Providers; leave GPT/Claude disabled initially.
2. In Router, confirm Local-only is pinned to Ollama and Standard/Complex default to Ollama.
3. Send a short Local-only test and confirm ledger cost is $0.
4. Configure a cloud provider and explicitly enable cloud consent.
5. Enter the exact model's current official input/output USD per 1M token rates.
6. Set both daily and monthly budgets. Save.
7. Select the cloud provider for Standard or Complex, preview the request, and confirm the estimate plus 25% preflight margin.
8. Send one deliberately short test request; confirm provider-reported token usage and ledger cost.
9. Lower the daily budget below the next request's preflight amount and confirm the router blocks before network dispatch.
10. Force a provider error and confirm no alternate provider is invoked; an estimated unknown-cost ledger entry is written.
11. Inspect ledger JSON and confirm prompts, document contents, file paths and API keys are absent.

## Automated verification
Windows GitHub Actions passed for commit 5974e504eb61c930cf1492084efb1c4b64018d18: TypeScript typecheck, ESLint, 16 Vitest files / 136 tests, Electron production build, parser-worker smoke and SQLite FTS5 smoke. CI uses mocked provider adapters; no live GPT/Claude/Ollama request was made. Interactive Windows UI smoke and real provider billing/usage reconciliation remain pending.
