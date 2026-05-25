// Start the CodeMind MCP stdio server — used by Claude Code via .claude/settings.json
import type { Command } from 'commander';
import { startStdio } from '@codemind/mcp-server';

export function registerMcp(program: Command): void {
  program
    .command('mcp')
    .description('Start MCP stdio server for Claude Code integration')
    .action(async () => {
      await startStdio(process.cwd());
    });
}
