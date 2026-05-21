# Implementation Plan: CodeMind — Autonomous Memory Agent for Codebases

**Branch**: `codemind-plan` | **Date**: 2026-05-21 | **Spec**: `.specify/memory/spec.md`
**Input**: Feature specification + tech stack decisions from user

## Summary

CodeMind is a monorepo system that autonomously observes Git activity, extracts structured knowledge using Claude AI, stores it on Walrus via MemWal SDK, and exposes it to any coding assistant via MCP protocol. The system comprises 6 packages: agent-core (Fastify API + background agent loop), mcp-server (MCP integration), memory-sdk (MemWal wrapper), pr-review-agent (autonomous PR reviewer), dashboard (Next.js frontend), and shared (types + utilities).

## Technical Context

**Language/Version**: TypeScript 5.4+ strict mode, Node.js 20+
**Primary Dependencies**: Fastify 4, @mysten-incubation/memwal, @modelcontextprotocol/sdk (+ zod@3), @anthropic-ai/sdk, @lancedb/lancedb, better-sqlite3, @octokit/rest, @mysten/walrus + @mysten/sui, Next.js 14+
**Storage**: Walrus (canonical, via MemWal), SQLite (local cache), LanceDB (vector index)
**Testing**: Vitest (unit), 50% coverage target for core modules
**Target Platform**: Linux server (Node.js), macOS (dev), Web (dashboard)
**Project Type**: Monorepo (CLI + web service + MCP server + dashboard)
**Performance Goals**: Semantic search < 500ms p95, memory extraction < 30s, PR review comment < 60s
**Constraints**: < 512MB RSS, < $50 API cost/month, hackathon timeline
**Scale/Scope**: Up to 1000 memory entries/project, 20 members/project

## Constitution Check

| Gate | Status | Notes |
|------|--------|-------|
| Functions <= 30 lines | PASS | Will enforce via ESLint rule + review |
| No `any` types | PASS | `strict: true` in tsconfig, ESLint `@typescript-eslint/no-explicit-any` |
| Naming conventions (camelCase/PascalCase/UPPER_SNAKE_CASE) | PASS | ESLint naming-convention rule |
| No magic numbers | PASS | Constants in `shared/src/constants.ts` |
| Nesting <= 3 levels | PASS | Extract helpers pattern |
| File <= 300 lines | PASS | Will monitor, split as needed |
| SRP per module | PASS | Hexagonal architecture enforces this |
| TDD cycle | ACKNOWLEDGED | Hackathon context: test coverage 50% minimum, focus on core modules |
| Security: no keys in logs/disk | PASS | Pino redaction config, env-only secrets |
| All output via logger | PASS | Centralized `src/utils/logger.ts` in each package |
| Soft delete only | PASS | `status` field, never physical DELETE |
| Conflict detection before write | PASS | FR-007/008/009 implemented in MemoryService |

## Project Structure

### Documentation

```text
.specify/memory/
├── constitution.md      # Project constitution
├── spec.md              # Feature specification
├── plan.md              # This file
├── data-model.md        # Entity schemas and relationships
└── research.md          # SDK research findings
```

### Source Code (Monorepo)

