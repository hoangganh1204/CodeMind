// T074: ViolationDetector — search conventions + compare diff vs conventions via Claude

import type { Logger } from '@codemind/shared';
import type { MemoryEntry } from '@codemind/shared';
import type { FileDiff } from './diff-analyzer';

export type ViolationSeverity = 'info' | 'warning' | 'error';

export interface Violation {
  severity: ViolationSeverity;
  file: string;
  explanation: string;
  suggestion: string;
  /** The memory entry that defines the violated convention */
  citation: MemoryEntry;
}

export interface MemorySearchPort {
  searchEntries(
    projectId: string,
    query: string,
    limit?: number
  ): Promise<MemoryEntry[]>;
}

export interface ViolationClaudePort {
  compareWithConventions(
    diff: string,
    conventions: MemoryEntry[]
  ): Promise<ViolationResponse[]>;
}

export interface ViolationResponse {
  violates: boolean;
  severity: ViolationSeverity;
  explanation: string;
  suggestion: string;
  conventionId: string;
}

/** For each changed file, search relevant conventions and compare diff vs conventions. */
export class ViolationDetector {
  constructor(
    private readonly memorySearch: MemorySearchPort,
    private readonly claude: ViolationClaudePort,
    private readonly logger: Logger
  ) {}

  async detect(
    projectId: string,
    files: FileDiff[]
  ): Promise<Violation[]> {
    const violations: Violation[] = [];

    for (const file of files) {
      const fileViolations = await this.detectForFile(projectId, file);
      violations.push(...fileViolations);
    }

    return violations;
  }

  private async detectForFile(projectId: string, file: FileDiff): Promise<Violation[]> {
    // Build search query from filename + changed lines
    const changedContent = file.hunks
      .flatMap((h) => h.lines.filter((l) => l.startsWith('+')))
      .map((l) => l.slice(1))
      .join('\n')
      .slice(0, 2000);

    const query = `conventions for ${file.filename}\n${changedContent.slice(0, 200)}`;

    let conventions: MemoryEntry[];
    try {
      conventions = await this.memorySearch.searchEntries(projectId, query, 5);
    } catch (err) {
      this.logger.warn({ file: file.filename, err }, 'violation-detector: search failed');
      return [];
    }

    // Only keep convention-category entries
    const conventionEntries = conventions.filter((e) =>
      e.category === 'convention' || e.category === 'architectural_decision'
    );

    if (conventionEntries.length === 0) return [];

    const diffSnippet = this.buildDiffSnippet(file);

    let responses: ViolationResponse[];
    try {
      responses = await this.claude.compareWithConventions(diffSnippet, conventionEntries);
    } catch (err) {
      this.logger.warn({ file: file.filename, err }, 'violation-detector: claude call failed');
      return [];
    }

    return responses
      .filter((r) => r.violates)
      .map((r) => {
        const citation = conventionEntries.find((e) => e.id === r.conventionId);
        if (!citation) return null;
        return {
          severity: r.severity,
          file: file.filename,
          explanation: r.explanation,
          suggestion: r.suggestion,
          citation,
        } satisfies Violation;
      })
      .filter((v): v is Violation => v !== null);
  }

  private buildDiffSnippet(file: FileDiff): string {
    const lines: string[] = [`--- ${file.filename}`];
    for (const hunk of file.hunks) {
      lines.push(hunk.header);
      lines.push(...hunk.lines.slice(0, 40)); // cap per hunk
    }
    return lines.join('\n').slice(0, 4000);
  }
}
