# VaultSui Constitution

## Core Principles

### I. Code Quality (NON-NEGOTIABLE)

- Functions must not exceed 30 lines; extract helpers when complexity grows
- Naming conventions strictly enforced:
  - `camelCase` for variables and functions
  - `PascalCase` for classes and types
  - `UPPER_SNAKE_CASE` for constants
- No magic numbers — every literal must be a named constant (e.g., `MAX_RETRIES = 3`)
- No nested `if`/`try` deeper than 3 levels — extract into separate functions
- All functions require full TypeScript type annotations; `any` is forbidden — use `unknown` when the type is genuinely unknown
- Every async function must have explicit error handling — silent catch blocks are forbidden
- Comments explain WHY, never WHAT — code must be self-documenting
- File length limit: 300 lines — split when exceeded
- Single Responsibility Principle: each module does exactly one thing

### II. Test-First Development (NON-NEGOTIABLE)

- TDD cycle enforced: write failing tests → get user approval → implement to green → refactor
- All business logic in `src/core/` must have unit tests
- Minimum 80% coverage for core modules: `encrypt`, `compress`, `manifest`, `wallet`
- Each command (`push`, `restore`, `list`, `verify`) must have at minimum:
  - 1 happy-path test
  - 2 error-scenario tests
- Walrus and Sui network calls must be mocked in unit tests — no real network calls
- Integration tests against Walrus testnet required for end-to-end flows: at least 1 per command
- Full unit test suite must complete in under 30 seconds

### III. Terminal UX Consistency

- All output MUST route through `src/utils/logger.ts` — scattered `console.log` is forbidden
- Any operation taking longer than 2 seconds MUST display an `ora` spinner with a clear message
- Unified output format for all commands:
  - Header: `VaultSui 🔐`
  - Divider: `──────────────────────────────────────`
  - Step: `✔ {message}    {detail}`
  - Success: `✅ {message}` + metadata block
  - Error: `❌ {message}` + actionable hint
- Every error message MUST be actionable: state the problem AND how to fix it
  - Example: `"Wallet not configured. Set SUI_PRIVATE_KEY env or use --wallet-key flag"`
- Every command MUST expose `--help` with usage examples
- Wallet addresses display truncated: `0xABC...def` — never full address
- Byte sizes display human-readable: `2.0 KB`, `4.2 MB` — never raw byte counts

### IV. Performance Standards

- `push` for files < 1 MB: complete within 15 seconds (compress + encrypt + upload)
- `restore` for files < 1 MB: complete within 15 seconds
- `list` command: respond within 1 second (local config read only)
- `verify` command: respond within 5 seconds
- All Walrus calls must implement retry logic: maximum 3 attempts with exponential backoff (1s, 2s, 4s)
- Sync I/O is forbidden on the main thread — all file system and network operations must be async
- Files larger than 50 MB must use streams rather than loading into memory (architecture must support this)

### V. Security (ABSOLUTE PRIORITY)

- AES encryption keys MUST NEVER be written to disk, logged, or stored in environment variables
- AES keys exist in-memory only for the duration of encrypt/decrypt — garbage collected immediately after
- Sui private keys MUST NEVER leave the user's machine — used only to sign messages locally
- The following MUST NEVER appear in logs: private keys, AES keys, plaintext file content, wallet signatures
- The following MAY appear in logs: `vault_id`, `blob_id`, truncated wallet address, timestamps
- All user input (paths, `vault_id`, wallet addresses) MUST be validated before processing
- Wallet address format MUST be verified as valid Sui standard: `0x` + 64 hex characters
- Manifest MUST include a schema version field for forward compatibility
- Checksum verification happens AFTER restore, BEFORE writing file to disk — corrupt data is never written
- Unauthorized wallet requests MUST be rejected before downloading any encrypted blob

### VI. Decentralization

- Phase 1 MUST NOT introduce any centralized components: no backend servers, no central databases, no third-party APIs that can be taken down
- VaultSui is fully peer-to-peer and storage-network-dependent — architecture must reflect this

## Governance

- When security conflicts with performance: **security wins absolutely — no exceptions**
- When security conflicts with UX: **security wins** — but explain clearly to the user
- When performance conflicts with code quality: **code quality wins** unless performance violates committed success criteria (< 15 seconds)
- When scope conflicts with deadline: **cut scope** per defined Out of Scope — NEVER lower code/test/security standards
- Any decision that violates this constitution MUST be documented in the commit message or inline with prefix: `// CONSTITUTION-EXCEPTION: <reason>`
- When uncertain: **choose the more secure option**, even if slower
- All PRs must be reviewed for constitution compliance before merge

**Version**: 1.0.0 | **Ratified**: 2026-05-21 | **Last Amended**: 2026-05-21
