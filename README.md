# CodeMind — AI Memory Agent for Codebases

> **Sui Overflow 2026 Submission** · Track: DeFi/Infrastructure · Built on Sui + Walrus

AI coding tools like Cursor and Claude Code are powerful — but they forget everything when you close the session. Every developer re-explains the same context. Every new team member re-discovers the same hard-won decisions. When a senior engineer leaves, their institutional knowledge disappears with them.

**CodeMind fixes this.** It is an autonomous AI agent that watches every `git commit`, extracts what matters — architectural decisions, bug root causes, security trade-offs, hidden constraints — and stores that knowledge permanently on **Walrus decentralized storage** with a **Sui on-chain proof**. Any AI tool in your team then queries this shared memory via MCP before touching your code.

---

## The Problem

```
Junior dev asks Cursor: "Why is the database pool capped at 7?"
Cursor reads the code: pool.max = 7    ← no explanation
Cursor answers: "I'm not sure, maybe try increasing it."
```

The answer exists in a commit from 6 months ago: *"cap pool at 7 — staging VPS is 512MB, higher values cause OOM kills during peak load."* But that knowledge never survived the session boundary.

**CodeMind makes that answer permanently queryable — by any AI, for any team member, forever.**

---

## What We Built

CodeMind is a full-stack system with five components:

| Component | What it does |
|---|---|
| **agent-core** | Fastify API server — receives commit events, runs AI extraction pipeline, stores to SQLite + Walrus |
| **mcp-server** | MCP stdio server — exposes `project_overview`, `search_memory`, `list_memory`, `save_memory` to any MCP-compatible AI |
| **dashboard** | Next.js web UI — browse memory entries, filter by category, inspect Walrus blob proofs |
| **memory-sdk** | Walrus/MemWal storage adapter — handles blob upload, retrieval, and on-chain anchoring |
| **CLI** (`codemind`) | Developer CLI — `init`, `remember`, `ask`, `status` — sets up all integrations in one command |

---

## How It Works

```
┌────────────────┐   git commit    ┌──────────────────────┐   Claude API   ┌─────────────┐
│  Developer     │ ──────────────▶ │    agent-core         │ ─────────────▶ │  AI Extract │
│  git commit    │                 │   (Fastify :3001)     │                │  + Classify │
└────────────────┘                 └──────────────────────┘                └─────────────┘
                                             │                                      │
                                             │                               structured entry
                                             ▼                                      ▼
┌────────────────┐   MCP query     ┌──────────────────────┐        ┌──────────────────────┐
│  Cursor /      │ ◀─────────────▶ │   mcp-server          │        │  Walrus (testnet)    │
│  Claude Code   │                 │   (stdio transport)   │        │  Permanent blob      │
│  Dashboard     │                 └──────────────────────┘        │  + MemWal index      │
└────────────────┘                             ▲                    └──────────────────────┘
                                               │                              ▲
                                      SQLite cache                   blob_id stored in
                                      (fast reads)                   SQLite per entry
```

### Step-by-step flow

1. Developer runs `git commit`
2. Git post-commit hook fires → sends diff to `agent-core`
3. Claude AI analyzes the diff — is it worth remembering? What category? Extract title, summary, details, trade-offs
4. Entries above the confidence threshold are stored:
   - **SQLite** — fast local cache for instant search
   - **Walrus** — permanent decentralized storage blob, returns a `blob_id`
5. The `blob_id` is anchored in the project's memory index via **MemWal** (built on Sui)
6. Any AI agent calls `project_overview` or `search_memory` via MCP → gets instant context before reading a single line of code

---

## Sui & Walrus Integration

CodeMind is built on Sui's decentralized storage stack as a core architectural requirement, not an afterthought.

### Walrus — Permanent Knowledge Storage

Every memory entry extracted from a commit is stored as a **Walrus blob** on testnet:

```typescript
// packages/memory-sdk/src/walrus.ts
const response = await memwal.store(JSON.stringify({
  title: entry.title,
  summary: entry.summary,
  details: entry.details,
  category: entry.category,
  confidence: entry.confidence,
  related_files: entry.related_files,
  tags: entry.tags,
}));
// Returns blob_id: "0x3f7a..." — permanent, content-addressed
```

This means:
- **Immutable history** — decisions can never be silently edited or deleted from the canonical store
- **Verifiable** — anyone can retrieve the original blob from Walrus and verify it matches the dashboard
- **Decentralized** — no single server owns the knowledge; the team's memory survives infrastructure failures

### MemWal — Sui-indexed Memory Namespace

MemWal provides a **Sui-based namespace** for organizing Walrus blobs per project. Each project has a `memwal_namespace` — a unique identifier on Sui that indexes all blob references:

```bash
# One-time setup: creates your MemWal account on Sui
SUI_PRIVATE_KEY=suiprivkey1... node scripts/setup-memwal.mjs
# → Registers your wallet on Sui
# → Creates a MemWal namespace (on-chain)
# → Returns MEMWAL_ACCOUNT_ID and MEMWAL_DELEGATE_KEY
```

### Sui Wallet Authentication