```text
CodeMind/
├── packages/
│   ├── agent-core/                    # Fastify API + agent loop
│   │   ├── src/
│   │   │   ├── domain/                # Business types, interfaces
│   │   │   │   ├── memory-entry.ts    # MemoryEntry type, MemoryCategory, MemoryStatus
│   │   │   │   ├── project.ts         # Project type, AgentConfig
│   │   │   │   ├── member.ts          # Member type, Role enum
│   │   │   │   └── audit-log.ts       # AuditLogEntry type
│   │   │   ├── application/           # Use cases
│   │   │   │   ├── memory-service.ts  # CRUD + conflict detection + search
│   │   │   │   ├── agent-loop.ts      # Event polling + extraction orchestration
│   │   │   │   ├── reasoner.ts        # LLM classification + extraction
│   │   │   │   ├── project-service.ts # Project + member management
│   │   │   │   └── staleness-checker.ts # Periodic staleness job
│   │   │   ├── infrastructure/        # Adapters
│   │   │   │   ├── memwal-client.ts   # MemWal SDK wrapper
│   │   │   │   ├── sqlite-cache.ts    # better-sqlite3 local cache
│   │   │   │   ├── lancedb-index.ts   # LanceDB vector search
│   │   │   │   ├── claude-client.ts   # Anthropic SDK wrapper
│   │   │   │   ├── voyage-client.ts   # Voyage AI embeddings
│   │   │   │   ├── octokit-client.ts  # GitHub API wrapper
│   │   │   │   └── webhook-handler.ts # GitHub webhook receiver
│   │   │   ├── interfaces/            # Entry points
│   │   │   │   ├── http/              # Fastify routes
│   │   │   │   │   ├── memory-routes.ts
│   │   │   │   │   ├── project-routes.ts
│   │   │   │   │   ├── auth-routes.ts
│   │   │   │   │   └── webhook-routes.ts
│   │   │   │   └── jobs/              # Scheduled jobs
│   │   │   │       ├── stale-check-job.ts
│   │   │   │       └── sync-job.ts
│   │   │   ├── migrations/            # SQL migration files
│   │   │   │   ├── 20260521_0001__create_projects.sql
│   │   │   │   ├── 20260521_0002__create_memory_entries.sql
│   │   │   │   ├── 20260521_0003__create_members.sql
│   │   │   │   └── 20260521_0004__create_audit_logs.sql
│   │   │   └── server.ts             # Fastify app bootstrap
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── mcp-server/                    # MCP integration
│   │   ├── src/
│   │   │   ├── server.ts             # MCP server bootstrap (stdio + SSE)
│   │   │   ├── tools/                # MCP tool definitions
│   │   │   │   ├── search-memory.ts   # Semantic search tool
│   │   │   │   ├── save-memory.ts     # Save new memory entry
│   │   │   │   ├── list-memory.ts     # List recent entries
│   │   │   │   └── project-overview.ts # Get top 20 entries
│   │   │   └── transports/
│   │   │       ├── stdio-transport.ts
│   │   │       └── sse-transport.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── memory-sdk/                    # MemWal wrapper (publishable)
│   │   ├── src/
│   │   │   ├── index.ts              # Public API
│   │   │   ├── memwal-adapter.ts     # MemWal SDK integration
│   │   │   ├── types.ts             # SDK types
│   │   │   └── fallback-http.ts     # Direct Walrus HTTP fallback
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── pr-review-agent/               # Autonomous PR reviewer
│   │   ├── src/
│   │   │   ├── review-worker.ts      # Main review loop
│   │   │   ├── diff-analyzer.ts      # Parse + analyze PR diffs
│   │   │   ├── violation-detector.ts # Compare diff vs conventions
│   │   │   └── comment-formatter.ts  # Format review comments
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── dashboard/                     # Next.js frontend
│   │   ├── src/
│   │   │   ├── app/                  # Next.js App Router
│   │   │   │   ├── layout.tsx
│   │   │   │   ├── page.tsx          # Landing / project list
│   │   │   │   ├── projects/
│   │   │   │   │   ├── [id]/
│   │   │   │   │   │   ├── page.tsx  # Project memory view
│   │   │   │   │   │   ├── members/
│   │   │   │   │   │   └── settings/
│   │   │   │   │   └── new/
│   │   │   │   └── auth/
│   │   │   ├── components/           # UI components
│   │   │   │   ├── memory-card.tsx
│   │   │   │   ├── memory-list.tsx
│   │   │   │   ├── search-bar.tsx
│   │   │   │   ├── project-sidebar.tsx
│   │   │   │   └── wallet-connect.tsx
│   │   │   ├── lib/                  # Client utilities
│   │   │   │   ├── api-client.ts
│   │   │   │   └── sui-provider.tsx
│   │   │   └── hooks/
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── shared/                        # Shared types + utils
│       ├── src/
│       │   ├── types/                # Shared type definitions
│       │   │   ├── memory-entry.ts
│       │   │   ├── project.ts
│       │   │   ├── member.ts
│       │   │   ├── api-response.ts
│       │   │   └── audit-log.ts
│       │   ├── constants.ts          # All named constants
│       │   ├── validation.ts         # Zod schemas for validation
│       │   ├── logger.ts             # Pino logger factory
│       │   └── format.ts            # Truncate address, human-readable bytes
│       ├── package.json
│       └── tsconfig.json
│
├── apps/
│   └── cli/                           # codemind CLI tool
│       ├── src/
│       │   ├── index.ts              # CLI entry point
│       │   ├── commands/
│       │   │   ├── init.ts           # Initialize project
│       │   │   ├── save.ts           # Manually save memory
│       │   │   ├── search.ts         # Search memory
│       │   │   └── status.ts         # Show agent status
│       │   └── config.ts            # Local config management
│       ├── package.json
│       └── tsconfig.json
│
├── .env.example                       # Environment variable template
├── .eslintrc.cjs                      # ESLint config
├── .prettierrc                        # Prettier config
├── pnpm-workspace.yaml                # Workspace definition
├── tsconfig.base.json                 # Base TypeScript config
├── vitest.config.ts                   # Vitest configuration
└── package.json                       # Root package.json
```

**Structure Decision**: Monorepo with pnpm workspaces. Each package follows hexagonal architecture (domain → application → infrastructure → interfaces). Shared types prevent duplication. MCP server shares business logic with agent-core via shared package and direct imports from memory-sdk.

---

## Implementation Phases

### Phase 0: Project Bootstrap (Day 1)

**Goal**: Monorepo scaffolding, all packages buildable, CI green.

#### 0.1 — Initialize monorepo

