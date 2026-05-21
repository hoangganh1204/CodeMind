// T078: Unit tests for pr-review-agent

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DiffAnalyzer } from '../diff-analyzer';
import { CommentFormatter } from '../comment-formatter';
import { ViolationDetector } from '../violation-detector';
import { ReviewWorker } from '../review-worker';
import type { Violation } from '../violation-detector';
import type { MemoryEntry } from '@codemind/shared';

// ── Fixtures ────────────────────────────────────────────────────────────────

const SAMPLE_DIFF = `diff --git a/src/api/users.ts b/src/api/users.ts
index abc123..def456 100644
--- a/src/api/users.ts
+++ b/src/api/users.ts
@@ -10,6 +10,10 @@ import { db } from '../db';
 export async function getUser(id: string) {
   const user = await db.query('SELECT * FROM users WHERE id = ?', [id]);
   return user;
+}
+
+export async function getAllUsers() {
+  return db.query('SELECT * FROM users');
 }
`;

const WHITESPACE_DIFF = `diff --git a/src/index.ts b/src/index.ts
index abc..def 100644
--- a/src/index.ts
+++ b/src/index.ts
@@ -1,3 +1,3 @@
-
+
 const y = 2;
`;

const LOCKFILE_DIFF = `diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml
index abc..def 100644
--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -1,2 +1,2 @@
-lockfileVersion: '6.0'
+lockfileVersion: '7.0'
`;

function makeConvention(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: 'conv-1',
    project_id: 'proj-1',
    title: 'Always paginate DB queries',
    summary: 'Never select all rows without a LIMIT clause',
    category: 'convention',
    related_files: [],
    tags: ['database', 'performance'],
    source: 'manual',
    confidence: 0.9,
    status: 'active',
    created_at: 1000,
    created_by: '0xabc',
    updated_at: 1000,
    updated_by: '0xabc',
    ...overrides,
  };
}

// ── DiffAnalyzer ─────────────────────────────────────────────────────────────

describe('DiffAnalyzer', () => {
  const analyzer = new DiffAnalyzer();

  it('parses modified file with hunks', () => {
    const files = analyzer.analyze(SAMPLE_DIFF);
    expect(files).toHaveLength(1);
    expect(files[0].filename).toBe('src/api/users.ts');
    expect(files[0].status).toBe('modified');
    expect(files[0].hunks).toHaveLength(1);
    expect(files[0].additions).toBeGreaterThan(0);
  });

  it('skips whitespace-only changes', () => {
    const files = analyzer.analyze(WHITESPACE_DIFF);
    // trailing space diff — should be filtered as whitespace-only
    expect(files).toHaveLength(0);
  });

  it('skips lock files', () => {
    const files = analyzer.analyze(LOCKFILE_DIFF);
    expect(files).toHaveLength(0);
  });

  it('handles empty diff', () => {
    expect(analyzer.analyze('')).toEqual([]);
  });

  it('detects added file', () => {
    const diff = `diff --git a/src/new.ts b/src/new.ts
new file mode 100644
index 000000..abc123
--- /dev/null
+++ b/src/new.ts
@@ -0,0 +1,3 @@
+export function hello() {
+  return 'world';
+}
`;
    const files = analyzer.analyze(diff);
    expect(files[0].status).toBe('added');
  });
});

// ── CommentFormatter ──────────────────────────────────────────────────────────

describe('CommentFormatter', () => {
  const formatter = new CommentFormatter();

  it('includes CodeMind Review header', () => {
    const conv = makeConvention();
    const violations: Violation[] = [
      {
        severity: 'error',
        file: 'src/api/users.ts',
        explanation: 'Missing LIMIT clause on DB query',
        suggestion: 'Add LIMIT to the query',
        citation: conv,
      },
    ];
    const { body } = formatter.format(violations);
    expect(body).toContain('## CodeMind Review');
    expect(body).toContain('🔴');
    expect(body).toContain('src/api/users.ts');
    expect(body).toContain('Always paginate DB queries');
  });

  it('marks hasErrors=true when error severity present', () => {
    const conv = makeConvention();
    const { hasErrors } = formatter.format([
      { severity: 'error', file: 'x.ts', explanation: 'e', suggestion: 's', citation: conv },
    ]);
    expect(hasErrors).toBe(true);
  });

  it('marks hasErrors=false for warnings/infos only', () => {
    const conv = makeConvention();
    const { hasErrors } = formatter.format([
      { severity: 'warning', file: 'x.ts', explanation: 'e', suggestion: 's', citation: conv },
    ]);
    expect(hasErrors).toBe(false);
  });

  it('groups multiple violations by file', () => {
    const conv = makeConvention();
    const violations: Violation[] = [
      { severity: 'warning', file: 'a.ts', explanation: 'e1', suggestion: 's1', citation: conv },
      { severity: 'info', file: 'a.ts', explanation: 'e2', suggestion: 's2', citation: conv },
      { severity: 'error', file: 'b.ts', explanation: 'e3', suggestion: 's3', citation: conv },
    ];
    const { body } = formatter.format(violations);
    expect(body).toContain('`a.ts`');
    expect(body).toContain('`b.ts`');
  });

  it('formats inline comment', () => {
    const conv = makeConvention();
    const body = formatter.formatInline({
      severity: 'warning',
      file: 'x.ts',
      explanation: 'Missing index',
      suggestion: 'Add index',
      citation: conv,
    });
    expect(body).toContain('🟡');
    expect(body).toContain('CodeMind Warning');
  });
});

