import type { FastifyInstance } from 'fastify';
import type { VisibilityMode, Logger } from '@codemind/shared';
import type { MemberRole } from '@codemind/shared';
import type { SqliteCache } from '../../infrastructure/sqlite-cache.js';
import { ProjectService, ProjectServiceError } from '../../application/project-service.js';
import { authenticate, requireRole } from './middleware.js';

const WRITE_RATE_LIMIT = { max: 60, timeWindow: '1 minute' };
const READ_RATE_LIMIT = { max: 200, timeWindow: '1 minute' };

function serviceErrorToHttp(reply: import("fastify").FastifyReply, err: ProjectServiceError) {
  const status = err.code === 'NOT_FOUND' ? 404 : err.code === 'CONFLICT' ? 409 : 403;
  return reply.status(status).send({ type: err.code, title: err.message });
}

export function createProjectRoutes(db: SqliteCache) {
  return async function projectPlugin(app: FastifyInstance): Promise<void> {
    const projectService = new ProjectService(db, app.log as unknown as Logger);
    const viewer = requireRole(db, 'viewer');
    const owner = requireRole(db, 'owner');

    // POST /api/v1/projects — create project (any authenticated user)
    app.post<{
      Body: { name: string; description?: string; visibility?: VisibilityMode };
    }>(
      '/',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate],
        schema: {
          body: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 100 },
              description: { type: 'string', maxLength: 500 },
              visibility: { type: 'string', enum: ['public', 'private'] },
            },
          },
        },
      },
      async (request, reply) => {
        const { name, description = '', visibility = 'private' } = request.body;
        try {
          const project = projectService.createProject(name, description, visibility, request.wallet);
          return reply.status(201).send(project);
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // GET /api/v1/projects — list projects for authenticated wallet
    app.get(
      '/',
      { config: { rateLimit: READ_RATE_LIMIT }, preHandler: [authenticate] },
      async (request, reply) => {
        const projects = projectService.getProjectsForWallet(request.wallet);
        return reply.send({ data: projects });
      }
    );

    // GET /api/v1/projects/:id — project detail (viewer+)
    app.get<{ Params: { id: string } }>(
      '/:id',
      { config: { rateLimit: READ_RATE_LIMIT }, preHandler: [authenticate, viewer] },
      async (request, reply) => {
        const project = projectService.getProject(request.params.id);
        if (!project) return reply.status(404).send({ type: 'NOT_FOUND', title: 'Project not found' });
        return reply.send(project);
      }
    );

    // PATCH /api/v1/projects/:id — update project (owner only)
    app.patch<{
      Params: { id: string };
      Body: { name?: string; description?: string; visibility?: VisibilityMode };
    }>(
      '/:id',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, owner],
        schema: {
          body: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 100 },
              description: { type: 'string', maxLength: 500 },
              visibility: { type: 'string', enum: ['public', 'private'] },
            },
          },
        },
      },
      async (request, reply) => {
        try {
          const updated = projectService.updateProject(request.params.id, request.body, request.wallet);
          return reply.send(updated);
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // GET /api/v1/projects/:id/members — list members (viewer+)
    app.get<{ Params: { id: string } }>(
      '/:id/members',
      { config: { rateLimit: READ_RATE_LIMIT }, preHandler: [authenticate, viewer] },
      async (request, reply) => {
        const members = projectService.getProjectMembers(request.params.id);
        return reply.send({ data: members });
      }
    );

    // POST /api/v1/projects/:id/members — add member (owner only)
    app.post<{
      Params: { id: string };
      Body: { wallet_address: string; role: MemberRole };
    }>(
      '/:id/members',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, owner],
        schema: {
          body: {
            type: 'object',
            required: ['wallet_address', 'role'],
            properties: {
              wallet_address: { type: 'string' },
              role: { type: 'string', enum: ['owner', 'editor', 'viewer'] },
            },
          },
        },
      },
      async (request, reply) => {
        try {
          const member = projectService.addMember(
            request.params.id,
            request.body.wallet_address,
            request.body.role,
            request.wallet
          );
          return reply.status(201).send(member);
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // PATCH /api/v1/projects/:id/members/:wallet — change role (owner only)
    app.patch<{
      Params: { id: string; wallet: string };
      Body: { role: MemberRole };
    }>(
      '/:id/members/:wallet',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, owner],
        schema: {
          body: {
            type: 'object',
            required: ['role'],
            properties: {
              role: { type: 'string', enum: ['owner', 'editor', 'viewer'] },
            },
          },
        },
      },
      async (request, reply) => {
        try {
          const member = projectService.changeRole(
            request.params.id,
            request.params.wallet,
            request.body.role,
            request.wallet
          );
          return reply.send(member);
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // DELETE /api/v1/projects/:id/members/:wallet — remove member (owner only)
    app.delete<{ Params: { id: string; wallet: string } }>(
      '/:id/members/:wallet',
      { config: { rateLimit: WRITE_RATE_LIMIT }, preHandler: [authenticate, owner] },
      async (request, reply) => {
        try {
          projectService.removeMember(request.params.id, request.params.wallet, request.wallet);
          return reply.status(204).send();
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // DELETE /api/v1/projects/:id — soft-delete project (owner only)
    app.delete<{ Params: { id: string } }>(
      '/:id',
      { config: { rateLimit: WRITE_RATE_LIMIT }, preHandler: [authenticate, owner] },
      async (request, reply) => {
        try {
          projectService.updateProject(
            request.params.id,
            { status: 'deleted' } as Parameters<typeof projectService.updateProject>[1],
            request.wallet
          );
          return reply.status(204).send();
        } catch (err) {
          if (err instanceof ProjectServiceError) return serviceErrorToHttp(reply, err);
          throw err;
        }
      }
    );

    // GET /api/v1/projects/:id/config — get agent config (viewer+)
    app.get<{ Params: { id: string } }>(
      '/:id/config',
      { config: { rateLimit: READ_RATE_LIMIT }, preHandler: [authenticate, viewer] },
      async (request, reply) => {
        const row = db.database
          .prepare('SELECT * FROM agent_configs WHERE project_id = ?')
          .get(request.params.id) as
          | { event_sources: string; [k: string]: unknown }
          | undefined;

        if (!row) {
          return reply.send({
            project_id: request.params.id,
            confidence_threshold: 0.7,
            observation_status: 'stopped',
            event_sources: [],
          });
        }
        return reply.send({ ...row, event_sources: JSON.parse(row.event_sources) as unknown[] });
      }
    );

    // PATCH /api/v1/projects/:id/config — update agent config (owner only)
    app.patch<{
      Params: { id: string };
      Body: { confidence_threshold?: number; observation_status?: 'running' | 'stopped' };
    }>(
      '/:id/config',
      {
        config: { rateLimit: WRITE_RATE_LIMIT },
        preHandler: [authenticate, owner],
        schema: {
          body: {
            type: 'object',
            properties: {
              confidence_threshold: { type: 'number', minimum: 0, maximum: 1 },
              observation_status: { type: 'string', enum: ['running', 'stopped'] },
            },
          },
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const now = Date.now();
        const existing = db.database
          .prepare('SELECT id FROM agent_configs WHERE project_id = ?')
          .get(id) as { id: string } | undefined;

        if (!existing) {
          const { randomUUID } = await import('node:crypto');
          db.database
            .prepare(
              `INSERT INTO agent_configs
                 (id, project_id, confidence_threshold, observation_status, event_sources, created_at, updated_at)
               VALUES (?, ?, ?, ?, '[]', ?, ?)`
            )
            .run(
              randomUUID(),
              id,
              request.body.confidence_threshold ?? 0.7,
              request.body.observation_status ?? 'stopped',
              now,
              now
            );
        } else {
          const sets: string[] = ['updated_at = ?'];
          const vals: unknown[] = [now];
          if (request.body.confidence_threshold !== undefined) {
            sets.push('confidence_threshold = ?');
            vals.push(request.body.confidence_threshold);
          }
          if (request.body.observation_status !== undefined) {
            sets.push('observation_status = ?');
            vals.push(request.body.observation_status);
          }
          vals.push(id);
          db.database
            .prepare(`UPDATE agent_configs SET ${sets.join(', ')} WHERE project_id = ?`)
            .run(...vals);
        }

        const updated = db.database
          .prepare('SELECT * FROM agent_configs WHERE project_id = ?')
          .get(id) as { event_sources: string; [k: string]: unknown };
        return reply.send({ ...updated, event_sources: JSON.parse(updated.event_sources) as unknown[] });
      }
    );

    // GET /api/v1/projects/:id/audit — project audit log (viewer+)
    app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
      '/:id/audit',
      { config: { rateLimit: READ_RATE_LIMIT }, preHandler: [authenticate, viewer] },
      async (request, reply) => {
        const limit = Math.min(Number(request.query.limit ?? 50), 200);
        const rows = db.getAuditLog(request.params.id, limit);
        return reply.send({ data: rows });
      }
    );
  };
}