- Create `pnpm-workspace.yaml` with packages glob
- Create root `package.json` with workspace scripts
- Create `tsconfig.base.json` with strict mode, path aliases
- Create `.eslintrc.cjs` with `@typescript-eslint/recommended`, naming-convention, no-explicit-any
- Create `.prettierrc` with specified config (semi, singleQuote, trailingComma, printWidth: 100)
- Create `.env.example` with all required env vars placeholders
- Create `.gitignore` (node_modules, dist, .env, *.db, *.lance)

#### 0.2 — Scaffold all packages

For each package (`shared`, `memory-sdk`, `agent-core`, `mcp-server`, `pr-review-agent`, `dashboard`, `cli`):
- Create `package.json` with name `@codemind/{pkg}`, proper dependencies
- Create `tsconfig.json` extending base
- Create `src/` directory structure per the layout above
- Create placeholder `index.ts` exports

#### 0.3 — Shared package foundation

- Define all TypeScript types in `shared/src/types/`:
  - `MemoryEntry`, `MemoryCategory`, `MemoryStatus`, `MemorySource`
  - `Project`, `AgentConfig`, `VisibilityMode`
  - `Member`, `MemberRole`
  - `AuditLogEntry`, `AuditAction`
  - `ApiResponse<T>`, `ApiError` (RFC 7807)
- Define constants in `shared/src/constants.ts`:
  - `MAX_TITLE_LENGTH = 80`
  - `MAX_SUMMARY_LENGTH = 280`
  - `MAX_DETAILS_LENGTH = 5000`
  - `DEFAULT_CONFIDENCE_THRESHOLD = 0.7`
  - `MAX_RETRIES = 3`
  - `BACKOFF_BASE_MS = 1000`
  - `STALE_THRESHOLD_DAYS = 30`
  - `TOP_K_SEARCH = 5`
  - `TOP_K_OVERVIEW = 20`
  - `EMBEDDING_DIMENSION = 1024`
- Define Zod validation schemas in `shared/src/validation.ts`
- Create `shared/src/logger.ts` (Pino factory with redaction for sensitive fields)
- Create `shared/src/format.ts` (truncateAddress, humanReadableBytes)

#### 0.4 — Verify build

- Run `pnpm install` and resolve dependencies
- Run `pnpm -r build` to verify all packages compile
- Run `pnpm -r lint` to verify linting passes
- Create `vitest.config.ts` at root

**Deliverable**: All packages compile, lint passes, test runner works (0 tests).

---

### Phase 1: Memory SDK + Storage Layer (Days 2-3)

**Goal**: Memory entries can be stored to MemWal and retrieved. Local cache in SQLite + LanceDB works.

#### 1.1 — MemWal adapter (`memory-sdk`)

- Install `@mysten-incubation/memwal`
- Initialize with delegate key + account ID:
  ```typescript
  import { MemWal } from "@mysten-incubation/memwal";
  const memwal = MemWal.create({
    key: process.env.MEMWAL_DELEGATE_KEY,
    accountId: process.env.MEMWAL_ACCOUNT_ID,
    serverUrl: "https://relayer.staging.memwal.ai", // testnet
    namespace: projectId, // partition by project
  });
  ```
- Implement `MemwalAdapter` class:
  - `saveMemory(entry: MemoryEntry): Promise<{ blobId: string; jobId: string }>`
    — calls `memwal.rememberAndWait(JSON.stringify(entry), projectId)`
    — returns `{ id, job_id, blob_id, owner, namespace }`
  - `recallMemories(query: string, limit: number): Promise<RecallResult[]>`
    — calls `memwal.recall(query, limit, projectId)`
    — returns `{ results: [{blob_id, text, distance}], total }`
  - `verifyIntegrity(blobId: string): Promise<boolean>` — fetch raw blob and compare checksum
  - `restoreAll(): Promise<MemoryEntry[]>`
    — calls `memwal.restore(projectId)` to rebuild index from Walrus
    — returns `{ restored, skipped, total }`
- Implement `FallbackWalrusAdapter` as backup using Walrus TypeScript SDK:
  ```typescript
  import { SuiGrpcClient } from '@mysten/sui/grpc';
  import { walrus } from '@mysten/walrus';
  const client = new SuiGrpcClient({ network: 'testnet' }).$extend(walrus());
  // Write: client.walrus.writeBlob({ blob, deletable: true, epochs: 5, signer })
  // Read: client.walrus.readBlob({ blobId })
  ```
  Also support HTTP fallback: `PUT /v1/blobs` (publisher) / `GET /v1/blobs/{blobId}` (aggregator)
- Export unified `MemoryStore` interface that can swap implementations
- Unit tests: mock MemWal SDK, test save/recall/verify flows

**MemWal SDK gotchas**:
- `remember()` is async-only — always use `rememberAndWait()` for confirmed storage
- `rememberBulk` capped at 20 items/request
- `recall` default limit is 10 results
- `restore()` needed to rebuild search index if out of sync
- Relayer handles embeddings + SEAL encryption by default

