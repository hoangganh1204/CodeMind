# SDK Research: MemWal, MCP, Walrus

**Date**: 2026-05-21

---

## 1. MemWal SDK

### Package & Import

```bash
npm install @mysten-incubation/memwal
```

Three entry points:
- `@mysten-incubation/memwal` — default (relayer-managed embeddings/encryption)
- `@mysten-incubation/memwal/manual` — client-managed embeddings and local SEAL operations
- `@mysten-incubation/memwal/ai` — Vercel AI SDK middleware via `withMemWal`

### Initialization

```typescript
import { MemWal } from "@mysten-incubation/memwal";

const memwal = MemWal.create({
  key: "<ed25519-private-key-hex>",
  accountId: "<memwal-account-id>",        // from Sui on-chain account
  serverUrl: "https://relayer.memwal.ai",  // mainnet relayer
  namespace: "demo",                        // optional, defaults to "default"
});
```

Staging relayer: `https://relayer.staging.memwal.ai`

### Core API

| Operation | Method | Returns |
|-----------|--------|---------|
| Store (async) | `remember(text, namespace?)` | `{ job_id, status }` |
| Store (blocking) | `rememberAndWait(text, namespace?, opts?)` | `{ id, job_id, blob_id, owner, namespace }` |
| Store (bulk) | `rememberBulk(items)` | `{ job_ids[], total, status }` (max 20 items) |
| Search | `recall(query, limit?, namespace?)` | `{ results: [{blob_id, text, distance}], total }` |
| Analyze | `analyze(text, namespace?)` | `{ job_ids, facts: [{text, id, job_id}], fact_count }` |
| Restore index | `restore(namespace, limit?)` | `{ restored, skipped, total }` |
| Health check | `health()` | `{ status, version }` |
| Embed only | `embed(text)` | embedding vector |

### Account Management

```typescript
generateDelegateKey()      // creates new Ed25519 keypair
createAccount(opts)        // creates MemWalAccount on Sui chain
addDelegateKey(opts)       // grant delegate access
removeDelegateKey(opts)    // revoke delegate access
```

### Data Model

- Memories are encrypted via Sui SEAL before storage on Walrus
- Organized by **owner** (Sui account) + **namespace** (string partition)
- Content-addressed on Walrus (each memory has a `blob_id`)
- Recall uses cosine distance on relayer-managed embeddings

### Gotchas

- **Beta** — actively evolving, breaking changes possible
- `remember()` is async-only — use `rememberAndWait()` for synchronous confirmation
- `rememberBulk` capped at 20 items/request
- `recall` default limit is 10 results
- `restore()` needed to rebuild search index if out of sync with Walrus

### Impact on CodeMind Design

- **Use `rememberAndWait()`** for memory saves to ensure blob_id is available
- **Use `recall()`** for semantic search — MemWal handles embeddings server-side
- **Use namespace = project_id** to partition memories per project
- **Keep LanceDB as local fallback** — faster for local queries, resilient to relayer downtime
- **`analyze()` could replace our Reasoner** for simple fact extraction, but we need more control over categories/schemas → use Claude directly
- **Fallback to Walrus HTTP API** if MemWal relayer is down

---

## 2. MCP TypeScript SDK

### Package & Import

