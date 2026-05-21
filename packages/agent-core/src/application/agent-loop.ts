import type { Logger } from '@codemind/shared';
import { AGENT_POLL_INTERVAL_MS } from '@codemind/shared';
import type { EventQueue } from './event-queue';
import type { Reasoner } from './reasoner';
import type { MemoryService } from './memory-service';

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
        const result = await this.reasoner.processCommitEvent(event);
        if (result) {
          await this.memoryService.saveEntry(result.entry, result.supersedes);
        }
      }
      // pull_request events handled in Phase 5 (PR Review Agent — T079)
    } catch (err) {
      this.logger.error(
        { err, eventType: event.type },
        'agent-loop: error processing event — isolated, loop continues'
      );
    }
  }
}
