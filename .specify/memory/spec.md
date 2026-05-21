# Feature Specification: CodeMind — Autonomous Memory Agent for Codebases

**Feature Branch**: `codemind-spec`
**Created**: 2026-05-21
**Status**: Draft
**Input**: User description: "Autonomous Memory Agent that observes codebases, extracts knowledge, stores on a shared verifiable memory layer, and shares with all AI assistants and team members"

---

## Problem Statement

Developers use multiple AI coding assistants (Claude Code, Cursor, Copilot) in parallel, but each has isolated memory. Switching tools means losing all context about conventions, architectural decisions, and domain rules — requiring re-explanation every time.

Additionally, codebase knowledge (why database X was chosen, why value Y is scaled, convention Z) lives only in senior developers' heads or scattered across Slack/PR comments. When a senior leaves, institutional knowledge vanishes. New developers spend 1-2 weeks building personal context instead of leveraging existing team knowledge.

**KPIs impacted**:
- New developer onboarding time: target reduction from 2 weeks to < 3 days
- Context re-explanation time when switching tools: target reduction to near zero
- Convention violation detection rate before merge

---

## User Scenarios & Testing

### User Story 1 — Solo Dev Context Switching (Priority: P1)

Developer works in Claude Code, makes an important technical decision (e.g., "scale lr_bps x1e4 to match smart contract precision"), and commits to Git. The system detects the commit event, classifies the commit message and diff via AI reasoning, determines this is a high-value "convention" (confidence >= configured threshold), and auto-extracts structured facts (title, summary, related files, tags). The memory entry is stored in the shared memory layer with verifiable metadata.

Days later, developer switches to Cursor and asks "why do we scale lr_bps x1e4?" Cursor queries the memory layer, retrieves the relevant entry with citation to the original commit, and answers accurately.

**End state**: Developer gets a fully-contextualized answer without re-explaining or manually searching Git history.

**Why this priority**: This is the core value proposition — cross-tool memory persistence for individual developers. Without this, the product has no reason to exist.

**Independent Test**: Can be fully tested with a single developer, one Git repo, and two AI assistant integrations. Delivers immediate value by eliminating context loss.

**Acceptance Scenarios**:

1. **Given** a developer commits code with message "Use lr_bps * 1e4 for precision matching with smart contract uint64", **When** the system processes the commit event, **Then** a memory entry of category `convention` is created within 30 seconds with title, summary, related files extracted from the diff, and confidence score >= 0.7.
2. **Given** a memory entry exists about lr_bps scaling, **When** a different coding assistant queries "why do we scale lr_bps?", **Then** the system returns the matching memory entry with citation to the original commit SHA within 5 seconds.
3. **Given** a commit contains only trivial changes (whitespace, typo fix), **When** the system processes the commit, **Then** no memory entry is created (confidence score below threshold).

---

### User Story 2 — New Teammate Onboarding (Priority: P1)

Project Owner invites a new teammate by adding their wallet/identity with role Editor or Viewer. Teammate accepts, connects their coding assistant to CodeMind. On first session, the system proactively provides a project overview with the top 20 most important memory entries (conventions, decisions, domain rules). Teammate asks any question about the codebase and gets team-contextualized answers from the first session.

**End state**: Teammate is productive on day one instead of spending 1-2 weeks building context.

**Why this priority**: Equal to P1 because onboarding is the second core value proposition and directly impacts team scalability. A solo dev tool without team sharing is incomplete.

**Independent Test**: Can be tested by inviting a fresh user to an existing project with populated memory entries. Verify they receive project overview and can query successfully.

**Acceptance Scenarios**:

1. **Given** a Project Owner adds a new member with role Editor, **When** the member accepts the invitation, **Then** they can access the project's memory layer within 10 seconds.
2. **Given** a new member connects their coding assistant, **When** the assistant starts its first session, **Then** the system provides a project overview containing the top 20 highest-importance memory entries sorted by relevance.
3. **Given** a new member with Viewer role, **When** they attempt to save a new memory entry, **Then** the system rejects the write with a clear permission error.

---

