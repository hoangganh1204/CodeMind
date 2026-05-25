import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ApiClient } from '../api-client.js';

const SearchSchema = {
  project_id: z.string().optional().describe('Project ID (auto-detected from config if omitted)'),
  query: z.string().min(1).describe('Natural language search query'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(20)
    .optional()
    .default(5)
    .describe('Maximum number of results (default 5)'),
};

export function registerSearchMemory(server: McpServer, client: ApiClient, defaultProjectId?: string): ReturnType<McpServer["tool"]> {
  return server.tool(
    'search_memory',
    'Search project memory entries semantically. Returns relevant knowledge entries with citations.',
    SearchSchema,
    async ({ project_id, query, limit }) => {
      const pid = project_id ?? defaultProjectId;
      if (!pid) return { content: [{ type: 'text', text: 'Error: project_id is required' }], isError: true };
      try {
        const entries = await client.searchMemory(pid, query, limit);
        if (entries.length === 0) {
          return {
            content: [{ type: 'text', text: 'No matching memory entries found.' }],
          };
        }
        const text = entries
          .map(
            (e, i) =>
              `[${i + 1}] **${e.title}** (${e.category}, confidence: ${(e.confidence * 100).toFixed(0)}%)\n` +
              `${e.summary}\n` +
              (e.related_files?.length ? `Files: ${e.related_files.join(', ')}\n` : '') +
              `ID: ${e.id}`
          )
          .join('\n\n');
        return { content: [{ type: 'text', text }] };
      } catch (err) {
        return {
          content: [{ type: 'text', text: `Error: ${(err as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