#### 1.2 — SQLite cache (`agent-core`)

- Install `better-sqlite3` and `@types/better-sqlite3`
- Create migration files:
  - `20260521_0001__create_projects.sql` — projects table
  - `20260521_0002__create_memory_entries.sql` — memory entries with all fields from FR-001/002
  - `20260521_0003__create_members.sql` — members with role
  - `20260521_0004__create_audit_logs.sql` — audit log table
- Implement `SqliteCache` class:
  - `runMigrations()` — apply migrations idempotently on startup
  - `cacheEntry(entry: MemoryEntry): void` — upsert into local cache
  - `getEntry(id: string): MemoryEntry | null`
  - `listEntries(projectId: string, opts): MemoryEntry[]`
  - `searchByTags(tags: string[]): MemoryEntry[]`
  - `updateStatus(id: string, status: MemoryStatus): void`
  - `getAuditLog(projectId: string, limit: number): AuditLogEntry[]`
  - `logAction(entry: AuditLogEntry): void`
- Unit tests: in-memory SQLite for testing

#### 1.3 — LanceDB vector index (`agent-core`)

- Install `@lancedb/lancedb`
- Implement `LanceDbIndex` class:
  - `initialize(dbPath: string): Promise<void>` — open/create LanceDB table
  - `indexEntry(id: string, embedding: number[], metadata: object): Promise<void>`
  - `search(queryEmbedding: number[], limit: number): Promise<SearchResult[]>` — vector similarity search
  - `deleteEntry(id: string): Promise<void>`
  - `rebuildFromCache(entries: MemoryEntry[]): Promise<void>`
- Unit tests: test indexing and search with mock embeddings

#### 1.4 — Voyage AI embeddings (`agent-core`)

- Implement `VoyageClient` class:
  - `embed(text: string): Promise<number[]>` — call Voyage API with model `voyage-3`, return 1024-dim vector
  - `embedBatch(texts: string[]): Promise<number[][]>` — batch embedding
  - Retry logic with exponential backoff (1s, 2s, 4s)
- Unit tests: mock HTTP calls

**Deliverable**: `MemoryStore.save()` → MemWal + SQLite cache + LanceDB index. `MemoryStore.search()` → LanceDB vector search. `MemoryStore.verify()` → fetch from Walrus and check integrity.

---

### Phase 2: AI Reasoning Layer (Days 3-4)

**Goal**: System can classify commits and extract structured knowledge using Claude.

#### 2.1 — Claude client (`agent-core`)

- Install `@anthropic-ai/sdk`
- Implement `ClaudeClient` class:
  - `classify(commitMessage: string, diff: string): Promise<ClassificationResult>` — uses Haiku for fast classification
    - Returns: `{ isSignificant: boolean; category: MemoryCategory; confidence: number }`
    - Prompt: classify if commit contains architectural decision, convention, domain knowledge, etc.
  - `extractKnowledge(commitMessage: string, diff: string, category: MemoryCategory): Promise<ExtractionResult>` — uses Opus for deep extraction
    - Returns: `{ title: string; summary: string; details: string; relatedFiles: string[]; tags: string[] }`
    - Prompt: extract structured facts following the MemoryEntry schema
  - `detectConflict(newEntry: MemoryEntry, existingEntries: MemoryEntry[]): Promise<ConflictResult>` — uses Haiku
    - Returns: `{ outcome: 'no_conflict' | 'update' | 'contradict'; reasoning: string; supersededId?: string }`
  - `checkStaleness(entry: MemoryEntry, currentFileContent: string): Promise<StalenessResult>` — uses Haiku
    - Returns: `{ isStale: boolean; reasoning: string }`
  - All methods include retry with exponential backoff
  - All methods log token usage (not content) via Pino
- Unit tests: mock Anthropic SDK responses

#### 2.2 — Reasoner service (`agent-core`)

- Implement `Reasoner` class that orchestrates the full extraction pipeline:
  - `processCommitEvent(event: CommitEvent): Promise<MemoryEntry | null>`
    1. Filter: skip merge commits, empty messages, dependency bumps
    2. Classify via `ClaudeClient.classify()` (Haiku, fast)
    3. If not significant OR confidence < threshold → return null
    4. Extract via `ClaudeClient.extractKnowledge()` (Opus, deep)
    5. Generate embedding via `VoyageClient.embed()`
    6. Conflict check via `ClaudeClient.detectConflict()` against top 5 similar
    7. Return structured MemoryEntry ready to save
  - `processPrEvent(event: PrEvent): Promise<ReviewResult>` (used by PR Review Agent)
    1. Fetch diff content
    2. Semantic search for related conventions
    3. Compare diff vs conventions via Claude
    4. Return list of violations with severity
- Unit tests: mock Claude + Voyage clients, test full pipeline

**Deliverable**: `Reasoner.processCommitEvent()` takes raw commit data and returns a structured, conflict-checked MemoryEntry (or null if not significant).

