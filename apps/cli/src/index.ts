#!/usr/bin/env node
// T091: CLI entry point — register all commands with --help flags + unified terminal UX

import { Command } from 'commander';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registerInit } from './commands/init';
import { registerSave } from './commands/save';
import { registerSearch } from './commands/search';
import { registerStatus } from './commands/status';
import { registerRemember } from './commands/remember';
import { registerAsk } from './commands/ask';
import { registerMcp } from './commands/mcp';
import { registerMcpInstall } from './commands/mcp-install';

// Read version from package.json
let version = '0.1.0';
try {
  const pkg = JSON.parse(
    readFileSync(join(__dirname, '..', 'package.json'), 'utf-8')
  ) as { version: string };
  version = pkg.version;
} catch {
  // fallback to default
}

const program = new Command();

program
  .name('codemind')
  .description(
    'Autonomous Memory Agent for Codebases — capture and query institutional knowledge'
  )
  .version(version, '-v, --version', 'Print version')
  .addHelpText(
    'before',
    `
  CodeMind CLI v${version}
  ──────────────────────────────────────────
  Capture and query codebase knowledge from your terminal.

  Quick start:
    codemind init              Set up a project
    codemind status            Check agent status
    codemind search "query"    Search memory
    codemind save -t "..." -s "..." -c convention   Save an entry
  `
  );

registerInit(program);
registerSave(program);
registerSearch(program);
registerStatus(program);
registerRemember(program);
registerAsk(program);
registerMcp(program);
registerMcpInstall(program);

// Show help when no command given
if (process.argv.length < 3) {
  program.outputHelp();
  process.exit(0);
}

program.parseAsync(process.argv).catch((err: Error) => {
  console.error('\n  Error:', err.message);
  process.exit(1);
});
