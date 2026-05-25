// CRITICAL: Never use console.log in this file — it corrupts the stdio MCP protocol.
// Use console.error or Pino to stderr only.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ApiClient } from './api-client.js';
import { loadStdioConfig } from './config.js';
import { registerSearchMemory } from './tools/search-memory.js';
import { registerSaveMemory } from './tools/save-memory.js';
import { registerListMemory } from './tools/list-memory.js';
import { registerProjectOverview } from './tools/project-overview.js';

const SERVER_INFO = { name: 'codemind-mcp', version: '0.1.0' };

/**
 * Create and configure the McpServer with all 4 tools.
 * The caller is responsible for connecting a transport.
 */
export function createMcpServer(client: ApiClient, defaultProjectId?: string): McpServer {
  const server = new McpServer(SERVER_INFO);
  registerSearchMemory(server, client, defaultProjectId);
  registerSaveMemory(server, client, defaultProjectId);
  registerListMemory(server, client, defaultProjectId);
  registerProjectOverview(server, client, defaultProjectId);
  return server;
}

/**
 * Start the MCP server with stdio transport.
 * Config is read from .codemind/config.json in cwd.
 */
export async function startStdio(cwd?: string): Promise<void> {
  const config = loadStdioConfig(cwd);
  const client = new ApiClient({ baseUrl: config.api_url, token: config.jwt_token });
  const server = createMcpServer(client, config.project_id);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Do NOT log to stdout after this point — it corrupts stdio protocol
  console.error('[codemind-mcp] stdio transport connected');
}
