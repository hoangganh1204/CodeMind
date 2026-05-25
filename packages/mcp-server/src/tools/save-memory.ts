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

const SaveSchema = {
  project_id: z.string().optional().describe('Project ID (auto-detected from config if omitted)'),
  title: z.string().max(80).describe('Concise title (max 80 chars)'),
  summary: z.string().max(280).describe('Key insight in plain language (max 280 chars)'),
  category: z
    .enum(CATEGORIES)
    .describe('Memory category (architectural_decision | convention | domain_knowledge | ...)'),
  tags: z.array(z.string()).describe('3-7 lowercase kebab-case tags'),
  related_files: z.array(z.string()).describe('Relevant file paths'),
  details: z
    .string()
    .max(5000)
    .optional()
    .describe('Full explanation with context and rationale (max 5000 chars)'),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .default(1.0)
    .describe('Confidence score 0.0-1.0 (default 1.0 for manual entries)'),
};

export function registerSaveMemory(server: McpServer, client: ApiClient, defaultProjectId?: string): ReturnType<McpServer["tool"]> {
  return server.tool(
    'save_memory',
    'Save a new knowledge entry to project memory. Use for architectural decisions, conventions, domain knowledge, etc.',
    SaveSchema,
    async ({ project_id, ...entryFields }) => {
      const pid = project_id ?? defaultProjectId;
      if (!pid) return { content: [{ type: 'text', text: 'Error: project_id is required' }], isError: true };
      try {
        const saved = await client.saveMemory(pid, {
          ...entryFields,
          source: 'manual',
        });
        return {
          content: [
            {
              type: 'text',
              text: `Memory entry saved successfully.\nID: ${saved.id}\nTitle: ${saved.title}`,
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
