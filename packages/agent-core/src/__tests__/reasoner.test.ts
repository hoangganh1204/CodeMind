import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Reasoner } from '../application/reasoner.js';
import type { MemoryStorePort } from '../application/reasoner.js';
import type { ClaudeClient } from '../infrastructure/claude-client.js';
import type { Logger } from '@codemind/shared';
import type { CommitEvent } from '@codemind/shared';

// ── Helpers ────────────────────────────────────────────────────────────────

function makeCommitEvent(overrides: Partial<CommitEvent> = {}): CommitEvent {
  return {
    type: 'commit',
    project_id: 'proj-1',
    repo: 'owner/repo',
    commit_sha: 'abc123',
    commit_message: 'feat: implement auth service',
    author_name: 'Alice',
    diff: '+ some code',
    files_changed: ['src/auth.ts'],
    timestamp: Date.now(),
    ...overrides,
  };
}

function makeLogger(): Logger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
}

function makeClaude(overrides: Partial<Record<keyof ClaudeClient, unknown>> = {}): ClaudeClient {
  return {
    classify: vi.fn().mockResolvedValue({ isSignificant: true, category: 'convention', confidence: 0.9 }),
    extractKnowledge: vi.fn().mockResolvedValue({
      title: 'Auth service pattern',
      summary: 'JWT-based auth following RFC 7519',
      details: 'Detailed explanation...',
      relatedFiles: ['src/auth.ts'],
      tags: ['auth', 'jwt'],
    }),
    detectConflict: vi.fn().mockResolvedValue({ outcome: 'no_conflict', reasoning: 'unique' }),
    checkStaleness: vi.fn(),
    ...overrides,
  } as unknown as ClaudeClient;
}

function makeMemoryStore(recalls: Array<{ text: string }> = []): MemoryStorePort {
  return {
    recall: vi.fn().mockResolvedValue({ results: recalls, total: recalls.length }),
    save: vi.fn().mockResolvedValue({ blobId: 'blob-1', id: 'store-1', namespace: 'proj-1' }),
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Reasoner.processCommitEvent', () => {
  let claude: ClaudeClient;
  let store: MemoryStorePort;
  let logger: Logger;

  beforeEach(() => {
    claude = makeClaude();
    store = makeMemoryStore();
    logger = makeLogger();
  });

  it('returns null for trivial commit (isSignificant: false)', async () => {
    claude = makeClaude({ classify: vi.fn().mockResolvedValue({ isSignificant: false, category: 'convention', confidence: 0.2 }) });
    const reasoner = new Reasoner(claude, store, logger);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    expect(result).toBeNull();
  });

  it('returns null for low confidence below threshold', async () => {
    claude = makeClaude({ classify: vi.fn().mockResolvedValue({ isSignificant: true, category: 'convention', confidence: 0.5 }) });
    const reasoner = new Reasoner(claude, store, logger, 0.7);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    expect(result).toBeNull();
  });

  it('returns ProcessResult for significant commit with no conflicts', async () => {
    const reasoner = new Reasoner(claude, store, logger);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    expect(result).not.toBeNull();
    expect(result!.entry.status).toBe('active');
    expect(result!.entry.project_id).toBe('proj-1');
    expect(result!.entry.title).toBe('Auth service pattern');
    expect(result!.entry.source).toBe('git_commit');
    expect(result!.entry.related_commits).toContain('abc123');
    expect(result!.supersedes).toBeUndefined();
  });

  it('sets status needs_review when conflict is contradict', async () => {
    const existingEntry = { id: 'old-1', title: 'Old auth', summary: 'Old', category: 'convention' };
    store = makeMemoryStore([{ text: JSON.stringify(existingEntry) }]);
    claude = makeClaude({
      detectConflict: vi.fn().mockResolvedValue({ outcome: 'contradict', reasoning: 'disagrees' }),
    });
    const reasoner = new Reasoner(claude, store, logger);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    expect(result!.entry.status).toBe('needs_review');
    expect(result!.supersedes).toBeUndefined();
  });

  it('sets supersedes when conflict is update', async () => {
    const existingEntry = { id: 'old-1', title: 'Old auth', summary: 'Old', category: 'convention' };
    store = makeMemoryStore([{ text: JSON.stringify(existingEntry) }]);
    claude = makeClaude({
      detectConflict: vi.fn().mockResolvedValue({ outcome: 'update', reasoning: 'supersedes', supersededId: 'old-1' }),
    });
    const reasoner = new Reasoner(claude, store, logger);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    expect(result!.entry.status).toBe('active');
    expect(result!.supersedes).toBe('old-1');
  });

  it('skips malformed recall results gracefully', async () => {
    store = makeMemoryStore([{ text: 'not-json' }]);
    const reasoner = new Reasoner(claude, store, logger);
    const result = await reasoner.processCommitEvent(makeCommitEvent());
    // No conflict detection when all entries are malformed
    expect(vi.mocked(claude.detectConflict)).not.toHaveBeenCalled();
    expect(result!.entry.status).toBe('active');
  });

  it('uses author_wallet as created_by when present', async () => {
    const reasoner = new Reasoner(claude, store, logger);
    const event = makeCommitEvent({ author_wallet: '0x' + 'a'.repeat(64) });
    const result = await reasoner.processCommitEvent(event);
    expect(result!.entry.created_by).toBe('0x' + 'a'.repeat(64));
  });

  it('falls back to system when author_wallet is absent', async () => {
    const reasoner = new Reasoner(claude, store, logger);
    const event = makeCommitEvent({ author_wallet: undefined });
    const result = await reasoner.processCommitEvent(event);
    expect(result!.entry.created_by).toBe('system');
  });

  it('calls extractKnowledge with the classified category', async () => {
    claude = makeClaude({
      classify: vi.fn().mockResolvedValue({ isSignificant: true, category: 'architectural_decision', confidence: 0.95 }),
    });
    const reasoner = new Reasoner(claude, store, logger);
    await reasoner.processCommitEvent(makeCommitEvent());
    expect(vi.mocked(claude.extractKnowledge)).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      'architectural_decision'
    );
  });

  it('propagates errors from claude.classify', async () => {
    claude = makeClaude({ classify: vi.fn().mockRejectedValue(new Error('API down')) });
    const reasoner = new Reasoner(claude, store, logger);
    await expect(reasoner.processCommitEvent(makeCommitEvent())).rejects.toThrow('API down');
  });
});
