# CodeMind

Autonomous Memory Agent for Codebases — captures, stores, and queries institutional knowledge from commits, PRs, and manual notes. Backed by [Walrus](https://walrus.xyz) decentralized storage via [MemWal](https://memwal.ai).

AI agents like Cursor and Claude Code forget everything between sessions. CodeMind gives them persistent memory: every commit is analyzed, key decisions are extracted, and agents can query this knowledge via MCP before touching your code.

## How It Works

```
┌──────────────┐    commit/PR     ┌─────────────────┐    AI classify    ┌──────────────┐
│  Git Hook /  │ ──────────────▶ │   agent-core     │ ────────────────▶ │  Claude API  │
│  GitHub WH   │                 │  (Fastify :3001) │                   │              │
└──────────────┘                 └─────────────────┘                   └──────────────┘
                                         │                                      │
                                    save entry                            extract knowledge
                                         ▼                                      ▼
┌──────────────┐    search/save   ┌─────────────────┐              ┌──────────────────┐
│  Cursor /    │ ◀─────────────▶ │  SQLite cache    │              │  Walrus / MemWal │
│  Claude Code │                 │  + MemWal store  │◀─────────────│  (decentralized) │
│  Dashboard   │                 └─────────────────┘              └──────────────────┘
└──────────────┘
         ▲
         │  MCP tools: search_memory · project_overview · save_memory · list_memory
```

**Flow:** `git commit` → git hook → agent-core extracts knowledge with Claude AI → saved to SQLite + Walrus → AI agents query via MCP.

---

## Prerequisites

- Node.js >= 20
- pnpm >= 9
- Claude API key (for AI extraction)
- MemWal account (for decentralized storage — see Setup)

---

## Server Setup

### 1. Clone & Install

```bash
git clone <repo>
cd CodeMind
pnpm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env and fill in required values
```

Required variables:

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `GITHUB_WEBHOOK_SECRET` | Random secret for webhook HMAC |
| `JWT_SECRET` | Random string >= 32 chars |
| `MEMWAL_DELEGATE_KEY` | MemWal delegate private key |
| `MEMWAL_ACCOUNT_ID` | MemWal account ID (0x...) |

Optional:

| Variable | Default | Description |
|---|---|---|
| `GITHUB_TOKEN` | — | GitHub PAT for fetching commit diffs |
| `PORT` | 3001 | Backend API port |
| `CONFIDENCE_THRESHOLD` | 0.7 | Min confidence to save an AI-extracted entry |
| `SQLITE_PATH` | ./data/codemind.db | Local cache DB path |

To create a MemWal account:
```bash
SUI_PRIVATE_KEY=suiprivkey1... node scripts/setup-memwal.mjs
```

### 3. Build & Start

```bash
pnpm build

# Start API server
env $(cat .env | grep -v '^#' | xargs) node packages/agent-core/dist/main.js
# → http://localhost:3001

# Start Dashboard (optional)
cd packages/dashboard && pnpm dev
# → http://localhost:3000
```

---

## Using CodeMind in Your Project

### Step 1 — Install the CLI

```bash
npm install -g codemind
```

### Step 2 — Initialize in your repo

```bash
cd /path/to/your-project
codemind init
```

`init` will interactively ask for your API URL and wallet key, then automatically:

- Create `.codemind/config.json` with project credentials
- Install a `post-commit` git hook — every commit is analyzed
- Write `.claude/settings.json` — Claude Code CLI integration
- Register MCP in `~/.claude.json` — Claude Code VS Code extension
- Write `~/.cursor/mcp.json` — Cursor integration
- Write `.cursor/rules/codemind.mdc` — Cursor agent always reads memory first
- Write `.claude/CLAUDE.md` — Claude Code reads memory first

### Step 3 — Start committing

From this point, every `git commit` automatically sends the diff to CodeMind:

```
$ git commit -m "fix: cap SQLite pool at 7 to avoid OOM on 512MB VPS"
[main abc1234] fix: cap SQLite pool at 7 to avoid OOM on 512MB VPS
[codemind] commit captured
```

CodeMind analyzes the commit with AI and extracts what matters (decisions, bugs fixed, trade-offs). Trivial commits (formatting, typos) are skipped automatically.

---

## AI Agent Integration

### Cursor

After `codemind init`, Cursor Agent automatically reads CodeMind memory before answering questions.

**Switch to Agent mode** (not Ask mode) — MCP tools only work in Agent mode.

To verify it's working: open Cursor Settings → Tools & MCPs — you should see `codemind` with a green dot and 4 tools.

### Claude Code (VS Code Extension)

After `codemind init`, the extension is registered globally via `~/.claude.json`.

Open the MCP servers panel in Claude Code and confirm `codemind` shows **Connected**.

### Claude Code (CLI / Terminal)

```bash
cd /path/to/your-project
claude
```

The CLI reads `.claude/settings.json` from the project root automatically.

### Verifying MCP Works

Ask your AI agent a question that only exists in CodeMind memory (not in source code). If the agent calls `project_overview` or `search_memory` before answering, and returns the correct answer — it's reading from CodeMind.

Example agent behavior when working correctly:

```
User: "Why is the connection pool capped at 7?"

Agent: [calls project_overview] → [calls search_memory "connection pool limit"]
→ "The pool is capped at 7 concurrent connections to avoid WAL checkpoint
   contention and OOM kills on the 512MB staging VPS."
```

---

## CLI Reference

```bash
# Initialize project and install all integrations
codemind init

# Check connection and memory stats
codemind status

# Save a knowledge note manually
codemind remember "Use snake_case for all DB columns — legacy migration constraint"
codemind remember "lr_bps must be multiplied by 1e4 to avoid float precision loss" --category domain_knowledge

# Search memory
codemind ask "why snake_case?"
codemind ask "auth middleware"

# Save with full options
codemind save \
  --title "Auth middleware order matters" \
  --summary "JWT verify must run before role check or 500 on missing wallet" \
  --category convention \
  --files "src/middleware/auth.ts" \
  --tags "auth,middleware,order"

# Re-register MCP without full init
codemind mcp-install
codemind mcp-install --cursor-only
codemind mcp-install --claude-only
```

Available categories: `architectural_decision` · `convention` · `domain_knowledge` · `bug_fix` · `tech_debt` · `security_note` · `performance_note`

---

## Dashboard

Open `http://localhost:3000` to browse memory entries, filter by category, and inspect full details including Walrus storage proofs.

Each memory entry shows:
- **TL;DR** — one-line summary
- **Details** — full markdown explanation with context and trade-offs
- **Walrus blob ID** — decentralized storage proof, viewable on [Walrus Scan](https://walruscan.com/testnet/blob/)

---

## MCP Tools

When connected via MCP, AI agents have access to 4 tools:

| Tool | Description |
|---|---|
| `project_overview` | Top 20 most important entries, grouped by category. Call this first when starting a new session. |
| `search_memory` | Semantic search over all entries. Use for specific questions about auth, patterns, bugs, etc. |
| `list_memory` | List entries with optional category filter and pagination. |
| `save_memory` | Save a new knowledge entry from the agent. |

All tools auto-detect `project_id` from the config file — no manual configuration needed.

---

## API Reference

Base URL: `http://localhost:3001`

### Auth

```bash
POST /api/v1/auth/nonce   {"wallet": "0x..."}
POST /api/v1/auth/verify  {"wallet": "0x...", "signature": "..."}
```

### Projects

```bash
POST   /api/v1/projects
GET    /api/v1/projects
GET    /api/v1/projects/:id
PATCH  /api/v1/projects/:id
DELETE /api/v1/projects/:id

POST   /api/v1/projects/:id/members
PATCH  /api/v1/projects/:id/members/:wallet
DELETE /api/v1/projects/:id/members/:wallet

GET    /api/v1/projects/:id/config
PATCH  /api/v1/projects/:id/config
GET    /api/v1/projects/:id/audit
```

### Memory

```bash
POST /api/v1/projects/:id/memory
GET  /api/v1/projects/:id/memory           # ?status=active&category=convention
GET  /api/v1/projects/:id/memory/:entryId
PATCH /api/v1/projects/:id/memory/:entryId
POST /api/v1/projects/:id/memory/search    {"query":"...","limit":5}
```

### Webhooks

```bash
POST /api/v1/webhooks/github/:projectId   # GitHub (requires X-Hub-Signature-256)
POST /api/v1/webhooks/local/:projectId    # Local git hook
```

---

## Project Structure

```
CodeMind/
├── packages/
│   ├── agent-core/      # Fastify API + AI pipeline + background jobs
│   ├── dashboard/       # Next.js web UI
│   ├── mcp-server/      # MCP stdio server (Cursor + Claude Code)
│   ├── memory-sdk/      # Walrus/MemWal storage adapter
│   ├── pr-review-agent/ # AI PR review worker
│   └── shared/          # Types, env schema, logger
├── apps/
│   └── cli/             # codemind CLI (npm install -g codemind)
├── scripts/
│   └── setup-memwal.mjs # One-time MemWal account setup
└── data/
    └── codemind.db      # SQLite local cache
```

---

## Health Check

```bash
curl http://localhost:3001/health
# {"status":"ok","ts":1234567890}
```
