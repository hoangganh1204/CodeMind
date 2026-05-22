import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import type { FastifyInstance } from 'fastify';
import {
  createAuthRoutes,
  isValidWallet,
  buildSignMessage,
  verifySuiSignature,
} from '../interfaces/http/auth-routes.js';
import type { NonceStore } from '../interfaces/http/auth-routes.js';
import { authenticate, requireRole } from '../interfaces/http/middleware.js';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';

// ---------- helpers ----------

const VALID_WALLET = '0x' + 'a'.repeat(64);
const JWT_SECRET = 'supersecretkey-at-least-32-chars!!';

// Rate-limit plugin is NOT registered in tests (@fastify/rate-limit@9 is Fastify-4-only).
// Per-route config: { rateLimit: ... } is silently ignored without the plugin — tested in prod.
function makeApp(nonceStore: NonceStore): FastifyInstance {
  const app = Fastify({ logger: false });
  app.register(jwt, { secret: JWT_SECRET });
  app.register(createAuthRoutes(nonceStore), { prefix: '/auth' });
  return app;
}

// ---------- unit: wallet validation ----------

describe('isValidWallet()', () => {
  it('accepts valid 0x+64hex address', () => {
    expect(isValidWallet(VALID_WALLET)).toBe(true);
  });
  it('rejects address shorter than 64 hex', () => {
    expect(isValidWallet('0x' + 'a'.repeat(63))).toBe(false);
  });
  it('rejects address without 0x prefix', () => {
    expect(isValidWallet('a'.repeat(64))).toBe(false);
  });
  it('rejects non-hex characters', () => {
    expect(isValidWallet('0x' + 'g'.repeat(64))).toBe(false);
  });
});

// ---------- unit: sign message ----------

describe('buildSignMessage()', () => {
  it('includes wallet and nonce', () => {
    const msg = buildSignMessage('0x' + 'a'.repeat(64), 'abc123');
    expect(msg).toContain(VALID_WALLET);
    expect(msg).toContain('abc123');
  });
});

// ---------- unit: signature verification stub ----------

describe('verifySuiSignature()', () => {
  it('returns true for non-empty signature', () => {
    expect(verifySuiSignature(VALID_WALLET, 'msg', 'sig')).toBe(true);
  });
  it('returns false for empty signature', () => {
    expect(verifySuiSignature(VALID_WALLET, 'msg', '')).toBe(false);
  });
});

// ---------- integration: auth routes ----------

describe('POST /auth/nonce', () => {
  let app: FastifyInstance;
  let nonceStore: NonceStore;

  beforeEach(async () => {
    nonceStore = new Map();
    app = makeApp(nonceStore);
    await app.ready();
  });
  afterEach(() => app.close());

  it('returns nonce and message for valid wallet', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/nonce',
      payload: { wallet: VALID_WALLET },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ nonce: string; message: string }>();
    expect(typeof body.nonce).toBe('string');
    expect(body.nonce.length).toBeGreaterThan(0);
    expect(body.message).toContain(VALID_WALLET);
  });

  it('stores nonce in the nonce store', async () => {
    await app.inject({
      method: 'POST',
      url: '/auth/nonce',
      payload: { wallet: VALID_WALLET },
    });
    expect(nonceStore.has(VALID_WALLET)).toBe(true);
  });

  it('returns 400 for invalid wallet address', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/nonce',
      payload: { wallet: '0xinvalid' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when wallet field is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/nonce', payload: {} });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /auth/verify', () => {
  let app: FastifyInstance;
  let nonceStore: NonceStore;

  beforeEach(async () => {
    nonceStore = new Map();
    app = makeApp(nonceStore);
    await app.ready();
  });
  afterEach(() => app.close());

  function seedNonce(wallet: string, nonce: string, expiresAt?: number) {
    nonceStore.set(wallet, { nonce, expiresAt: expiresAt ?? Date.now() + 300_000 });
  }

  it('issues a JWT token for valid nonce + signature', async () => {
    seedNonce(VALID_WALLET, 'test-nonce-123');
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: '0xdeadbeef' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ token: string }>();
    expect(typeof body.token).toBe('string');
    expect(body.token.split('.').length).toBe(3); // JWT format
  });

  it('JWT payload contains the wallet address', async () => {
    seedNonce(VALID_WALLET, 'nonce-abc');
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: 'any-sig' },
    });
    const { token } = res.json<{ token: string }>();
    const decoded = app.jwt.decode<{ wallet: string }>(token);
    expect(decoded?.wallet).toBe(VALID_WALLET);
  });

  it('consumes the nonce after successful verify', async () => {
    seedNonce(VALID_WALLET, 'consume-me');
    await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: 'sig' },
    });
    expect(nonceStore.has(VALID_WALLET)).toBe(false);
  });

  it('returns 401 when no nonce exists for wallet', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: 'sig' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 when nonce has expired', async () => {
    seedNonce(VALID_WALLET, 'old-nonce', Date.now() - 1);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: 'sig' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 when signature is empty', async () => {
    seedNonce(VALID_WALLET, 'nonce-xyz');
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: VALID_WALLET, signature: '' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 400 for invalid wallet address', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify',
      payload: { wallet: 'bad-wallet', signature: 'sig' },
    });
    expect(res.statusCode).toBe(400);
  });
});

