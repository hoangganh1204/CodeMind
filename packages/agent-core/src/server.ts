import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import { validateEnv, createLogger } from '@codemind/shared';
import type { Env } from '@codemind/shared';
import type { FastifyInstance } from 'fastify';
import { createAuthRoutes } from './interfaces/http/auth-routes';

export interface AppOptions {
  /** Pre-validated env — pass in tests to skip process.exit() */
  env?: Env;
}

/**
 * Builds and configures the Fastify application without starting it.
 * Call `app.listen()` separately to start accepting connections.
 */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const env = opts.env ?? validateEnv();
  const logger = createLogger('agent-core');

  const app = Fastify({ logger });

  // CORS — allow configured origins
  await app.register(cors, {
    origin: env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()),
    credentials: true,
  });

  // Global rate-limit defaults (per-route limits can override)
  await app.register(rateLimit, {
    global: false, // opt-in per route
    max: 100,
    timeWindow: '1 minute',
    allowList: [],
  });

  // JWT — HS256 with env secret
  await app.register(jwt, { secret: env.JWT_SECRET });

  // Auth routes (own nonce store per app instance — safe for tests)
  const nonceStore = new Map<string, { nonce: string; expiresAt: number }>();
  await app.register(createAuthRoutes(nonceStore), { prefix: '/api/v1/auth' });

  // Health check (no auth)
  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}

/** Entry point: builds the app then starts listening. */
async function main(): Promise<void> {
  const env = validateEnv();
  const app = await buildApp({ env });
  try {
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

// Only run when executed directly (not when imported in tests)
if (require.main === module) {
  void main();
}
