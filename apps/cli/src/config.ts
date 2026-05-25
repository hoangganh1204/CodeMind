// Read/write .codemind/config.json

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export interface CliConfig {
  project_id: string;
  api_url: string;
  jwt_token?: string;
}

export const CONFIG_PATH = join(process.cwd(), '.codemind', 'config.json');
export const GLOBAL_CONFIG_PATH = join(homedir(), '.codemind', 'config.json');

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
  // Project-local config
  mkdirSync(join(process.cwd(), '.codemind'), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf-8');

  // Global fallback — lets MCP server work even when CWD isn't the project root
  try {
    mkdirSync(join(homedir(), '.codemind'), { recursive: true });
    writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf-8');
  } catch { /* non-fatal */ }
}
