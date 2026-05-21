// T077: ReviewWorker — orchestrate PR review: fetch diff → analyze → detect violations → post comment

import type { Logger } from '@codemind/shared';
import type { PrEvent } from '@codemind/shared';
import { DiffAnalyzer } from './diff-analyzer';
import { ViolationDetector } from './violation-detector';
import { CommentFormatter } from './comment-formatter';
import type { MemorySearchPort, ViolationClaudePort } from './violation-detector';

export interface OctokitPort {
  fetchPrDiff(owner: string, repo: string, pullNumber: number): Promise<string>;
  postReviewComment(owner: string, repo: string, pullNumber: number, body: string): Promise<void>;
}

export interface ReviewResult {
  violationsFound: number;
  commentPosted: boolean;
  skipped: boolean;
}

/**
 * Orchestrates the full PR review pipeline.
 * Zero noise policy: only posts a comment when violations are found.
 */
export class ReviewWorker {
  private readonly diffAnalyzer = new DiffAnalyzer();
  private readonly violationDetector: ViolationDetector;
  private readonly commentFormatter = new CommentFormatter();

  constructor(
    private readonly octokit: OctokitPort,
    memorySearch: MemorySearchPort,
    claude: ViolationClaudePort,
    private readonly logger: Logger
  ) {
    this.violationDetector = new ViolationDetector(memorySearch, claude, logger);
  }

  async handlePrEvent(event: PrEvent): Promise<ReviewResult> {
    // Only process opened/synchronize actions
    if (event.action === 'closed') {
      this.logger.info({ pr: event.pr_number }, 'review-worker: skipping closed PR');
      return { violationsFound: 0, commentPosted: false, skipped: true };
    }

    const [owner, repo] = event.repo.split('/');
    if (!owner || !repo) {
      this.logger.error({ repo: event.repo }, 'review-worker: invalid repo format');
      return { violationsFound: 0, commentPosted: false, skipped: true };
    }

    // Step 1: Fetch diff
    let rawDiff: string;
    try {
      rawDiff = await this.octokit.fetchPrDiff(owner, repo, event.pr_number);
    } catch (err) {
      this.logger.error({ err, pr: event.pr_number }, 'review-worker: failed to fetch diff');
      return { violationsFound: 0, commentPosted: false, skipped: true };
    }

    // Step 2: Parse diff into meaningful file changes
    const files = this.diffAnalyzer.analyze(rawDiff);
    if (files.length === 0) {
      this.logger.info({ pr: event.pr_number }, 'review-worker: no meaningful file changes');
      return { violationsFound: 0, commentPosted: false, skipped: true };
    }

    // Step 3: Detect violations
    const violations = await this.violationDetector.detect(event.project_id, files);

    this.logger.info(
      { pr: event.pr_number, files: files.length, violations: violations.length },
      'review-worker: detection complete'
    );

    // Zero noise: don't post if no violations
    if (violations.length === 0) {
      return { violationsFound: 0, commentPosted: false, skipped: false };
    }

    // Step 4: Format and post comment
    const { body } = this.commentFormatter.format(violations);

    try {
      await this.octokit.postReviewComment(owner, repo, event.pr_number, body);
      this.logger.info(
        { pr: event.pr_number, violations: violations.length },
        'review-worker: comment posted'
      );
    } catch (err) {
      this.logger.error({ err, pr: event.pr_number }, 'review-worker: failed to post comment');
      return { violationsFound: violations.length, commentPosted: false, skipped: false };
    }

    return { violationsFound: violations.length, commentPosted: true, skipped: false };
  }
}
