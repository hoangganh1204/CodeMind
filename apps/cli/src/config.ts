// Read/write .codemind/config.json

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface CliConfig {
  project_id: string;
  api_url: string;
  jwt_token?: string;
}

export const CONFIG_PATH = join(process.cwd(), '.codemind', 'config.json');

export function configExists(): boolean {
  return existsSync(CONFIG_PATH);
}

export function loadConfig(): CliConfig {
  if (!existsSync(CONFIG_PATH)) {
    throw new Error(
      `No config found at ${CONFIG_PATH}. Run \`codemind init\` first.`
    );
  }
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf-8')) as CliConfig;
}

export function saveConfig(config: CliConfig): void {
  mkdirSync(join(process.cwd(), '.codemind'), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf-8');
}
