import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AgentEvent } from '@codemind/shared';
import type { EventQueue } from '../../application/event-queue.js';

const WEBHOOK_RATE_LIMIT = { max: 100, timeWindow: '1 minute' };

function verifyHmac(body: Buffer, signature: string, secret: string): boolean {
  if (!signature.startsWith('sha256=')) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}

export function createWebhookRoutes(queue: EventQueue, webhookSecret: string) {
  return async function webhookPlugin(app: FastifyInstance): Promise<void> {
    // Parse body as raw Buffer so we can verify HMAC before JSON parsing.
    // Scoped to this plugin only.
    app.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body, done) => { done(null, body); }
    );

    app.post<{ Params: { projectId: string }; Body: Buffer }>(
      '/github/:projectId',
      { config: { rateLimit: WEBHOOK_RATE_LIMIT } },
      async (request, reply) => {
        const signature = (request.headers['x-hub-signature-256'] as string) ?? '';
        const rawBody = request.body;

        if (!verifyHmac(rawBody, signature, webhookSecret)) {
          return reply.status(401).send({
            type: 'UNAUTHORIZED',
            title: 'Invalid webhook signature',
          });
        }

        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(rawBody.toString()) as Record<string, unknown>;
        } catch {
          return reply.status(400).send({ type: 'VALIDATION_ERROR', title: 'Invalid JSON payload' });
        }

        const ghEvent = request.headers['x-github-event'] as string;
        const { projectId } = request.params;
        let agentEvent: AgentEvent | null = null;

        if (ghEvent === 'push') {
          const commits = payload.commits as Array<Record<string, unknown>> | undefined;
          const headCommit =
            (payload.head_commit as Record<string, unknown> | null) ?? commits?.[0] ?? null;
          if (headCommit) {
            agentEvent = {
              type: 'commit',
              project_id: projectId,
              repo: (payload.repository as Record<string, string>)?.full_name ?? 'unknown/unknown',
              commit_sha: (headCommit.id ?? headCommit.sha) as string,
              commit_message: headCommit.message as string,
              author_name: (headCommit.author as Record<string, string>)?.name ?? 'unknown',
              diff: '', // fetched lazily by AgentLoop via OctokitClient (T076)
              files_changed: [
                ...((headCommit.added as string[]) ?? []),
                ...((headCommit.modified as string[]) ?? []),
                ...((headCommit.removed as string[]) ?? []),
              ],
              timestamp: Date.now(),
            };
          }
        } else if (ghEvent === 'pull_request') {
          const action = payload.action as string;
          if (['opened', 'synchronize', 'closed'].includes(action)) {
            const pr = payload.pull_request as Record<string, unknown>;
            agentEvent = {
              type: 'pull_request',
              project_id: projectId,
              repo: (payload.repository as Record<string, string>)?.full_name ?? 'unknown/unknown',
              pr_number: pr?.number as number,
              pr_title: pr?.title as string,
              pr_body: (pr?.body as string) ?? '',
              author: (pr?.user as Record<string, string>)?.login ?? 'unknown',
              base_branch: (pr?.base as Record<string, string>)?.ref ?? 'main',
              head_branch: (pr?.head as Record<string, string>)?.ref ?? 'unknown',
              action: action as 'opened' | 'synchronize' | 'closed',
              timestamp: Date.now(),
            };
          }
        }

        if (agentEvent) {
          queue.enqueue(agentEvent);
          return reply.status(202).send({ queued: true });
        }

        return reply.send({ queued: false, reason: 'Unsupported event type or empty payload' });
      }
    );

    // Local git hook endpoint — no HMAC, uses JWT auth instead
    app.post<{ Params: { projectId: string }; Body: Buffer }>(
      '/local/:projectId',
      { config: { rateLimit: WEBHOOK_RATE_LIMIT } },
      async (request, reply) => {
        const { projectId } = request.params;

        let parsed: { commit_sha: string; commit_message: string; author_name: string; repo: string; files_changed: string; diff?: string };
        try {
          parsed = JSON.parse((request.body as Buffer).toString()) as typeof parsed;
        } catch {
          return reply.status(400).send({ type: 'VALIDATION_ERROR', title: 'Invalid JSON payload' });
        }
        const { commit_sha, commit_message, author_name, repo, files_changed, diff } = parsed;

        const agentEvent: AgentEvent = {
          type: 'commit',
          project_id: projectId,
          repo: repo ?? 'local',
          commit_sha,
          commit_message,
          author_name: author_name ?? 'unknown',
          diff: diff ?? '',
          files_changed: files_changed ? files_changed.split(',').filter(Boolean) : [],
          timestamp: Date.now(),
        };

        queue.enqueue(agentEvent);
        return reply.status(202).send({ queued: true });
      }
    );
  };
}