---

### Phase 3: Agent Core API + Background Loop (Days 4-6)

**Goal**: Fastify API serves memory CRUD + auth. Background agent loop processes events.

#### 3.1 — Authentication (`agent-core`)

- Implement Sign-in with Sui (SIWS) flow:
  - `POST /api/v1/auth/nonce` — generate random nonce for wallet to sign
  - `POST /api/v1/auth/verify` — verify Sui wallet signature, issue JWT (TTL 24h)
  - JWT middleware for protected routes
  - Wallet address validation (0x + 64 hex chars)
- Rate limiting: 10 req/min/IP on auth endpoints

#### 3.2 — Project management routes (`agent-core`)

- `POST /api/v1/projects` — create project (requires auth, creator becomes Owner)
- `GET /api/v1/projects` — list user's projects
- `GET /api/v1/projects/:id` — get project details
- `PATCH /api/v1/projects/:id` — update project config (Owner only)
- `POST /api/v1/projects/:id/members` — add member (Owner only)
- `PATCH /api/v1/projects/:id/members/:walletAddress` — change role (Owner only)
- `DELETE /api/v1/projects/:id/members/:walletAddress` — remove member (Owner only)
- All routes enforce RBAC per FR-012 through FR-016
- All write operations log to audit trail (FR-017)

#### 3.3 — Memory CRUD routes (`agent-core`)

- `GET /api/v1/projects/:id/memory` — list entries (paginated, filterable by category/status/tags)
- `GET /api/v1/projects/:id/memory/:memoryId` — get single entry
- `POST /api/v1/projects/:id/memory` — create entry (manual save, Editor+)
- `PATCH /api/v1/projects/:id/memory/:memoryId` — update entry (Owner or entry creator)
- `DELETE /api/v1/projects/:id/memory/:memoryId` — soft delete (Owner only)
- `POST /api/v1/projects/:id/memory/search` — semantic search (all members)
- `GET /api/v1/projects/:id/memory/overview` — top 20 overview (all members)
- `POST /api/v1/projects/:id/memory/:memoryId/verify` — verify integrity (all members)
- Rate limiting: write 60/min/wallet, read 300/min/wallet

#### 3.4 — MemoryService (`agent-core`)

- Implement `MemoryService` class orchestrating storage:
  - `saveEntry(entry, actor)`:
    1. Validate entry against Zod schema
    2. Generate embedding via VoyageClient
    3. Conflict check against top 5 similar (FR-007/008)
    4. Save to MemWal (canonical)
    5. Cache in SQLite
    6. Index in LanceDB
    7. Log to audit trail
    8. Return saved entry with blobId
  - `searchEntries(projectId, query, limit)`:
    1. Embed query via VoyageClient
    2. Search LanceDB for nearest neighbors
    3. Enrich results from SQLite cache
    4. Return ranked results
  - `getOverview(projectId)`:
    1. Fetch top 20 entries by importance (category weight + recency)
    2. Return sorted list
  - `verifyEntry(memoryId)`:
    1. Fetch from MemWal by blobId
    2. Compare checksum with stored proof
    3. Return verification result
  - `updateStatus(memoryId, newStatus, actor)`:
    1. Update in SQLite + MemWal
    2. If superseded: set superseded_by pointer
    3. Audit log

#### 3.5 — Webhook handler (`agent-core`)

- `POST /api/v1/webhooks/github` — receive GitHub events
  - HMAC signature verification via `X-Hub-Signature-256`
  - Handle `push` event: extract commits, queue for processing
  - Handle `pull_request` event (opened/synchronize): queue for PR review
  - Rate limiting: 100/min/repo
- In-memory event queue (array + setInterval polling):
  - `EventQueue.enqueue(event)` — add to queue
  - `EventQueue.dequeue()` — pop oldest event
  - `EventQueue.size` — current queue length
  - Overflow: if > 1000 events, drop oldest with warning log

#### 3.6 — Agent loop (`agent-core`)

- Implement `AgentLoop` class:
  - `start(projectId)` — begin polling event queue every 1 second
  - `stop(projectId)` — halt processing, drain current event
  - For each event:
    1. Dequeue event
    2. Route to `Reasoner.processCommitEvent()` or `Reasoner.processPrEvent()`
    3. If entry produced: `MemoryService.saveEntry()`
    4. If PR violations: forward to PR Review Agent
    5. Log result (info level: entry id + title, not content)
  - Error handling: catch per-event, log error, continue processing
  - Agent stopped mid-event: discard incomplete entries (no partial writes)

#### 3.7 — Scheduled jobs (`agent-core`)

- Install `node-cron`
- `StalenessCheckJob`: runs daily at 03:00 UTC
  - Query all `active` entries where `last_verified_at < now - 30 days`
  - For each: fetch current file content, call `ClaudeClient.checkStaleness()`
  - If stale: update status to `needs_review`
