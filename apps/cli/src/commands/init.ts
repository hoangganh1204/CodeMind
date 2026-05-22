// T087: codemind init — interactive project setup, writes .codemind/config.json

import { createInterface } from 'node:readline';
import type { Command } from 'commander';
import { saveConfig, configExists, CONFIG_PATH } from '../config';
import { apiFetch, CliApiError } from '../api';
import { header, step, success, fail, info, divider, color } from '../ui';
import { installGitHook } from './hook';

function prompt(rl: ReturnType<typeof createInterface>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

interface Project {
  id: string;
  name: string;
}

export function registerInit(program: Command): void {
  program
    .command('init')
    .description('Interactive project setup — creates .codemind/config.json')
    .option('--reset', 'Overwrite existing config')
    .action(async (opts: { reset?: boolean }) => {
      header();

      if (configExists() && !opts.reset) {
        info(`Config already exists at ${CONFIG_PATH}`);
        info('Use --reset to overwrite.');
        process.exit(0);
      }

      const rl = createInterface({ input: process.stdin, output: process.stdout });

      try {
        console.log(color.bold('  Project Setup') + '\n');

        step(1, 3, 'API server URL');
        const apiUrl = (await prompt(
          rl,
          `  ${color.dim('API URL')} [http://localhost:3000]: `
        )).trim() || 'http://localhost:3000';

        step(2, 3, 'Project selection');
        const choice = (await prompt(
          rl,
          `  ${color.dim('(1) Create new project  (2) Enter existing project ID')} [1]: `
        )).trim() || '1';

        let projectId: string;

        if (choice === '2') {
          projectId = (await prompt(rl, `  ${color.dim('Project ID')}: `)).trim();
          if (!projectId) { fail('Project ID is required.'); process.exit(1); }
        } else {
          const name = (await prompt(rl, `  ${color.dim('Project name')}: `)).trim();
          if (!name) { fail('Project name is required.'); process.exit(1); }

          step(3, 3, 'Authentication');
          const token = (await prompt(rl, `  ${color.dim('JWT token (optional, press Enter to skip)')}: `)).trim();

          // Try to create the project
          let project: Project;
          try {
            project = await apiFetch<Project>(
              '/api/v1/projects',
              { method: 'POST', body: JSON.stringify({ name }) },
              token || undefined
            );
          } catch (err) {
            if (err instanceof CliApiError) {
              fail(`Failed to create project: ${err.message}`);
            } else {
              fail(err instanceof Error ? err.message : String(err));
            }
            process.exit(1);
          }

          projectId = project.id;
          divider();
          success(`Project created: ${color.bold(name)}`);
          info(`Project ID: ${color.cyan(projectId)}`);

          saveConfig({ project_id: projectId, api_url: apiUrl, jwt_token: token || undefined });
          try { installGitHook(); success('Git post-commit hook installed.'); } catch { info('Skipped git hook (not a git repo).'); }
          divider();
          success(`Config saved to ${CONFIG_PATH}`);
          console.log();
          console.log(color.dim('  Run `codemind status` to verify the connection.'));
          console.log();
          return;
        }

        step(3, 3, 'Authentication');
        const token = (await prompt(rl, `  ${color.dim('JWT token (optional, press Enter to skip)')}: `)).trim();

        saveConfig({ project_id: projectId, api_url: apiUrl, jwt_token: token || undefined });
        divider();
        success(`Config saved to ${CONFIG_PATH}`);
        console.log();
        console.log(color.dim('  Run `codemind status` to verify the connection.'));
        console.log();
      } finally {
        rl.close();
      }
    });
}
