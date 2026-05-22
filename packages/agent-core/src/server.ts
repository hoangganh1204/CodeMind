import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import { validateEnv, createLogger } from '@codemind/shared';
import type { Env } from '@codemind/shared';
import type { FastifyInstance } from 'fastify';
// Dynamic import required: memory-sdk is ESM-only, agent-core is CJS
type CreateMemoryStore = typeof import('@codemind/memory-sdk')['createMemoryStore'];
let _createMemoryStore: CreateMemoryStore;
async function getCreateMemoryStore(): Promise<CreateMemoryStore> {
  if (!_createMemoryStore) {
    const mod = await import('@codemind/memory-sdk');
    _createMemoryStore = mod.createMemoryStore;
  }
  return _createMemoryStore;
}
import { SqliteCache } from './infrastructure/sqlite-cache.js';
import { ClaudeClient } from './infrastructure/claude-client.js';
import { OctokitClient } from './infrastructure/octokit-client.js';
import { MemoryService } from './application/memory-service.js';
import { Reasoner } from './application/reasoner.js';
import { StalenessChecker } from './application/staleness-checker.js';
import { EventQueue } from './application/event-queue.js';
import { AgentLoop } from './application/agent-loop.js';
import { createAuthRoutes } from './interfaces/http/auth-routes.js';
import { createProjectRoutes } from './interfaces/http/project-routes.js';
import { createMemoryRoutes } from './interfaces/http/memory-routes.js';
import { createWebhookRoutes } from './interfaces/http/webhook-routes.js';
import { StaleCheckJob } from './interfaces/jobs/stale-check-job.js';

export interface AppOptions {
  /** Pre-validated env — pass in tests to skip process.exit() */
  env?: Env;
}

/**
 * Builds and configures the Fastify application without starting it.
 * Returns the Fastify instance; call `app.listen()` to start.
 */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const env = opts.env ?? validateEnv();
  const logger = createLogger('agent-core');

  const app = Fastify({ logger: { level: env.LOG_LEVEL } });

  // ── Plugins ────────────────────────────────────────────────────────────────

  await app.register(cors, {
    origin: env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()),
    credentials: true,
  });

  await app.register(rateLimit, {
    global: false,
    max: 100,
    timeWindow: '1 minute',
    allowList: [],
  });

  await app.register(jwt, { secret: env.JWT_SECRET });

  // ── Infrastructure ─────────────────────────────────────────────────────────

  const db = new SqliteCache(env.SQLITE_PATH);
  db.runMigrations();
  const claude = new ClaudeClient(logger, { apiKey: env.DEEPSEEK_API_KEY });
  const octokit = new OctokitClient(logger, { auth: env.GITHUB_TOKEN });

  const createMemoryStore = await getCreateMemoryStore();
  const memoryStore = await createMemoryStore({
    memwal: {
      key: env.MEMWAL_DELEGATE_KEY,
      accountId: env.MEMWAL_ACCOUNT_ID,
      serverUrl: env.MEMWAL_SERVER_URL,
    },
    fallback: {
      publisherUrl: env.WALRUS_PUBLISHER_URL,
      aggregatorUrl: env.WALRUS_AGGREGATOR_URL,
    },
  });

  // ── Application services ───────────────────────────────────────────────────

  const memoryService = new MemoryService(memoryStore, db, logger);
  const reasoner = new Reasoner(claude, memoryStore, logger, env.CONFIDENCE_THRESHOLD);
  const stalenessChecker = new StalenessChecker(db, claude, octokit, logger);
  const queue = new EventQueue(logger);

  // ── Background jobs ────────────────────────────────────────────────────────

  const agentLoop = new AgentLoop('global', queue, reasoner, memoryService, logger, octokit);
  agentLoop.start();

  const staleJob = new StaleCheckJob(stalenessChecker, db, logger);
  staleJob.start();

  // Store shared services on app so routes can access them if needed
  app.decorate('services', { db, memoryService, reasoner, queue });

  // ── Routes ─────────────────────────────────────────────────────────────────

  const nonceStore = new Map<string, { nonce: string; expiresAt: number }>();
  await app.register(createAuthRoutes(nonceStore), { prefix: '/api/v1/auth' });
  await app.register(createWebhookRoutes(queue, env.GITHUB_WEBHOOK_SECRET), { prefix: '/api/v1/webhooks' });

  // Project routes + memory routes nested under /:id/memory to avoid prefix conflicts
  await app.register(async (projPlugin) => {
    await projPlugin.register(createProjectRoutes(db));
    await projPlugin.register(async (idPlugin) => {
      await idPlugin.register(createMemoryRoutes(memoryService, db), { prefix: '/memory' });
    }, { prefix: '/:id' });
  }, { prefix: '/api/v1/projects' });

  app.get('/health', async () => ({ status: 'ok', ts: Date.now() }));

  return app;
}
