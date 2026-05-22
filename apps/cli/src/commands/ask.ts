import type { Command } from 'commander';
import { loadConfig } from '../config.js';
import { apiFetch, CliApiError } from '../api.js';
import { header, spinner, fail, info, divider, color, categoryBadge, confidenceBadge } from '../ui.js';

interface MemoryEntry { id: string; title: string; summary: string; category: string; confidence: number; tags: string[]; }

export function registerAsk(program: Command): void {
  program
    .command('ask <question>')
    .description('Search project memory (alias for search)')
    .option('-l, --limit <n>', 'Max results', '5')
    .action(async (question: string, opts: { limit: string }) => {
      header();
      let config: ReturnType<typeof loadConfig>;
      try { config = loadConfig(); } catch (err) { fail(err instanceof Error ? err.message : String(err)); process.exit(1); }

      const spin = spinner('Searching…');
      try {
        const res = await apiFetch<{ data: MemoryEntry[] }>(
          `/api/v1/projects/${config.project_id}/memory/search`,
          { method: 'POST', body: JSON.stringify({ query: question, limit: parseInt(opts.limit) || 5 }) },
          config.jwt_token
        );
        spin.stop();
        if (!res.data.length) { info('No results found.'); return; }
        divider();
        res.data.forEach((e, i) => {
          console.log(`\n  ${color.bold(`${i + 1}.`)} ${color.bold(e.title)}`);
          console.log(`     ${categoryBadge(e.category)}  ${confidenceBadge(e.confidence)}`);
          console.log(`     ${color.dim(e.summary)}`);
          if (e.tags?.length) console.log(`     ${e.tags.map(t => color.cyan(`#${t}`)).join(' ')}`);
        });
        console.log();
      } catch (err) {
        spin.stop();
        if (err instanceof CliApiError) fail(err.message);
        else fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }
    });
}
