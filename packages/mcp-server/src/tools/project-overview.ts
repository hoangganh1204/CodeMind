import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ApiClient } from '../api-client.js';

const OverviewSchema = {
  project_id: z.string().describe('Project ID to get an overview for'),
};

export function registerProjectOverview(server: McpServer, client: ApiClient): ReturnType<McpServer["tool"]> {
  return server.tool(
    'project_overview',
    'Get the top 20 most important memory entries for a project, sorted by recency. Useful for onboarding and context switching.',
    OverviewSchema,
    async ({ project_id }) => {
      try {
        const entries = await client.getOverview(project_id);
        if (entries.length === 0) {
          return {
            content: [{ type: 'text', text: 'No memory entries found for this project.' }],
          };
        }
        const byCategory = entries.reduce<Record<string, typeof entries>>((acc, e) => {
          (acc[e.category] ??= []).push(e);
          return acc;
        }, {});

        const sections = Object.entries(byCategory)
          .map(([cat, items]) => {
            const header = `## ${cat.replace(/_/g, ' ')}`;
            const body = items
              .map((e) => `- **${e.title}**: ${e.summary} [ID: ${e.id}]`)
              .join('\n');
            return `${header}\n${body}`;
          })
          .join('\n\n');

        return {
          content: [
            {
              type: 'text',
              text: `# Project Overview (${entries.length} entries)\n\n${sections}`,
            },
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
