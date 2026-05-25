// T087: codemind init — interactive project setup, writes .codemind/config.json

import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from 'commander';
import { saveConfig, configExists, CONFIG_PATH } from '../config.js';
import { CliApiError } from '../api.js';
import { header, step, success, fail, info, divider, color } from '../ui.js';
import { installGitHook } from './hook.js';

/** Write (or merge) MCP server config into .claude/settings.json */
function installClaudeSettings(cwd = process.cwd()): void {
  const claudeDir = join(cwd, '.claude');
  const settingsPath = join(claudeDir, 'settings.json');

  // Load existing settings or start fresh
  let settings: Record<string, unknown> = {};
  if (existsSync(settingsPath)) {
    try {
      settings = JSON.parse(readFileSync(settingsPath, 'utf-8')) as Record<string, unknown>;
    } catch {
      // corrupt file — overwrite
    }
  }

  // Merge in the codemind MCP server entry
  const mcpServers = (settings['mcpServers'] ?? {}) as Record<string, unknown>;
  mcpServers['codemind'] = { command: 'codemind', args: ['mcp'] };
  settings['mcpServers'] = mcpServers;

  mkdirSync(claudeDir, { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
}

function prompt(rl: ReturnType<typeof createInterface>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

interface Project { id: string; name: string; }

/** Raw fetch (no config required) — used during init before config exists */
async function rawFetch<T>(apiUrl: string, path: string, init: RequestInit, token?: string): Promise<T> {
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ type: 'UNKNOWN', title: `HTTP ${res.status}` })) as { type: string; title: string };
    throw new CliApiError(res.status, body);
  }
  return res.json() as Promise<T>;
}

/** Auto-authenticate with demo wallet — prototype accepts any signature */
async function autoGetJwt(apiUrl: string): Promise<string> {
  const wallet = '0x0000000000000000000000000000000000000000000000000000000000000001';
  const { message } = await rawFetch<{ nonce: string; message: string }>(
    apiUrl, '/api/v1/auth/nonce', { method: 'POST', body: JSON.stringify({ wallet }) }
  );
  const { token } = await rawFetch<{ token: string }>(
    apiUrl, '/api/v1/auth/verify', { method: 'POST', body: JSON.stringify({ wallet, signature: message }) }
  );
  return token;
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
          rl, `  ${color.dim('API URL')} [http://localhost:3001]: `
        )).trim() || 'http://localhost:3001';

        step(2, 3, 'Project selection');
        const choice = (await prompt(
          rl, `  ${color.dim('(1) Create new project  (2) Enter existing project ID')} [1]: `
        )).trim() || '1';

        let projectId: string;
        let jwt: string;

        step(3, 3, 'Authentication');
        const tokenInput = (await prompt(
          rl, `  ${color.dim('JWT token (press Enter to auto-generate)')}: `
        )).trim();

        // Auto-get JWT if not provided
        if (tokenInput) {
          jwt = tokenInput;
        } else {
          try {
            jwt = await autoGetJwt(apiUrl);
            info(`JWT auto-generated ${color.dim('(demo wallet)')}`);
          } catch {
            fail('Could not connect to API. Is agent-core running on ' + apiUrl + '?');
            process.exit(1);
          }
        }

        if (choice === '2') {
          projectId = (await prompt(rl, `  ${color.dim('Project ID')}: `)).trim();
          if (!projectId) { fail('Project ID is required.'); process.exit(1); }
        } else {
          const name = (await prompt(rl, `  ${color.dim('Project name')}: `)).trim();
          if (!name) { fail('Project name is required.'); process.exit(1); }

          let project: Project;
          try {
            project = await rawFetch<Project>(
              apiUrl, '/api/v1/projects',
              { method: 'POST', body: JSON.stringify({ name }) },
              jwt
            );
          } catch (err) {
            if (err instanceof CliApiError) fail(`Failed to create project: ${err.message}`);
            else fail(err instanceof Error ? err.message : String(err));
            process.exit(1);
          }

          projectId = project!.id;
          divider();
          success(`Project created: ${color.bold(name)}`);
          info(`Project ID: ${color.cyan(projectId)}`);
        }

        const config = { project_id: projectId, api_url: apiUrl, jwt_token: jwt };
        saveConfig(config);
        try { installGitHook(config); success('Git post-commit hook installed.'); }
        catch (e) { info('Skipped git hook: ' + (e instanceof Error ? e.message : String(e))); }
        try { installClaudeSettings(); success('Claude Code MCP config written to .claude/settings.json'); }
        catch (e) { info('Skipped Claude settings: ' + (e instanceof Error ? e.message : String(e))); }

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
