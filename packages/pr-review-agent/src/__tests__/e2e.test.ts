// T094 [US3]: E2E test — PR review agent posts comment with citation when violation found

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ReviewWorker } from '../review-worker';
import type { OctokitPort } from '../review-worker';
import type { MemorySearchPort, ViolationClaudePort } from '../violation-detector';
import type { MemoryEntry } from '@codemind/shared';
import type { PrEvent } from '@codemind/shared';

// ── Fixtures ─────────────────────────────────────────────────────────────────

/** A convention memory entry that defines a rule about pagination. */
const PAGINATION_CONVENTION: MemoryEntry = {
  id: 'conv-e2e-pagination',
  project_id: 'proj-e2e',
  title: 'Always paginate DB queries',
  summary: 'Never SELECT all rows without a LIMIT clause — use cursor or offset pagination',
  category: 'convention',
  related_files: ['src/api.ts', 'src/db.ts'],
  tags: ['database', 'performance', 'pagination'],
  source: 'git_commit',
  confidence: 0.95,
  status: 'active',
  blob_id: 'blob-conv-e2e-1', // Walrus citation reference
  created_at: Date.now() - 86_400_000 * 7,
  created_by: '0x' + 'a'.repeat(64),
  updated_at: Date.now() - 86_400_000 * 7,
  updated_by: '0x' + 'a'.repeat(64),
};

/** A diff that violates the pagination convention — unbounded SELECT. */
const VIOLATING_DIFF = `diff --git a/src/api.ts b/src/api.ts
index abc123..def456 100644
--- a/src/api.ts
+++ b/src/api.ts
@@ -1,6 +1,12 @@ import { db } from './db';

+// WARNING: no LIMIT — fetches all rows unconditionally
+export async function getAllUsers() {
+  return db.query('SELECT * FROM users');
+}
+
+export async function getAllPosts() {
+  return db.query('SELECT * FROM posts');
+}
+
 export async function getUser(id: string) {
   const user = await db.query('SELECT * FROM users WHERE id = ?', [id]);
   return user;
 }
`;

/** The PR event that triggers a review. */
const PR_EVENT: PrEvent = {
  type: 'pull_request',
  project_id: 'proj-e2e',
  repo: 'owner/codemind',
  pr_number: 99,
  pr_title: 'feat: add bulk data endpoints',
  pr_body: 'Adds getAllUsers and getAllPosts endpoints for admin dashboard',
  author: 'dev-alice',
  base_branch: 'main',
  head_branch: 'feat/bulk-endpoints',
  action: 'opened',
  timestamp: Date.now(),
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('T094 [US3]: PR review — convention violation posts comment with citation', () => {
  let mockOctokit: OctokitPort & {
    fetchPrDiff: ReturnType<typeof vi.fn>;
    postReviewComment: ReturnType<typeof vi.fn>;
  };
  let mockSearch: MemorySearchPort;
  let mockClaude: ViolationClaudePort;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;

  beforeEach(() => {
    mockOctokit = {
      fetchPrDiff: vi.fn().mockResolvedValue(VIOLATING_DIFF),
      postReviewComment: vi.fn().mockResolvedValue(undefined),
    };

    // Search returns the saved convention — simulating memory lookup
    mockSearch = {
      searchEntries: vi.fn().mockResolvedValue([PAGINATION_CONVENTION]),
    };

    // Claude detects the violation against the convention
    mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        {
          violates: true,
          severity: 'error',
          explanation:
            'getAllUsers and getAllPosts both fetch all rows without a LIMIT clause, violating the pagination convention.',
          suggestion:
            'Add LIMIT and OFFSET (or cursor) parameters to paginate results.',
          conventionId: 'conv-e2e-pagination',
        },
      ]),
    };
  });

  it('posts review comment containing CodeMind header and convention citation', async () => {
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);

    const result = await worker.handlePrEvent(PR_EVENT);

    // Violation pipeline ran end-to-end
    expect(result.violationsFound).toBe(1);
    expect(result.commentPosted).toBe(true);
    expect(result.skipped).toBe(false);

    // Comment was posted to correct repo/PR
    expect(mockOctokit.postReviewComment).toHaveBeenCalledOnce();
    const [owner, repo, prNumber, commentBody] =
      mockOctokit.postReviewComment.mock.calls[0] as [string, string, number, string];
    expect(owner).toBe('owner');
    expect(repo).toBe('codemind');
    expect(prNumber).toBe(99);

    // Comment body contains required structural elements
    expect(commentBody).toContain('## CodeMind Review');
    expect(commentBody).toContain('🔴'); // error severity indicator
    expect(commentBody).toContain('src/api.ts'); // affected file

    // Citation (the convention that was violated) is present in comment
    expect(commentBody).toContain('Always paginate DB queries');
  });

  it('includes correct severity badge for warning-level violation', async () => {
    mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        {
          violates: true,
          severity: 'warning',
          explanation: 'Missing index on query column may cause slow scans.',
          suggestion: 'Consider adding a covering index.',
          conventionId: 'conv-e2e-pagination',
        },
      ]),
    };

    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    await worker.handlePrEvent(PR_EVENT);

    const commentBody = mockOctokit.postReviewComment.mock.calls[0][3] as string;
    expect(commentBody).toContain('🟡'); // warning indicator
  });

  it('zero noise — no comment posted when PR has no violations', async () => {
    mockClaude = {
      compareWithConventions: vi.fn().mockResolvedValue([
        {
          violates: false,
          severity: 'info',
          explanation: '',
          suggestion: '',
          conventionId: 'conv-e2e-pagination',
        },
      ]),
    };

    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent(PR_EVENT);

    expect(result.violationsFound).toBe(0);
    expect(result.commentPosted).toBe(false);
    expect(mockOctokit.postReviewComment).not.toHaveBeenCalled();
  });

  it('zero noise — no comment when project has no saved conventions', async () => {
    mockSearch = {
      searchEntries: vi.fn().mockResolvedValue([]), // no conventions in memory
    };

    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent(PR_EVENT);

    expect(result.violationsFound).toBe(0);
    expect(result.commentPosted).toBe(false);
    expect(mockOctokit.postReviewComment).not.toHaveBeenCalled();
  });

  it('skips closed PR without fetching diff', async () => {
    const worker = new ReviewWorker(mockOctokit, mockSearch, mockClaude, logger);
    const result = await worker.handlePrEvent({ ...PR_EVENT, action: 'closed' });

    expect(result.skipped).toBe(true);
    expect(mockOctokit.fetchPrDiff).not.toHaveBeenCalled();
    expect(mockOctokit.postReviewComment).not.toHaveBeenCalled();
  });
});
