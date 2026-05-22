// T083: Unit tests for StalenessChecker

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StalenessChecker } from '../application/staleness-checker.js';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';

const STALE_CUTOFF = Date.now() - 31 * 86_400_000; // 31 days ago — definitely stale
const FRESH_TS = Date.now() - 1 * 86_400_000;        // 1 day ago — still fresh

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as never;

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeDb(): SqliteCache {
  const db = new SqliteCache(':memory:');
  db.runMigrations();

  // Seed a project
  db.database
    .prepare(
      `INSERT INTO projects (id, name, owner_wallet, visibility, memwal_namespace,
         created_by, updated_by, created_at, updated_at)
       VALUES ('proj-1', 'Test', '0xabc', 'private', 'ns1', '0xabc', '0xabc', ?, ?)`
    )
    .run(Date.now(), Date.now());

  return db;
}

function seedEntry(
  db: SqliteCache,
  id: string,
  relatedFiles: string[],
  lastVerifiedAt: number | null = null
): void {
  db.database
    .prepare(
      `INSERT INTO memory_entries (
         id, project_id, title, summary, category, related_files, tags,
         source, confidence, status, last_verified_at,
         created_at, created_by, updated_at, updated_by
       ) VALUES (?, 'proj-1', 'Entry', 'Summary', 'convention', ?, '[]',
                 'manual', 0.9, 'active', ?,
                 ?, '0xabc', ?, '0xabc')`
    )
    .run(
      id,
      JSON.stringify(relatedFiles),
      lastVerifiedAt,
      STALE_CUTOFF - 1000,
      STALE_CUTOFF - 1000
    );
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('StalenessChecker', () => {
  let db: SqliteCache;
  let mockClaude: { checkStaleness: ReturnType<typeof vi.fn> };
  let mockFileContent: { fetchFileContent: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    db = makeDb();
    mockClaude = { checkStaleness: vi.fn() };
    mockFileContent = { fetchFileContent: vi.fn() };
    vi.clearAllMocks();
  });

  it('flags stale entry when Claude says isStale=true', async () => {
    seedEntry(db, 'e1', ['src/api.ts']);
    mockFileContent.fetchFileContent.mockResolvedValue('export const foo = 1;');
    mockClaude.checkStaleness.mockResolvedValue({
      isStale: true,
      reasoning: 'API has changed significantly',
    });

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.flagged).toBe(1);
    expect(report.checked).toBe(1);

    const row = db.getEntry('e1');
    expect(row?.status).toBe('needs_review');
    expect(row?.details).toContain('API has changed significantly');
  });

  it('does NOT flag when Claude says isStale=false', async () => {
    seedEntry(db, 'e2', ['src/api.ts']);
    mockFileContent.fetchFileContent.mockResolvedValue('// current content');
    mockClaude.checkStaleness.mockResolvedValue({ isStale: false, reasoning: 'still accurate' });

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.flagged).toBe(0);
    expect(report.skipped).toBe(1);

    const row = db.getEntry('e2');
    expect(row?.status).toBe('active');
    expect(row?.last_verified_at).toBeGreaterThan(STALE_CUTOFF);
  });

  it('skips entries with no related_files', async () => {
    seedEntry(db, 'e3', []);
    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.skipped).toBe(1);
    expect(mockFileContent.fetchFileContent).not.toHaveBeenCalled();
    expect(mockClaude.checkStaleness).not.toHaveBeenCalled();
  });

  it('flags entry when related file no longer exists (fetchFileContent returns null)', async () => {
    seedEntry(db, 'e4', ['deleted/file.ts']);
    mockFileContent.fetchFileContent.mockResolvedValue(null);

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.flagged).toBe(1);
    const row = db.getEntry('e4');
    expect(row?.status).toBe('needs_review');
  });

  it('skips entry when file fetch throws', async () => {
    seedEntry(db, 'e5', ['src/api.ts']);
    mockFileContent.fetchFileContent.mockRejectedValue(new Error('network error'));

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.skipped).toBe(1);
    const row = db.getEntry('e5');
    expect(row?.status).toBe('active');
  });

  it('skips entry when Claude throws', async () => {
    seedEntry(db, 'e6', ['src/api.ts']);
    mockFileContent.fetchFileContent.mockResolvedValue('content');
    mockClaude.checkStaleness.mockRejectedValue(new Error('claude error'));

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.skipped).toBe(1);
    expect(db.getEntry('e6')?.status).toBe('active');
  });

  it('does NOT check entries verified recently (within threshold)', async () => {
    // Entry with last_verified_at within the last 30 days — should NOT appear in query
    db.database
      .prepare(
        `INSERT INTO memory_entries (
           id, project_id, title, summary, category, related_files, tags,
           source, confidence, status, last_verified_at,
           created_at, created_by, updated_at, updated_by
         ) VALUES ('fresh', 'proj-1', 'Fresh', 'Summary', 'convention', '["f.ts"]',
                   '[]', 'manual', 0.9, 'active', ?,
                   ?, '0xabc', ?, '0xabc')`
      )
      .run(FRESH_TS, Date.now(), Date.now());

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.checked).toBe(0);
    expect(mockClaude.checkStaleness).not.toHaveBeenCalled();
  });

  it('returns correct report counts for mixed entries', async () => {
    seedEntry(db, 'stale-1', ['src/a.ts']);
    seedEntry(db, 'no-files', []);
    seedEntry(db, 'fresh-check', ['src/b.ts']);

    mockFileContent.fetchFileContent.mockResolvedValue('content');
    mockClaude.checkStaleness
      .mockResolvedValueOnce({ isStale: true, reasoning: 'changed' })
      .mockResolvedValueOnce({ isStale: false, reasoning: 'fine' });

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    const report = await checker.run('proj-1', 'owner', 'repo');

    expect(report.checked).toBe(3);
    expect(report.flagged).toBe(1);
    expect(report.skipped).toBe(2);
  });

  it('writes audit log when entry is flagged', async () => {
    seedEntry(db, 'audit-test', ['src/api.ts']);
    mockFileContent.fetchFileContent.mockResolvedValue('content');
    mockClaude.checkStaleness.mockResolvedValue({ isStale: true, reasoning: 'outdated' });

    const checker = new StalenessChecker(db, mockClaude as never, mockFileContent, logger);
    await checker.run('proj-1', 'owner', 'repo');

    const log = db.getAuditLog('proj-1', 10);
    const staleLog = log.find((l) => l.action === 'flag_stale' && l.target_id === 'audit-test');
    expect(staleLog).toBeDefined();
    expect(staleLog?.after_state).toContain('needs_review');
  });
});
