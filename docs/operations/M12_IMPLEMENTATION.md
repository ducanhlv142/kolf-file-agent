# M12 — Deterministic plan policy
Policy runs in Electron main on a freshly built M11 preview from authorized source/project data. The renderer submits only job and project IDs. No policy decision is accepted from AI or renderer. No new cloud call, file mutation, approval token or executor is exposed.
Four dispositions, in precedence order:
- blocked: unsafe destination, invalid plan, stale source/classification or project, invalid score or duplicate count;
- hold: unreadable source, no exact evidence in the first 12,000 extracted characters, unknown category, or document/selected candidate score below 75;
- review-required: missing or multiple project candidates, minimum of AI document and selected project score below 95, missing project quote, insufficient independent project match, partial extraction/warnings, known duplicate, missing/non-template folder, or category outside the provisional low-risk list;
- auto-candidate: all checks pass, existing template folder, report/presentation/manual/spreadsheet category, both AI scores >=95, deterministic matcher >=90 with >=20 point gap, and matching registered name/alias in both filename and extracted body. Still requires human approval and executionAllowed=false.
Thresholds are versioned experimental scores, not calibrated probabilities. Duplicate count covers only currently authorized queued hashed Inbox jobs, not all workspace content. The category list is provisional, not a confidentiality classifier. No automation may be enabled until execution, durable journal, verified recovery/undo, permission revalidation and labelled real-world calibration are available. Plans and decisions are ephemeral observations; approval persistence and user correction belong to M15. M13 must never trust a preview as authority for a real operation.

Windows CI verified on commit 66f6247f05a86bb7d2fccc9a4b39296371610e4a: 21 test files, 195 tests, typecheck, lint, production build, parser and SQLite smoke passed.
