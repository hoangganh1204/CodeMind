import type { Logger } from '@codemind/shared';
import { MAX_QUEUE_SIZE } from '@codemind/shared';
import type { AgentEvent } from '@codemind/shared';

/**
 * In-memory FIFO queue for agent events.
 * Drops the oldest event when MAX_QUEUE_SIZE is exceeded.
 */
export class EventQueue {
  private readonly queue: AgentEvent[] = [];

  constructor(
    private readonly logger: Logger,
    private readonly maxSize = MAX_QUEUE_SIZE
  ) {}

  enqueue(event: AgentEvent): void {
    if (this.queue.length >= this.maxSize) {
      const dropped = this.queue.shift();
      this.logger.warn(
        { droppedType: dropped?.type },
        'event-queue: max size reached, dropped oldest event'
      );
    }
    this.queue.push(event);
  }

  dequeue(): AgentEvent | undefined {
    return this.queue.shift();
  }

  get size(): number {
    return this.queue.length;
  }
}
