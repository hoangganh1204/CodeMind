// T088: codemind save — save a memory entry with --title, --summary, --category flags

import type { Command } from 'commander';
import { loadConfig } from '../config';
import { apiFetch, CliApiError } from '../api';
import { header, spinner, success, fail, info, divider, color, categoryBadge, confidenceBadge } from '../ui';

const VALID_CATEGORIES = [
  'architectural_decision',
  'convention',
  'domain_knowledge',
  'bug_fix',
  'tech_debt',
  'security_note',
  'performance_note',
] as const;

interface SaveOptions {
  title: string;
  summary: string;
  category: string;
  details?: string;
  files?: string;
  tags?: string;
}

interface MemoryEntry {
  id: string;
  title: string;
  summary: string;
  category: string;
  confidence: number;
  status: string;
}

export function registerSave(program: Command): void {
  program
    .command('save')
    .description('Save a memory entry to the current project')
    .requiredOption('-t, --title <title>', 'Entry title (max 80 chars)')
    .requiredOption('-s, --summary <summary>', 'Entry summary (max 280 chars)')
    .requiredOption(
      '-c, --category <category>',
      `Category: ${VALID_CATEGORIES.join(' | ')}`
    )
    .option('-d, --details <details>', 'Detailed explanation (max 5000 chars)')
    .option('-f, --files <files>', 'Comma-separated list of related file paths')
    .option('--tags <tags>', 'Comma-separated tags')
    .action(async (opts: SaveOptions) => {
      header();

      // Validate category
      if (!VALID_CATEGORIES.includes(opts.category as typeof VALID_CATEGORIES[number])) {
        fail(`Invalid category: ${color.bold(opts.category)}`);
        info(`Valid categories: ${VALID_CATEGORIES.join(', ')}`);
        process.exit(1);
      }

      let config: ReturnType<typeof loadConfig>;
      try {
        config = loadConfig();
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      const relatedFiles = opts.files
        ? opts.files.split(',').map((f) => f.trim()).filter(Boolean)
        : [];
      const tags = opts.tags
        ? opts.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)
        : [];

      console.log(color.bold('  Saving memory entry…') + '\n');
      info(`Title:    ${color.bold(opts.title)}`);
      info(`Category: ${categoryBadge(opts.category)}`);
      info(`Summary:  ${color.dim(opts.summary.slice(0, 80) + (opts.summary.length > 80 ? '…' : ''))}`);
      if (relatedFiles.length) info(`Files:    ${relatedFiles.join(', ')}`);
      if (tags.length) info(`Tags:     ${tags.join(', ')}`);
      console.log();

      const spin = spinner('Saving to CodeMind…');

      let entry: MemoryEntry;
      try {
        entry = await apiFetch<MemoryEntry>(
          `/api/v1/projects/${config.project_id}/memory`,
          {
            method: 'POST',
            body: JSON.stringify({
              title: opts.title.slice(0, 80),
              summary: opts.summary.slice(0, 280),
              category: opts.category,
              details: opts.details?.slice(0, 5000),
              related_files: relatedFiles,
              tags,
              source: 'manual',
              confidence: 1.0,
            }),
          }
        );
      } catch (err) {
        spin.stop();
        if (err instanceof CliApiError) fail(err.message);
        else fail(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      spin.stop();
      divider();
      success(`Entry saved — ID: ${color.cyan(entry.id)}`);
      info(`Confidence: ${confidenceBadge(entry.confidence)}`);
      console.log();
    });
}
