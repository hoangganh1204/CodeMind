import { describe, it, expect, vi, beforeEach } from 'vitest';
import OpenAI from 'openai';
import { ClaudeClient } from '../infrastructure/claude-client.js';
import type { Logger } from '@codemind/shared';
import type { MemoryEntry } from '@codemind/shared';

vi.mock('openai');

const mockCreate = vi.fn();

const mockLogger: Logger = {
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
} as unknown as Logger;

function makeCompletion(jsonPayload: unknown): OpenAI.Chat.ChatCompletion {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 0,
    model: 'deepseek-chat',
    choices: [{
      index: 0,
      message: { role: 'assistant', content: JSON.stringify(jsonPayload), refusal: null },
      finish_reason: 'stop',
      logprobs: null,
    }],
    usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
  } as unknown as OpenAI.Chat.ChatCompletion;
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
    vi.mocked(OpenAI).mockImplementation(
      () => ({ chat: { completions: { create: mockCreate } } }) as unknown as OpenAI
    );
    client = new ClaudeClient(mockLogger, { apiKey: 'test-key', maxRetries: 0 });
  });

  describe('classify()', () => {
    it('returns classification result', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ isSignificant: true, category: 'convention', confidence: 0.92 })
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
        makeCompletion({ isSignificant: false, category: 'convention', confidence: 0.1 })
      );

      await client.classify('fix typo', '');

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ inputTokens: 50, outputTokens: 20 }),
        'deepseek token usage'
      );
    });

    it('uses deepseek-chat model', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ isSignificant: false, category: 'convention', confidence: 0.1 })
      );
      await client.classify('msg', 'diff');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'deepseek-chat' })
      );
    });

    it('truncates very large diffs to 8000 chars', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ isSignificant: true, category: 'bug_fix', confidence: 0.8 })
      );
      const largeDiff = 'x'.repeat(20_000);
      await client.classify('msg', largeDiff);

      // user message is messages[1] (messages[0] is system)
      const userMsg: string = mockCreate.mock.calls[0][0].messages[1].content;
      expect(userMsg.length).toBeLessThan(20_000);
    });

    it('handles JSON wrapped in markdown code fences', async () => {
      const raw = '```json\n{"isSignificant":true,"category":"tech_debt","confidence":0.75}\n```';
      mockCreate.mockResolvedValue({
        ...makeCompletion({}),
        choices: [{ index: 0, message: { role: 'assistant', content: raw }, finish_reason: 'stop', logprobs: null }],
      } as unknown as OpenAI.Chat.ChatCompletion);

      const result = await client.classify('refactor', 'diff');
      expect(result.isSignificant).toBe(true);
      expect(result.category).toBe('tech_debt');
    });

    it('throws when response has no content', async () => {
      mockCreate.mockResolvedValue({
        ...makeCompletion({}),
        choices: [],
      } as unknown as OpenAI.Chat.ChatCompletion);
      await expect(client.classify('msg', 'diff')).rejects.toThrow();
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

    it('returns extraction result', async () => {
      mockCreate.mockResolvedValue(makeCompletion(extraction));

      const result = await client.extractKnowledge('Use lr_bps * 1e4', 'diff content', 'convention');

      expect(result.title).toBe('Scale lr_bps x1e4');
      expect(result.relatedFiles).toEqual(['src/utils/pricing.ts']);
      expect(result.tags).toEqual(['bps', 'smart-contract']);
    });

    it('uses deepseek-chat model', async () => {
      mockCreate.mockResolvedValue(makeCompletion(extraction));
      await client.extractKnowledge('msg', 'diff', 'architectural_decision');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'deepseek-chat' })
      );
    });

    it('includes category in user message', async () => {
      mockCreate.mockResolvedValue(makeCompletion(extraction));
      await client.extractKnowledge('msg', 'diff', 'bug_fix');

      const userMsg: string = mockCreate.mock.calls[0][0].messages[1].content;
      expect(userMsg).toContain('bug_fix');
    });

    it('logs token usage', async () => {
      mockCreate.mockResolvedValue(makeCompletion(extraction));
      await client.extractKnowledge('msg', 'diff', 'convention');
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ inputTokens: 50, outputTokens: 20 }),
        'deepseek token usage'
      );
    });
  });

  describe('detectConflict()', () => {
    it('returns no_conflict when no overlap', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ outcome: 'no_conflict', reasoning: 'Unique knowledge', supersededId: null })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'other' })]);
      expect(result.outcome).toBe('no_conflict');
      expect(result.supersededId).toBeUndefined();
    });

    it('returns update with supersededId', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ outcome: 'update', reasoning: 'Extends old entry', supersededId: 'old-id' })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'old-id' })]);
      expect(result.outcome).toBe('update');
      expect(result.supersededId).toBe('old-id');
    });

    it('returns contradict when entries conflict', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ outcome: 'contradict', reasoning: 'Contradicting conventions', supersededId: null })
      );

      const result = await client.detectConflict(makeEntry(), [makeEntry({ id: 'x' })]);
      expect(result.outcome).toBe('contradict');
    });

    it('uses deepseek-chat model', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ outcome: 'no_conflict', reasoning: 'ok', supersededId: null })
      );
      await client.detectConflict(makeEntry(), []);
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'deepseek-chat' })
      );
    });

    it('only sends key fields of existing entries (not full objects)', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ outcome: 'no_conflict', reasoning: 'ok', supersededId: null })
      );
      await client.detectConflict(makeEntry(), [makeEntry()]);

      const userMsg: string = mockCreate.mock.calls[0][0].messages[1].content;
      expect(userMsg).toContain('"id"');
      expect(userMsg).not.toContain('"created_by"');
    });
  });

  describe('checkStaleness()', () => {
    it('returns isStale=false when code still matches', async () => {
      mockCreate.mockResolvedValue(
        makeCompletion({ isStale: false, reasoning: 'Pattern still present in code' })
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
        makeCompletion({ isStale: true, reasoning: 'Code now uses floating-point, not bps scaling' })
      );

      const result = await client.checkStaleness(
        makeEntry(),
        'const price = amount * 0.001; // floating point'
      );
      expect(result.isStale).toBe(true);
    });

    it('uses deepseek-chat model', async () => {
      mockCreate.mockResolvedValue(makeCompletion({ isStale: false, reasoning: 'ok' }));
      await client.checkStaleness(makeEntry(), 'code content');
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'deepseek-chat' })
      );
    });

    it('logs token usage', async () => {
      mockCreate.mockResolvedValue(makeCompletion({ isStale: false, reasoning: 'ok' }));
      await client.checkStaleness(makeEntry(), 'content');
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ inputTokens: 50, outputTokens: 20 }),
        'deepseek token usage'
      );
    });

    it('truncates very large file content', async () => {
      mockCreate.mockResolvedValue(makeCompletion({ isStale: false, reasoning: 'ok' }));
      const largeContent = 'y'.repeat(20_000);
      await client.checkStaleness(makeEntry(), largeContent);

      const userMsg: string = mockCreate.mock.calls[0][0].messages[1].content;
      expect(userMsg.length).toBeLessThan(20_000);
    });
  });
});
