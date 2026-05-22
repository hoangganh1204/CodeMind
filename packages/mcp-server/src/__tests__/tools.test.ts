import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { MemoryEntry } from '@codemind/shared';
import type { ApiClient } from '../api-client.js';
import { registerSearchMemory } from '../tools/search-memory.js';
import { registerSaveMemory } from '../tools/save-memory.js';
import { registerListMemory } from '../tools/list-memory.js';
import { registerProjectOverview } from '../tools/project-overview.js';

// ── Helpers ────────────────────────────────────────────────────────────────

type ToolResult = {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
};

type RegisteredTool = ReturnType<McpServer['tool']>;

async function callHandler(
  tool: RegisteredTool,
  args: Record<string, unknown>
): Promise<ToolResult> {
  return (tool.handler as Function)(args as never, {} as never) as Promise<ToolResult>;
}

function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  const now = Date.now();
  return {
    id: 'entry-1',
    project_id: 'proj-1',
    title: 'Auth pattern',
    summary: 'JWT-based auth',
    category: 'convention',
    related_files: ['src/auth.ts'],
    tags: ['auth', 'jwt'],
    source: 'git_commit',
    confidence: 0.9,
    status: 'active',
    created_at: now,
    created_by: '0x' + 'a'.repeat(64),
    updated_at: now,
    updated_by: '0x' + 'a'.repeat(64),
    ...overrides,
  };
}

