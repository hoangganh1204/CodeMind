// T073: DiffAnalyzer — parse unified diff, extract changed files + hunks

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: string[]; // raw diff lines (+/-/ )
}

export interface FileDiff {
  filename: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Parse a unified diff string into structured FileDiff objects. */
export class DiffAnalyzer {
  analyze(rawDiff: string): FileDiff[] {
    const files: FileDiff[] = [];
    const blocks = rawDiff.split(/^diff --git /m).filter(Boolean);

    for (const block of blocks) {
      const file = this.parseBlock(block);
      if (file && this.isMeaningful(file)) {
        files.push(file);
      }
    }

    return files;
  }

  private parseBlock(block: string): FileDiff | null {
    const lines = block.split('\n');

    // Extract filename from "a/... b/..." line
    const abLine = lines.find((l) => l.startsWith('a/') || l.startsWith('--- a/'));
    const bLine = lines.find((l) => l.startsWith('+++ b/'));
    let filename = '';

    if (bLine) {
      filename = bLine.replace(/^\+\+\+ b\//, '');
    } else {
      // fallback: parse from first line "a/foo b/bar"
      const match = lines[0]?.match(/^a\/.+ b\/(.+)$/);
      filename = match?.[1] ?? '';
    }

    if (!filename) return null;

    // Determine status
    const isNew = lines.some((l) => l.startsWith('new file mode'));
    const isDeleted = lines.some((l) => l.startsWith('deleted file mode'));
    const isRenamed = lines.some((l) => l.startsWith('rename from'));
    const status: FileDiff['status'] = isNew
      ? 'added'
      : isDeleted
      ? 'deleted'
      : isRenamed
      ? 'renamed'
      : 'modified';

    // Parse hunks
    const hunks: DiffHunk[] = [];
    let current: DiffHunk | null = null;

    for (const line of lines) {
      const m = HUNK_HEADER.exec(line);
      if (m) {
        if (current) hunks.push(current);
        current = {
          header: line,
          oldStart: parseInt(m[1], 10),
          oldCount: m[2] !== undefined ? parseInt(m[2], 10) : 1,
          newStart: parseInt(m[3], 10),
          newCount: m[4] !== undefined ? parseInt(m[4], 10) : 1,
          lines: [],
        };
      } else if (current && (line.startsWith('+') || line.startsWith('-') || line.startsWith(' '))) {
        current.lines.push(line);
      }
    }
    if (current) hunks.push(current);

    const additions = hunks.flatMap((h) => h.lines).filter((l) => l.startsWith('+')).length;
    const deletions = hunks.flatMap((h) => h.lines).filter((l) => l.startsWith('-')).length;

    return { filename, status, hunks, additions, deletions };
  }

  /**
   * Skip files where ALL changed lines are whitespace-only.
   * Also skip binary files (0 hunks) and lock/generated files.
   */
  private isMeaningful(file: FileDiff): boolean {
    if (this.isGeneratedFile(file.filename)) return false;
    if (file.hunks.length === 0) return false;

    const changedLines = file.hunks
      .flatMap((h) => h.lines)
      .filter((l) => l.startsWith('+') || l.startsWith('-'))
      .map((l) => l.slice(1));

    if (changedLines.length === 0) return false;

    // Meaningful if at least one changed line has non-whitespace content
    return changedLines.some((l) => l.trim().length > 0);
  }

  private isGeneratedFile(filename: string): boolean {
    const generated = [
      'pnpm-lock.yaml',
      'package-lock.json',
      'yarn.lock',
      'tsconfig.tsbuildinfo',
      '.d.ts',
    ];
    return generated.some((g) => filename.endsWith(g));
  }
}
