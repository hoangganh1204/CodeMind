# Tasks: CodeMind — Autonomous Memory Agent for Codebases

**Input**: Design documents from `.specify/memory/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3, US4)
- Paths use monorepo convention: `packages/{pkg}/src/`

---

## Phase 1: Setup

**Purpose**: Monorepo scaffolding, all packages buildable, tooling configured

- [x] T001 Create root config files: `pnpm-workspace.yaml`, root `package.json` with workspace scripts, `.gitignore`
- [x] T002 Create `tsconfig.base.json` with TypeScript 5.4+ strict mode, path aliases for all packages
- [x] T003 [P] Create `.eslintrc.cjs` with `@typescript-eslint/recommended`, `no-explicit-any`, `naming-convention` rules
- [x] T004 [P] Create `.prettierrc` (semi: true, singleQuote: true, trailingComma: 'es5', printWidth: 100)
- [x] T005 [P] Create `.env.example` with all env var placeholders per plan.md Environment Variables section
- [x] T006 Scaffold `packages/shared/` — `package.json` (@codemind/shared), `tsconfig.json`, `src/` directory structure
- [x] T007 [P] Scaffold `packages/memory-sdk/` — `package.json` (@codemind/memory-sdk, `"type": "module"` — required by @mysten/walrus ESM), `tsconfig.json`, `src/` structure
- [x] T008 [P] Scaffold `packages/agent-core/` — `package.json` (@codemind/agent-core), `tsconfig.json`, `src/` structure with domain/application/infrastructure/interfaces dirs
- [x] T009 [P] Scaffold `packages/mcp-server/` — `package.json` (@codemind/mcp-server, `"type": "module"`), `tsconfig.json` (ES2022, Node16 module resolution)
- [x] T010 [P] Scaffold `packages/pr-review-agent/` — `package.json` (@codemind/pr-review-agent), `tsconfig.json`
- [x] T011 [P] Scaffold `packages/dashboard/` — Initialize Next.js 14 App Router with TypeScript, install shadcn/ui + Tailwind CSS 3
- [x] T012 [P] Scaffold `apps/cli/` — `package.json` (@codemind/cli), `tsconfig.json`, `src/` with commands/ dir
- [x] T013 Create `vitest.config.ts` at root, verify `pnpm install && pnpm -r build && pnpm -r lint` all pass

**Checkpoint**: All 7 packages + 1 app compile, lint passes, test runner works (0 tests)

---

## Phase 2: Foundation (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**CRITICAL**: No user story work can begin until this phase is complete

### 2A — Shared types + utilities (`packages/shared/`)

- [x] T014 [P] Define `MemoryEntry`, `MemoryCategory`, `MemoryStatus`, `MemorySource` types in `packages/shared/src/types/memory-entry.ts` per data-model.md
- [x] T015 [P] Define `Project`, `AgentConfig`, `VisibilityMode`, `EventSourceConfig` types in `packages/shared/src/types/project.ts`
- [x] T016 [P] Define `Member`, `MemberRole` types in `packages/shared/src/types/member.ts`
- [x] T017 [P] Define `AuditLogEntry`, `AuditAction` types in `packages/shared/src/types/audit-log.ts`
- [x] T018 [P] Define `ApiResponse<T>`, `ApiError` (RFC 7807), `ReviewComment`, `ReviewSeverity` types in `packages/shared/src/types/api-response.ts`
- [x] T018a [P] Define `CommitEvent`, `PrEvent`, `AgentEvent` types in `packages/shared/src/types/events.ts`
- [x] T019 Define all named constants in `packages/shared/src/constants.ts`: MAX_TITLE_LENGTH=80, MAX_SUMMARY_LENGTH=280, MAX_DETAILS_LENGTH=5000, DEFAULT_CONFIDENCE_THRESHOLD=0.7, MAX_RETRIES=3, BACKOFF_BASE_MS=1000, STALE_THRESHOLD_DAYS=30, TOP_K_SEARCH=5, TOP_K_OVERVIEW=20, MAX_QUEUE_SIZE=1000, AGENT_POLL_INTERVAL_MS=1000
- [x] T020 Create Zod validation schemas in `packages/shared/src/validation.ts` for MemoryEntry, Project, Member (input validation at API boundaries)
- [x] T020a Create Zod env var schema in `packages/shared/src/env-schema.ts`: fail-fast on missing required keys (ANTHROPIC_API_KEY, JWT_SECRET, MEMWAL_DELEGATE_KEY, MEMWAL_ACCOUNT_ID)
- [x] T021 [P] Create Pino logger factory in `packages/shared/src/logger.ts` with redaction paths for private keys, AES keys, wallet signatures
- [x] T022 [P] Create utility functions in `packages/shared/src/format.ts`: `truncateAddress(addr: string): string`, `humanReadableBytes(bytes: number): string`
- [x] T023 Write unit tests for shared/format.ts and shared/validation.ts in `packages/shared/src/__tests__/`

### 2B — Storage layer (`packages/memory-sdk/` + `packages/agent-core/`)

- [x] T024 Define `MemoryStore` interface in `packages/memory-sdk/src/types.ts` with methods: save, recall, verify, restore
- [x] T025 Implement `MemwalAdapter` class in `packages/memory-sdk/src/memwal-adapter.ts` — wraps @mysten-incubation/memwal SDK (rememberAndWait, recall, restore). See plan.md Phase 1.1
- [x] T026 [P] Implement `FallbackWalrusAdapter` in `packages/memory-sdk/src/fallback-http.ts` — direct Walrus HTTP API (PUT /v1/blobs, GET /v1/blobs/{blobId}) + @mysten/walrus SDK
- [x] T027 Create public API in `packages/memory-sdk/src/index.ts` — factory function that selects MemwalAdapter with FallbackWalrusAdapter as failover
- [x] T028 Write unit tests for memory-sdk: mock MemWal SDK calls, test save/recall/verify/restore flows, test fallback switching
- [x] T029 Create SQL migration `packages/agent-core/src/migrations/20260521_0001__create_projects.sql` per data-model.md schema
- [x] T030 [P] Create SQL migration `packages/agent-core/src/migrations/20260521_0002__create_memory_entries.sql` per data-model.md schema
- [x] T031 [P] Create SQL migration `packages/agent-core/src/migrations/20260521_0003__create_members.sql` per data-model.md schema
- [x] T032 [P] Create SQL migration `packages/agent-core/src/migrations/20260521_0004__create_audit_logs.sql` per data-model.md schema
- [x] T032a [P] Create SQL migration `packages/agent-core/src/migrations/20260521_0005__create_agent_configs.sql` per data-model.md schema
- [x] T033 Implement migration runner in `SqliteCache.runMigrations()`: read .sql files from migrations dir, track applied in `_migrations` table, apply idempotently on startup
- [x] T033a Implement `SqliteCache` class in `packages/agent-core/src/infrastructure/sqlite-cache.ts`: runMigrations, cacheEntry, getEntry, listEntries, searchByTags, updateStatus, getAuditLog, logAction (append-only: no DELETE/UPDATE for audit_logs). Uses better-sqlite3 synchronous API
- [x] T034 Write unit tests for SqliteCache using in-memory SQLite (`:memory:`)

### 2C — AI reasoning layer (`packages/agent-core/`)

- [x] T039 Implement `ClaudeClient` class in `packages/agent-core/src/infrastructure/claude-client.ts`: classify (Haiku), extractKnowledge (Opus), detectConflict (Haiku), checkStaleness (Haiku). All with retry + token usage logging
- [x] T040 Write unit tests for ClaudeClient: mock @anthropic-ai/sdk responses for each method

### 2D — Authentication + core API setup (`packages/agent-core/`)

- [x] T041 Create Fastify app bootstrap in `packages/agent-core/src/server.ts`: register plugins (@fastify/cors with ALLOWED_ORIGINS, @fastify/rate-limit, @fastify/jwt), env validation via env-schema.ts, Pino logger
- [x] T042 Implement SIWS auth in `packages/agent-core/src/interfaces/http/auth-routes.ts`: POST /api/v1/auth/nonce (generate nonce), POST /api/v1/auth/verify (verify Sui signature, issue JWT TTL 24h). Rate limit 10/min/IP
- [x] T043 Implement JWT middleware + RBAC guard in `packages/agent-core/src/interfaces/http/middleware.ts`: extract wallet from JWT, check project membership + role
- [x] T044 Write unit tests for auth routes + RBAC middleware

**Checkpoint**: Foundation ready — storage layer, AI reasoning, auth all functional. User story implementation can now begin

---

## Phase 3: User Story 1 — Solo Dev Context Switching (Priority: P1)

**Goal**: Developer commits → system auto-extracts knowledge → developer queries from different tool → gets answer with citation

**Independent Test**: Simulate webhook → verify memory entry created → query via MCP → verify result with citation

### Implementation for User Story 1

- [x] T045 [US1] Implement `Reasoner` class in `packages/agent-core/src/application/reasoner.ts`: processCommitEvent pipeline — filter trivial commits → classify (Haiku) → extract (Opus) → conflict check via memwal.recall() → return MemoryEntry. See plan.md Phase 2.2
- [x] T046 [US1] Write unit tests for Reasoner: mock ClaudeClient + MemwalAdapter, test full pipeline (significant commit → entry, trivial commit → null, low confidence → null, conflict → flag)
- [x] T047 [US1] Implement `MemoryService` class in `packages/agent-core/src/application/memory-service.ts`: saveEntry (validate → conflict check via memwal.recall() → memwal.rememberAndWait() → SQLite cache → audit), searchEntries (memwal.recall() → enrich from SQLite), getOverview, verifyEntry, updateStatus
- [x] T048 [US1] Write unit tests for MemoryService: mock all infrastructure adapters, test save-with-conflict, search ranking, verify integrity
- [x] T049 [US1] Implement `EventQueue` class in `packages/agent-core/src/application/event-queue.ts`: enqueue, dequeue, size property, overflow handling (drop oldest at MAX_QUEUE_SIZE=1000 with warning)
- [x] T050 [US1] Implement `AgentLoop` class in `packages/agent-core/src/application/agent-loop.ts`: start/stop per project, poll EventQueue every 1s, route to Reasoner, save via MemoryService, error isolation per event
- [x] T051 [US1] Implement webhook routes in `packages/agent-core/src/interfaces/http/webhook-routes.ts`: POST /api/v1/webhooks/github with HMAC verification (X-Hub-Signature-256), handle push + pull_request events, enqueue to EventQueue. Rate limit 100/min/repo
- [x] T052 [US1] Implement memory CRUD routes in `packages/agent-core/src/interfaces/http/memory-routes.ts`: GET list (paginated, filterable), GET single, POST create (Editor+), PATCH update, DELETE soft-delete (Owner), POST search, GET overview, POST verify. All with RBAC + audit logging
- [x] T053 [US1] Write unit tests for webhook routes: test HMAC verification, push event parsing, PR event parsing, rate limiting
- [x] T053a [US1] Implement MCP HTTP client in `packages/mcp-server/src/api-client.ts`: typed wrapper calling agent-core REST API (searchMemory, saveMemory, listMemory, getOverview) with JWT auth
- [x] T054 [US1] Implement MCP server bootstrap in `packages/mcp-server/src/server.ts`: create McpServer, register all 4 tools, support stdio + streamable HTTP transports. CRITICAL: no console.log, Pino stderr only
- [x] T055 [P] [US1] Implement `search_memory` MCP tool in `packages/mcp-server/src/tools/search-memory.ts`: Zod schema with query + project_id + limit, call agent-core search API
- [x] T056 [P] [US1] Implement `save_memory` MCP tool in `packages/mcp-server/src/tools/save-memory.ts`: Zod schema with full MemoryEntry fields, call agent-core create API
- [x] T057 [P] [US1] Implement `list_memory` MCP tool in `packages/mcp-server/src/tools/list-memory.ts`: Zod schema with project_id + limit + category filter
- [x] T058 [P] [US1] Implement `project_overview` MCP tool in `packages/mcp-server/src/tools/project-overview.ts`: Zod schema with project_id, return top 20 entries
- [x] T059 [US1] Implement MCP auth: stdio reads `.codemind/config.json` (project_id, api_url, jwt_token); streamable HTTP uses JWT bearer header
- [x] T060 [US1] Write unit tests for MCP tools: mock agent-core API responses, verify tool schemas, test error handling

**Checkpoint**: User Story 1 is fully functional — commit webhook → auto-extract → query via MCP with citation

---

## Phase 4: User Story 2 — New Teammate Onboarding (Priority: P1)

**Goal**: Owner invites member → member connects assistant → gets project overview with top 20 entries immediately

**Independent Test**: Add member via API → call overview endpoint → verify top 20 returned with correct ranking

### Implementation for User Story 2

- [ ] T061 [US2] Implement `ProjectService` class in `packages/agent-core/src/application/project-service.ts`: createProject (creator → Owner), addMember, removeMember, changeRole, getProjectMembers, getProjectsForWallet. All with audit logging
- [ ] T062 [US2] Write unit tests for ProjectService: test role enforcement (Owner-only operations), member lifecycle, audit trail
- [ ] T063 [US2] Implement project routes in `packages/agent-core/src/interfaces/http/project-routes.ts`: POST create, GET list, GET detail, PATCH update, POST add member, PATCH change role, DELETE remove member. All with RBAC
- [ ] T064 [US2] Write unit tests for project routes: test RBAC enforcement (Viewer cannot add member, Editor cannot change role), test project creation flow
- [ ] T065 [US2] Implement dashboard Sui wallet provider in `packages/dashboard/src/lib/sui-provider.tsx`: @mysten/dapp-kit setup, Slush wallet default, testnet config
- [ ] T066 [US2] Implement dashboard auth flow in `packages/dashboard/src/app/auth/page.tsx`: wallet connect button → sign nonce → POST /api/v1/auth/verify → store JWT in cookie/localStorage → redirect
- [ ] T067 [US2] Implement API client in `packages/dashboard/src/lib/api-client.ts`: typed fetch wrapper with JWT auth, error handling returning ApiError (RFC 7807)
- [ ] T068 [US2] Implement dashboard layout in `packages/dashboard/src/app/layout.tsx`: sidebar navigation (projects list, settings), header with wallet info (truncated address), TanStack Query provider
- [ ] T069 [US2] Implement project list page in `packages/dashboard/src/app/page.tsx`: list user projects with name + member count + entry count, "New Project" button
- [ ] T069a [US2] Implement new project page in `packages/dashboard/src/app/projects/new/page.tsx`: create project form (name, description, visibility mode), calls POST /api/v1/projects
- [ ] T070 [US2] Implement project memory page in `packages/dashboard/src/app/projects/[id]/page.tsx`: memory entry list with category/status/tag filters, search bar, entry cards, detail modal with verify button
- [ ] T071 [US2] Implement members page in `packages/dashboard/src/app/projects/[id]/members/page.tsx`: member list with role badges, invite form (wallet + role), change role, remove member (Owner only)
- [ ] T072 [P] [US2] Create UI components: `MemoryCard`, `MemoryDetail`, `SearchBar`, `WalletConnect`, `CategoryBadge`, `ConfidenceIndicator` in `packages/dashboard/src/components/`

**Checkpoint**: User Story 2 is functional — owner invites via dashboard, member queries project overview via MCP or dashboard

---

## Phase 5: User Story 3 — PR Review Automation (Priority: P2)

**Goal**: PR opened → Review Agent finds convention violations → posts comment with severity + citation within 60s

**Independent Test**: Create convention entry → simulate PR webhook with violating diff → verify comment posted

### Implementation for User Story 3

- [ ] T073 [US3] Implement `DiffAnalyzer` in `packages/pr-review-agent/src/diff-analyzer.ts`: parse unified diff format, extract changed files + hunks, identify meaningful changes (skip whitespace-only)
- [ ] T074 [US3] Implement `ViolationDetector` in `packages/pr-review-agent/src/violation-detector.ts`: for each changed file, semantic search memory for related conventions, call Claude to compare diff vs conventions, return violations with severity (info/warning/error)
- [ ] T075 [US3] Implement `CommentFormatter` in `packages/pr-review-agent/src/comment-formatter.ts`: format PR comments per spec (header "CodeMind Review", severity emoji, violation explanation, citation with memory entry link, suggestion). See plan.md Phase 5.2
- [ ] T076 [US3] Implement `OctokitClient` in `packages/agent-core/src/infrastructure/octokit-client.ts`: fetchPrDiff (pulls.get with diff media type), postReviewComment (pulls.createReview or issues.createComment), authenticated via PAT
- [ ] T077 [US3] Implement `ReviewWorker` in `packages/pr-review-agent/src/review-worker.ts`: receive PR event → fetch diff → analyze → detect violations → post comments (if any) → log for false-positive tracking. Zero noise policy: no comment if no violations
- [ ] T078 [US3] Write unit tests for pr-review-agent: mock Octokit + ClaudeClient + MemoryService, test violation detection, comment formatting, zero-noise path
- [ ] T079 [US3] Add Reasoner.processPrEvent() method in `packages/agent-core/src/application/reasoner.ts`: fetch diff → search conventions → compare → return violations (reused by ReviewWorker)

**Checkpoint**: User Story 3 is functional — PR webhook triggers review, violations commented with citation

---

## Phase 6: User Story 4 — Stale Knowledge Cleanup (Priority: P3)

**Goal**: Daily job detects outdated memory entries and flags for owner review

**Independent Test**: Create memory referencing file → change file → run staleness check → verify entry flagged needs_review

### Implementation for User Story 4

- [ ] T080 [US4] Implement `StalenessChecker` in `packages/agent-core/src/application/staleness-checker.ts`: query active entries where last_verified_at > 30 days, for each fetch current file content, call ClaudeClient.checkStaleness, if stale → update status to needs_review with reasoning
- [ ] T081 [US4] Implement stale check job in `packages/agent-core/src/interfaces/jobs/stale-check-job.ts`: node-cron schedule daily 03:00 UTC, calls StalenessChecker.run()
- [ ] T083 [US4] Write unit tests for StalenessChecker: mock ClaudeClient.checkStaleness, test stale detection, test non-stale skip, test entries without related_files
- [ ] T084 [US4] Implement settings page in `packages/dashboard/src/app/projects/[id]/settings/page.tsx`: confidence threshold slider, visibility mode toggle, agent start/stop button, webhook URL display, project deletion (Owner only)
- [ ] T085 [US4] Add "Stale Memory" section to project memory page (`packages/dashboard/src/app/projects/[id]/page.tsx`): highlight needs_review entries, "Approve Update" button (mark old superseded + create new), "Reject" button (keep active, update last_verified_at)
- [ ] T086 [US4] Implement `AuditTimeline` component in `packages/dashboard/src/components/audit-timeline.tsx`: chronological view of project audit log entries

**Checkpoint**: User Story 4 is functional — daily job flags stale entries, owner reviews via dashboard

---

## Phase 7: CLI + Polish + E2E Testing

**Purpose**: CLI tool for local usage, end-to-end integration tests, demo preparation

### CLI (`apps/cli/`)

- [ ] T087 [P] Implement `codemind init` command in `apps/cli/src/commands/init.ts`: interactive project setup, creates `.codemind/config.json` with project_id + api_url
- [ ] T088 [P] Implement `codemind save` command in `apps/cli/src/commands/save.ts`: save memory entry with --title, --summary, --category flags, spinner for API call
- [ ] T089 [P] Implement `codemind search` command in `apps/cli/src/commands/search.ts`: semantic search, display results with title + summary + category badge + confidence
- [ ] T090 [P] Implement `codemind status` command in `apps/cli/src/commands/status.ts`: show agent status, entry count, last sync time
- [ ] T091 Create CLI entry point in `apps/cli/src/index.ts`: register all commands with --help flags and usage examples, unified terminal UX per constitution (header "CodeMind", divider, steps, spinners)

### E2E Integration Tests

- [ ] T092 [US1] E2E test: Solo dev context switching — create project via API → simulate push webhook with architectural decision commit → verify memory entry appears in < 30s → search via MCP → verify result with citation
- [ ] T093 [US2] E2E test: Teammate onboarding — create project → add member → call project overview → verify top 20 entries returned sorted by importance
- [ ] T094 [US3] E2E test: PR review — save convention entry → simulate PR webhook with violating diff → verify Review Agent posts comment with correct severity + citation within 60s
- [ ] T095 [US4] E2E test: Staleness — create entry referencing file → simulate file change → trigger staleness check → verify entry marked needs_review

### Demo Preparation

- [ ] T096 Seed demo project with 20+ realistic memory entries across all categories (architectural_decision, convention, domain_knowledge, etc.)
- [ ] T097 Deploy: agent-core + mcp-server on Railway/Fly.io, dashboard on Vercel or Walrus Sites
- [ ] T098 Record backup demo video covering all 4 user journeys

---

## Dependencies & Execution Order

### Phase Dependencies

```
Phase 1 (Setup)
  └─► Phase 2 (Foundation) ── BLOCKS ALL USER STORIES
        ├─► Phase 3 (US1: Context Switching)  ─── P1, start first
        │     └─► Phase 5 (US3: PR Review)    ─── P2, depends on US1 memory + search
        ├─► Phase 4 (US2: Onboarding)         ─── P1, can parallel with US1
        │     └─► Phase 6 (US4: Staleness)    ─── P3, depends on US2 dashboard
        └─► Phase 7 (CLI + E2E + Polish)      ─── after all stories
