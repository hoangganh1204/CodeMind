import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';
import type { CachedMemoryEntry, AuditLogRow } from '../infrastructure/sqlite-cache.js';

function makeEntry(overrides: Partial<CachedMemoryEntry> = {}): CachedMemoryEntry {
  return {
    id: 'entry-1',
    project_id: 'proj-1',
    title: 'Test Entry',
    summary: 'A test memory entry summary',
    category: 'convention',
    related_files: '[]',
    tags: '["typescript","testing"]',
    source: 'manual',
    confidence: 0.9,
    status: 'active',
    created_at: 1716307200000,
    created_by: '0xabc',
    updated_at: 1716307200000,
    updated_by: '0xabc',
    ...overrides,
  };
}

function makeAuditRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: 'audit-1',
    project_id: 'proj-1',
    action: 'memory_created',
    actor_wallet: '0xabc',
    target_type: 'memory',
    target_id: 'entry-1',
    timestamp: 1716307200000,
    ...overrides,
  };
}

const SEED_PROJECT_SQL = `
  INSERT INTO projects (id, name, description, owner_wallet, visibility, memwal_namespace,
    status, created_at, created_by, updated_at, updated_by)
  VALUES ('proj-1', 'Test Project', '', '0xabc', 'private', 'proj-1',
    'active', 1716307200000, '0xabc', 1716307200000, '0xabc')
`;

describe('SqliteCache — in-memory SQLite', () => {
  let cache: SqliteCache;

  beforeEach(() => {
    cache = new SqliteCache(':memory:');
    cache.runMigrations();
    // Seed project row to satisfy FK constraint on memory_entries + audit_logs
    cache.database.exec(SEED_PROJECT_SQL);
  });

  afterEach(() => {
    cache.close();
  });

  describe('runMigrations()', () => {
    it('creates all tables without error', () => {
      // If migrations ran, we can insert into each table
      expect(() => cache.runMigrations()).not.toThrow();
    });

    it('is idempotent — running twice does not throw', () => {
      expect(() => cache.runMigrations()).not.toThrow();
    });
  });

  describe('cacheEntry() + getEntry()', () => {
    it('inserts and retrieves an entry by id', () => {
      const entry = makeEntry();
      cache.cacheEntry(entry);
      const result = cache.getEntry('entry-1');
      expect(result).toBeDefined();
      expect(result?.title).toBe('Test Entry');
      expect(result?.confidence).toBe(0.9);
    });

    it('returns undefined for unknown id', () => {
      expect(cache.getEntry('non-existent')).toBeUndefined();
    });

    it('upserts on duplicate id', () => {
      cache.cacheEntry(makeEntry({ title: 'Original' }));
      cache.cacheEntry(makeEntry({ title: 'Updated' }));
      expect(cache.getEntry('entry-1')?.title).toBe('Updated');
    });
  });

  describe('listEntries()', () => {
    it('returns entries for a project ordered by created_at desc', () => {
      cache.cacheEntry(makeEntry({ id: 'e1', created_at: 1000 }));
      cache.cacheEntry(makeEntry({ id: 'e2', created_at: 2000 }));
      const results = cache.listEntries('proj-1');
      expect(results[0].id).toBe('e2');
      expect(results[1].id).toBe('e1');
    });

    it('filters by status', () => {
      cache.cacheEntry(makeEntry({ id: 'e1', status: 'active' }));
      cache.cacheEntry(makeEntry({ id: 'e2', status: 'deleted' }));
      const active = cache.listEntries('proj-1', { status: 'active' });
      expect(active).toHaveLength(1);
      expect(active[0].id).toBe('e1');
    });

    it('filters by category', () => {
      cache.cacheEntry(makeEntry({ id: 'e1', category: 'convention' }));
      cache.cacheEntry(makeEntry({ id: 'e2', category: 'bug_fix' }));
      const results = cache.listEntries('proj-1', { category: 'bug_fix' });
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('e2');
    });

    it('respects limit and offset', () => {
      cache.cacheEntry(makeEntry({ id: 'e1', created_at: 1000 }));
      cache.cacheEntry(makeEntry({ id: 'e2', created_at: 2000 }));
      cache.cacheEntry(makeEntry({ id: 'e3', created_at: 3000 }));
      expect(cache.listEntries('proj-1', { limit: 2 })).toHaveLength(2);
      expect(cache.listEntries('proj-1', { limit: 2, offset: 2 })).toHaveLength(1);
    });
  });

  describe('searchByTags()', () => {
    it('returns entries whose tags overlap with the given list', () => {
      cache.cacheEntry(makeEntry({ id: 'e1', tags: '["typescript","testing"]' }));
      cache.cacheEntry(makeEntry({ id: 'e2', tags: '["python"]' }));
      const results = cache.searchByTags('proj-1', ['typescript']);
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('e1');
    });

    it('returns empty array when no tags match', () => {
      cache.cacheEntry(makeEntry({ tags: '["typescript"]' }));
      expect(cache.searchByTags('proj-1', ['java'])).toHaveLength(0);
    });

    it('returns empty array when tags list is empty', () => {
      cache.cacheEntry(makeEntry());
      expect(cache.searchByTags('proj-1', [])).toHaveLength(0);
    });

    it('excludes deleted entries', () => {
      cache.cacheEntry(makeEntry({ status: 'deleted', tags: '["typescript"]' }));
      expect(cache.searchByTags('proj-1', ['typescript'])).toHaveLength(0);
    });
  });

  describe('updateStatus()', () => {
    it('updates the status and updated_by fields', () => {
      cache.cacheEntry(makeEntry({ status: 'active' }));
      cache.updateStatus('entry-1', 'needs_review', '0xdef');
      const updated = cache.getEntry('entry-1');
      expect(updated?.status).toBe('needs_review');
      expect(updated?.updated_by).toBe('0xdef');
    });
  });

  describe('logAction() + getAuditLog()', () => {
    it('inserts an audit log and retrieves it', () => {
      cache.logAction(makeAuditRow());
      const logs = cache.getAuditLog('proj-1');
      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('memory_created');
    });

    it('returns logs in descending timestamp order', () => {
      cache.logAction(makeAuditRow({ id: 'a1', timestamp: 1000 }));
      cache.logAction(makeAuditRow({ id: 'a2', timestamp: 2000 }));
      const logs = cache.getAuditLog('proj-1');
      expect(logs[0].id).toBe('a2');
    });

    it('respects the limit parameter', () => {
      cache.logAction(makeAuditRow({ id: 'a1', timestamp: 1000 }));
      cache.logAction(makeAuditRow({ id: 'a2', timestamp: 2000 }));
      cache.logAction(makeAuditRow({ id: 'a3', timestamp: 3000 }));
      expect(cache.getAuditLog('proj-1', 2)).toHaveLength(2);
    });

    it('stores and retrieves before_state / after_state as JSON strings', () => {
      cache.logAction(
        makeAuditRow({
          before_state: JSON.stringify({ status: 'active' }),
          after_state: JSON.stringify({ status: 'deleted' }),
        })
      );
      const [log] = cache.getAuditLog('proj-1');
      expect(JSON.parse(log.before_state!)).toEqual({ status: 'active' });
      expect(JSON.parse(log.after_state!)).toEqual({ status: 'deleted' });
    });
  });
});
