// T081: Daily staleness check job — node-cron at 03:00 UTC

import cron from 'node-cron';
import type { Logger } from '@codemind/shared';
import type { StalenessChecker } from '../../application/staleness-checker';
import type { SqliteCache } from '../../infrastructure/sqlite-cache';

interface ProjectRow {
  id: string;
  status: string;
}

interface AgentConfigRow {
  project_id: string;
  observation_status: string;
  event_sources: string; // JSON: [{owner, repo, ...}]
}

interface EventSource {
  owner: string;
  repo: string;
}

/** Schedules and runs the daily staleness check across all active projects. */
export class StaleCheckJob {
  private task: cron.ScheduledTask | null = null;

  constructor(
    private readonly checker: StalenessChecker,
    private readonly db: SqliteCache,
    private readonly logger: Logger,
    /** Cron expression — defaults to 03:00 UTC daily. Override for tests. */
    private readonly schedule = '0 3 * * *'
  ) {}

  start(): void {
    if (this.task) return;

    this.task = cron.schedule(
      this.schedule,
      () => {
        void this.runAll();
      },
      { timezone: 'UTC' }
    );

    this.logger.info({ schedule: this.schedule }, 'stale-check-job: started');
  }

  stop(): void {
    this.task?.stop();
    this.task = null;
    this.logger.info('stale-check-job: stopped');
  }

  /** Run staleness checks for all active projects that have running agents. */
  async runAll(): Promise<void> {
    this.logger.info('stale-check-job: running');

    const configs = this.db.database
      .prepare(
        `SELECT ac.project_id, ac.observation_status, ac.event_sources
         FROM agent_configs ac
         JOIN projects p ON p.id = ac.project_id
         WHERE p.status = 'active'`
      )
      .all() as AgentConfigRow[];

    for (const config of configs) {
      let sources: EventSource[];
      try {
        sources = JSON.parse(config.event_sources) as EventSource[];
      } catch {
        sources = [];
      }

      if (sources.length === 0) {
        this.logger.debug(
          { projectId: config.project_id },
          'stale-check-job: no event sources, skipping'
        );
        continue;
      }

      const { owner, repo } = sources[0];

      try {
        const report = await this.checker.run(config.project_id, owner, repo);
        this.logger.info(
          { projectId: config.project_id, ...report },
          'stale-check-job: project done'
        );
      } catch (err) {
        this.logger.error(
          { projectId: config.project_id, err },
          'stale-check-job: project failed'
        );
      }
    }

    this.logger.info('stale-check-job: all projects processed');
  }
}
