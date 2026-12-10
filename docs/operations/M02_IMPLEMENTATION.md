# M02 — Local runtime and directory grants

Implemented: OS folder picker; separate inbox/workspace roles; canonical directory identity; deny whole drives, linked roots, overlapping grants and protected app/system paths; persisted versioned JSON config in Electron userData; fail-closed malformed config; revoke/start/stop; typed IPC; Windows tray opt-in background mode; settings UI.

Running means readiness only, not scanning. Startup always stopped; grants revalidated on runtime snapshots; no automatic login startup in development. Revoking/changing grants stops runtime. Closing window hides it only when agent is running and background preference is on; tray menu exits completely. No document read or mutation is implemented.

Limits: local drive paths only on Windows; no network share support. Directory identity is not a complete defense against races or arbitrary same-user local tampering. M03+ must revalidate each access, reject linked descendants and implement race-aware handling before real mutation. Config writes are atomic replacement with file flush; no guarantee of power-loss durability. Malformed config requires manual recovery while the app is closed; no silent reset.

Smoke test on Windows with disposable directories:
1. Launch, Settings; attempt start with no grant (disabled).
2. Add two separate folders; reject duplicate/nested/whole-drive/protected folder.
3. Start, enable keep-running, close window, reopen from tray.
4. Revoke a grant, verify stopped; restart, verify remaining grant persisted and runtime stopped.
5. Rename granted folder outside app, refresh, verify unavailable.
6. Exit via tray. No user files should have changed.
CI verification pending; actual desktop smoke test remains separate.