```

### User Story Dependencies

- **US1 (P1)**: Depends only on Foundation. Core value prop — implement first.
- **US2 (P1)**: Depends only on Foundation. Can parallel with US1 (different packages: dashboard vs webhook/MCP).
- **US3 (P2)**: Depends on US1 (needs memory entries + search to detect violations).
- **US4 (P3)**: Depends on US2 (needs dashboard for owner review). StalenessChecker depends on Foundation.

### Within Each Phase

- Models/types before services
- Services before routes/handlers
- Infrastructure adapters before application services
- Core implementation before tests (hackathon pragmatism — but tests strongly encouraged)

### Parallel Opportunities

Within Phase 2 (Foundation):
```
T014-T018a (all shared types) can run in parallel
T024-T026 (memory-sdk adapters) can run in parallel
T029-T032a (SQL migrations) can run in parallel
```

Within Phase 3 (US1):
```
T055-T058 (4 MCP tools) can run in parallel
```

Within Phase 4 (US2):
```
T065+T067 (sui-provider + api-client) can run in parallel
T072 (UI components) can parallel with T069-T071 (pages)
```

Within Phase 7:
```
T087-T090 (CLI commands) can all run in parallel
T092-T095 (E2E tests) can all run in parallel
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundation (CRITICAL — blocks everything)
3. Complete Phase 3: User Story 1 (webhook → extract → MCP query)
4. **STOP and VALIDATE**: Demonstrate commit → memory → query flow end-to-end
5. This alone proves the core value proposition

