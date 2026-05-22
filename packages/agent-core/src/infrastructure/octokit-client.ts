import { Octokit } from '@octokit/rest';
import type { Logger } from '@codemind/shared';

export interface OctokitClientConfig {
  auth?: string; // GitHub PAT (optional — unauthenticated for public repos)
}

/** Thin wrapper around @octokit/rest for PR review and file content operations. */
export class OctokitClient {
  private readonly octokit: Octokit;

  constructor(
    private readonly logger: Logger,
    config: OctokitClientConfig = {}
  ) {
    this.octokit = new Octokit({ auth: config.auth });
  }

  /**
   * Fetch the unified diff for a commit SHA.
   */
  async fetchCommitDiff(owner: string, repo: string, sha: string): Promise<string> {
    this.logger.info({ owner, repo, sha }, 'octokit: fetching commit diff');
    const response = await this.octokit.request('GET /repos/{owner}/{repo}/commits/{ref}', {
      owner,
      repo,
      ref: sha,
      headers: { accept: 'application/vnd.github.v3.diff' },
    });
    return String(response.data);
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
   * Fetch file content at a specific ref (branch/commit/tag).
   * Returns null if the file does not exist.
   */
  async fetchFileContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string
  ): Promise<string | null> {
    try {
      const response = await this.octokit.repos.getContent({ owner, repo, path, ref });
      const data = response.data as { content?: string; encoding?: string };
      if (!data.content || data.encoding !== 'base64') return null;
      return Buffer.from(data.content, 'base64').toString('utf-8');
    } catch (err: unknown) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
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
