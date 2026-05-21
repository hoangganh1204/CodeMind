import { describe, it, expect, vi, beforeEach } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { ClaudeClient } from '../infrastructure/claude-client';
import type { Logger } from '@codemind/shared';
import type { MemoryEntry } from '@codemind/shared';

// Hoist the mock so it replaces the SDK before any imports execute
vi.mock('@anthropic-ai/sdk');

const mockCreate = vi.fn();

const mockLogger: Logger = {
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
} as unknown as Logger;

function makeMessage(jsonPayload: unknown): Anthropic.Message {
  return {
    id: 'msg-test',
    type: 'message',
    role: 'assistant',
    model: 'test',
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [{ type: 'text', text: JSON.stringify(jsonPayload) }],
    usage: { input_tokens: 50, output_tokens: 20 },
  } as unknown as Anthropic.Message;
}

function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: 'entry-1',
    project_id: 'proj-1',
    title: 'Scale lr_bps x1e4 for smart contract precision',
    summary: 'lr_bps must be multiplied by 1e4 to match uint64 precision',
    category: 'convention',
    related_files: ['src/utils/pricing.ts'],
    tags: ['bps-scaling', 'smart-contract'],
    source: 'git_commit',
    confidence: 0.92,
    status: 'active',
    created_at: 1716307200000,
    created_by: '0xabc',
    updated_at: 1716307200000,
    updated_by: '0xabc',
    ...overrides,
  };
}

