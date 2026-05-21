// T090: codemind status — agent status, entry count, last sync time

import type { Command } from 'commander';
import { loadConfig } from '../config';
import { apiFetch, CliApiError } from '../api';
import { header, spinner, fail, info, divider, color, success } from '../ui';

interface AgentConfig {
  project_id: string;
  confidence_threshold: number;
  observation_status: 'running' | 'stopped';
}

interface Project {
  id: string;
  name: string;
  visibility: string;
  updated_at: number;
}

interface EntriesResponse {
  data: Array<{ id: string; status: string; updated_at: number }>;
}

export function registerStatus(program: Command): void {
  program
    .command('status')
    .description('Show project agent status, entry count, and last sync time')
    .action(async () => {
      header();

      let config: ReturnType<typeof loadConfig>;
      try {
        config = loadConfig();
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      info(`Project: ${color.cyan(config.project_id)}`);
      info(`API:     ${color.dim(config.api_url)}`);
      console.log();

      const spin = spinner('Fetching status…');

      let project: Project | null = null;
      let agentConfig: AgentConfig | null = null;
      let entries: EntriesResponse['data'] = [];
      let staleCount = 0;

      try {
        [project, agentConfig] = await Promise.all([
          apiFetch<Project>(`/api/v1/projects/${config.project_id}`),
          apiFetch<AgentConfig>(`/api/v1/projects/${config.project_id}/config`),
        ]);

        const [activeRes, staleRes] = await Promise.all([
          apiFetch<EntriesResponse>(`/api/v1/projects/${config.project_id}/memory?limit=1000`),
          apiFetch<EntriesResponse>(`/api/v1/projects/${config.project_id}/memory?status=needs_review&limit=1000`),
        ]);
        entries = activeRes.data;
        staleCount = staleRes.data.length;
      } catch (err) {
        spin.stop();
        if (err instanceof CliApiError) fail(err.message);
        else fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      spin.stop();
      divider();

      // Project info
      console.log(`\n  ${color.bold('Project')}`);
      info(`Name:       ${color.bold(project?.name ?? '—')}`);
      info(`Visibility: ${project?.visibility ?? '—'}`);

      // Agent status
      const isRunning = agentConfig?.observation_status === 'running';
      console.log(`\n  ${color.bold('Agent')}`);
      info(
        `Status:     ${isRunning ? color.green('● running') : color.dim('○ stopped')}`
      );
      info(
        `Threshold:  ${color.bold(String(Math.round((agentConfig?.confidence_threshold ?? 0.7) * 100) + '%'))}`
      );

      // Memory stats
      const lastSync = entries.reduce((max, e) => Math.max(max, e.updated_at), 0);
      console.log(`\n  ${color.bold('Memory')}`);
      info(`Active entries:      ${color.bold(String(entries.length))}`);
      info(
        `Needs review:        ${staleCount > 0 ? color.yellow(String(staleCount)) : color.dim('0')}`
      );
      info(
        `Last updated:        ${lastSync ? color.dim(new Date(lastSync).toLocaleString()) : color.dim('—')}`
      );

      console.log();
      if (isRunning) {
        success('Agent is actively monitoring your repository.');
      } else {
        info(color.dim('Run `codemind init` or use the dashboard to start the agent.'));
      }
      console.log();
    });
}