The dashboard and CLI authenticate users via **Sui wallet signature** — no passwords, no OAuth:

```
POST /api/v1/auth/nonce  → returns challenge message
User signs with Sui keypair (Ed25519)
POST /api/v1/auth/verify → returns JWT
```

This means every project member is identified by their Sui wallet address. Access control, audit logs, and memory ownership are all tied to on-chain identity.

### Dashboard Walrus Proof

Every memory entry in the dashboard shows its **Walrus blob ID** — a direct link to the immutable storage proof:

```
blob_id: 0x3f7a9c2b1e...
→ https://walruscan.com/testnet/blob/0x3f7a9c2b1e...
```

---

## Demo

> **Try it yourself:** Run `codemind init` in any project with 10+ commits and ask your AI tool:
> *"Before reading any files, give me an overview of the key architectural decisions in this codebase."*

### Example — ecommerce API with 51 commits

After running CodeMind on a demo ecommerce project, ask:

```
"What bcrypt cost factor is used and why wasn't a higher value chosen?"
```

**Without CodeMind:** The AI opens `auth.ts`, finds `bcrypt.hash(password, 12)`, guesses "probably for security."

**With CodeMind:** The AI calls `search_memory("bcrypt cost factor")` first:
```
[Codemind] project_overview called
[Codemind] search_memory: "bcrypt cost factor"
→ "Cost factor 12 chosen after load testing: cost 14 caused p99 login latency
   of 4.2s on the t2.micro benchmark instance. Cost 12 stays under 800ms while
   remaining brute-force resistant for the threat model (single VPS, no GPU)."
```

The AI answers correctly without opening a single file.

---

## Quick Start

### Prerequisites