function makeClient(overrides: Partial<Record<keyof ApiClient, unknown>> = {}): ApiClient {
  return {
    searchMemory: vi.fn().mockResolvedValue([]),
    saveMemory: vi.fn().mockResolvedValue(makeEntry({ id: 'saved-1' })),
    listMemory: vi.fn().mockResolvedValue([]),
    getOverview: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as ApiClient;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('search_memory tool', () => {
  let client: ApiClient;
  let server: McpServer;
  let tool: RegisteredTool;

  beforeEach(() => {
    client = makeClient();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    tool = registerSearchMemory(server, client);
  });

  it('calls client.searchMemory with correct args', async () => {
    await callHandler(tool, { project_id: 'proj-1', query: 'auth', limit: 3 });
    expect(vi.mocked(client.searchMemory)).toHaveBeenCalledWith('proj-1', 'auth', 3);
  });

  it('returns "no results" message when empty', async () => {
    const result = await callHandler(tool, { project_id: 'proj-1', query: 'xyz', limit: 5 });
    expect(result.content[0].text).toContain('No matching');
  });

  it('formats results with title and summary', async () => {
    vi.mocked(client.searchMemory).mockResolvedValue([makeEntry()]);
    const result = await callHandler(tool, { project_id: 'proj-1', query: 'auth', limit: 5 });
    expect(result.content[0].text).toContain('Auth pattern');
    expect(result.content[0].text).toContain('JWT-based auth');
    expect(result.content[0].text).toContain('entry-1');
  });

  it('includes related_files in output', async () => {
    vi.mocked(client.searchMemory).mockResolvedValue([makeEntry()]);
    const result = await callHandler(tool, { project_id: 'proj-1', query: 'auth', limit: 5 });
    expect(result.content[0].text).toContain('src/auth.ts');
  });

  it('returns isError on API failure', async () => {
    vi.mocked(client.searchMemory).mockRejectedValue(new Error('Network error'));
    const result = await callHandler(tool, { project_id: 'proj-1', query: 'auth', limit: 5 });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Network error');
  });
});

describe('save_memory tool', () => {
  let client: ApiClient;
  let server: McpServer;
  let tool: RegisteredTool;

  const validArgs = {
    project_id: 'proj-1',
    title: 'Auth pattern',
    summary: 'JWT-based auth',
    category: 'convention' as const,
    tags: ['auth'],
    related_files: ['src/auth.ts'],
    confidence: 1.0,
  };

  beforeEach(() => {
    client = makeClient();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    tool = registerSaveMemory(server, client);
  });

  it('calls client.saveMemory with entry fields and source=manual', async () => {
    await callHandler(tool, validArgs);
    expect(vi.mocked(client.saveMemory)).toHaveBeenCalledWith(
      'proj-1',
      expect.objectContaining({ title: 'Auth pattern', source: 'manual' })
    );
  });

  it('returns success message with saved entry ID', async () => {
    const result = await callHandler(tool, validArgs);
    expect(result.content[0].text).toContain('saved-1');
    expect(result.isError).toBeFalsy();
  });

  it('returns isError on API failure', async () => {
    vi.mocked(client.saveMemory).mockRejectedValue(new Error('Forbidden'));
    const result = await callHandler(tool, validArgs);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Forbidden');
  });
});

describe('list_memory tool', () => {
  let client: ApiClient;
  let server: McpServer;
  let tool: RegisteredTool;

  beforeEach(() => {
    client = makeClient();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    tool = registerListMemory(server, client);
  });

  it('calls client.listMemory with correct args', async () => {
    await callHandler(tool, { project_id: 'proj-1', limit: 10, category: 'convention', offset: 0 });
    expect(vi.mocked(client.listMemory)).toHaveBeenCalledWith('proj-1', {
      limit: 10,
      category: 'convention',
      offset: 0,
    });
  });

  it('returns no entries message when empty', async () => {
    const result = await callHandler(tool, { project_id: 'proj-1', limit: 20, offset: 0 });
    expect(result.content[0].text).toContain('No memory entries found');
  });

  it('formats list with title and category', async () => {
    vi.mocked(client.listMemory).mockResolvedValue([makeEntry()]);
    const result = await callHandler(tool, { project_id: 'proj-1', limit: 20, offset: 0 });
    expect(result.content[0].text).toContain('Auth pattern');
    expect(result.content[0].text).toContain('convention');
  });

  it('returns isError on API failure', async () => {
    vi.mocked(client.listMemory).mockRejectedValue(new Error('Unauthorized'));
    const result = await callHandler(tool, { project_id: 'proj-1', limit: 20, offset: 0 });
    expect(result.isError).toBe(true);
  });
});

describe('project_overview tool', () => {
  let client: ApiClient;
  let server: McpServer;
  let tool: RegisteredTool;

  beforeEach(() => {
    client = makeClient();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    tool = registerProjectOverview(server, client);
  });

  it('calls client.getOverview with project_id', async () => {
    await callHandler(tool, { project_id: 'proj-1' });
    expect(vi.mocked(client.getOverview)).toHaveBeenCalledWith('proj-1');
  });

  it('returns no entries message when empty', async () => {
    const result = await callHandler(tool, { project_id: 'proj-1' });
    expect(result.content[0].text).toContain('No memory entries found');
  });

  it('groups entries by category', async () => {
    vi.mocked(client.getOverview).mockResolvedValue([
      makeEntry({ category: 'convention', title: 'Auth pattern' }),
      makeEntry({ id: 'entry-2', category: 'architectural_decision', title: 'Microservice arch' }),
    ]);
    const result = await callHandler(tool, { project_id: 'proj-1' });
    const text = result.content[0].text;
    expect(text).toContain('convention');
    expect(text).toContain('architectural decision');
    expect(text).toContain('Auth pattern');
    expect(text).toContain('Microservice arch');
  });

  it('shows entry count in header', async () => {
    vi.mocked(client.getOverview).mockResolvedValue([makeEntry(), makeEntry({ id: 'e2' })]);
    const result = await callHandler(tool, { project_id: 'proj-1' });
    expect(result.content[0].text).toContain('2 entries');
  });

  it('returns isError on API failure', async () => {
    vi.mocked(client.getOverview).mockRejectedValue(new Error('Unauthorized'));
    const result = await callHandler(tool, { project_id: 'proj-1' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Unauthorized');
  });
});