describe('ClaudeClient', () => {
  let client: ClaudeClient;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(Anthropic).mockImplementation(
      () => ({ messages: { create: mockCreate } }) as unknown as Anthropic
    );
    client = new ClaudeClient(mockLogger, { apiKey: 'test-key', maxRetries: 0 });
  });

  describe('classify()', () => {
    it('returns classification result from Haiku', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isSignificant: true, category: 'convention', confidence: 0.92 })
      );

      const result = await client.classify(
        'Use lr_bps * 1e4 for smart contract precision',
        'diff --git a/src/utils/pricing.ts\n+const scaled = lr_bps * 1e4;'
      );

      expect(result.isSignificant).toBe(true);
      expect(result.category).toBe('convention');
      expect(result.confidence).toBeCloseTo(0.92);
    });

    it('logs token usage without leaking content', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isSignificant: false, category: 'convention', confidence: 0.1 })
      );

      await client.classify('fix typo', '');

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'classify', inputTokens: 50, outputTokens: 20 }),
        'claude-client token usage'
      );
    });

    it('uses the Haiku model', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isSignificant: false, category: 'convention', confidence: 0.1 })
      );
      await client.classify('msg', 'diff');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-haiku-4-5' })
      );
    });

    it('truncates very large diffs to 8000 chars', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isSignificant: true, category: 'bug_fix', confidence: 0.8 })
      );
      const largeDiff = 'x'.repeat(20_000);
      await client.classify('msg', largeDiff);

      const calledContent: string = mockCreate.mock.calls[0][0].messages[0].content;
      expect(calledContent.length).toBeLessThan(20_000);
    });

    it('handles JSON wrapped in markdown code fences', async () => {
      const message = {
        ...makeMessage({}),
        content: [{ type: 'text', text: '```json\n{"isSignificant":true,"category":"tech_debt","confidence":0.75}\n```' }],
      } as unknown as Anthropic.Message;
      mockCreate.mockResolvedValue(message);

      const result = await client.classify('refactor', 'diff');
      expect(result.isSignificant).toBe(true);
      expect(result.category).toBe('tech_debt');
    });

    it('throws when response has no text block', async () => {
      const message = { ...makeMessage({}), content: [] } as unknown as Anthropic.Message;
      mockCreate.mockResolvedValue(message);
      await expect(client.classify('msg', 'diff')).rejects.toThrow('No text block');
    });
  });

  describe('extractKnowledge()', () => {
    const extraction = {
      title: 'Scale lr_bps x1e4',
      summary: 'lr_bps must be multiplied by 1e4',
      details: 'Full explanation...',
      relatedFiles: ['src/utils/pricing.ts'],
      tags: ['bps', 'smart-contract'],
    };

    it('returns extraction result from Opus', async () => {
      mockCreate.mockResolvedValue(makeMessage(extraction));

      const result = await client.extractKnowledge(
        'Use lr_bps * 1e4',
        'diff content',
        'convention'
      );

      expect(result.title).toBe('Scale lr_bps x1e4');
      expect(result.relatedFiles).toEqual(['src/utils/pricing.ts']);
      expect(result.tags).toEqual(['bps', 'smart-contract']);
    });

    it('uses the Opus model', async () => {
      mockCreate.mockResolvedValue(makeMessage(extraction));
      await client.extractKnowledge('msg', 'diff', 'architectural_decision');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-opus-4-6' })
      );
    });

    it('includes category in user message', async () => {
      mockCreate.mockResolvedValue(makeMessage(extraction));
      await client.extractKnowledge('msg', 'diff', 'bug_fix');

      const userContent: string = mockCreate.mock.calls[0][0].messages[0].content;
      expect(userContent).toContain('bug_fix');
    });

    it('logs token usage', async () => {
      mockCreate.mockResolvedValue(makeMessage(extraction));
      await client.extractKnowledge('msg', 'diff', 'convention');
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'extractKnowledge' }),
        'claude-client token usage'
      );
    });
  });

  describe('detectConflict()', () => {
    it('returns no_conflict when no overlap', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ outcome: 'no_conflict', reasoning: 'Unique knowledge', supersededId: null })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'other' })]);
      expect(result.outcome).toBe('no_conflict');
      expect(result.supersededId).toBeUndefined();
    });

    it('returns update with supersededId', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ outcome: 'update', reasoning: 'Extends old entry', supersededId: 'old-id' })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'old-id' })]);
      expect(result.outcome).toBe('update');
      expect(result.supersededId).toBe('old-id');
    });

    it('returns contradict when entries conflict', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ outcome: 'contradict', reasoning: 'Contradicting conventions', supersededId: null })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'x' })]);
      expect(result.outcome).toBe('contradict');
    });

    it('uses Haiku model', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ outcome: 'no_conflict', reasoning: 'ok', supersededId: null })
      );
      await client.detectConflict(makeEntry(), []);
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-haiku-4-5' })
      );
    });

    it('only sends key fields of existing entries (not full objects)', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ outcome: 'no_conflict', reasoning: 'ok', supersededId: null })
      );
      await client.detectConflict(makeEntry(), [makeEntry()]);

      const userContent: string = mockCreate.mock.calls[0][0].messages[0].content;
      // Should contain id/title/summary/category but not blob_id or created_by
      expect(userContent).toContain('"id"');
      expect(userContent).not.toContain('"created_by"');
    });
  });

  describe('checkStaleness()', () => {
    it('returns isStale=false when code still matches', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isStale: false, reasoning: 'Pattern still present in code' })
      );

      const result = await client.checkStaleness(
        makeEntry(),
        'const scaled = lr_bps * 1e4; // precision'
      );
      expect(result.isStale).toBe(false);
      expect(result.reasoning).toContain('Pattern still present');
    });

    it('returns isStale=true when code has changed', async () => {
      mockCreate.mockResolvedValue(
        makeMessage({ isStale: true, reasoning: 'Code now uses floating-point, not bps scaling' })
      );

      const result = await client.checkStaleness(
        makeEntry(),
        'const price = amount * 0.001; // floating point'
      );
      expect(result.isStale).toBe(true);
    });

    it('uses Haiku model', async () => {
      mockCreate.mockResolvedValue(makeMessage({ isStale: false, reasoning: 'ok' }));
      await client.checkStaleness(makeEntry(), 'code content');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-haiku-4-5' })
      );
    });

    it('logs token usage', async () => {
      mockCreate.mockResolvedValue(makeMessage({ isStale: false, reasoning: 'ok' }));
      await client.checkStaleness(makeEntry(), 'content');
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'checkStaleness' }),
        'claude-client token usage'
      );
    });

    it('truncates very large file content', async () => {
      mockCreate.mockResolvedValue(makeMessage({ isStale: false, reasoning: 'ok' }));
      const largeContent = 'y'.repeat(20_000);
      await client.checkStaleness(makeEntry(), largeContent);

      const userContent: string = mockCreate.mock.calls[0][0].messages[0].content;
      expect(userContent.length).toBeLessThan(20_000);
    });
  });
});
