# Data Model: CodeMind

**Date**: 2026-05-21

---

## Entity Relationship Overview

```
Project 1──* MemoryEntry
Project 1──* Member
Project 1──1 AgentConfig
Project 1──* AuditLogEntry
MemoryEntry 1──0..1 MemoryEntry (superseded_by)
Member *──1 Project
AuditLogEntry *──1 Project
```

---

## Core Entities

### Project

```typescript
type VisibilityMode = 'public' | 'private';

interface Project {
  id: string;                    // UUID v4
  name: string;                  // Project display name
  description: string;           // Brief description
  owner_wallet: string;          // Sui wallet address (0x + 64 hex)
  visibility: VisibilityMode;    // Set at creation, determines encryption
  memwal_namespace: string;      // MemWal namespace = project ID
  status: 'active' | 'deleted';  // Soft delete
  created_at: number;            // Unix ms
  created_by: string;            // Wallet address
  updated_at: number;            // Unix ms
  updated_by: string;            // Wallet address
}
```

### MemoryEntry

```typescript
type MemoryCategory =
  | 'architectural_decision'
  | 'convention'
  | 'domain_knowledge'
  | 'bug_fix'
  | 'tech_debt'
  | 'security_note'
  | 'performance_note';

type MemoryStatus = 'active' | 'superseded' | 'needs_review' | 'deleted';

type MemorySource =
  | 'git_commit'
  | 'pull_request'
  | 'conversation'
  | 'manual'
  | 'inferred';

interface MemoryEntry {
  // Required fields (FR-001)
  id: string;                    // UUID v4, globally unique
  project_id: string;            // FK to Project
  title: string;                 // <= 80 chars
  summary: string;               // <= 280 chars
  category: MemoryCategory;      // Exactly one
  related_files: string[];       // List of file paths, may be empty
  tags: string[];                // Lowercase, kebab-case
  source: MemorySource;
  confidence: number;            // 0.0-1.0, AI-assigned
  status: MemoryStatus;
  created_at: number;            // Unix ms
  created_by: string;            // Wallet address

  // Optional fields (FR-002)
  details?: string;              // <= 5000 chars
  related_commits?: string[];    // Commit SHAs
  related_prs?: number[];        // PR numbers
  superseded_by?: string;        // ID of newer entry
  encryption_key_id?: string;    // If encrypted (private mode)

  // Storage metadata (FR-010)
  blob_id?: string;              // Walrus blob ID (from MemWal)
  checksum?: string;             // SHA-256 of content for integrity verification
  last_verified_at?: number;     // Unix ms, for staleness tracking

  // Standard fields
  updated_at: number;            // Unix ms
  updated_by: string;            // Wallet address
}
```

### Member

```typescript
type MemberRole = 'owner' | 'editor' | 'viewer';

interface Member {
  id: string;                    // UUID v4
  project_id: string;            // FK to Project
  wallet_address: string;        // Sui wallet address
  role: MemberRole;
  status: 'active' | 'removed';  // Soft delete
  created_at: number;            // Unix ms
  created_by: string;            // Wallet address (inviter)
  updated_at: number;            // Unix ms
  updated_by: string;            // Wallet address
}
```

### AgentConfig

```typescript
interface AgentConfig {
  id: string;                    // UUID v4
  project_id: string;            // FK to Project (1:1)
  confidence_threshold: number;  // Default 0.7
  observation_status: 'running' | 'stopped';
  event_sources: EventSourceConfig[];
  created_at: number;
  updated_at: number;
}

interface EventSourceConfig {
  type: 'github_webhook' | 'manual' | 'conversation';
  enabled: boolean;
  config: Record<string, unknown>; // e.g., { repo: "owner/repo", webhook_secret: "..." }
}
```

### AuditLogEntry

```typescript
type AuditAction =
  | 'memory_created'
  | 'memory_updated'
  | 'memory_deleted'
  | 'memory_superseded'
  | 'memory_status_changed'
  | 'member_added'
  | 'member_removed'
  | 'member_role_changed'
  | 'agent_started'
  | 'agent_stopped'
  | 'project_created'
  | 'project_updated'
  | 'project_deleted';

interface AuditLogEntry {
  id: string;                    // UUID v4
  project_id: string;            // FK to Project
  action: AuditAction;
  actor_wallet: string;          // Who performed the action
  target_type: 'memory' | 'member' | 'project' | 'agent';
  target_id: string;             // ID of affected entity
  before_state?: Record<string, unknown>;  // Previous state (for updates)
  after_state?: Record<string, unknown>;   // New state (for updates)
  timestamp: number;             // Unix ms
}
```

### ReviewComment (in-memory / PR Review Agent)

```typescript
type ReviewSeverity = 'info' | 'warning' | 'error';

interface ReviewComment {
  id: string;                    // UUID v4
  project_id: string;
  pr_number: number;
  repo: string;                  // "owner/repo"
  memory_entry_id: string;       // Convention that was violated
  severity: ReviewSeverity;
  explanation: string;           // Why this is a violation
  file_path: string;             // File where violation was found
  line_number?: number;          // Line number if applicable
  github_comment_id?: number;    // GitHub comment ID after posting
  developer_response?: 'agreed' | 'disagreed' | 'resolved_without_change';
  created_at: number;
  updated_at: number;
}
```

---

## SQLite Schema (Local Cache)

### Migration: 20260521_0001__create_projects.sql

