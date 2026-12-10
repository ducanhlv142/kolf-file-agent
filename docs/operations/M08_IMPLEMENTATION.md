# M08 — GPT / Claude / Ollama Provider Adapters

## Scope
- Main-process provider contracts and adapters for OpenAI Responses API, Anthropic Messages API and Ollama Chat API.
- Model discovery against official model-list endpoints; no generation during connection tests.
- Normalized text, JSON-schema request support, usage counts and latency for future orchestration.
- Typed IPC and a Settings UI for configuring, enabling, testing and removing providers.
- Cloud keys encrypted with Electron asynchronous safeStorage. No key is returned to the renderer.
- OpenAI and Anthropic are disabled by default and require explicit cloud consent. Ollama is restricted to HTTP loopback and redirect following is disabled.
- No provider router, automatic fallback, document prompt assembly, file tools, document upload, or file mutation. Those are separate future modules.

## Security boundary
The renderer can submit a provider ID, model name, cloud-consent flag, enabled flag, an optional new API key, and (for Ollama only) a loopback base URL. The main process validates all fields. Cloud endpoint URLs are fixed in code. The main process encrypts credentials before writing the versioned local JSON store. The list IPC returns only booleans indicating whether a key exists. Test connection calls a model-list endpoint only. Provider response bodies are never copied into surfaced errors, to avoid accidental credential echo. Requests have a timeout, response-size cap, and redirect rejection.

The async safeStorage API uses OS-backed protection. On Linux, the basic_text backend is rejected. If OS encryption is unavailable, saving a cloud key is rejected rather than silently falling back to plaintext. This is local credential protection, not protection against malware or another process running as the same OS user.

## API mapping
- OpenAI: GET /v1/models; POST /v1/responses. Structured output uses text.format JSON Schema.
- Anthropic: GET /v1/models; POST /v1/messages. Structured output uses output_config.format JSON Schema.
- Ollama: GET /api/tags; POST /api/chat with stream=false and optional format JSON Schema.
Model IDs are discovered from the configured credential/local runtime; no hard-coded model catalog is assumed.

## Automated verification
Provider store tests verify encryption, no plaintext persistence, secret redaction, persistence after restart, explicit consent, basic_text rejection and loopback-only Ollama configuration. Adapter tests use mocked fetch responses for all three provider APIs, text and structured output mapping, token usage, latency and normalized auth errors. Provider-service tests verify that disabled cloud providers cannot be tested and that local Ollama does not require cloud consent.

## Manual Windows smoke
1. Open Settings → AI Providers.
2. Confirm all providers are disabled and no API keys are present.
3. Configure Ollama at http://127.0.0.1:11434, enable it, save, and test. Select a model returned by /api/tags and save again.
4. Confirm a remote Ollama URL (for example a LAN IP) is rejected.
5. Configure OpenAI and Anthropic with BYOK keys. Keep cloud disabled and confirm test is blocked.
6. Enable cloud consent, save, test model discovery, select a model and save.
7. Restart KOLF and confirm provider settings persist but no document content was sent.
8. Remove a provider and confirm its config/key ciphertext is removed from the local store.
9. Inspect renderer DevTools and IPC results: API keys must never appear in status payloads, errors, or logs.

Windows CI passed: 14 test files, 118 tests, parser-worker smoke and SQLite FTS5 smoke. Provider adapter tests use mocked HTTP responses; CI does not make live provider requests. A user must supply their own API keys and local Ollama installation for manual network smoke.