### User Story 3 — PR Review Automation (Priority: P2)

Developer opens a pull request. Review Agent receives the PR event, fetches the diff, performs semantic search against the memory layer to find conventions related to changed files, and compares the diff against those conventions. If violations are found, the agent posts comments on the PR with severity level (info/warning/error), explanation, and citation linking to the memory entry (which in turn links to the original commit/PR that established the convention). If no violations, no comment is posted (no noise).

**End state**: Convention violations are caught before merge; team leads no longer need to manually enforce standards.

**Why this priority**: High value but depends on P1 (memory entries must exist before they can be enforced). PR review is the natural follow-on once the memory layer is populated.

**Independent Test**: Can be tested by creating a PR that violates a known convention stored in memory. Verify the Review Agent comments with correct severity and citation.

**Acceptance Scenarios**:

1. **Given** a memory entry states "lr_bps must be multiplied by 1e4", **When** a PR introduces code using `lr_bps * 1`, **Then** the Review Agent posts a comment within 60 seconds with severity `warning` or `error`, citing the memory entry ID and link.
2. **Given** a PR that follows all known conventions, **When** the Review Agent processes it, **Then** no comment is posted on the PR.
3. **Given** the Review Agent posts a comment, **When** a developer replies disagreeing, **Then** the comment's accuracy is logged for false-positive tracking and the review is not auto-dismissed.

---

### User Story 4 — Stale Knowledge Cleanup (Priority: P3)

The system runs periodic jobs (at least daily) checking memory entries older than 30 days since last verification. For each stale entry, the system reads current file contents referenced by the entry and uses AI reasoning to determine whether the memory still matches reality. If code has changed in a way that contradicts the entry, the system marks it `needs_review`. Project Owner reviews flagged entries on the dashboard and either approves an update (old entry marked `superseded`, new version created) or rejects (entry kept as-is, `last_verified_at` updated).

**End state**: Memory layer always reflects current code reality; team never acts on outdated decisions.

**Why this priority**: Important for long-term health but not blocking for initial adoption. Memory layer provides value even without automated staleness detection in early usage.

**Independent Test**: Can be tested by creating a memory entry referencing specific code, modifying that code, then running the staleness check job. Verify the entry is flagged `needs_review`.

**Acceptance Scenarios**:

1. **Given** a memory entry references file `src/utils/pricing.ts` and states "pricing uses fixed-point math", **When** that file is refactored to use floating-point and the staleness job runs, **Then** the entry is marked `needs_review` with a reason explaining the detected change.
2. **Given** a Project Owner views flagged entries on the dashboard, **When** they approve an update, **Then** the old entry status changes to `superseded` with `superseded_by` pointing to the new entry, and a new entry is created with updated content.
3. **Given** a Project Owner rejects a staleness flag, **When** they confirm rejection, **Then** the entry status reverts to `active` and `last_verified_at` is updated to now.
4. **Given** all memory entries have been verified within the last 30 days, **When** the staleness job runs, **Then** no entries are flagged.

---

### Edge Cases

- **Concurrent memory saves**: Two developers commit simultaneously and both trigger memory extraction. System must handle parallel writes without data loss or duplicate entries.
- **Network partition during save**: If the memory layer is temporarily unreachable, entries must be queued locally and synced when connectivity resumes (no silent data loss).
- **Conflicting conventions**: Two memory entries give contradictory guidance on the same topic. Conflict detection must flag this for human resolution, never silently pick one.
- **Empty/garbage commits**: Commits with empty messages or auto-generated messages (merge commits, dependency bumps) should be filtered out — not processed for memory extraction.
- **Large diffs**: Commits with 50+ files changed should be handled gracefully — extract key decisions without OOM or timeout.
- **Deleted files**: If a memory entry references files that no longer exist, staleness check should flag this immediately.
- **Role downgrade**: If an Editor is downgraded to Viewer, their existing entries remain but they can no longer edit them.
- **Agent stopped mid-observation**: If the agent is stopped while processing an event, incomplete entries should not be persisted.
- **Malicious input**: Memory title/summary/tags must be sanitized to prevent injection (especially since entries may be rendered in dashboards and PR comments).

