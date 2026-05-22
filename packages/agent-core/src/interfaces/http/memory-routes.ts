import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { MemoryEntry, MemoryStatus } from '@codemind/shared';
import { MEMORY_CATEGORIES, MEMORY_STATUSES } from '@codemind/shared';
import type { SqliteCache } from '../../infrastructure/sqlite-cache.js';
import type { MemoryService } from '../../application/memory-service.js';
import { authenticate, requireRole } from './middleware.js';

const LIST_RATE_LIMIT = { max: 200, timeWindow: '1 minute' };
const WRITE_RATE_LIMIT = { max: 60, timeWindow: '1 minute' };

export function createMemoryRoutes(memoryService: MemoryService, db: SqliteCache) {
  return async function memoryPlugin(app: FastifyInstance): Promise<void> {
    const viewer = requireRole(db, 'viewer');
    const editor = requireRole(db, 'editor');
    const owner = requireRole(db, 'owner');

    // GET /api/v1/projects/:id/memory — paginated list
    app.get<{
      Params: { id: string };
      Querystring: { status?: string; category?: string; limit?: number; offset?: number };
    }>(
      '/',
      {
        config: { rateLimit: LIST_RATE_LIMIT },
        preHandler: [authenticate, viewer],
      },
      async (request, reply) => {
        const { id: projectId } = request.params;
        const { status, category, limit = 20, offset = 0 } = request.query;
        const entries = memoryService.listEntries(projectId, {
          status,
          category,
          limit: Number(limit),
          offset: Number(offset),
        });
        return reply.send({ data: entries, limit: Number(limit), offset: Number(offset) });
      }
    );

    // GET /api/v1/projects/:id/memory/overview — top 20 active entries
    app.get<{ Params: { id: string } }>(
      '/overview',
      {
        config: { rateLimit: LIST_RATE_LIMIT },
        preHandler: [authenticate, viewer],
      },
      async (request, reply) => {
        const entries = memoryService.getOverview(request.params.id);
        return reply.send({ data: entries });
      }
    );

    // POST /api/v1/projects/:id/memory/search — semantic search
    app.post<{
      Params: { id: string };
      Body: { query: string; limit?: number };
    }>(
      '/search',
      {
        config: { rateLimit: LIST_RATE_LIMIT },
        preHandler: [authenticate, viewer],
        schema: {
          body: {
            type: 'object',
            required: ['query'],
            properties: {
              query: { type: 'string', minLength: 1 },
              limit: { type: 'number', minimum: 1, maximum: 50 },
            },
          },
        },
      },
      async (request, reply) => {
        const { id: projectId } = request.params;
        const { query, limit = 5 } = request.body;
        const entries = await memoryService.searchEntries(query, projectId, limit);
        return reply.send({ data: entries });
      }
    );

    // GET /api/v1/projects/:id/memory/:entryId — single entry
    app.get<{ Params: { id: string; entryId: string } }>(
      '/:entryId',
      {
        config: { rateLimit: LIST_RATE_LIMIT },
        preHandler: [authenticate, viewer],
      },
      async (request, reply) => {
        const entry = memoryService.getEntry(request.params.entryId);
        if (!entry || entry.project_id !== request.params.id) {
          return reply.status(404).send({ type: 'NOT_FOUND', title: 'Memory entry not found' });
        }
        return reply.send(entry);
      }
    );

    // POST /api/v1/projects/:id/memory — create entry (Editor+)
    app.post<{
      Params: { id: string };
      Body: Omit<MemoryEntry, 'id' | 'project_id' | 'created_at' | 'updated_at'>;
    }>(
      '/',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, editor],
        schema: {
          body: {
            type: 'object',
            required: ['title', 'summary', 'category', 'source', 'tags', 'related_files'],
            properties: {
              title: { type: 'string', maxLength: 80 },
              summary: { type: 'string', maxLength: 280 },
              details: { type: 'string', maxLength: 5000 },
              category: { type: 'string', enum: MEMORY_CATEGORIES as unknown as string[] },
              source: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
              related_files: { type: 'array', items: { type: 'string' } },
              confidence: { type: 'number', minimum: 0, maximum: 1 },
            },
          },
        },
      },
      async (request, reply) => {
        const { id: projectId } = request.params;
        const now = Date.now();
        const entry: MemoryEntry = {
          ...request.body,
          id: randomUUID(),
          project_id: projectId,
          status: 'active',
          confidence: 1.0,
          created_at: now,
          updated_at: now,
          created_by: request.wallet,
          updated_by: request.wallet,
        };
        const saved = await memoryService.saveEntry(entry);
        return reply.status(201).send(saved);
      }
    );

    // PATCH /api/v1/projects/:id/memory/:entryId — update status (Editor+)
    app.patch<{
      Params: { id: string; entryId: string };
      Body: { status: MemoryStatus };
    }>(
      '/:entryId',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, editor],
        schema: {
          body: {
            type: 'object',
            required: ['status'],
            properties: {
              status: { type: 'string', enum: MEMORY_STATUSES as unknown as string[] },
            },
          },
        },
      },
      async (request, reply) => {
        const { entryId, id: projectId } = request.params;
        const entry = memoryService.getEntry(entryId);
        if (!entry || entry.project_id !== projectId) {
          return reply.status(404).send({ type: 'NOT_FOUND', title: 'Memory entry not found' });
        }
        const updated = memoryService.updateStatus(entryId, request.body.status, request.wallet);
        if (!updated) {
          return reply.status(404).send({ type: 'NOT_FOUND', title: 'Memory entry not found' });
        }
        return reply.send({ id: entryId, status: request.body.status });
      }
    );

    // DELETE /api/v1/projects/:id/memory/:entryId — soft-delete (Owner only)
    app.delete<{ Params: { id: string; entryId: string } }>(
      '/:entryId',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, owner],
      },
      async (request, reply) => {
        const { entryId, id: projectId } = request.params;
        const entry = memoryService.getEntry(entryId);
        if (!entry || entry.project_id !== projectId) {
          return reply.status(404).send({ type: 'NOT_FOUND', title: 'Memory entry not found' });
        }
        memoryService.updateStatus(entryId, 'deleted', request.wallet);
        return reply.status(204).send();
      }
    );

    // POST /api/v1/projects/:id/memory/:entryId/verify — verify integrity
    app.post<{ Params: { id: string; entryId: string } }>(
      '/:entryId/verify',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, editor],
      },
      async (request, reply) => {
        const { entryId, id: projectId } = request.params;
        const verified = memoryService.verifyEntry(entryId, request.wallet);
        if (!verified || verified.project_id !== projectId) {
          return reply.status(404).send({ type: 'NOT_FOUND', title: 'Memory entry not found' });
        }
        return reply.send(verified);
      }
    );
  };
}
