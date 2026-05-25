import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { Command } from 'commander';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { saveConfig, configExists, CONFIG_PATH } from '../config.js';
import { CliApiError } from '../api.js';
import { header, step, success, fail, info, divider, color } from '../ui.js';
import { installGitHook } from './hook.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function prompt(rl: ReturnType<typeof createInterface>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

const MCP_ENTRY = { command: 'codemind', args: ['mcp'] };

/** Merge codemind MCP entry into a JSON settings file (creates if missing) */
function mergeMcpIntoFile(filePath: string): void {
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

/** Write MCP entry into .claude/settings.json (Claude Code — project-level) */
function installClaudeSettings(cwd = process.cwd()): void {
  mergeMcpIntoFile(join(cwd, '.claude', 'settings.json'));
}

/** Write MCP entry into ~/.cursor/mcp.json (Cursor — global) */
function installCursorSettings(): void {
  mergeMcpIntoFile(join(homedir(), '.cursor', 'mcp.json'));
}

const CURSOR_RULE = `---
description: Use CodeMind MCP to retrieve project memory before reading source code
globs:
alwaysApply: true
---

# CodeMind Memory — Always consult before answering

This project is tracked by **CodeMind**, an AI memory agent that stores architectural decisions, bug fixes, security notes, and conventions extracted from every commit.

## Rules

1. **Before exploring source files**, call \`project_overview\` to understand the project's key decisions.
2. **Before answering questions** about architecture, security, or patterns, call \`search_memory\` with relevant keywords.
3. **Never guess at the why** — memory entries contain the rationale that isn't visible in code.

## Available tools

- \`project_overview\` — top architectural decisions and conventions
- \`search_memory\` — semantic search over all memory entries
- \`list_memory\` — list all entries, optionally filtered by category
- \`save_memory\` — save a new insight
`;

const CLAUDE_MD = `# CodeMind Memory Agent

This project uses **CodeMind MCP** to store architectural decisions, bug fixes, security notes, and conventions from every commit.

## Always do this first

Before exploring source files or answering architecture questions, call:
- \`mcp__codemind__project_overview\` — get top decisions and conventions
- \`mcp__codemind__search_memory\` — search for specific topics (auth, rate-limit, pagination, etc.)

Memory contains the *why* behind the code. Read it before reading files.
`;

/** Write .cursor/rules/codemind.mdc so Cursor Agent uses CodeMind first */
function installCursorRules(cwd = process.cwd()): void {
  const rulesDir = join(cwd, '.cursor', 'rules');
  mkdirSync(rulesDir, { recursive: true });
  writeFileSync(join(rulesDir, 'codemind.mdc'), CURSOR_RULE, 'utf-8');
}

/** Register codemind MCP at user scope so Claude Code VS Code extension picks it up */
function installClaudeUserMcp(): void {
  const result = spawnSync('claude', ['mcp', 'add', '--scope', 'user', 'codemind', 'codemind', 'mcp'], {
    stdio: 'pipe',
    timeout: 5000,
    shell: process.platform === 'win32', // Windows needs shell:true to resolve .cmd wrappers
  });
  if (result.error) throw result.error;
  // Exit code 1 with "already exists" output = already registered, treat as success
  if (result.status !== 0) {
    const out = (result.stdout?.toString() ?? '') + (result.stderr?.toString() ?? '');
    if (out.toLowerCase().includes('already') || out.toLowerCase().includes('exists')) return;
    throw new Error('claude mcp add exited with code ' + result.status);
  }
}

/** Write .claude/CLAUDE.md so Claude Code uses CodeMind first */
function installClaudeMd(cwd = process.cwd()): void {
  const claudeDir = join(cwd, '.claude');
  mkdirSync(claudeDir, { recursive: true });
  const mdPath = join(claudeDir, 'CLAUDE.md');
  if (!existsSync(mdPath)) {
    writeFileSync(mdPath, CLAUDE_MD, 'utf-8');
  }
}

/**
 * Resolve the wallet private key without requiring the user to pass it on
 * the command line. Lookup order (first match wins):
 *   1. --key CLI flag
 *   2. CODEMIND_WALLET_KEY env var
 *   3. MEMWAL_DELEGATE_KEY env var
 *   4. .env file in cwd  (parses CODEMIND_WALLET_KEY or MEMWAL_DELEGATE_KEY)
 *   5. ~/.codemind/wallet.key  (plain-text key file, one line)
 *   6. Interactive prompt
 */
function resolveWalletKey(flagKey?: string, cwd = process.cwd()): string | undefined {
  if (flagKey) return flagKey;
  if (process.env['CODEMIND_WALLET_KEY']) return process.env['CODEMIND_WALLET_KEY'];
  if (process.env['MEMWAL_DELEGATE_KEY']) return process.env['MEMWAL_DELEGATE_KEY'];

  // Auto-load .env from cwd
  const dotenvPath = join(cwd, '.env');
  if (existsSync(dotenvPath)) {
    try {
      const lines = readFileSync(dotenvPath, 'utf-8').split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('#') || !trimmed.includes('=')) continue;
        const [k, ...rest] = trimmed.split('=');
        const v = rest.join('=').trim();
        if (k === 'CODEMIND_WALLET_KEY' || k === 'MEMWAL_DELEGATE_KEY') return v;
      }
    } catch { /* unreadable */ }
  }

  // Global key file: ~/.codemind/wallet.key
  const globalKeyFile = join(homedir(), '.codemind', 'wallet.key');
  if (existsSync(globalKeyFile)) {
    try { return readFileSync(globalKeyFile, 'utf-8').trim(); } catch { /* unreadable */ }
  }

  return undefined;
}