```bash
npm install @modelcontextprotocol/sdk zod@3
```

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
```

**Requires**: `"type": "module"` in package.json, TypeScript targeting ES2022, Node16 module resolution.

### Initialization

```typescript
const server = new McpServer({
  name: "codemind",
  version: "1.0.0",
});
```

### Three Primitives

1. **Tools** — Functions LLM can invoke (model-controlled)
2. **Resources** — Read-only data (application-controlled), addressed by URI
3. **Prompts** — Pre-built templates (user-controlled), invoked via slash commands

### Tool Registration

```typescript
server.registerTool(
  "search_memory",
  {
    description: "Search project memory",
    inputSchema: {
      query: z.string().describe("Natural language search query"),
      project_id: z.string().describe("Project ID"),
      limit: z.number().optional().default(5),
    },
  },
  async ({ query, project_id, limit }) => {
    const results = await memoryService.search(project_id, query, limit);
    return {
      content: [{ type: "text", text: JSON.stringify(results) }],
    };
  },
);
```

### Transport: Stdio

```typescript
const transport = new StdioServerTransport();
await server.connect(transport);
```

**CRITICAL**: Never use `console.log()` in stdio mode — it writes to stdout and corrupts the protocol. Use `console.error()` only.

### Transport: Streamable HTTP

- Uses HTTP POST for client→server messages
- Optional SSE for streaming responses
- Supports standard HTTP auth (bearer tokens, API keys)
- Multiple clients per server

### Lifecycle

1. Client sends `initialize` with protocol version + capabilities
2. Server responds with its capabilities
3. Client sends `notifications/initialized`
4. Normal operation: `tools/list`, `tools/call`, etc.

### Gotchas

- **Zod v3 required** (not v4)
- Must compile TypeScript before running
- Tool responses must follow `{ content: [{ type, text }] }` pattern
- Protocol is stateful — capabilities negotiated at init
- `console.log` in stdio = protocol corruption

### Impact on CodeMind Design

- MCP server package needs `"type": "module"` and ESM-first
- Use `console.error()` for all logging in MCP server
- Define 4 tools: `search_memory`, `save_memory`, `list_memory`, `project_overview`
- stdio transport for Claude Code/Claude Desktop
- Streamable HTTP transport for Cursor and remote clients
- Auth: stdio reads from local config file, HTTP uses JWT bearer token

---

## 3. Walrus Blob Storage

### TypeScript SDK

```bash
npm install @mysten/walrus @mysten/sui
```

```typescript
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { walrus } from '@mysten/walrus';

const client = new SuiGrpcClient({
  network: 'testnet',
  baseUrl: 'https://fullnode.testnet.sui.io:443',
}).$extend(walrus());
```

### Core Operations (TypeScript SDK)

```typescript
// Write blob
const { blobId } = await client.walrus.writeBlob({
  blob: new Uint8Array([...]),
  deletable: true,
  epochs: 3,
  signer: keypair,
});

// Read blob
const blob = await client.walrus.readBlob({ blobId });

// Higher-level file API
const file = WalrusFile.from({
  contents: new Uint8Array([...]),
  identifier: 'memory-entry.json',
});
await client.walrus.writeFiles({ files: [file], epochs: 3, signer: keypair });
```

### HTTP API (Fallback)

```bash
# Store via Publisher
curl -X PUT "$PUBLISHER/v1/blobs?epochs=5" --upload-file "file.json"

# Read via Aggregator
curl "$AGGREGATOR/v1/blobs/<blob-id>"
```

Testnet endpoints:
- Publisher: `https://publisher.walrus-testnet.walrus.space`
- Aggregator: `https://aggregator.walrus-testnet.walrus.space`

### Response Format (Write)

- New blob: `{ newlyCreated: { blob_id, size, encoding_type, cost } }`
- Already exists: `{ alreadyCertified: { blob_id, sui_event } }` — deduplication built-in

### Data Model

- **Content-addressed**: Same content = same blob ID (deterministic)
- **Two identifiers**: Blob ID (content hash, for retrieval) + Sui Object ID (on-chain management)
- **Erasure coding**: ~4.5x redundancy, tolerates 1/3 unavailable nodes (writes), 2/3 (reads)
- **Storage overhead**: ~5x raw data size

### Properties

- **Deletable** (default): Owner can delete anytime
- **Permanent**: Cannot be deleted by anyone
- **Epochs**: Storage duration (mandatory, max 53 epochs ≈ 2 years)

### Authentication

- Reads: **Permissionless** — anyone with blob ID can read
- Writes: Requires Sui keypair (signer) to pay for storage
- No API keys for HTTP API — publisher handles Sui transactions

### Gotchas

- **No native encryption** — plaintext by default. MemWal adds SEAL encryption on top.
- **Epoch-based expiry mandatory** — must specify storage duration
- **Reads are public** — encrypt before storing if privacy needed
- **Content deduplication** — storing identical content returns `alreadyCertified`
- Max 53 epochs (~2 years) storage duration

### Impact on CodeMind Design

- **MemWal is our primary interface** — handles encryption + embeddings + Walrus storage
- **Direct Walrus SDK is fallback only** — if MemWal relayer is down
- **Public visibility mode**: store plaintext on Walrus (via MemWal)
- **Private visibility mode**: encrypt via SEAL before storing (MemWal handles this)
- **Blob IDs are stable** — content-addressed deduplication means same entry = same blob ID
- **Storage cost**: need to specify epochs, budget for testnet tokens via faucet
