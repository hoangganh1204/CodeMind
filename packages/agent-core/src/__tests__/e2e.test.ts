// E2E Integration Tests: T092, T093, T095

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';
import { MemoryService } from '../application/memory-service.js';
import { EventQueue } from '../application/event-queue.js';
import { Reasoner } from '../application/reasoner.js';
import { StalenessChecker } from '../application/staleness-checker.js';
import { createProjectRoutes } from '../interfaces/http/project-routes.js';
import { createMemoryRoutes } from '../interfaces/http/memory-routes.js';
import { createWebhookRoutes } from '../interfaces/http/webhook-routes.js';
import type { MemoryStorePort } from '../application/reasoner.js';
import type { MemoryEntry } from '@codemind/shared';

// ── Constants ────────────────────────────────────────────────────────────────

const JWT_SECRET = 'e2e-jwt-secret';
const WEBHOOK_SECRET = 'e2e-webhook-secret';
const OWNER = '0x' + 'a'.repeat(64);
const STALE_CUTOFF = Date.now() - 31 * 86_400_000; // 31 days ago

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as never;
}

function sign(body: string): string {
  return 'sha256=' + createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
}

function makeStore(): MemoryStorePort & {
  recall: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
} {
  return {
    recall: vi.fn().mockResolvedValue({ results: [], total: 0 }),
    save: vi.fn().mockResolvedValue({ blobId: 'blob-e2e-1', id: 'store-1', namespace: 'ns' }),
  };
}

async function makeApp(
  db: SqliteCache,
  queue: EventQueue,
  memoryService: MemoryService
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(rateLimit, { global: false });
  await app.register(jwt, { secret: JWT_SECRET });
  await app.register(createProjectRoutes(db), { prefix: '/api/v1/projects' });
  await app.register(createMemoryRoutes(memoryService, db), {
    prefix: '/api/v1/projects/:id/memory',
  });
  await app.register(createWebhookRoutes(queue, WEBHOOK_SECRET), {
    prefix: '/api/v1/webhooks',
  });
  return app;
}

function makeToken(app: FastifyInstance, wallet: string): string {
  return app.jwt.sign({ wallet }, { expiresIn: '1h' });
}

// ── T092: Solo dev context switching ─────────────────────────────────────────

