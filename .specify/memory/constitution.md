# CodeMind Constitution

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
- Minimum 80% coverage for core modules: `memory-extraction`, `conflict-detection`, `semantic-search`, `access-control`
- Each integration point (Git observer, assistant API, review agent) must have at minimum:
  - 1 happy-path test
  - 2 error-scenario tests
- External API calls (LLM, Git hosting, storage layer) must be mocked in unit tests — no real network calls
- Integration tests against real Git repos required for end-to-end flows: at least 1 per user journey
- Full unit test suite must complete in under 30 seconds

### III. Terminal UX Consistency

- All output MUST route through `src/utils/logger.ts` — scattered `console.log` is forbidden
- Any operation taking longer than 2 seconds MUST display a spinner with a clear message
- Unified output format for all commands:
  - Header: `CodeMind 🧠`
  - Divider: `──────────────────────────────────────`
  - Step: `✔ {message}    {detail}`
  - Success: `✅ {message}` + metadata block
  - Error: `❌ {message}` + actionable hint
- Every error message MUST be actionable: state the problem AND how to fix it
  - Example: `"Project not configured. Run 'codemind init' or set CODEMIND_PROJECT_ID env variable"`
- Every CLI command MUST expose `--help` with usage examples
- User identities display truncated where applicable — never expose full keys in output
- Byte sizes display human-readable: `2.0 KB`, `4.2 MB` — never raw byte counts

### IV. Performance Standards

- Memory extraction from commit: complete within 30 seconds (including AI reasoning)
- Semantic search query: return top 5 results within 500ms (p95)
- Project overview retrieval: respond within 1 second
- Review Agent PR analysis: comment posted within 60 seconds of PR event
- Memory integrity verification ("Verify" action): complete within 3 seconds
- Full recovery from canonical memory layer: complete within 5 minutes for 1000 entries
- All external API calls must implement retry logic: maximum 3 attempts with exponential backoff (1s, 2s, 4s)
- Sync I/O is forbidden on the main thread — all file system and network operations must be async

### V. Security (ABSOLUTE PRIORITY)

- Encryption keys for private-mode projects MUST NEVER be written to disk unprotected, logged, or transmitted in plaintext
- Private keys / identity credentials MUST NEVER leave the user's machine — used only for local signing and authentication
- The following MUST NEVER appear in logs: private keys, encryption keys, plaintext memory content (for private-mode projects), user credentials
- The following MAY appear in logs: project IDs, memory entry IDs, truncated user identities, timestamps, entry categories
- All user input (project IDs, memory IDs, queries, file paths) MUST be validated and sanitized before processing — prevent injection in dashboard rendering and PR comments
- Memory entry content (title, summary, tags) MUST be sanitized to prevent XSS and injection attacks
- Access control checks MUST be enforced at every API boundary — no implicit trust between internal components
- Audit logs are append-only — no deletion or modification of audit records

### VI. Data Integrity

- Memory entries use soft-delete exclusively — no hard deletes, full history preserved
- Conflict detection is mandatory before every write — system MUST NEVER silently overwrite existing entries
- Superseded entries always retain a pointer (`superseded_by`) to the replacement entry
- Checksum/integrity proof stored with every memory entry — verifiable at any time
- Schema version field required on all stored data for forward compatibility
- Zero data loss tolerance: local cache loss MUST be fully recoverable from canonical memory layer

## Governance

- When security conflicts with performance: **security wins absolutely — no exceptions**
- When security conflicts with UX: **security wins** — but explain clearly to the user
- When performance conflicts with code quality: **code quality wins** unless performance violates committed success criteria (e.g., < 500ms search, < 60s PR review)
- When scope conflicts with deadline: **cut scope** per defined Out of Scope — NEVER lower code/test/security standards
- Any decision that violates this constitution MUST be documented in the commit message or inline with prefix: `// CONSTITUTION-EXCEPTION: <reason>`
- When uncertain: **choose the more secure option**, even if slower
- All PRs must be reviewed for constitution compliance before merge

**Version**: 2.0.0 | **Ratified**: 2026-05-21 | **Last Amended**: 2026-05-21
