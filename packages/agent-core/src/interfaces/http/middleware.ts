import type { FastifyRequest, FastifyReply } from 'fastify';
import type { SqliteCache } from '../../infrastructure/sqlite-cache.js';

// Extend @fastify/jwt module to type the JWT payload
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { wallet: string };
    user: { wallet: string };
  }
}

// Extend FastifyRequest to expose the decoded wallet address
declare module 'fastify' {
  interface FastifyRequest {
    wallet: string;
  }
}

export type MemberRole = 'owner' | 'editor' | 'viewer';

const ROLE_RANK: Record<MemberRole, number> = { owner: 3, editor: 2, viewer: 1 };

/**
 * Pre-handler hook: verifies the Bearer JWT and attaches `request.wallet`.
 * Use as: `preHandler: [authenticate]` on protected routes.
 */
export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    await request.jwtVerify();
    request.wallet = request.user.wallet;
  } catch {
    return reply.status(401).send({ type: 'UNAUTHORIZED', title: 'Invalid or missing JWT' });
  }
}

/**
 * Returns a pre-handler that checks the caller has at least `minRole` on the project.
 * The project ID is expected as `:id` in route params.
 * Must be used AFTER `authenticate` (requires `request.wallet`).
 */
export function requireRole(db: SqliteCache, minRole: MemberRole) {
  return async function rbacGuard(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const projectId = (request.params as Record<string, string>)['id'];
    if (!projectId) {
      return reply.status(400).send({ type: 'VALIDATION_ERROR', title: 'Missing project ID' });
    }

    const member = db.database
      .prepare(
        "SELECT role FROM members WHERE project_id = ? AND wallet_address = ? AND status = 'active'"
      )
      .get(projectId, request.wallet) as { role: MemberRole } | undefined;

    if (!member) {
      return reply
        .status(403)
        .send({ type: 'FORBIDDEN', title: 'Not a member of this project' });
    }

    if (ROLE_RANK[member.role] < ROLE_RANK[minRole]) {
      return reply.status(403).send({
        type: 'FORBIDDEN',
        title: `Requires at least '${minRole}' role`,
      });
    }
  };
}
