import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { Command } from 'commander';
import { success, info, fail } from '../ui.js';

const MCP_ENTRY = { command: 'codemind', args: ['mcp'] };

function mergeMcp(filePath: string): void {
  let settings: Record<string, unknown> = {};
  if (existsSync(filePath)) {
    try { settings = JSON.parse(readFileSync(filePath, 'utf-8')) as Record<string, unknown>; }
    catch { /* corrupt — overwrite */ }
  }
  const mcpServers = (settings['mcpServers'] ?? {}) as Record<string, unknown>;
  mcpServers['codemind'] = MCP_ENTRY;
  settings['mcpServers'] = mcpServers;
  mkdirSync(join(filePath, '..'), { recursive: true });
  writeFileSync(filePath, JSON.stringify(settings, null, 2), 'utf-8');
}

export function registerMcpInstall(program: Command): void {
  program
    .command('mcp-install')
    .description('Re-install CodeMind MCP config for Claude Code and Cursor (safe to re-run)')
    .option('--cursor-only', 'Only write ~/.cursor/mcp.json')
    .option('--claude-only', 'Only write .claude/settings.json in current directory')
    .action((opts: { cursorOnly?: boolean; claudeOnly?: boolean }) => {
      let ok = false;

      if (!opts.cursorOnly) {
        const claudePath = join(process.cwd(), '.claude', 'settings.json');
        try {
          mergeMcp(claudePath);
          success(`Claude Code: ${claudePath}`);
          ok = true;
        } catch (e) {
          fail('Claude Code: ' + (e instanceof Error ? e.message : String(e)));
        }
      }

      if (!opts.claudeOnly) {
        const cursorPath = join(homedir(), '.cursor', 'mcp.json');
        try {
          mergeMcp(cursorPath);
          success(`Cursor: ${cursorPath}`);
          ok = true;
        } catch (e) {
          fail('Cursor: ' + (e instanceof Error ? e.message : String(e)));
        }
      }

      if (ok) {
        console.log();
        info('Restart Claude Code / Cursor to pick up the new MCP server.');
      }
    });
}
