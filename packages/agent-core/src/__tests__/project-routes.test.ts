import { describe, it, expect, beforeEach } from 'vitest';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';
import { ProjectService } from '../application/project-service.js';
import { createProjectRoutes } from '../interfaces/http/project-routes.js';

const JWT_SECRET = 'test-jwt-secret';
const OWNER = '0x' + 'a'.repeat(64);
const EDITOR = '0x' + 'b'.repeat(64);
const VIEWER = '0x' + 'c'.repeat(64);
const OTHER = '0x' + 'd'.repeat(64);

async function makeApp(db: SqliteCache): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(rateLimit, { global: false });
  await app.register(jwt, { secret: JWT_SECRET });
  await app.register(createProjectRoutes(db), { prefix: '/api/v1/projects' });
  return app;
}

function makeToken(app: FastifyInstance, wallet: string): string {
  return app.jwt.sign({ wallet }, { expiresIn: '1h' });
}

describe('project routes', () => {
  let db: SqliteCache;
  let app: FastifyInstance;
  let projectId: string;
  let ownerToken: string;
  let editorToken: string;
  let viewerToken: string;
  let otherToken: string;

  beforeEach(async () => {
    db = new SqliteCache(':memory:');
    db.runMigrations();
    app = await makeApp(db);

    const svc = new ProjectService(db, { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never);
    const project = svc.createProject('Test Project', 'Description', 'private', OWNER);
    projectId = project.id;
    svc.addMember(projectId, EDITOR, 'editor', OWNER);
    svc.addMember(projectId, VIEWER, 'viewer', OWNER);

    ownerToken = makeToken(app, OWNER);
    editorToken = makeToken(app, EDITOR);
    viewerToken = makeToken(app, VIEWER);
    otherToken = makeToken(app, OTHER);
  });

  // ── POST /api/v1/projects ─────────────────────────────────────────────────

  describe('POST /api/v1/projects', () => {
    it('creates a project and returns 201', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ name: 'New Project', description: 'Desc', visibility: 'public' }),
      });
      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.body) as { name: string; owner_wallet: string };
      expect(body.name).toBe('New Project');
      expect(body.owner_wallet).toBe(OWNER);
    });

    it('returns 401 without JWT', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ name: 'P' }),
      });
      expect(res.statusCode).toBe(401);
    });
  });

  // ── GET /api/v1/projects ──────────────────────────────────────────────────

  describe('GET /api/v1/projects', () => {
    it('returns projects for the authenticated wallet', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { data: Array<{ id: string }> };
      expect(body.data.length).toBeGreaterThan(0);
    });

    it('returns empty array for non-member', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${otherToken}` },
      });
      const body = JSON.parse(res.body) as { data: unknown[] };
      expect(body.data.length).toBe(0);
    });
  });

  // ── GET /api/v1/projects/:id ──────────────────────────────────────────────

  describe('GET /api/v1/projects/:id', () => {
    it('returns project for viewer+', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}`,
        headers: { authorization: `Bearer ${viewerToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { id: string };
      expect(body.id).toBe(projectId);
    });

    it('returns 403 for non-member', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}`,
        headers: { authorization: `Bearer ${otherToken}` },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  // ── PATCH /api/v1/projects/:id ───────────────────────────────────────────

  describe('PATCH /api/v1/projects/:id', () => {
    it('allows owner to update project name', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectId}`,
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ name: 'Updated Name' }),
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { name: string };
      expect(body.name).toBe('Updated Name');
    });

    it('returns 403 for editor trying to update', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectId}`,
        headers: { authorization: `Bearer ${editorToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ name: 'Hacked' }),
      });
      expect(res.statusCode).toBe(403);
    });
  });

  // ── POST /api/v1/projects/:id/members ────────────────────────────────────

  describe('POST /api/v1/projects/:id/members', () => {
    it('allows owner to add a new member', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/members`,
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ wallet_address: OTHER, role: 'viewer' }),
      });
      expect(res.statusCode).toBe(201);
    });

    it('returns 403 when editor tries to add member', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/members`,
        headers: { authorization: `Bearer ${editorToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ wallet_address: OTHER, role: 'viewer' }),
      });
      expect(res.statusCode).toBe(403);
    });

    it('returns 403 when viewer tries to add member', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/members`,
        headers: { authorization: `Bearer ${viewerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ wallet_address: OTHER, role: 'viewer' }),
      });
      expect(res.statusCode).toBe(403);
    });

    it('returns 409 when member already exists', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/members`,
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ wallet_address: EDITOR, role: 'viewer' }),
      });
      expect(res.statusCode).toBe(409);
    });
  });

  // ── PATCH /api/v1/projects/:id/members/:wallet ───────────────────────────

  describe('PATCH /api/v1/projects/:id/members/:wallet', () => {
    it('allows owner to change editor role to viewer', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectId}/members/${EDITOR}`,
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ role: 'viewer' }),
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { role: string };
      expect(body.role).toBe('viewer');
    });

    it('returns 403 when editor tries to change role', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectId}/members/${VIEWER}`,
        headers: { authorization: `Bearer ${editorToken}`, 'content-type': 'application/json' },
        payload: JSON.stringify({ role: 'editor' }),
      });
      expect(res.statusCode).toBe(403);
    });
  });

  // ── DELETE /api/v1/projects/:id/members/:wallet ──────────────────────────

  describe('DELETE /api/v1/projects/:id/members/:wallet', () => {
    it('allows owner to remove editor', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/projects/${projectId}/members/${EDITOR}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(res.statusCode).toBe(204);
    });

    it('returns 403 when trying to remove last owner', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/projects/${projectId}/members/${OWNER}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it('returns 403 when editor tries to remove member', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/projects/${projectId}/members/${VIEWER}`,
        headers: { authorization: `Bearer ${editorToken}` },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  // ── GET /api/v1/projects/:id/members ─────────────────────────────────────

  describe('GET /api/v1/projects/:id/members', () => {
    it('returns all members for viewer+', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/members`,
        headers: { authorization: `Bearer ${viewerToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { data: unknown[] };
      expect(body.data.length).toBe(3); // owner + editor + viewer
    });
  });
});
