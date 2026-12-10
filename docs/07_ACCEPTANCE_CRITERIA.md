# Acceptance criteria
M00: requirements, architecture, threats, data model, provider contract, roadmap documented.
M01: reproducible desktop build, typed health IPC, deny untrusted frames/navigation, unit tests, CI, Windows launch check.
M02: explicit root selection, persistence/revocation, reject invalid or overlapping roots, runtime lifecycle verified.
M03: stable-file detection, deduped events, restart/retry.
M04: SHA-256, changed-source detection, no destructive duplicate action.
M05: format fixtures, partial/encrypted handling, bounded parser execution.
M06: create/rename projects, aliases and templates with unique IDs.
M07: local search, workspace isolation, rebuild.
M08: provider mock/real opt-in checks and structured outputs.
M09: bounded retry/budget and authorized fallback.
M10: on-demand structured classification, exact-source evidence, project candidates constrained to registered IDs, local-first/cloud-consent routing, persisted source-hash-bound results; labelled-corpus accuracy benchmark and real-provider evaluation pending.
M11: typed read-only plans tied to source SHA-256, classification timestamp and project revision; validated relative paths, registered project selection, missing-folder preview, collision and link rejection. No execution or folder creation.
M12: deterministic blocked/hold/review/auto-candidate assessment, independent project corroboration, source and project binding, duplicate and warning checks; all execution locked; scores not calibrated. Approval persistence and correction in M15.
M13: new temporary fixture roots only, bounded copy/move/rename with verified source and destination SHA-256, exclusive destination creation, path/alias/root identity checks. No production executor or IPC. M14 journal/recovery is required before real mutation.
M14: fixture-only durable phase journal, independent backup, exclusive staged publication, verified recovery/undo, fault-injection and conflict tests. True process/power-loss and production integration remain required before real mutations.
M15: single-use expiring preview, fresh source/project/policy validation, approval/rejection, registered folder correction, opt-in scoped local hints and forget; execution disabled.
M16: persistent local profile and installation identity, offline signed entitlement verification, local access independent of licensing; live auth, issuance and revocation pending.
M17: fixture-only membership authorization, team isolation, per-member consent epochs, strict metadata schema, revision CAS, idempotency receipts, persisted outbox and explicit conflict rebase; persistent backend/auth/live sync and production integration remain required.
M18: unsigned Windows x64 alpha installer configuration, gated CI artifact with SHA256, isolated packaged renderer/IPC/worker/SQLite smoke; signed distribution, update security, interactive install/uninstall and privacy review remain pending.
