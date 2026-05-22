import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryService } from '../application/memory-service.js';
import type { MemoryStorePort } from '../application/reasoner.js';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';
import type { Logger } from '@codemind/shared';
import type { MemoryEntry } from '@codemind/shared';

// ── Helpers ────────────────────────────────────────────────────────────────

function makeLogger(): Logger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
}

function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  const now = Date.now();
  return {
    id: 'entry-1',
    project_id: 'proj-1',
    title: 'Auth pattern',
    summary: 'JWT-based auth',
    category: 'convention',
    related_files: ['src/auth.ts'],
    tags: ['auth', 'jwt'],
    source: 'git_commit',
    confidence: 0.9,
    status: 'active',
    created_at: now,
    created_by: '0x' + 'a'.repeat(64),
    updated_at: now,
    updated_by: '0x' + 'a'.repeat(64),
    ...overrides,
  };
}

function makeStore(): MemoryStorePort {
  return {
    recall: vi.fn().mockResolvedValue({ results: [], total: 0 }),
    save: vi.fn().mockResolvedValue({ blobId: 'blob-1', id: 'store-1', namespace: 'proj-1' }),
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('MemoryService', () => {
  let store: MemoryStorePort;
  let db: SqliteCache;
  let logger: Logger;
  let service: MemoryService;

  beforeEach(() => {
    store = makeStore();
    db = new SqliteCache(':memory:');
    db.runMigrations();
    // Seed a project so foreign keys pass
    db.database
      .prepare(
        "INSERT INTO projects (id, name, owner_wallet, visibility, memwal_namespace, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run('proj-1', 'Test Project', '0x' + 'a'.repeat(64), 'private', 'proj-1', 'system', 'system', Date.now(), Date.now());
    logger = makeLogger();
    service = new MemoryService(store, db, logger);
  });

  describe('saveEntry', () => {
    it('persists to memory store and SQLite cache', async () => {
      const entry = makeEntry();
      const saved = await service.saveEntry(entry);
      expect(vi.mocked(store.save)).toHaveBeenCalledWith(JSON.stringify(entry), 'proj-1');
      expect(saved.blob_id).toBe('blob-1');
      expect(db.getEntry('entry-1')).toBeDefined();
    });

    it('writes audit log on save', async () => {
      await service.saveEntry(makeEntry());
      const log = db.getAuditLog('proj-1');
      expect(log.length).toBe(1);
      expect(log[0].action).toBe('memory.create');
    });

    it('marks old entry as superseded when supersedes is set', async () => {
      const old = makeEntry({ id: 'old-entry', status: 'active' });
      await service.saveEntry(old);
      const newEntry = makeEntry({ id: 'new-entry' });
      await service.saveEntry(newEntry, 'old-entry');
      const cached = db.getEntry('old-entry');
      expect(cached?.status).toBe('superseded');
      expect(cached?.superseded_by).toBe('new-entry');
    });
  });

  describe('searchEntries', () => {
    it('returns active entries enriched from SQLite', async () => {
      const entry = makeEntry();
      await service.saveEntry(entry);
      vi.mocked(store.recall).mockResolvedValue({
        results: [{ blobId: 'blob-1', text: JSON.stringify({ id: 'entry-1' }), distance: 0.1 }],
        total: 1,
      });
      const results = await service.searchEntries('auth', 'proj-1');
      expect(results.length).toBe(1);
      expect(results[0].id).toBe('entry-1');
    });

    it('skips entries with non-active status', async () => {
      const entry = makeEntry();
      await service.saveEntry(entry);
      db.updateStatus('entry-1', 'deleted', 'system');
      vi.mocked(store.recall).mockResolvedValue({
        results: [{ blobId: 'blob-1', text: JSON.stringify({ id: 'entry-1' }), distance: 0.1 }],
        total: 1,
      });
      const results = await service.searchEntries('auth', 'proj-1');
      expect(results.length).toBe(0);
    });

    it('skips malformed recall results', async () => {
      vi.mocked(store.recall).mockResolvedValue({
        results: [{ blobId: 'b1', text: 'not-json', distance: 0.1 }],
        total: 1,
      });
      const results = await service.searchEntries('auth', 'proj-1');
      expect(results.length).toBe(0);
    });
  });

  describe('getOverview', () => {
    it('returns up to top-20 active entries', async () => {
      await service.saveEntry(makeEntry({ id: 'e1' }));
      await service.saveEntry(makeEntry({ id: 'e2' }));
      const overview = service.getOverview('proj-1');
      expect(overview.length).toBe(2);
      expect(overview.every((e) => e.status === 'active')).toBe(true);
    });

    it('excludes deleted entries', async () => {
      await service.saveEntry(makeEntry({ id: 'e1' }));
      await service.saveEntry(makeEntry({ id: 'e2' }));
      db.updateStatus('e1', 'deleted', 'system');
      const overview = service.getOverview('proj-1');
      expect(overview.length).toBe(1);
      expect(overview[0].id).toBe('e2');
    });
  });

  describe('verifyEntry', () => {
    it('updates last_verified_at and writes audit', async () => {
      await service.saveEntry(makeEntry());
      const before = Date.now();
      const verified = service.verifyEntry('entry-1', '0x' + 'b'.repeat(64));
      expect(verified).not.toBeNull();
      expect(verified!.last_verified_at).toBeGreaterThanOrEqual(before);
      const log = db.getAuditLog('proj-1');
      expect(log.find((l) => l.action === 'memory.verify')).toBeDefined();
    });

    it('returns null for unknown id', () => {
      const result = service.verifyEntry('no-such-id', 'system');
      expect(result).toBeNull();
    });
  });

  describe('updateStatus', () => {
    it('returns true and updates status', async () => {
      await service.saveEntry(makeEntry());
      const ok = service.updateStatus('entry-1', 'needs_review', 'system');
      expect(ok).toBe(true);
      expect(db.getEntry('entry-1')?.status).toBe('needs_review');
    });

    it('returns false for unknown id', () => {
      expect(service.updateStatus('no-such', 'deleted', 'system')).toBe(false);
    });
  });

  describe('getEntry', () => {
    it('returns entry by id', async () => {
      await service.saveEntry(makeEntry());
      const entry = service.getEntry('entry-1');
      expect(entry?.title).toBe('Auth pattern');
    });

    it('returns undefined for unknown id', () => {
      expect(service.getEntry('unknown')).toBeUndefined();
    });
  });
});