- `SyncJob`: runs every 15 minutes
  - Compare local SQLite cache count with MemWal
  - If mismatch: call `memwal.restore()` to sync

**Deliverable**: Full API with auth, CRUD, search, webhook ingestion, background agent processing events into memory entries.

---

### Phase 4: MCP Server (Days 6-7)

**Goal**: Coding assistants (Claude Code, Cursor) can query and save memory via MCP.

#### 4.1 — MCP server setup (`mcp-server`)

- Install `@modelcontextprotocol/sdk` and `zod@3` (v3 required, not v4)
- Package.json MUST have `"type": "module"`, tsconfig targeting ES2022 with Node16 module resolution
- **CRITICAL**: Never use `console.log()` in MCP server — it writes to stdout and corrupts stdio protocol. Use `console.error()` or Pino with stderr transport only.
- Implement MCP server:
  ```typescript
  import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

  const server = new McpServer({ name: "codemind", version: "1.0.0" });
  ```
- Two transports:
  - **stdio**: `new StdioServerTransport()` → spawned by Claude Code/Claude Desktop locally
  - **Streamable HTTP**: HTTP POST + SSE for remote clients (Cursor), supports JWT bearer auth
- Server exposes 4 tools (FR-018):

#### 4.2 — MCP tools

**Tool 1: `search_memory`**
```typescript
server.registerTool(
  "search_memory",
  {
    description: "Search project memory for relevant knowledge, conventions, and decisions",
    inputSchema: {
      query: z.string().describe("Natural language search query"),
      project_id: z.string().describe("Project ID to search"),
      limit: z.number().optional().default(5).describe("Max results"),
    },
  },
  async ({ query, project_id, limit }) => {
    const results = await apiClient.searchMemory(project_id, query, limit);
    return { content: [{ type: "text", text: JSON.stringify(results) }] };
  },
);
```

**Tool 2: `save_memory`**
```typescript
server.registerTool(
  "save_memory",
  {
    description: "Save a new knowledge entry to project memory",
    inputSchema: {
      project_id: z.string(),
      title: z.string().max(80),
      summary: z.string().max(280),
      category: z.enum([...MEMORY_CATEGORIES]),
      tags: z.array(z.string()).optional(),
      details: z.string().max(5000).optional(),
      related_files: z.array(z.string()).optional(),
    },
  },
  async (args) => {
    const result = await apiClient.saveMemory(args);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  },
);
```

**Tool 3: `list_memory`**
```typescript
server.registerTool(
  "list_memory",
  {
    description: "List recent memory entries for a project",
    inputSchema: {
      project_id: z.string(),
      limit: z.number().optional().default(10),
      category: z.enum([...MEMORY_CATEGORIES]).optional(),
    },
  },
  async ({ project_id, limit, category }) => {
    const results = await apiClient.listMemory(project_id, limit, category);
    return { content: [{ type: "text", text: JSON.stringify(results) }] };
  },
);
```

**Tool 4: `project_overview`**
```typescript
server.registerTool(
  "project_overview",
  {
    description: "Get top 20 most important memory entries for project onboarding",
    inputSchema: {
      project_id: z.string(),
    },
  },
  async ({ project_id }) => {
    const overview = await apiClient.getOverview(project_id);
    return { content: [{ type: "text", text: JSON.stringify(overview) }] };
  },
);
```

#### 4.3 — MCP authentication

- stdio mode: read project config from local `.codemind/config.json` (project_id, api_url, jwt_token)
- SSE mode: JWT token passed via connection headers
- Rate limiting: 5 concurrent SSE connections per wallet

**Deliverable**: `npx @codemind/mcp-server --stdio` works with Claude Code. SSE endpoint works with Cursor.

---

### Phase 5: PR Review Agent (Days 7-8)

**Goal**: Automated PR reviews using memory conventions.

#### 5.1 — Review worker (`pr-review-agent`)

- Implement `ReviewWorker` class:
  - Receives PR events from agent-core (via HTTP callback or shared queue)
  - `processPullRequest(event: PrEvent)`:
    1. Fetch full diff via Octokit `pulls.get()` with `mediaType: { format: 'diff' }`
    2. Parse diff to identify changed files and hunks
    3. For each changed file: semantic search memory for related conventions
    4. If conventions found: call Claude to compare diff against conventions
    5. Collect violations with severity (info/warning/error)
    6. If violations: post PR comments via Octokit
    7. If no violations: do nothing (zero noise policy, FR-022)
    8. Log review result for false-positive tracking

#### 5.2 — Comment formatter (`pr-review-agent`)

- Format PR comments per FR-021:
  ```markdown
  **🔍 CodeMind Review** | Severity: ⚠️ warning

  **Violation**: Using `lr_bps * 1` instead of `lr_bps * BPS_SCALING_FACTOR` (1e4).

  **Convention**: [Scale lr_bps x1e4 for smart contract precision](link-to-memory-entry)
  > Memory ID: `abc-123` | Created: 2026-05-15 | Source: git_commit `def456`

  **Suggestion**: Replace `lr_bps * 1` with `lr_bps * BPS_SCALING_FACTOR` per team convention.
  ```
