import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { createWebhookRoutes } from '../interfaces/http/webhook-routes.js';
import { EventQueue } from '../application/event-queue.js';
import type { Logger } from '@codemind/shared';

const WEBHOOK_SECRET = 'test-webhook-secret';

function sign(body: string): string {
  return 'sha256=' + createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
}

function makeLogger(): Logger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
}

async function makeApp(queue: EventQueue): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(rateLimit, { global: false });
  await app.register(createWebhookRoutes(queue, WEBHOOK_SECRET), {
    prefix: '/api/v1/webhooks',
  });
  return app;
}

const PUSH_PAYLOAD = {
  repository: { full_name: 'owner/repo' },
  head_commit: {
    id: 'abc123',
    message: 'feat: add auth',
    author: { name: 'Alice' },
    added: ['src/auth.ts'],
    modified: [],
    removed: [],
  },
  commits: [],
};

const PR_PAYLOAD = {
  action: 'opened',
  repository: { full_name: 'owner/repo' },
  pull_request: {
    number: 42,
    title: 'Add auth',
    body: 'Auth PR',
    user: { login: 'alice' },
    base: { ref: 'main' },
    head: { ref: 'feature/auth' },
  },
};

describe('webhook routes', () => {
  let queue: EventQueue;
  let app: FastifyInstance;

  beforeEach(async () => {
    queue = new EventQueue(makeLogger());
    app = await makeApp(queue);
  });

  describe('HMAC verification', () => {
    it('accepts request with valid signature', async () => {
      const body = JSON.stringify(PUSH_PAYLOAD);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'push',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(res.statusCode).toBe(202);
      expect(JSON.parse(res.body)).toMatchObject({ queued: true });
    });

    it('rejects request with missing signature', async () => {
      const body = JSON.stringify(PUSH_PAYLOAD);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: { 'content-type': 'application/json', 'x-github-event': 'push' },
        payload: body,
      });
      expect(res.statusCode).toBe(401);
    });

    it('rejects request with wrong signature', async () => {
      const body = JSON.stringify(PUSH_PAYLOAD);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'push',
          'x-hub-signature-256': 'sha256=deadbeef',
        },
        payload: body,
      });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('push event', () => {
    it('enqueues a commit event for push with head_commit', async () => {
      const body = JSON.stringify(PUSH_PAYLOAD);
      await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'push',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(queue.size).toBe(1);
      const event = queue.dequeue();
      expect(event?.type).toBe('commit');
      if (event?.type === 'commit') {
        expect(event.commit_sha).toBe('abc123');
        expect(event.project_id).toBe('proj-1');
        expect(event.files_changed).toContain('src/auth.ts');
      }
    });

    it('returns queued: false for push with no commits', async () => {
      const body = JSON.stringify({ repository: { full_name: 'r' }, commits: [] });
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'push',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ queued: false });
    });
  });

  describe('pull_request event', () => {
    it('enqueues pull_request event for opened action', async () => {
      const body = JSON.stringify(PR_PAYLOAD);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(res.statusCode).toBe(202);
      expect(queue.size).toBe(1);
      const event = queue.dequeue();
      expect(event?.type).toBe('pull_request');
      if (event?.type === 'pull_request') {
        expect(event.pr_number).toBe(42);
        expect(event.action).toBe('opened');
      }
    });

    it('returns queued: false for unhandled PR action (labeled)', async () => {
      const body = JSON.stringify({ ...PR_PAYLOAD, action: 'labeled' });
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(JSON.parse(res.body)).toMatchObject({ queued: false });
    });
  });

  describe('unsupported events', () => {
    it('returns queued: false for unknown event type', async () => {
      const body = JSON.stringify({ data: 'something' });
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/github/proj-1',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'deployment',
          'x-hub-signature-256': sign(body),
        },
        payload: body,
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ queued: false });
    });
  });
});
