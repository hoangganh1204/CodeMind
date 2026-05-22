# CodeMind

Autonomous Memory Agent for Codebases — captures, stores, and queries institutional knowledge from commits, PRs, and manual notes. Backed by [Walrus](https://walrus.xyz) decentralized storage via [MemWal](https://memwal.ai).

## Architecture

```
┌──────────────┐    commit/PR     ┌─────────────────┐    AI classify    ┌──────────────┐
│  Git Hook /  │ ──────────────▶ │   agent-core     │ ────────────────▶ │  DeepSeek    │
│  GitHub WH   │                 │  (Fastify :3001) │                   │  API         │
└──────────────┘                 └─────────────────┘                   └──────────────┘
                                         │                                      │
                                    save entry                            extract knowledge
                                         ▼                                      ▼
┌──────────────┐    search/save   ┌─────────────────┐              ┌──────────────────┐
│  CLI /       │ ◀─────────────▶ │  SQLite cache    │              │  Walrus / MemWal │
│  MCP Server  │                 │  + MemWal store  │◀─────────────│  (decentralized) │
│  Dashboard   │                 └─────────────────┘              └──────────────────┘
└──────────────┘
```

## Prerequisites

- Node.js >= 20
- pnpm >= 9
- DeepSeek API key
- MemWal account (see Setup)

## Quick Start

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
| `DEEPSEEK_API_KEY` | DeepSeek API key (sk-...) |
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

### 3. Build

```bash
pnpm build
```

### 4. Start Backend API

```bash
env $(cat .env | grep -v '^#' | xargs) node packages/agent-core/dist/main.js
# Server listening at http://localhost:3001
# agent-loop: started
```

### 5. Start Dashboard (optional)

```bash
cd packages/dashboard
pnpm dev
# Dashboard at http://localhost:3000
```

## CLI Usage

### Setup in a repo

```bash
# Inside the git repo you want to monitor
node /path/to/CodeMind/apps/cli/dist/index.js init
```

Prompts for:
- API URL (default: `http://localhost:3001`)
- Create new project or use existing project ID
- JWT token (optional for local use)

Automatically installs a `post-commit` git hook that sends every commit to CodeMind.

### Commands

```bash
# Check project status and memory stats
codemind status

# Save a knowledge note manually
codemind remember "Use snake_case for all DB columns — legacy migration constraint"
codemind remember "lr_bps must be multiplied by 1e4 to avoid float precision loss" -c domain_knowledge

# Search memory
codemind ask "why snake_case?"
codemind ask "pricing precision"

# Save with full options
codemind save \
  --title "Auth middleware order matters" \
  --summary "JWT verify must run before role check or 500 on missing wallet" \
  --category convention \
  --files "src/middleware/auth.ts" \
  --tags "auth,middleware,order"

# Full-text + tag search
codemind search "auth middleware"
```

Available categories: `architectural_decision` · `convention` · `domain_knowledge` · `bug_fix` · `tech_debt` · `security_note` · `performance_note`

### Git Hook (auto-installed by `codemind init`)

After `init`, every `git commit` automatically sends the commit to CodeMind:

```
[codemind] commit captured
```

The agent classifies the commit with AI — if it's significant, knowledge is extracted and saved to memory.

## API Reference

Base URL: `http://localhost:3001`

### Auth

```bash
# 1. Get nonce
POST /api/v1/auth/nonce
{"wallet": "0x..."}

# 2. Verify signature → JWT
POST /api/v1/auth/verify
{"wallet": "0x...", "signature": "..."}
```

### Projects

```bash
POST   /api/v1/projects              # Create project
GET    /api/v1/projects              # List projects
GET    /api/v1/projects/:id          # Get project
PATCH  /api/v1/projects/:id          # Update project
DELETE /api/v1/projects/:id          # Soft-delete

POST   /api/v1/projects/:id/members  # Add member
PATCH  /api/v1/projects/:id/members/:wallet  # Change role
DELETE /api/v1/projects/:id/members/:wallet  # Remove member

GET    /api/v1/projects/:id/config   # Get agent config
PATCH  /api/v1/projects/:id/config   # Update (confidence_threshold, observation_status)
GET    /api/v1/projects/:id/audit    # Audit log
```

### Memory

```bash
POST /api/v1/projects/:id/memory           # Save entry
GET  /api/v1/projects/:id/memory           # List entries (?status=active&category=convention)
GET  /api/v1/projects/:id/memory/:entryId  # Get entry
PATCH /api/v1/projects/:id/memory/:entryId # Update status
POST /api/v1/projects/:id/memory/search    # Semantic search {"query":"...","limit":5}
```

### Webhooks

```bash
# GitHub webhook (requires X-Hub-Signature-256 HMAC)
POST /api/v1/webhooks/github/:projectId

# Local git hook (no HMAC, for local development)
POST /api/v1/webhooks/local/:projectId
```

## MCP Server (Claude Code Integration)

Connect CodeMind memory to Claude Code:

```bash
# Start MCP server (stdio transport)
node packages/mcp-server/dist/main.js
```

Add to Claude Desktop config (`~/.config/claude/claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "codemind": {
      "command": "node",
      "args": ["/path/to/CodeMind/packages/mcp-server/dist/main.js"],
      "cwd": "/path/to/your-project"
    }
  }
}
```

Requires `.codemind/config.json` in the project directory (created by `codemind init`).

MCP tools available to Claude:
- `search_memory` — semantic search
- `save_memory` — save a knowledge entry
- `list_memory` — list recent entries
- `project_overview` — summary of project knowledge

## Health Check

```bash
curl http://localhost:3001/health
# {"status":"ok","ts":1234567890}
```

## Project Structure

```
CodeMind/
├── packages/
│   ├── agent-core/      # Fastify API + AI pipeline + background jobs
│   ├── dashboard/       # Next.js web UI
│   ├── mcp-server/      # MCP stdio server for Claude Code
│   ├── memory-sdk/      # Walrus/MemWal storage adapter
│   ├── pr-review-agent/ # AI PR review worker
│   └── shared/          # Types, env schema, logger
├── apps/
│   └── cli/             # codemind CLI
├── scripts/
│   └── setup-memwal.mjs # One-time MemWal account setup
└── data/
    └── codemind.db      # SQLite local cache
```
