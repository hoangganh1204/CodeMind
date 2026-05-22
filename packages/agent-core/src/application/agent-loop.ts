import type { Logger } from '@codemind/shared';
import { AGENT_POLL_INTERVAL_MS } from '@codemind/shared';
import type { EventQueue } from './event-queue.js';
import type { Reasoner } from './reasoner.js';
import type { MemoryService } from './memory-service.js';
import type { OctokitClient } from '../infrastructure/octokit-client.js';

/**
 * Per-project agent loop: polls the EventQueue every AGENT_POLL_INTERVAL_MS,
 * routes events to the Reasoner, and persists results via MemoryService.
 * Errors are isolated per event — the loop always continues.
 */
export class AgentLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly projectId: string,
    private readonly queue: EventQueue,
    private readonly reasoner: Reasoner,
    private readonly memoryService: MemoryService,
    private readonly logger: Logger,
    private readonly octokit: OctokitClient,
    private readonly pollInterval = AGENT_POLL_INTERVAL_MS
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollInterval);
    this.logger.info({ projectId: this.projectId }, 'agent-loop: started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.logger.info({ projectId: this.projectId }, 'agent-loop: stopped');
  }

  get isRunning(): boolean {
    return this.running;
  }

  private async tick(): Promise<void> {
    const event = this.queue.dequeue();
    if (!event) return;

    try {
      if (event.type === 'commit') {
        // Fetch real diff only for GitHub repos (owner/repo format)
        if (!event.diff && event.repo.includes('/') && event.repo !== 'local/') {
          const [owner, repo] = event.repo.split('/');
          if (owner && repo) {
            try {
              event.diff = await this.octokit.fetchCommitDiff(owner, repo, event.commit_sha);
            } catch (err) {
              this.logger.warn({ err, sha: event.commit_sha }, 'agent-loop: failed to fetch diff, proceeding without it');
            }
          }
        }
        const result = await this.reasoner.processCommitEvent(event);
        if (result) {
          await this.memoryService.saveEntry(result.entry, result.supersedes);
        }
      }
    } catch (err) {
      this.logger.error(
        { err, eventType: event.type },
        'agent-loop: error processing event — isolated, loop continues'
      );
    }
  }
}
