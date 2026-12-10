# M10 — Evidence-backed AI classification

## Implemented scope
- User-triggered classification from the Inbox UI; no background model calls.
- Local-only profile is selected by default. Standard/Complex use the exact route configured in M09.
- The current file is re-hashed against the intake identity before inference and checked again after inference. A changed source causes the result to be discarded.
- Structured JSON output identifies a document category, title, summary, date/version, topics, up to three registered project candidates, and evidence quotes.
- Project candidates are constrained to IDs supplied from the local Project Registry. Unknown IDs are dropped. No project or folder is created.
- Evidence is accepted only when the quote is an exact contiguous substring of locally extracted text. Fabricated or paraphrased quotes are discarded.
- Confidence is bounded and reduced when no verifiable evidence exists or extraction was partial.
- Classification history is local, keyed to job ID + root ID + source SHA-256. A result for an older file hash is never shown as current.
- History stores metadata and short evidence quotes only; it does not store full extracted text, prompts, file paths or API keys.
- Revoking an Inbox root deletes its classification history.

## Privacy and cost controls
The default Local-only profile is pinned to Ollama. Cloud classification requires the user to select Standard/Complex, the M09 route to point to OpenAI/Anthropic, explicit provider cloud consent, an enabled provider, exact model pricing and remaining daily/monthly budget. The structured-output schema is included in the M09 input-token preflight estimate. No document content is transmitted by merely scanning or opening the Inbox.

## Manual verification
1. Add an Inbox and Workspace, register at least one project with aliases and keywords, and start the agent.
2. Place a supported DOCX/PDF/XLSX/PPTX/TXT/CSV/Markdown document in Inbox and wait for hash + extraction.
3. Confirm unsupported, encrypted and empty documents do not expose the AI classification action.
4. Select Local-only and classify. Confirm the result shows category, summary, confidence, project candidates and exact evidence.
5. Reclassify after changing the source file; confirm the old result is not shown for the new SHA-256.
6. Select Standard/Complex routed to a cloud provider without consent, pricing or budget; confirm M09 blocks before provider dispatch.
7. Enable cloud consent and configure exact model prices and budgets; classify a deliberately non-sensitive fixture only after reviewing the cloud route.
8. Inspect classifications-v1.json: no full document text, prompt, file path or API key should be present.
9. Revoke the Inbox root and confirm its classification history is removed.

## Accuracy status
Automated tests verify schema handling, project-ID allowlisting, exact-source evidence checks, source-change rejection, local persistence and concurrency guards. These tests use deterministic mock model responses; they do **not** measure real model classification accuracy. A representative, human-labelled corpus and per-category precision/recall review are still required before claiming production accuracy.

## Automated verification
Windows GitHub Actions passed on commit `25171ff63e5add34bef471d3fa3058001658fcbb`: TypeScript typecheck, ESLint, 19 Vitest files / 153 tests, Electron production build, parser-worker smoke and SQLite FTS5 Vietnamese search smoke. Provider tests use deterministic mock adapters; no live GPT/Claude/Ollama request was made. Interactive Windows UI smoke and a representative human-labelled classification accuracy benchmark remain pending.