- Node.js >= 20
- pnpm >= 9
- Claude API key ([get one](https://console.anthropic.com))
- MemWal account (setup below)

### 1. Clone & Install

```bash
git clone https://github.com/your-org/codemind
cd CodeMind
pnpm install
```

### 2. Set Up MemWal (Sui + Walrus)

Generate or use an existing Sui wallet private key, then create your MemWal account:

```bash
# Creates MemWal namespace on Sui testnet
SUI_PRIVATE_KEY=suiprivkey1... node scripts/setup-memwal.mjs
```

This outputs your `MEMWAL_ACCOUNT_ID` and `MEMWAL_DELEGATE_KEY` — save these for the next step.

### 3. Configure Environment

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | Claude API key for AI extraction |
| `JWT_SECRET` | Yes | Random string >= 32 chars |
| `MEMWAL_DELEGATE_KEY` | Yes | From MemWal setup (Sui delegate keypair) |
| `MEMWAL_ACCOUNT_ID` | Yes | From MemWal setup (0x...) |
| `GITHUB_WEBHOOK_SECRET` | Optional | HMAC secret for GitHub webhook |
| `GITHUB_TOKEN` | Optional | GitHub PAT for fetching PR diffs |
| `PORT` | Optional | Default: 3001 |
| `CONFIDENCE_THRESHOLD` | Optional | Default: 0.7 — AI entries below this score are discarded |

### 4. Start the Server

```bash
pnpm build

# API server
env $(cat .env | grep -v '^#' | xargs) node packages/agent-core/dist/main.js
# → http://localhost:3001

# Dashboard (optional)
cd packages/dashboard && pnpm dev
# → http://localhost:3000
```

### 5. Connect Your Project

```bash
# Install CLI
npm install -g codemind

# Initialize in your project
cd /path/to/your-project
codemind init
```

`codemind init` asks for your API URL and wallet key, then automatically:

- Creates `.codemind/config.json`
- Installs `post-commit` git hook — every commit is analyzed automatically
- Writes `.claude/settings.json` — Claude Code CLI integration
- Registers MCP in `~/.claude.json` — Claude Code VS Code extension
- Writes `~/.cursor/mcp.json` — Cursor integration
- Writes `.cursor/rules/codemind.mdc` — Cursor always reads memory before answering
- Writes `.claude/CLAUDE.md` — Claude Code reads memory before answering

From this point, every `git commit` feeds CodeMind automatically:

```bash
$ git commit -m "fix: cap SQLite pool at 7 to avoid OOM on 512MB VPS"
[main abc1234] fix: cap SQLite pool at 7 to avoid OOM on 512MB VPS
[codemind] commit captured → extracting knowledge...
```

---

## AI Agent Integration

### Cursor

After `codemind init`, Cursor Agent automatically calls CodeMind memory before answering questions. Switch to **Agent mode** (not Ask mode) — MCP tools only work in Agent mode.

Verify it's working: **Cursor Settings → Tools & MCPs** → `codemind` should show a green dot with 4 tools.

### Claude Code (VS Code Extension)

After `codemind init`, the extension is registered globally via `~/.claude.json`.

Open the MCP servers panel → confirm `codemind` shows **Connected**.

### Claude Code (CLI)

```bash
cd /path/to/your-project
claude   # .claude/settings.json is picked up automatically
```

### Verifying It Works

Ask your AI a question whose answer only exists in commit history, not in source code:

```
User: "Why is the connection pool capped at 7?"

Agent: [calls project_overview]
       [calls search_memory "connection pool"]
→ "The pool is capped at 7 connections to avoid WAL checkpoint
   contention and OOM kills on the 512MB staging VPS."
```

If the agent calls `project_overview` or `search_memory` and returns the correct answer — CodeMind is working.

---

## MCP Tools

| Tool | Description |
|---|---|
| `project_overview` | Top 20 most important entries grouped by category. Call this first when starting a new session. |
| `search_memory` | Semantic search over all memory entries. Use for specific questions about auth, patterns, security decisions. |
| `list_memory` | Paginated list with optional category filter. |
| `save_memory` | Save a new insight from the agent mid-session. |

All tools auto-detect `project_id` from `.codemind/config.json` — no manual configuration needed.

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

# Re-register MCP without full init (useful after reinstall)
codemind mcp-install
codemind mcp-install --cursor-only
codemind mcp-install --claude-only
```

Memory categories: `architectural_decision` · `convention` · `domain_knowledge` · `bug_fix` · `tech_debt` · `security_note` · `performance_note`

---

## Dashboard

Open `http://localhost:3000` to browse memory entries visually.

Features:
- **Category filter** — view only architectural decisions, security notes, bug fixes, etc.
- **Search** — full-text search across all entries
- **Pagination** — handles hundreds of entries per project
- **Memory detail** — full markdown explanation, related files, tags, confidence score
- **Walrus proof** — direct blob ID link to Walrus scan
- **Stale memory** — entries flagged as potentially outdated, with one-click approve/reject
- **Audit log** — full history of who saved or changed what
- **Settings** — adjust confidence threshold, start/stop agent, manage members

Authentication is via Sui wallet — connect your wallet, sign a message, and you're in.

---

## GitHub Webhook

For teams using GitHub, add the webhook URL from Project Settings to automatically capture commits and PRs without needing the git hook:

```
https://your-server/api/v1/webhooks/github?project_id=<id>
```

Set Content Type: `application/json` and enable **push** and **pull_request** events.

---

## Project Structure

```
CodeMind/
├── packages/
│   ├── agent-core/       # Fastify API + AI pipeline + background jobs
│   │   ├── src/routes/   # Projects, members, memory, webhooks, auth
│   │   ├── src/services/ # AI extraction (Claude), Walrus storage
│   │   └── src/jobs/     # Background processing queue
│   ├── dashboard/        # Next.js 14 web UI (App Router)
│   ├── mcp-server/       # MCP stdio server (Cursor + Claude Code)
│   ├── memory-sdk/       # Walrus/MemWal storage adapter
│   ├── pr-review-agent/  # AI PR review worker
│   └── shared/           # Types, env schema, logger, categories
├── apps/
│   └── cli/              # codemind CLI (npm install -g codemind)
├── scripts/
│   └── setup-memwal.mjs  # One-time MemWal account setup on Sui
└── data/
    └── codemind.db       # SQLite local cache
```

---

## Why Decentralized Storage Matters for Institutional Knowledge

Traditional knowledge bases (Confluence, Notion, READMEs) have three failure modes:

1. **Rot** — documentation drifts from the code and becomes misleading
2. **Loss** — knowledge lives in someone's head or a private Slack thread
3. **Control** — a company can shut down or paywalled the knowledge

CodeMind stores knowledge on **Walrus** because:

- **Immutable blobs** — the original decision, as captured, is permanent. No one can silently rewrite history.
- **Content-addressed** — the `blob_id` is a cryptographic commitment to the content
- **Decentralized** — survives infrastructure changes, company pivots, or server failures
- **Verifiable** — any team member can independently verify that what the dashboard shows matches what's on Walrus

This is the same principle behind on-chain smart contract deployment — you trust the code because it's immutable and verifiable. CodeMind applies that to institutional knowledge.

---

## Future Vision

- **On-chain memory NFTs** — mint significant architectural decisions as Sui objects, transferable between teams
- **Cross-project memory sharing** — public projects can share memory entries; teams can subscribe to relevant external knowledge
- **Walrus Sites integration** — host the CodeMind dashboard entirely on Walrus Sites, fully decentralized
- **zkLogin** — allow any developer to authenticate with Google/GitHub via Sui zkLogin, no wallet required
- **PR review agent** — automatically review PRs against stored conventions and flag violations before merge
- **Memory staking** — teams stake SUI to vouch for critical memory entries, creating economic incentives for accuracy

---

## Tech Stack

| Layer | Technology |
|---|---|
| Decentralized storage | **Walrus** (testnet) via **MemWal** |
| On-chain identity | **Sui** (Ed25519 wallet auth) |
| AI extraction | **Claude 3.5 Sonnet** (Anthropic) |
| API server | **Fastify** + TypeScript |
| Dashboard | **Next.js 14** (App Router) + Tailwind CSS |
| MCP transport | **stdio** (Model Context Protocol) |
| Local cache | **SQLite** (better-sqlite3) |
| CLI | **Commander.js** + npm global install |

---

## Health Check

```bash
curl http://localhost:3001/health
# {"status":"ok","ts":1234567890}
```

---

## License

MIT