describe('T092 [US1]: solo dev context switching', () => {
  it('webhook → auto-extract → entry stored in memory → searchable with blob citation', async () => {
    const db = new SqliteCache(':memory:');
    db.runMigrations();

    const store = makeStore();
    const logger = makeLogger();
    const queue = new EventQueue(logger);
    const memoryService = new MemoryService(store, db, logger);

    // Mock Claude for Reasoner — architectural decision commit
    const mockClaude = {
      classify: vi.fn().mockResolvedValue({
        isSignificant: true,
        confidence: 0.9,
        category: 'architectural_decision',
      }),
      extractKnowledge: vi.fn().mockResolvedValue({
        title: 'Use JWT for authentication',
        summary: 'All auth must use HS256 JWT tokens signed with env secret',
        details: 'See src/auth.ts for the reference implementation.',
        relatedFiles: ['src/auth.ts'],
        tags: ['auth', 'jwt', 'security'],
      }),
      detectConflict: vi.fn().mockResolvedValue({ outcome: 'new' }),
    };

    const reasoner = new Reasoner(mockClaude as never, store, logger);
    const app = await makeApp(db, queue, memoryService);

    // Step 1: Create project via REST API
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: {
        authorization: `Bearer ${makeToken(app, OWNER)}`,
        'content-type': 'application/json',
      },
      payload: JSON.stringify({ name: 'Solo Dev Project', visibility: 'private' }),
    });
    expect(projectRes.statusCode).toBe(201);
    const { id: projectId } = JSON.parse(projectRes.body) as { id: string };

    // Step 2: Simulate HMAC-signed GitHub push webhook
    const pushPayload = {
      repository: { full_name: 'owner/codemind' },
      head_commit: {
        id: 'sha-e2e-001',
        message: 'feat: add JWT authentication middleware',
        author: { name: 'Solo Dev' },
        added: ['src/auth.ts'],
        modified: [],
        removed: [],
      },
      commits: [],
    };
    const body = JSON.stringify(pushPayload);
    const webhookRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/github/${projectId}`,
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': sign(body),
      },
      payload: body,
    });
    expect(webhookRes.statusCode).toBe(202);
    expect(queue.size).toBe(1);

    // Step 3: Dequeue and process through Reasoner pipeline
    const event = queue.dequeue();
    expect(event?.type).toBe('commit');
    if (event?.type !== 'commit') throw new Error('Expected commit event');
    expect(event.commit_sha).toBe('sha-e2e-001');
    expect(event.project_id).toBe(projectId);

    const result = await reasoner.processCommitEvent(event);
    expect(result).not.toBeNull();
    if (!result) throw new Error('Reasoner returned null unexpectedly');

    expect(result.entry.category).toBe('architectural_decision');
    expect(result.entry.confidence).toBeGreaterThanOrEqual(0.7);

    // Step 4: Persist via MemoryService — gets MemWal blob_id (citation)
    const savedEntry = await memoryService.saveEntry(result.entry, result.supersedes);
    expect(savedEntry.blob_id).toBe('blob-e2e-1'); // Walrus citation

    // Step 5: Entry visible in listing
    const token = makeToken(app, OWNER);
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/memory`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body) as { data: MemoryEntry[] };
    const found = listBody.data.find((e) => e.id === savedEntry.id);
    expect(found).toBeDefined();
    expect(found!.blob_id).toBe('blob-e2e-1');

    // Step 6: Semantic search returns entry with citation (blob_id)
    store.recall.mockResolvedValueOnce({
      results: [
        { blobId: 'blob-e2e-1', text: JSON.stringify({ id: savedEntry.id }), distance: 0.05 },
      ],
      total: 1,
    });
    const searchRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/memory/search`,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ query: 'JWT authentication' }),
    });
    expect(searchRes.statusCode).toBe(200);
    const searchBody = JSON.parse(searchRes.body) as { data: MemoryEntry[] };
    expect(searchBody.data).toHaveLength(1);
    expect(searchBody.data[0].id).toBe(savedEntry.id);
    expect(searchBody.data[0].blob_id).toBe('blob-e2e-1'); // citation confirmed
  });
});

// ── T093: Teammate onboarding ─────────────────────────────────────────────────

describe('T093 [US2]: teammate onboarding — project overview', () => {
  it('returns at most 20 active entries when 25 are seeded', async () => {
    const db = new SqliteCache(':memory:');
    db.runMigrations();

    const store = makeStore();
    const logger = makeLogger();
    const queue = new EventQueue(logger);
    const memoryService = new MemoryService(store, db, logger);
    const app = await makeApp(db, queue, memoryService);
    const token = makeToken(app, OWNER);

    // Create project via API (creator becomes owner member)
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'Team Project', visibility: 'private' }),
    });
    expect(projectRes.statusCode).toBe(201);
    const { id: projectId } = JSON.parse(projectRes.body) as { id: string };

    // Seed 25 entries with varying confidence (all active)
    const now = Date.now();
    for (let i = 0; i < 25; i++) {
      db.cacheEntry({
        id: `onboard-entry-${i}`,
        project_id: projectId,
        title: `Convention ${i}`,
        summary: `Summary for entry ${i}`,
        category: 'convention',
        related_files: '[]',
        tags: '[]',
        source: 'manual',
        confidence: Math.min(0.5 + i * 0.02, 1.0),
        status: 'active',
        created_at: now + i * 1000,
        created_by: OWNER,
        updated_at: now + i * 1000,
        updated_by: OWNER,
      });
    }

    // Call project overview endpoint
    const overviewRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/memory/overview`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(overviewRes.statusCode).toBe(200);
    const { data } = JSON.parse(overviewRes.body) as { data: MemoryEntry[] };

    // Top-20 limit enforced
    expect(data.length).toBeLessThanOrEqual(20);
    expect(data.length).toBeGreaterThan(0);
    // All returned entries must be active
    expect(data.every((e) => e.status === 'active')).toBe(true);
  });

  it('excludes deleted entries from overview', async () => {
    const db = new SqliteCache(':memory:');
    db.runMigrations();

    const store = makeStore();
    const logger = makeLogger();
    const queue = new EventQueue(logger);
    const memoryService = new MemoryService(store, db, logger);
    const app = await makeApp(db, queue, memoryService);
    const token = makeToken(app, OWNER);

    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'Team Project 2', visibility: 'private' }),
    });
    const { id: projectId } = JSON.parse(projectRes.body) as { id: string };
    const now = Date.now();

    // Seed 3 entries, 1 deleted
    for (let i = 0; i < 3; i++) {
      db.cacheEntry({
        id: `team-entry-${i}`,
        project_id: projectId,
        title: `Entry ${i}`,
        summary: `Summary ${i}`,
        category: 'convention',
        related_files: '[]',
        tags: '[]',
        source: 'manual',
        confidence: 0.8,
        status: i === 1 ? 'deleted' : 'active',
        created_at: now + i,
        created_by: OWNER,
        updated_at: now + i,
        updated_by: OWNER,
      });
    }

    const overviewRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/memory/overview`,
      headers: { authorization: `Bearer ${token}` },
    });
    const { data } = JSON.parse(overviewRes.body) as { data: MemoryEntry[] };
    expect(data.length).toBe(2);
    expect(data.some((e) => e.id === 'team-entry-1')).toBe(false); // deleted excluded
  });
});

// ── T095: Staleness detection ─────────────────────────────────────────────────

describe('T095 [US4]: staleness — entry flagged needs_review after file changes', () => {
  let db: SqliteCache;
  let app: FastifyInstance;
  let projectId: string;
  let token: string;

  beforeEach(async () => {
    db = new SqliteCache(':memory:');
    db.runMigrations();

    const store = makeStore();
    const logger = makeLogger();
    const queue = new EventQueue(logger);
    const memoryService = new MemoryService(store, db, logger);
    app = await makeApp(db, queue, memoryService);
    token = makeToken(app, OWNER);

    // Create project via API
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'Staleness Project', visibility: 'private' }),
    });
    ({ id: projectId } = JSON.parse(projectRes.body) as { id: string });
  });

  it('flags stale entry when Claude detects the related file has diverged', async () => {
    const entryId = 'stale-entry-1';

    // Seed stale entry (last_verified_at = 31+ days ago)
    db.database
      .prepare(
        `INSERT INTO memory_entries (
          id, project_id, title, summary, category, related_files, tags,
          source, confidence, status, last_verified_at,
          created_at, created_by, updated_at, updated_by
        ) VALUES (?, ?, 'Cursor pagination convention', 'Always use cursor-based pagination',
                  'convention', ?, '[]', 'manual', 0.9, 'active', ?,
                  ?, ?, ?, ?)`
      )
      .run(
        entryId,
        projectId,
        JSON.stringify(['src/api.ts']),
        STALE_CUTOFF - 1000,         // last_verified_at: stale
        STALE_CUTOFF - 2000,         // created_at
        OWNER,
        STALE_CUTOFF - 2000,         // updated_at
        OWNER
      );

    // Verify entry starts as active
    expect(db.getEntry(entryId)?.status).toBe('active');

    // Mock: file content has changed, Claude says it's stale
    const mockClaude = {
      checkStaleness: vi.fn().mockResolvedValue({
        isStale: true,
        reasoning: 'API now uses offset-based pagination, cursor convention is outdated',
      }),
    };
    const mockFileContent = {
      fetchFileContent: vi
        .fn()
        .mockResolvedValue('export function getUsers(offset: number, limit: number) { ... }'),
    };

    // Run staleness check
    const checker = new StalenessChecker(
      db,
      mockClaude as never,
      mockFileContent,
      makeLogger()
    );
    const report = await checker.run(projectId, 'owner', 'codemind');

    expect(report.checked).toBe(1);
    expect(report.flagged).toBe(1);

    // Direct DB verification
    const row = db.getEntry(entryId);
    expect(row?.status).toBe('needs_review');
    expect(row?.details).toContain('offset-based pagination');

    // API verification — entry visible with needs_review status
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/memory?status=needs_review`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body) as { data: MemoryEntry[] };
    const flagged = listBody.data.find((e) => e.id === entryId);
    expect(flagged).toBeDefined();
    expect(flagged!.status).toBe('needs_review');
  });

  it('does NOT flag entry when Claude says file content is still accurate', async () => {
    const entryId = 'fresh-entry-1';

    db.database
      .prepare(
        `INSERT INTO memory_entries (
          id, project_id, title, summary, category, related_files, tags,
          source, confidence, status, last_verified_at,
          created_at, created_by, updated_at, updated_by
        ) VALUES (?, ?, 'JWT convention', 'Use HS256 JWT',
                  'convention', ?, '[]', 'manual', 0.9, 'active', ?,
                  ?, ?, ?, ?)`
      )
      .run(
        entryId,
        projectId,
        JSON.stringify(['src/auth.ts']),
        STALE_CUTOFF - 1000,
        STALE_CUTOFF - 2000,
        OWNER,
        STALE_CUTOFF - 2000,
        OWNER
      );

    const mockClaude = {
      checkStaleness: vi.fn().mockResolvedValue({
        isStale: false,
        reasoning: 'JWT implementation unchanged',
      }),
    };
    const mockFileContent = {
      fetchFileContent: vi.fn().mockResolvedValue('export function signToken(payload: object) { ... }'),
    };

    const checker = new StalenessChecker(
      db,
      mockClaude as never,
      mockFileContent,
      makeLogger()
    );
    const report = await checker.run(projectId, 'owner', 'codemind');

    expect(report.flagged).toBe(0);
    expect(db.getEntry(entryId)?.status).toBe('active');
  });
});
