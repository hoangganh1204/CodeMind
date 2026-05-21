import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface McpConfig {
  project_id: string;
  api_url: string;
  jwt_token: string;
}

const CONFIG_FILENAME = '.codemind/config.json';

/**
 * Load config for stdio transport — reads `.codemind/config.json` from cwd.
 * For streamable HTTP transport the JWT is passed via Authorization header.
 */
export function loadStdioConfig(cwd = process.cwd()): McpConfig {
  const configPath = join(cwd, CONFIG_FILENAME);
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch {
    throw new Error(
      `CodeMind config not found at ${configPath}. Run 'codemind init' to create it.`
    );
  }

  const parsed = JSON.parse(raw) as Partial<McpConfig>;
  if (!parsed.project_id || !parsed.api_url || !parsed.jwt_token) {
    throw new Error(
      `${CONFIG_FILENAME} is missing required fields: project_id, api_url, jwt_token`
    );
  }
  return parsed as McpConfig;
}