```sql
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_wallet TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK(visibility IN ('public', 'private')),
  memwal_namespace TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deleted')),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_wallet);
```

### Migration: 20260521_0002__create_memory_entries.sql

```sql
CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL CHECK(length(title) <= 80),
  summary TEXT NOT NULL CHECK(length(summary) <= 280),
  category TEXT NOT NULL CHECK(category IN (
    'architectural_decision', 'convention', 'domain_knowledge',
    'bug_fix', 'tech_debt', 'security_note', 'performance_note'
  )),
  related_files TEXT NOT NULL DEFAULT '[]',   -- JSON array
  tags TEXT NOT NULL DEFAULT '[]',            -- JSON array
  source TEXT NOT NULL CHECK(source IN (
    'git_commit', 'pull_request', 'conversation', 'manual', 'inferred'
  )),
  confidence REAL NOT NULL CHECK(confidence >= 0.0 AND confidence <= 1.0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN (
    'active', 'superseded', 'needs_review', 'deleted'
  )),
  details TEXT CHECK(details IS NULL OR length(details) <= 5000),
  related_commits TEXT DEFAULT '[]',          -- JSON array
  related_prs TEXT DEFAULT '[]',              -- JSON array
  superseded_by TEXT REFERENCES memory_entries(id),
  encryption_key_id TEXT,
  blob_id TEXT,
  checksum TEXT,
  last_verified_at INTEGER,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_project ON memory_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_memory_status ON memory_entries(status);
CREATE INDEX IF NOT EXISTS idx_memory_category ON memory_entries(category);
CREATE INDEX IF NOT EXISTS idx_memory_created ON memory_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_blob ON memory_entries(blob_id);
```

### Migration: 20260521_0003__create_members.sql

```sql
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  wallet_address TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner', 'editor', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'removed')),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  UNIQUE(project_id, wallet_address)
);

CREATE INDEX IF NOT EXISTS idx_members_project ON members(project_id);
CREATE INDEX IF NOT EXISTS idx_members_wallet ON members(wallet_address);
```

### Migration: 20260521_0004__create_audit_logs.sql

```sql
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  action TEXT NOT NULL,
  actor_wallet TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('memory', 'member', 'project', 'agent')),
  target_id TEXT NOT NULL,
  before_state TEXT,              -- JSON
  after_state TEXT,               -- JSON
  timestamp INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_wallet);
```

### Migration: 20260521_0005__create_agent_configs.sql

```sql
CREATE TABLE IF NOT EXISTS agent_configs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id),
  confidence_threshold REAL NOT NULL DEFAULT 0.7 CHECK(confidence_threshold >= 0.0 AND confidence_threshold <= 1.0),
  observation_status TEXT NOT NULL DEFAULT 'stopped' CHECK(observation_status IN ('running', 'stopped')),
  event_sources TEXT NOT NULL DEFAULT '[]',  -- JSON array of EventSourceConfig
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_configs_project ON agent_configs(project_id);
```

---

## Semantic Search (via MemWal)

Semantic search is handled server-side by MemWal's `recall()` method. The MemWal relayer manages embeddings and vector search internally — no local vector index (LanceDB/FAISS) is needed.

```typescript
// Search via MemWal recall()
const results = await memwal.recall(query, limit, projectNamespace);
// Returns: { results: [{ blob_id, text, distance }], total }
```

This eliminates the need for Voyage AI embeddings and local vector storage.

---

## MemWal Storage Format

Each memory entry is stored as a JSON blob on Walrus via MemWal:

```json
{
  "schema_version": "1.0.0",
  "id": "uuid-v4",
  "project_id": "uuid-v4",
  "title": "Scale lr_bps x1e4 for precision",
  "summary": "lr_bps must be multiplied by 1e4...",
  "category": "convention",
  "related_files": ["src/utils/pricing.ts"],
  "tags": ["bps-scaling", "smart-contract"],
  "source": "git_commit",
  "confidence": 0.92,
  "status": "active",
  "details": "Full explanation...",
  "related_commits": ["abc123"],
  "checksum": "sha256-hex",
  "created_at": 1716307200000,
  "created_by": "0xABC...def"
}
```

MemWal namespace = project_id (partitions memories per project).

---

## API Response Format (RFC 7807)

### Success Response

```json
{
  "data": { ... },
  "meta": {
    "total": 42,
    "page": 1,
    "limit": 20
  }
}
```

### Error Response

```json
{
  "type": "https://codemind.dev/errors/MEMORY_NOT_FOUND",
  "title": "Memory entry not found",
  "status": 404,
  "detail": "No memory entry found with id 5e8d3a2f",
  "instance": "/api/v1/projects/proj-123/memory/5e8d3a2f"
}
```

### Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| UNAUTHORIZED | 401 | Missing or invalid JWT |
| FORBIDDEN | 403 | Insufficient role for operation |
| NOT_FOUND | 404 | Resource not found |
| VALIDATION_ERROR | 400 | Input validation failed |
| MEMORY_NOT_FOUND | 404 | Memory entry not found |
| PROJECT_NOT_FOUND | 404 | Project not found |
| CONFLICT_DETECTED | 409 | Memory conflict requires human review |
| WALRUS_WRITE_FAILED | 502 | MemWal/Walrus storage error |
| LLM_ERROR | 502 | Claude API error |
| RATE_LIMITED | 429 | Rate limit exceeded |
| INTERNAL_ERROR | 500 | Unexpected server error |