/** Build an Ed25519Keypair from hex, base64, or suiprivkey bech32 */
function keypairFromKey(raw: string): Ed25519Keypair {
  if (raw.startsWith('suiprivkey')) return Ed25519Keypair.fromSecretKey(raw);
  const bytes = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  return Ed25519Keypair.fromSecretKey(bytes);
}

/** Raw fetch before config exists */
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

/** Sign a nonce with a real Sui wallet and return a JWT */
async function getJwtWithKeypair(apiUrl: string, keypair: Ed25519Keypair): Promise<string> {
  const wallet = keypair.getPublicKey().toSuiAddress();
  const { message } = await rawFetch<{ nonce: string; message: string }>(
    apiUrl, '/api/v1/auth/nonce', { method: 'POST', body: JSON.stringify({ wallet }) }
  );
  const { signature } = await keypair.signPersonalMessage(Buffer.from(message, 'utf-8'));
  const { token } = await rawFetch<{ token: string }>(
    apiUrl, '/api/v1/auth/verify', { method: 'POST', body: JSON.stringify({ wallet, signature }) }
  );
  return token;
}

// ── Command ───────────────────────────────────────────────────────────────────

interface Project { id: string; name: string; }

export function registerInit(program: Command): void {
  program
    .command('init')
    .description('Interactive project setup — creates .codemind/config.json')
    .option('--reset', 'Overwrite existing config')
    .option('--key <privateKey>', 'Sui private key (hex/base64/suiprivkey). Falls back to CODEMIND_WALLET_KEY or MEMWAL_DELEGATE_KEY env vars.')
    .action(async (opts: { reset?: boolean; key?: string }) => {
      header();

      if (configExists() && !opts.reset) {
        info(`Config already exists at ${CONFIG_PATH}`);
        info('Use --reset to overwrite.');
        process.exit(0);
      }

      const rl = createInterface({ input: process.stdin, output: process.stdout });

      try {
        console.log(color.bold('  Project Setup') + '\n');

        // ── Step 1: API URL ────────────────────────────────────────────────
        step(1, 3, 'API server URL');
        const apiUrl = (await prompt(
          rl, `  ${color.dim('API URL')} [http://localhost:3001]: `
        )).trim() || 'http://localhost:3001';

        // ── Step 2: Wallet key ─────────────────────────────────────────────
        step(2, 3, 'Wallet authentication');

        let rawKey = resolveWalletKey(opts.key);
        let keypair: Ed25519Keypair;

        if (rawKey) {
          try {
            keypair = keypairFromKey(rawKey);
            info(`Wallet: ${color.cyan(keypair.getPublicKey().toSuiAddress())}`);
          } catch {
            fail('Invalid private key in config. Provide hex (64 chars), base64, or suiprivkey bech32.');
            process.exit(1);
          }
        } else {
          console.log(`  ${color.dim('Key sources checked: --key, CODEMIND_WALLET_KEY, MEMWAL_DELEGATE_KEY, .env, ~/.codemind/wallet.key')}`);
          const keyInput = (await prompt(
            rl, `  ${color.dim('Private key (hex/base64/suiprivkey)')}: `
          )).trim();
          if (!keyInput) { fail('Wallet key is required for authentication.'); process.exit(1); }
          rawKey = keyInput;
          try {
            keypair = keypairFromKey(rawKey);
            info(`Wallet: ${color.cyan(keypair.getPublicKey().toSuiAddress())}`);
          } catch {
            fail('Invalid private key format.');
            process.exit(1);
          }
        }

        let jwt: string;
        try {
          jwt = await getJwtWithKeypair(apiUrl, keypair!);
          success('Authenticated');
        } catch {
          fail('Authentication failed. Is agent-core running on ' + apiUrl + '?');
          process.exit(1);
        }

        // ── Step 3: Project ────────────────────────────────────────────────
        step(3, 3, 'Project selection');
        const choice = (await prompt(
          rl, `  ${color.dim('(1) Create new project  (2) Enter existing project ID')} [1]: `
        )).trim() || '1';

        let projectId: string;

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

        // ── Save & install ─────────────────────────────────────────────────
        const config = { project_id: projectId, api_url: apiUrl, jwt_token: jwt };
        saveConfig(config);
        try { installGitHook(config); success('Git post-commit hook installed.'); }
        catch (e) { info('Skipped git hook: ' + (e instanceof Error ? e.message : String(e))); }
        try { installClaudeSettings(); success('Claude Code MCP config written to .claude/settings.json'); }
        catch (e) { info('Skipped Claude Code settings: ' + (e instanceof Error ? e.message : String(e))); }
        try { installClaudeUserMcp(); success('Claude Code VS Code extension MCP registered (user scope)'); }
        catch (e) { info('Skipped Claude Code user-scope MCP (install manually: claude mcp add --scope user codemind codemind mcp): ' + (e instanceof Error ? e.message : String(e))); }
        try { installClaudeMd(); success('Claude Code rules written to .claude/CLAUDE.md'); }
        catch (e) { info('Skipped CLAUDE.md: ' + (e instanceof Error ? e.message : String(e))); }
        try { installCursorSettings(); success('Cursor MCP config written to ~/.cursor/mcp.json'); }
        catch (e) { info('Skipped Cursor settings: ' + (e instanceof Error ? e.message : String(e))); }
        try { installCursorRules(); success('Cursor rules written to .cursor/rules/codemind.mdc'); }
        catch (e) { info('Skipped Cursor rules: ' + (e instanceof Error ? e.message : String(e))); }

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
