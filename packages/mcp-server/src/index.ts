// Phase 3 (T053a, T054): MCP server bootstrap
// CRITICAL: Never use console.log — corrupts stdio protocol. Use console.error or Pino stderr only.
// NOTE: ESM package — use .js extensions in all relative imports
export { ApiClient } from './api-client.js';
export { loadStdioConfig } from './config.js';
export { createMcpServer, startStdio } from './server.js';
