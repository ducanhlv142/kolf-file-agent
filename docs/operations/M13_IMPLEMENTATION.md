# M13 — Fixture-only file execution
## Boundary
The factory createFixtureExecutor creates fresh inbox and workspace directories beneath a new OS temporary directory. There is no caller-supplied root, no Electron main registration, IPC, UI button, production plan adapter, user-grant adapter or automatic execution. It is only imported by the test suite. No provider requests.
## Operations
- Copy: inbox to workspace; preserve source.
- Move: inbox to workspace; copy, fsync, verify destination bytes/hash and recheck source before unlinking the synthetic source.
- Rename: within a single workspace folder; verified copy and source unlink, not atomic OS rename. Case-only rename is not supported on Windows.
- Parent folders created as needed. No overwrite: exclusive wx+ open; existing target or unsafe ancestor blocks operation. No separate delete operation.
- Expected source snapshot binds relative path, size, metadata signature and SHA-256. Reject linked files, hardlinked files, unsafe Windows names, absolute/traversal paths, changed fixture root identities, path limits and files over 16 MiB. Bounded synchronous chunked I/O for fixtures; not a production worker.
## Limitations / M14 gate
This is not crash-safe. A failed or interrupted copy may leave a partially written destination or newly created folders; the source is not removed before verification. There is no transaction journal, rollback, recovery, undo, metadata/ACL preservation, alternate data stream preservation, or atomic publication. External filesystem races cannot be eliminated by these path and identity checks. This code is not safe to expose to arbitrary real user paths. M14 must design a durable write-ahead journal, staged publication, recovery and verified undo with fault-injection tests, and production integration must separately validate roots, plan and approval, symlink/reparse point handling and race boundaries. Actual mutation remains disabled.
## Verification
Tests use synthetic files and freshly created temporary roots; include nested directories, byte equality, source retention/removal, conflict protection, invalid paths, symlink/junction and hardlink rejection, stale identity, empty and multi-chunk file and size cap. Tests clean up only their own fixtures.