// ---------- unit: JWT authenticate middleware ----------

describe('authenticate middleware', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify({ logger: false });
    app.register(jwt, { secret: JWT_SECRET });
    // Protected test route
    app.get('/protected', { preHandler: [authenticate] }, async (req) => ({ wallet: req.wallet }));
    await app.ready();
  });
  afterEach(() => app.close());

  it('attaches wallet to request when JWT is valid', async () => {
    const token = app.jwt.sign({ wallet: VALID_WALLET });
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ wallet: string }>().wallet).toBe(VALID_WALLET);
  });

  it('returns 401 when Authorization header is missing', async () => {
    const res = await app.inject({ method: 'GET', url: '/protected' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 for an invalid token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: 'Bearer not.a.jwt' },
    });
    expect(res.statusCode).toBe(401);
  });
});

// ---------- unit: requireRole RBAC middleware ----------

describe('requireRole middleware', () => {
  let app: FastifyInstance;
  let db: SqliteCache;

  const PROJECT_ID = 'proj-rbac-1';
  const OWNER_WALLET = '0x' + '1'.repeat(64);
  const EDITOR_WALLET = '0x' + '2'.repeat(64);
  const VIEWER_WALLET = '0x' + '3'.repeat(64);

  beforeEach(async () => {
    db = new SqliteCache(':memory:');
    db.runMigrations();

    // Seed project + members
    const now = Date.now();
    db.database.prepare(
      `INSERT INTO projects (id, name, description, owner_wallet, visibility, memwal_namespace, status, created_at, created_by, updated_at, updated_by)
       VALUES (?, 'RBAC Project', '', ?, 'private', ?, 'active', ?, ?, ?, ?)`
    ).run(PROJECT_ID, OWNER_WALLET, PROJECT_ID, now, OWNER_WALLET, now, OWNER_WALLET);

    const insertMember = db.database.prepare(
      `INSERT INTO members (id, project_id, wallet_address, role, status, created_at, created_by, updated_at, updated_by)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    );
    insertMember.run('m1', PROJECT_ID, OWNER_WALLET, 'owner', now, OWNER_WALLET, now, OWNER_WALLET);
    insertMember.run('m2', PROJECT_ID, EDITOR_WALLET, 'editor', now, OWNER_WALLET, now, OWNER_WALLET);
    insertMember.run('m3', PROJECT_ID, VIEWER_WALLET, 'viewer', now, OWNER_WALLET, now, OWNER_WALLET);

    app = Fastify({ logger: false });
    app.register(jwt, { secret: JWT_SECRET });

    // Decorate request.wallet (normally done by authenticate in a real request)
    app.decorateRequest('wallet', '');

    // Routes to test each role threshold
    app.get<{ Params: { id: string } }>(
      '/projects/:id/viewer-route',
      { preHandler: [async (req) => { req.wallet = req.headers['x-wallet'] as string; }, requireRole(db, 'viewer')] },
      async () => ({ ok: true })
    );
    app.get<{ Params: { id: string } }>(
      '/projects/:id/editor-route',
      { preHandler: [async (req) => { req.wallet = req.headers['x-wallet'] as string; }, requireRole(db, 'editor')] },
      async () => ({ ok: true })
    );
    app.get<{ Params: { id: string } }>(
      '/projects/:id/owner-route',
      { preHandler: [async (req) => { req.wallet = req.headers['x-wallet'] as string; }, requireRole(db, 'owner')] },
      async () => ({ ok: true })
    );
    await app.ready();
  });
  afterEach(() => { db.close(); return app.close(); });

  it('allows owner to access owner-only route', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/owner-route`,
      headers: { 'x-wallet': OWNER_WALLET },
    });
    expect(res.statusCode).toBe(200);
  });

  it('denies editor access to owner-only route', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/owner-route`,
      headers: { 'x-wallet': EDITOR_WALLET },
    });
    expect(res.statusCode).toBe(403);
  });

  it('allows editor to access editor route', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/editor-route`,
      headers: { 'x-wallet': EDITOR_WALLET },
    });
    expect(res.statusCode).toBe(200);
  });

  it('denies viewer access to editor route', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/editor-route`,
      headers: { 'x-wallet': VIEWER_WALLET },
    });
    expect(res.statusCode).toBe(403);
  });

  it('allows viewer to access viewer route', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/viewer-route`,
      headers: { 'x-wallet': VIEWER_WALLET },
    });
    expect(res.statusCode).toBe(200);
  });

  it('allows owner to access viewer route (higher role covers lower)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/viewer-route`,
      headers: { 'x-wallet': OWNER_WALLET },
    });
    expect(res.statusCode).toBe(200);
  });

  it('returns 403 for non-member wallet', async () => {
    const stranger = '0x' + '9'.repeat(64);
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${PROJECT_ID}/viewer-route`,
      headers: { 'x-wallet': stranger },
    });
    expect(res.statusCode).toBe(403);
  });
});