- Severity levels:
  - `error`: direct contradiction of a convention (must fix)
  - `warning`: likely violation, needs review
  - `info`: suggestion based on related knowledge

#### 5.3 — False positive tracking

- Log each review comment with:
  - `review_id`, `pr_number`, `memory_entry_id`, `severity`, `created_at`
  - Track if developer resolves comment without code change → false positive
  - Aggregate metric: false positive rate < 30% (SC-012)

**Deliverable**: PR opened → Review Agent comments within 60 seconds with severity + citation. No comment if no violations.

---

### Phase 6: Dashboard (Days 8-10)

**Goal**: Web UI for project management, memory browsing, and stale knowledge review.

#### 6.1 — Next.js setup (`dashboard`)

- Initialize Next.js 14 App Router with TypeScript
- Install shadcn/ui, Tailwind CSS 3, @mysten/dapp-kit, TanStack Query
- Configure Sui wallet connection (Slush wallet default)
- Create layout with sidebar navigation

#### 6.2 — Authentication flow

- Wallet connect button using @mysten/dapp-kit
- Sign nonce with wallet → POST to `/api/v1/auth/verify` → store JWT
- Protected routes: redirect to auth if no JWT

#### 6.3 — Core pages

**Project list page** (`/`):
- List user's projects with name, member count, memory entry count
- "New Project" button → create project form

**Project memory page** (`/projects/[id]`):
- Memory entry list with filters (category, status, tags)
- Search bar for semantic search
- Each entry shows: title, summary, category badge, confidence score, created_at
- Click entry → detail modal with full details, related files, verify button
- "Stale memory" section: entries with status `needs_review` (highlighted)
  - Approve update / Reject buttons for Owner

**Members page** (`/projects/[id]/members`):
- List members with role badges
- Owner can: invite (wallet address + role), change role, remove
- Show member's memory contribution count

**Settings page** (`/projects/[id]/settings`):
- Agent config: confidence threshold slider, visibility mode toggle
- Agent status: running/stopped with start/stop button
- Webhook setup instructions (GitHub webhook URL + secret)
- Danger zone: delete project (soft delete)

#### 6.4 — UI components

- `MemoryCard` — compact card showing entry preview
- `MemoryDetail` — full entry view with verify/edit/supersede actions
- `SearchBar` — natural language search with results dropdown
- `WalletConnect` — Sui wallet connection button
- `CategoryBadge` — colored badge per memory category
- `ConfidenceIndicator` — visual indicator for confidence score
- `AuditTimeline` — timeline view of audit log entries

**Deliverable**: Dashboard where Owner can manage project, browse memory, review stale entries, manage members.

---

### Phase 7: CLI Tool (Day 10)

**Goal**: `codemind` CLI for quick local interactions.

#### 7.1 — CLI commands (`cli`)

- `codemind init` — interactive project setup: create project or join existing
  - Creates `.codemind/config.json` locally with project_id, api_url
- `codemind save <title> --category <cat> --summary <sum>` — manually save memory
- `codemind search <query>` — semantic search, display results in terminal
- `codemind status` — show agent status, entry count, last sync time
- `codemind config` — show/edit local configuration

#### 7.2 — Terminal UX (per constitution)

- All output through logger with unified format:
  - Header: `CodeMind 🧠`
  - Divider, steps, success/error formatting
- Spinner for operations > 2 seconds
- Actionable error messages
- `--help` on every command with examples

**Deliverable**: `npm install -g @codemind/cli` → `codemind init` → `codemind search "why do we use X?"` works.

---

### Phase 8: Integration Testing + Polish (Days 10-12)

**Goal**: End-to-end flows work, demo-ready.

#### 8.1 — E2E test: Solo dev context switching (User Story 1)

1. Create project via API
2. Simulate GitHub push webhook with meaningful commit
3. Verify memory entry created in < 30 seconds
4. Search via MCP server
5. Verify result returned with citation

#### 8.2 — E2E test: Onboarding (User Story 2)

1. Add member to project
2. Call project overview endpoint
3. Verify top 20 entries returned

#### 8.3 — E2E test: PR review (User Story 3)

1. Create convention memory entry
2. Simulate PR webhook with violating diff
3. Verify Review Agent posts comment with severity + citation

#### 8.4 — E2E test: Staleness (User Story 4)

1. Create memory entry referencing a file
2. Simulate file change
3. Trigger staleness check
4. Verify entry marked `needs_review`

#### 8.5 — Demo preparation

- Seed demo project with 20+ realistic memory entries
- Record backup demo video
- Prepare hackathon presentation deck
- Deploy: agent-core + mcp-server on Railway/Fly.io, dashboard on Vercel or Walrus Sites

---

## Key Integration Points

