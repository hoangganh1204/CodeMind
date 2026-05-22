// T080: StalenessChecker — detect outdated memory entries and flag for owner review

import { randomUUID } from 'node:crypto';
import type { Logger } from '@codemind/shared';
import { STALE_THRESHOLD_DAYS } from '@codemind/shared';
import type { MemoryEntry } from '@codemind/shared';
import type { SqliteCache, CachedMemoryEntry } from '../infrastructure/sqlite-cache.js';
import type { ClaudeClient } from '../infrastructure/claude-client.js';

/** Port for fetching file content from a repository (implemented by OctokitClient). */
export interface FileContentPort {
  fetchFileContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string
  ): Promise<string | null>;
}

export interface StalenessReport {
  checked: number;
  flagged: number;
  skipped: number;
  projectId: string;
}

const MS_PER_DAY = 86_400_000;

function cachedToEntry(r: CachedMemoryEntry): MemoryEntry {
  return {
    id: r.id,
    project_id: r.project_id,
    title: r.title,
    summary: r.summary,
    category: r.category as MemoryEntry['category'],
    related_files: JSON.parse(r.related_files) as string[],
    tags: JSON.parse(r.tags) as string[],
    source: r.source as MemoryEntry['source'],
    confidence: r.confidence,
    status: r.status as MemoryEntry['status'],
    details: r.details,
    related_commits: r.related_commits ? (JSON.parse(r.related_commits) as string[]) : undefined,
    related_prs: r.related_prs ? (JSON.parse(r.related_prs) as number[]) : undefined,
    superseded_by: r.superseded_by,
    blob_id: r.blob_id,
    checksum: r.checksum,
    last_verified_at: r.last_verified_at,
    created_at: r.created_at,
    created_by: r.created_by,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

/**
 * Queries active entries older than STALE_THRESHOLD_DAYS, checks each against
 * current file content via ClaudeClient, and marks stale entries as needs_review.
 */
export class StalenessChecker {
  constructor(
    private readonly db: SqliteCache,
    private readonly claude: ClaudeClient,
    private readonly fileContent: FileContentPort,
    private readonly logger: Logger
  ) {}

  async run(projectId: string, owner: string, repo: string): Promise<StalenessReport> {
    const cutoff = Date.now() - STALE_THRESHOLD_DAYS * MS_PER_DAY;

    // Query active entries not verified in the threshold window
    const rows = this.db.database
      .prepare(
        `SELECT * FROM memory_entries
         WHERE project_id = ?
           AND status = 'active'
           AND (last_verified_at IS NULL OR last_verified_at < ?)
         ORDER BY created_at ASC`
      )
      .all(projectId, cutoff) as CachedMemoryEntry[];

    this.logger.info(
      { projectId, candidate_count: rows.length },
      'staleness-checker: starting run'
    );

    let flagged = 0;
    let skipped = 0;

    for (const row of rows) {
      const entry = cachedToEntry(row);
      const result = await this.checkEntry(entry, owner, repo);
      if (result === 'flagged') flagged++;
      else skipped++;
    }

    this.logger.info(
      { projectId, checked: rows.length, flagged, skipped },
      'staleness-checker: run complete'
    );

    return { checked: rows.length, flagged, skipped, projectId };
  }

  private async checkEntry(
    entry: MemoryEntry,
    owner: string,
    repo: string
  ): Promise<'flagged' | 'skipped'> {
    // Skip entries with no related files — nothing to check against
    if (!entry.related_files || entry.related_files.length === 0) {
      return 'skipped';
    }

    // Use the first related file as the reference (most likely the primary file)
    const filePath = entry.related_files[0];
    let fileContent: string | null;
    try {
      fileContent = await this.fileContent.fetchFileContent(owner, repo, filePath);
    } catch (err) {
      this.logger.warn({ entryId: entry.id, filePath, err }, 'staleness-checker: fetch failed');
      return 'skipped';
    }

    if (!fileContent) {
      // File deleted — entry is likely stale
      this.flagEntry(entry, `Related file ${filePath} no longer exists in repository.`);
      return 'flagged';
    }

    let result: { isStale: boolean; reasoning: string };
    try {
      result = await this.claude.checkStaleness(entry, fileContent);
    } catch (err) {
      this.logger.warn({ entryId: entry.id, err }, 'staleness-checker: claude call failed');
      return 'skipped';
    }

    if (result.isStale) {
      this.flagEntry(entry, result.reasoning);
      return 'flagged';
    }

    // Update last_verified_at even when not stale
    this.db.database
      .prepare(
        'UPDATE memory_entries SET last_verified_at = ?, updated_at = ? WHERE id = ?'
      )
      .run(Date.now(), Date.now(), entry.id);

    return 'skipped';
  }

  private flagEntry(entry: MemoryEntry, reasoning: string): void {
    const now = Date.now();
    this.db.updateStatus(entry.id, 'needs_review', 'staleness-checker');

    // Append staleness reasoning to details
    const updatedDetails = [
      entry.details,
      `\n\n---\n**Staleness check (${new Date(now).toISOString()}):** ${reasoning}`,
    ]
      .filter(Boolean)
      .join('');

    this.db.database
      .prepare(
        'UPDATE memory_entries SET details = ?, last_verified_at = ?, updated_at = ? WHERE id = ?'
      )
      .run(updatedDetails.slice(0, 5000), now, now, entry.id);

    this.db.logAction({
      id: randomUUID(),
      project_id: entry.project_id,
      action: 'flag_stale',
      actor_wallet: 'staleness-checker',
      target_type: 'memory',
      target_id: entry.id,
      after_state: JSON.stringify({ status: 'needs_review', reasoning }),
      timestamp: now,
    });

    this.logger.info(
      { entryId: entry.id, title: entry.title },
      'staleness-checker: entry flagged as needs_review'
    );
  }
}
