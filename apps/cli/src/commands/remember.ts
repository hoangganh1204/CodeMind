import type { Command } from 'commander';
import { loadConfig } from '../config.js';
import { apiFetch, CliApiError } from '../api.js';
import { header, spinner, success, fail, divider, color } from '../ui.js';

interface MemoryEntry { id: string; title: string; category: string; confidence: number; }

export function registerRemember(program: Command): void {
  program
    .command('remember <text>')
    .description('Quick-save a knowledge note (alias for save)')
    .option('-c, --category <category>', 'Category', 'domain_knowledge')
    .action(async (text: string, opts: { category: string }) => {
      header();
      let config: ReturnType<typeof loadConfig>;
      try { config = loadConfig(); } catch (err) { fail(err instanceof Error ? err.message : String(err)); process.exit(1); }

      const spin = spinner('Saving…');
      try {
        const entry = await apiFetch<MemoryEntry>(
          `/api/v1/projects/${config.project_id}/memory`,
          { method: 'POST', body: JSON.stringify({ title: text.slice(0, 80), summary: text, category: opts.category, source: 'manual', confidence: 1.0, tags: [], related_files: [] }) },
          config.jwt_token
        );
        spin.stop();
        divider();
        success(`Saved — ID: ${color.cyan(entry.id)}`);
      } catch (err) {
        spin.stop();
        if (err instanceof CliApiError) fail(err.message);
        else fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }
    });
}