### MemWal SDK Usage Pattern

```
CodeMind event → Reasoner (Claude) → MemoryEntry
  → memwal.rememberAndWait(JSON.stringify(entry), projectNamespace)
  → Returns { blob_id } → store blob_id in SQLite cache

Query flow:
  → memwal.recall(query, limit, projectNamespace)
  → OR: VoyageClient.embed(query) → LanceDB.search() (faster, local)
  → Enrich from SQLite cache → return to user
```

**Fallback strategy**: If MemWal SDK has breaking changes, fall back to direct Walrus HTTP API:
- Store: `PUT https://publisher.walrus-testnet.walrus.space/v1/blobs`
- Read: `GET https://aggregator.walrus-testnet.walrus.space/v1/blobs/{blobId}`

### MCP Protocol Flow

```
Coding Assistant (client) ←→ MCP Server (CodeMind)
  stdio: assistant spawns `npx @codemind/mcp-server --stdio`
  Streamable HTTP: assistant connects to `https://codemind-api.example.com/mcp`

Lifecycle:
  1. Client sends `initialize` → Server responds with capabilities (4 tools)
  2. Client sends `notifications/initialized`
  3. Client → tools/list → Server returns [search_memory, save_memory, list_memory, project_overview]
  4. Client → tools/call { name: "search_memory", arguments: { query, project_id } }
     Server → calls agent-core API → returns { content: [{ type: "text", text: JSON.stringify(results) }] }
  5. Client → uses results as context for LLM response

CRITICAL: stdio transport — all logging MUST go to stderr, never stdout.
```

### GitHub Webhook Flow

```
GitHub → POST /api/v1/webhooks/github (HMAC verified)
  → EventQueue.enqueue(event)
  → AgentLoop polls queue every 1s
  → Reasoner processes event
  → MemoryService saves entry (if significant)
  → OR: PR Review Agent reviews diff (if PR event)
```

---

## Complexity Tracking

| Decision | Why | Simpler Alternative Rejected Because |
|----------|-----|--------------------------------------|
| 6 packages in monorepo | Each has distinct deploy target and lifecycle | Single package would mix CLI/server/frontend concerns |
| LanceDB + SQLite (dual local store) | SQLite for structured queries, LanceDB for vector search | SQLite-only would require external embedding search |
| Both stdio + SSE MCP transport | Claude Code requires stdio, Cursor uses SSE | Single transport would exclude one assistant type |
| MemWal + fallback HTTP | MemWal is beta, need reliability | MemWal-only risks hackathon demo failure if SDK breaks |

---

## Risk Mitigation

| Risk | Impact | Mitigation |
|------|--------|------------|
| MemWal SDK beta instability | Cannot store/retrieve memories | Fallback HTTP adapter for direct Walrus blob storage |
| Claude API rate limits | Extraction pipeline blocked | Queue with backpressure, degrade to skip low-confidence commits |
| LanceDB file corruption | Vector search unavailable | Rebuild from SQLite cache on startup |
| Walrus testnet downtime | Cannot verify/restore memories | Local SQLite cache serves reads, queue writes for retry |
| Cost overrun on Claude API | Exceed $50 budget | Use Haiku for classification (cheap), Opus only for extraction (selective) |
| Large diff OOM | Agent crashes on big commits | Truncate diffs to 10K tokens before sending to Claude |

---

## Environment Variables

```env
# Required
ANTHROPIC_API_KEY=sk-ant-...          # Claude API
VOYAGE_API_KEY=pa-...                 # Voyage AI embeddings
GITHUB_WEBHOOK_SECRET=whsec_...       # Per-project webhook secret
JWT_SECRET=...                        # JWT signing secret
MEMWAL_DELEGATE_KEY=...               # MemWal delegate key (hex, from memwal.ai)
MEMWAL_ACCOUNT_ID=...                 # MemWal account ID (from Sui on-chain)

# Optional with defaults
MEMWAL_SERVER_URL=https://relayer.staging.memwal.ai  # MemWal relayer (staging for testnet)
SUI_NETWORK=testnet                   # Sui network (testnet/mainnet)
SUI_FULLNODE_URL=https://fullnode.testnet.sui.io:443
WALRUS_PUBLISHER_URL=https://publisher.walrus-testnet.walrus.space  # Walrus fallback
WALRUS_AGGREGATOR_URL=https://aggregator.walrus-testnet.walrus.space
PORT=3001                             # Agent-core HTTP port
MCP_SSE_PORT=3002                     # MCP Streamable HTTP port
DASHBOARD_URL=http://localhost:3000    # Dashboard URL
LOG_LEVEL=info                        # Pino log level
CONFIDENCE_THRESHOLD=0.7              # Default confidence threshold
SQLITE_PATH=./data/codemind.db        # SQLite database path
LANCEDB_PATH=./data/lancedb           # LanceDB directory
```

**Version**: 1.0.0 | **Plan Date**: 2026-05-21
