// T076: OctokitClient — fetchPrDiff + postReviewComment via GitHub REST API

import { Octokit } from '@octokit/rest';
import type { Logger } from '@codemind/shared';

export interface OctokitClientConfig {
  auth: string; // GitHub PAT
}

/** Thin wrapper around @octokit/rest for PR review operations. */
export class OctokitClient {
  private readonly octokit: Octokit;

  constructor(
    config: OctokitClientConfig,
    private readonly logger: Logger
  ) {
    this.octokit = new Octokit({ auth: config.auth });
  }

  /**
   * Fetch the unified diff for a pull request.
   * Uses the `application/vnd.github.v3.diff` media type.
   */
  async fetchPrDiff(owner: string, repo: string, pullNumber: number): Promise<string> {
    this.logger.info({ owner, repo, pullNumber }, 'octokit: fetching PR diff');

    const response = await this.octokit.request('GET /repos/{owner}/{repo}/pulls/{pull_number}', {
      owner,
      repo,
      pull_number: pullNumber,
      headers: {
        accept: 'application/vnd.github.v3.diff',
      },
    });

    // Response data is the raw diff string when using diff media type
    return String(response.data);
  }

  /**
   * Post a review comment on a pull request.
   * Uses pulls.createReview so all violations appear as a single review.
   */
  async postReviewComment(
    owner: string,
    repo: string,
    pullNumber: number,
    body: string
  ): Promise<void> {
    this.logger.info({ owner, repo, pullNumber }, 'octokit: posting review comment');

    await this.octokit.pulls.createReview({
      owner,
      repo,
      pull_number: pullNumber,
      body,
      event: 'COMMENT',
    });
  }

  /**
   * Post a general issue comment (fallback when review API unavailable).
   */
  async postIssueComment(
    owner: string,
    repo: string,
    issueNumber: number,
    body: string
  ): Promise<void> {
    this.logger.info({ owner, repo, issueNumber }, 'octokit: posting issue comment');

    await this.octokit.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });
  }
}
