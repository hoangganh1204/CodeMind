import { randomUUID } from 'node:crypto';
import type { Logger } from '@codemind/shared';
import { TOP_K_OVERVIEW, TOP_K_SEARCH } from '@codemind/shared';
import type { MemoryEntry, MemoryStatus } from '@codemind/shared';
import type { SqliteCache, CachedMemoryEntry, ListEntriesOptions } from '../infrastructure/sqlite-cache.js';
import type { MemoryStorePort } from './reasoner.js';

// ── Conversion helpers ──────────────────────────────────────────────────────

function entryToCached(e: MemoryEntry): CachedMemoryEntry {
  return {
    id: e.id,
    project_id: e.project_id,
    title: e.title,
    summary: e.summary,
    category: e.category,
    related_files: JSON.stringify(e.related_files),
    tags: JSON.stringify(e.tags),
    source: e.source,
    confidence: e.confidence,
    status: e.status,
    details: e.details,
    related_commits: e.related_commits ? JSON.stringify(e.related_commits) : undefined,
    related_prs: e.related_prs ? JSON.stringify(e.related_prs) : undefined,
    superseded_by: e.superseded_by,
    encryption_key_id: e.encryption_key_id,
    blob_id: e.blob_id,
    checksum: e.checksum,
    last_verified_at: e.last_verified_at,
    created_at: e.created_at,
    created_by: e.created_by,
    updated_at: e.updated_at,
    updated_by: e.updated_by,
  };
}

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
    status: r.status as MemoryStatus,
    details: r.details,
    related_commits: r.related_commits
      ? (JSON.parse(r.related_commits) as string[])
      : undefined,
    related_prs: r.related_prs ? (JSON.parse(r.related_prs) as number[]) : undefined,
    superseded_by: r.superseded_by,
    encryption_key_id: r.encryption_key_id,
    blob_id: r.blob_id,
    checksum: r.checksum,
    last_verified_at: r.last_verified_at,
    created_at: r.created_at,
    created_by: r.created_by,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

// ── Service ─────────────────────────────────────────────────────────────────

export class MemoryService {
  constructor(
    private readonly memoryStore: MemoryStorePort,
    private readonly db: SqliteCache,
    private readonly logger: Logger
  ) {}

  /** Save a new entry to MemWal + SQLite. Optionally mark an older entry as superseded. */
  async saveEntry(entry: MemoryEntry, supersedes?: string): Promise<MemoryEntry> {
    // 1. Cache in SQLite immediately so the entry is always visible in the dashboard,
    //    even if the MemWal/Walrus save times out or fails.
    this.db.cacheEntry(entryToCached(entry));

    // 2. Persist to MemWal (canonical semantic store); update blob_id on success.
    let savedEntry: MemoryEntry = entry;
    try {
      const stored = await this.memoryStore.save(JSON.stringify(entry), entry.project_id);
      savedEntry = { ...entry, blob_id: stored.blobId };
      // Patch blob_id into SQLite now that we have it
      this.db.cacheEntry(entryToCached(savedEntry));
    } catch (err) {
      this.logger.warn({ err, id: entry.id }, 'memory-service: MemWal save failed, entry cached in SQLite without blob_id');
    }

    // 3. Mark old entry as superseded
    if (supersedes) {
      this.db.updateStatus(supersedes, 'superseded', entry.updated_by);
      const old = this.db.getEntry(supersedes);
      if (old) {
        this.db.cacheEntry({
          ...old,
          superseded_by: savedEntry.id,
          updated_at: Date.now(),
          updated_by: savedEntry.updated_by,
        });
      }
    }

    // 4. Audit
    this.db.logAction({
      id: randomUUID(),
      project_id: savedEntry.project_id,
      action: 'memory.create',
      actor_wallet: savedEntry.created_by,
      target_type: 'memory',
      target_id: savedEntry.id,
      after_state: JSON.stringify({ title: savedEntry.title, status: savedEntry.status }),
      timestamp: Date.now(),
    });

    this.logger.info({ id: savedEntry.id, project: savedEntry.project_id, hasBlobId: !!savedEntry.blob_id }, 'memory-service: entry saved');
    return savedEntry;
  }

  /** Semantic search via MemWal, enriched with SQLite metadata. */
  async searchEntries(
    query: string,
    projectId: string,
    limit = TOP_K_SEARCH
  ): Promise<MemoryEntry[]> {
    const recall = await this.memoryStore.recall(query, projectId, limit);
    const entries: MemoryEntry[] = [];

    for (const result of recall.results) {
      try {
        const parsed = JSON.parse(result.text) as { id: string };
        const cached = this.db.getEntry(parsed.id);
        if (cached && cached.status === 'active') {
          entries.push(cachedToEntry(cached));
        }
      } catch {
        // Skip malformed blobs
      }
    }
    return entries;
  }

  /** Top-20 active entries ordered by recency — for project overview. */
  getOverview(projectId: string): MemoryEntry[] {
    return this.db
      .listEntries(projectId, { status: 'active', limit: TOP_K_OVERVIEW })
      .map(cachedToEntry);
  }

  /** Paginated/filtered list from SQLite. */
  listEntries(projectId: string, opts: ListEntriesOptions = {}): MemoryEntry[] {
    return this.db.listEntries(projectId, opts).map(cachedToEntry);
  }

  getEntry(id: string): MemoryEntry | undefined {
    const row = this.db.getEntry(id);
    return row ? cachedToEntry(row) : undefined;
  }

  /** Mark entry as verified and update last_verified_at. */
  verifyEntry(id: string, verifiedBy: string): MemoryEntry | null {
    const row = this.db.getEntry(id);
    if (!row) return null;
    const now = Date.now();
    const updated: CachedMemoryEntry = {
      ...row,
      last_verified_at: now,
      updated_at: now,
      updated_by: verifiedBy,
    };
    this.db.cacheEntry(updated);
    this.db.logAction({
      id: randomUUID(),
      project_id: row.project_id,
      action: 'memory.verify',
      actor_wallet: verifiedBy,
      target_type: 'memory',
      target_id: id,
      timestamp: now,
    });
    return cachedToEntry(updated);
  }

  /** Soft status change (active → needs_review → superseded → deleted). Returns false if not found. */
  updateStatus(id: string, status: MemoryStatus, updatedBy: string): boolean {
    const row = this.db.getEntry(id);
    if (!row) return false;
    this.db.updateStatus(id, status, updatedBy);
    this.db.logAction({
      id: randomUUID(),
      project_id: row.project_id,
      action: `memory.${status}`,
      actor_wallet: updatedBy,
      target_type: 'memory',
      target_id: id,
      timestamp: Date.now(),
    });
    return true;
  }
}