### Incremental Delivery

1. Setup + Foundation → Infrastructure ready
2. Add US1 → commit auto-extraction + MCP query (MVP!)
3. Add US2 → team onboarding + dashboard (team value!)
4. Add US3 → PR review automation (quality gate!)
5. Add US4 → staleness management (long-term health)
6. CLI + E2E + Polish → demo-ready

### Hackathon Timeline (12 days)

| Days | Phase | Tasks |
|------|-------|-------|
| 1 | Setup + Foundation start | T001-T023 (incl. T018a, T020a) |
| 2-3 | Foundation: storage + AI | T024-T044 (incl. T032a, T033, T033a; excl. T035-T038) |
| 4-6 | US1: webhook + agent + MCP | T045-T060 (incl. T053a) |
| 6-7 | US2: project mgmt + dashboard | T061-T072 (incl. T069a) |
| 7-8 | US3: PR review agent | T073-T079 |
| 9 | US4: staleness | T080-T086 (excl. T082) |
| 10 | CLI | T087-T091 |
| 11-12 | E2E + deploy + demo | T092-T098 |

---

## Notes

- [P] tasks = different files, no dependencies between them
- [Story] label maps task to specific user story for traceability
- Each user story is independently testable after Foundation
- Total: **101 tasks** across 7 phases (98 original − 5 cut + 8 added)
- // CONSTITUTION-EXCEPTION: Implementation-first (not TDD) for hackathon speed; 50% coverage target vs constitution's 80%
- Critical path: T001 → T006 → T014-T022 → T024-T034 → T039-T044 → T045-T052 → T054 (US1 MVP)
- Commit after each task or logical group per Conventional Commits convention