---

## Requirements

### Functional Requirements

#### Memory Entry Management

- **FR-001**: System MUST store memory entries with the following required fields: `id` (globally unique), `title` (<= 80 chars), `summary` (<= 280 chars), `category` (exactly one of 7 defined types), `related_files` (list, may be empty), `tags` (list, lowercase), `source` (one of: `git_commit`, `pull_request`, `conversation`, `manual`, `inferred`), `created_at`, `created_by`, `status`.
- **FR-002**: System MUST support optional fields: `details` (<= 5000 chars), `related_commits`, `related_prs`, `superseded_by` (ID of newer entry), `encryption_key_id` (if encrypted).
- **FR-003**: Memory entries MUST have exactly one of 7 categories: `architectural_decision`, `convention`, `domain_knowledge`, `bug_fix`, `tech_debt`, `security_note`, `performance_note`.
- **FR-004**: Memory entries MUST have one of 4 statuses: `active`, `superseded`, `needs_review`, `deleted`. Deletion is always soft-delete (history preserved).
- **FR-005**: Each memory entry MUST have an AI-assigned confidence score (0.0-1.0). Entries below the configurable threshold (default 0.7) MUST enter `pending_review` state instead of auto-saving.
- **FR-006**: Memory IDs MUST be globally unique across all projects — no collision possible between projects.

#### Conflict Detection

- **FR-007**: When saving a new memory entry, the system MUST perform semantic search against the top 5 most similar existing entries to check for conflicts.
- **FR-008**: Conflict detection MUST result in one of three outcomes: `no_conflict` (save normally), `update` (mark old entry as `superseded`, save new), `contradict` (flag for human review, do not auto-resolve).
- **FR-009**: System MUST NEVER auto-overwrite an existing memory entry. Superseded entries are always preserved with a pointer (`superseded_by`) to the replacement.

#### Verifiability

- **FR-010**: Each memory entry MUST include verifiable metadata: creator identity, creation timestamp, storage location (blob ID), and proof of integrity.
- **FR-011**: System MUST provide a "Verify" action per entry that fetches raw data from the memory layer and confirms integrity against stored proof.

#### Access Control

- **FR-012**: System MUST enforce project-level RBAC with 4 roles: Project Owner (full access), Editor (read/write memory), Viewer (read-only), Outside User (no access).
- **FR-013**: Project Owner MUST be able to: create project, invite members, assign/change roles, configure agent policies (confidence threshold, encryption mode), view/edit/delete any memory entry, start/stop agent.
- **FR-014**: Editor MUST be able to: read all memory entries, create new entries, edit entries they created. Editor MUST NOT manage members or configure agent.
- **FR-015**: Viewer MUST be able to: read memory entries, query via coding assistant. Viewer MUST NOT create/edit/delete entries.
- **FR-016**: Outside users (non-members) MUST NOT access any project data.

#### Audit Logging

- **FR-017**: All write operations (create/update/delete memory, add/remove member, start/stop agent, change role) MUST be logged with: action type, actor identity, timestamp, target (memory ID/member wallet/project ID), and before/after state for updates.

#### Coding Assistant Integration

- **FR-018**: Coding assistant clients MUST support 4 capabilities: semantic search (natural language query, top K results), save new memory entry, list recent entries, get project overview (top 20 most important entries).
- **FR-019**: System MUST observe at minimum 3 event sources: Git events (commit, PR opened/merged), coding assistant conversations (via tool calls), manual input (via dashboard or CLI).

#### Review Agent

- **FR-020**: Review Agent MUST receive triggers on new pull requests, fetch diff content, semantic search memory for related conventions, and compare diff against conventions.
- **FR-021**: Review Agent comments MUST include: severity (`info`/`warning`/`error`), explanation of the violation, clickable citation to the memory entry used as basis.
- **FR-022**: Review Agent MUST NOT post comments when no violations are found (zero noise policy).

#### Agent Lifecycle

- **FR-023**: Project Owner MUST be able to start/stop the observation agent per project. When stopped, observation and auto-save halt but memory reads continue functioning normally.

