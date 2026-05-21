// T089: codemind search — semantic search, display results with badge + confidence

import type { Command } from 'commander';
import { loadConfig } from '../config';
import { apiFetch, CliApiError } from '../api';
import {
  header, spinner, success, fail, info, divider,
  color, categoryBadge, confidenceBadge,
} from '../ui';

interface MemoryEntry {
  id: string;
  title: string;
  summary: string;
  category: string;
  confidence: number;
  related_files: string[];
  tags: string[];
  status: string;
  created_at: number;
}

interface SearchOptions {
  limit: string;
}

export function registerSearch(program: Command): void {
  program
    .command('search <query>')
    .description('Semantic search across project memory entries')
    .option('-l, --limit <n>', 'Max results to return', '5')
    .action(async (query: string, opts: SearchOptions) => {
      header();

      let config: ReturnType<typeof loadConfig>;
      try {
        config = loadConfig();
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      const limit = Math.min(Math.max(1, parseInt(opts.limit, 10) || 5), 20);
      info(`Query: ${color.bold(query)}`);
      info(`Project: ${color.cyan(config.project_id)}`);
      console.log();

      const spin = spinner('Searching memory…');

      let results: MemoryEntry[];
      try {
        const res = await apiFetch<{ data: MemoryEntry[] }>(
          `/api/v1/projects/${config.project_id}/memory/search`,
          { method: 'POST', body: JSON.stringify({ query, limit }) }
        );
        results = res.data;
      } catch (err) {
        spin.stop();
        if (err instanceof CliApiError) fail(err.message);
        else fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      spin.stop();

      if (results.length === 0) {
        info('No results found.');
        console.log();
        return;
      }

      success(`Found ${results.length} result${results.length === 1 ? '' : 's'}`);
      divider();

      results.forEach((entry, i) => {
        console.log(
          `\n  ${color.bold(`${i + 1}.`)} ${color.bold(entry.title)}`
        );
        console.log(
          `     ${categoryBadge(entry.category)}  ${confidenceBadge(entry.confidence)}`
        );
        console.log(`     ${color.dim(entry.summary)}`);

        if (entry.related_files?.length) {
          console.log(
            `     ${color.dim('Files: ')}${entry.related_files.slice(0, 3).join(', ')}` +
            (entry.related_files.length > 3 ? color.dim(` +${entry.related_files.length - 3} more`) : '')
          );
        }

        if (entry.tags?.length) {
          console.log(
            `     ${color.dim('Tags:  ')}${entry.tags.map((t) => color.cyan(`#${t}`)).join(' ')}`
          );
        }

        console.log(`     ${color.dim('ID:    ')}${color.dim(entry.id)}`);
      });

      console.log();
    });
}
