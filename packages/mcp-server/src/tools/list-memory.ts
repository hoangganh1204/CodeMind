import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ApiClient } from '../api-client.js';

const CATEGORIES = [
  'architectural_decision',
  'convention',
  'domain_knowledge',
  'bug_fix',
  'tech_debt',
  'security_note',
  'performance_note',
] as const;

const ListSchema = {
  project_id: z.string().optional().describe('Project ID (auto-detected from config if omitted)'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(20)
    .describe('Maximum number of entries to return (default 20)'),
  category: z
    .enum(CATEGORIES)
    .optional()
    .describe('Filter by category (optional)'),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe('Pagination offset (default 0)'),
};

export function registerListMemory(server: McpServer, client: ApiClient, defaultProjectId?: string): ReturnType<McpServer["tool"]> {
  return server.tool(
    'list_memory',
    'List memory entries for a project with optional category filter and pagination.',
    ListSchema,
    async ({ project_id, limit, category, offset }) => {
      const pid = project_id ?? defaultProjectId;
      if (!pid) return { content: [{ type: 'text', text: 'Error: project_id is required' }], isError: true };
      try {
        const entries = await client.listMemory(pid, { limit, category, offset });
        if (entries.length === 0) {
          return { content: [{ type: 'text', text: 'No memory entries found.' }] };
        }
        const text = entries
          .map(
            (e, i) =>
              `[${offset + i + 1}] ${e.title} (${e.category}) [${e.status}]\n  ${e.summary}`
          )
          .join('\n');
        return {
          content: [
            { type: 'text', text: `Found ${entries.length} entries:\n\n${text}` },
          ],
        };
      } catch (err) {
        return {
          content: [{ type: 'text', text: `Error: ${(err as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
