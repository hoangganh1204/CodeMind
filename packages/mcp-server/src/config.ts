import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';

export interface McpConfig {
  project_id: string;
  api_url: string;
  jwt_token: string;
}

const CONFIG_FILENAME = '.codemind/config.json';
const GLOBAL_CONFIG = join(homedir(), '.codemind', 'config.json');

/** Walk up directory tree from `start` looking for `.codemind/config.json`. */
function findProjectConfig(start: string): string | null {
  let dir = start;
  while (true) {
    const candidate = join(dir, CONFIG_FILENAME);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null; // reached filesystem root
    dir = parent;
  }
}

function parseConfig(configPath: string): McpConfig {
  const raw = readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw) as Partial<McpConfig>;
  if (!parsed.project_id || !parsed.api_url || !parsed.jwt_token) {
    throw new Error(
      `${configPath} is missing required fields: project_id, api_url, jwt_token`
    );
  }
  return parsed as McpConfig;
}

/**
 * Load config for stdio transport.
 * Resolution order:
 *   1. Walk up from cwd looking for `.codemind/config.json`
 *   2. Fall back to `~/.codemind/config.json` (global default written by `codemind init`)
 */
export function loadStdioConfig(cwd = process.cwd()): McpConfig {
  const projectConfig = findProjectConfig(cwd);
  if (projectConfig) return parseConfig(projectConfig);

  if (existsSync(GLOBAL_CONFIG)) return parseConfig(GLOBAL_CONFIG);

  throw new Error(
    `CodeMind config not found. Run 'codemind init' inside your project directory.`
  );
}