// ── ViolationDetector ─────────────────────────────────────────────────────────

describe('ViolationDetector', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;

  it('returns violations when conventions found and Claude detects violation', async () => {
    const conv = makeConvention();
    const mockSearch = {
      searchEntries: vi.fn().mockResolvedValue([conv]),
    };
    const mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        { violates: true, severity: 'error', explanation: 'Missing LIMIT', suggestion: 'Add LIMIT', conventionId: 'conv-1' },
      ]),
    };
    const detector = new ViolationDetector(mockSearch, mockClaude, logger);
    const analyzer = new DiffAnalyzer();
    const files = analyzer.analyze(SAMPLE_DIFF);
    const violations = await detector.detect('proj-1', files);
    expect(violations).toHaveLength(1);
    expect(violations[0].severity).toBe('error');
    expect(violations[0].citation.id).toBe('conv-1');
  });

  it('returns empty when no conventions found', async () => {
    const mockSearch = { searchEntries: vi.fn().mockResolvedValue([]) };
    const mockClaude = { compareWithConventions: vi.fn() };
    const detector = new ViolationDetector(mockSearch, mockClaude, logger);
    const analyzer = new DiffAnalyzer();
    const files = analyzer.analyze(SAMPLE_DIFF);
    const violations = await detector.detect('proj-1', files);
    expect(violations).toHaveLength(0);
    expect(mockClaude.compareWithConventions).not.toHaveBeenCalled();
  });

  it('returns empty when Claude says no violation', async () => {
    const conv = makeConvention();
    const mockSearch = { searchEntries: vi.fn().mockResolvedValue([conv]) };
    const mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        { violates: false, severity: 'info', explanation: '', suggestion: '', conventionId: 'conv-1' },
      ]),
    };
    const detector = new ViolationDetector(mockSearch, mockClaude, logger);
    const analyzer = new DiffAnalyzer();
    const files = analyzer.analyze(SAMPLE_DIFF);
    const violations = await detector.detect('proj-1', files);
    expect(violations).toHaveLength(0);
  });

  it('skips files when search throws', async () => {
    const mockSearch = { searchEntries: vi.fn().mockRejectedValue(new Error('network error')) };
    const mockClaude = { compareWithConventions: vi.fn() };
    const detector = new ViolationDetector(mockSearch, mockClaude, logger);
    const analyzer = new DiffAnalyzer();
    const files = analyzer.analyze(SAMPLE_DIFF);
    const violations = await detector.detect('proj-1', files);
    expect(violations).toHaveLength(0);
  });
});

// ── ReviewWorker ──────────────────────────────────────────────────────────────

describe('ReviewWorker', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;
  const prEvent = {
    type: 'pull_request' as const,
    project_id: 'proj-1',
    repo: 'owner/repo',
    pr_number: 42,
    pr_title: 'Add user listing',
    pr_body: '',
    author: 'dev',
    base_branch: 'main',
    head_branch: 'feat/users',
    action: 'opened' as const,
    timestamp: Date.now(),
  };

  let mockOctokit: { fetchPrDiff: ReturnType<typeof vi.fn>; postReviewComment: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockOctokit = {
      fetchPrDiff: vi.fn().mockResolvedValue(SAMPLE_DIFF),
      postReviewComment: vi.fn().mockResolvedValue(undefined),
    };
  });

  it('posts comment when violations found', async () => {
    const conv = makeConvention();
    const mockSearch = { searchEntries: vi.fn().mockResolvedValue([conv]) };
    const mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        { violates: true, severity: 'error', explanation: 'Missing LIMIT', suggestion: 'Add LIMIT', conventionId: 'conv-1' },
      ]),
    };
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent(prEvent);
    expect(result.violationsFound).toBe(1);
    expect(result.commentPosted).toBe(true);
    expect(mockOctokit.postReviewComment).toHaveBeenCalledOnce();
    const body = mockOctokit.postReviewComment.mock.calls[0][3] as string;
    expect(body).toContain('## CodeMind Review');
  });

  it('zero noise: no comment when no violations', async () => {
    const mockSearch = { searchEntries: vi.fn().mockResolvedValue([]) };
    const mockClaude = { compareWithConventions: vi.fn() };
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent(prEvent);
    expect(result.violationsFound).toBe(0);
    expect(result.commentPosted).toBe(false);
    expect(mockOctokit.postReviewComment).not.toHaveBeenCalled();
  });

  it('skips closed PR without calling octokit', async () => {
    const mockSearch = { searchEntries: vi.fn() };
    const mockClaude = { compareWithConventions: vi.fn() };
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent({ ...prEvent, action: 'closed' });
    expect(result.skipped).toBe(true);
    expect(mockOctokit.fetchPrDiff).not.toHaveBeenCalled();
  });

  it('skips when diff fetch fails', async () => {
    mockOctokit.fetchPrDiff.mockRejectedValue(new Error('network error'));
    const mockSearch = { searchEntries: vi.fn() };
    const mockClaude = { compareWithConventions: vi.fn() };
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent(prEvent);
    expect(result.skipped).toBe(true);
    expect(mockOctokit.postReviewComment).not.toHaveBeenCalled();
  });
});