#### Visibility Modes

- **FR-024**: System MUST support two visibility modes per project: `public` (plaintext memory, readable by all authorized members) and `private` (encrypted memory, readable only by members with decryption keys). Mode is set at project creation.

#### Staleness Management

- **FR-025**: System MUST run periodic jobs (at least daily) to check memory entries not verified within 30 days.
- **FR-026**: Staleness check MUST read current file contents referenced by entries and use AI reasoning to detect contradictions.
- **FR-027**: Contradicted entries MUST be marked `needs_review` with a reason. Project Owner reviews and either approves update (old entry → `superseded`, new entry created) or rejects (entry stays `active`, `last_verified_at` updated).

### Key Entities

- **Project**: A codebase context unit. Has members, memory entries, agent config, visibility mode, and audit logs. Owned by exactly one Project Owner.
- **MemoryEntry**: A structured unit of extracted knowledge. Has required/optional fields as specified in FR-001/FR-002. Belongs to exactly one project. Has exactly one category and one status. Globally unique ID.
- **Member**: A user with a role in a project. Identified by wallet/identity. One of 4 roles: Owner, Editor, Viewer, Outside (implicit non-member).
- **AuditLogEntry**: An immutable record of a write action. Contains actor, action, target, timestamp, before/after state.
- **ReviewComment**: A Review Agent output attached to a PR. Contains severity, explanation, memory entry citation.
- **AgentConfig**: Per-project configuration: confidence threshold (default 0.7), encryption mode (public/private), observation status (running/stopped), event sources enabled.

---

## Success Criteria

### Measurable Outcomes

- **SC-001**: New developer setup (install CodeMind + connect coding assistant) completes in under 10 minutes.
- **SC-002**: After developer pushes a commit containing an architectural decision, a corresponding memory entry appears in the memory layer within 30 seconds.
- **SC-003**: When developer asks coding assistant a question requiring project context, the assistant queries memory and returns an answer with accurate citation within 5 seconds (excluding LLM text generation time).
- **SC-004**: When a PR with convention violations is opened, Review Agent posts a comment within 60 seconds.
- **SC-005**: After a new member is added to a project, they can access the memory layer within 10 seconds of owner confirmation.
- **SC-006**: Stale memory entries (code changed in contradiction) are flagged `needs_review` in the next periodic job run (at least once daily).
- **SC-007**: "Verify" action on a memory entry confirms integrity within 3 seconds.
- **SC-008**: Semantic search returns top 5 relevant memory entries within 500ms (p95).
- **SC-009**: Two different members querying the same question on the same project receive the same set of memory entry results (shared memory consistency).
- **SC-010**: When conflict is detected, system never auto-overwrites old entries — always preserves with `superseded` status and pointer to new entry.
- **SC-011**: Zero memory entries lost when a local cache is cleared — full recovery from canonical memory layer within 5 minutes for a project with 1000 entries.
- **SC-012**: Review Agent false positive rate (comments where developer disagrees and resolves without code change) stays below 30%.

---

## Assumptions

- Developers have Git-based workflows (Git is the primary event source; non-Git VCS is out of scope for v1).
- Coding assistants (Claude Code, Cursor, Copilot) support extensibility via tool calls, MCP, or plugin APIs that allow memory layer integration.
- A shared verifiable storage layer (e.g., decentralized storage or a team-accessible data store) is available for persisting memory entries with integrity proofs.
- AI reasoning for memory extraction and conflict detection uses LLM APIs (cost per extraction is acceptable for the target use case).
- Projects are small-to-medium size in v1: up to 1000 memory entries per project, up to 20 team members per project.
- Internet connectivity is required for memory layer reads/writes (offline-first is out of scope for v1).
- The Review Agent has API access to the Git hosting platform (GitHub/GitLab) for PR event subscription and commenting.
- Dashboard UI is out of scope for v1 MVP — initial interaction is through CLI and coding assistant integrations only.
- Encryption for private mode uses established standards (AES-256 or equivalent); key management details to be determined in implementation planning.
