import { randomUUID } from 'node:crypto';
import type { Logger } from '@codemind/shared';
import { DEFAULT_CONFIDENCE_THRESHOLD, TOP_K_SEARCH } from '@codemind/shared';
import type { CommitEvent, PrEvent, MemoryEntry } from '@codemind/shared';
import type { ClaudeClient } from '../infrastructure/claude-client.js';

/** Minimal port for the semantic memory store (satisfied by MemwalAdapter). */
export interface MemoryStorePort {
  recall(
    query: string,
    namespace: string,
    limit?: number
  ): Promise<{
    results: Array<{ blobId: string; text: string; distance: number }>;
    total: number;
  }>;
  save(
    text: string,
    namespace: string
  ): Promise<{ blobId: string; id: string; namespace: string }>;
}

export interface ProcessResult {
  entry: MemoryEntry;
  /** ID of the existing entry this new entry supersedes, if any. */
  supersedes?: string;
}

export interface PrViolation {
  severity: 'info' | 'warning' | 'error';
  file: string;
  explanation: string;
  suggestion: string;
  citation: MemoryEntry;
}

/**
 * AI reasoning pipeline: classify → extract → conflict-check.
 * Returns null for trivial commits or low-confidence extractions.
 */
export class Reasoner {
  constructor(
    private readonly claude: ClaudeClient,
    private readonly memoryStore: MemoryStorePort,
    private readonly logger: Logger,
    private readonly confidenceThreshold = DEFAULT_CONFIDENCE_THRESHOLD
  ) {}

  async processCommitEvent(event: CommitEvent): Promise<ProcessResult | null> {
    // Step 1: Classify — cheap Haiku call
    const classification = await this.claude.classify(event.commit_message, event.diff);

    if (!classification.isSignificant || classification.confidence < this.confidenceThreshold) {
      this.logger.info(
        { sha: event.commit_sha, confidence: classification.confidence, significant: classification.isSignificant },
        'reasoner: trivial commit, skipping'
      );
      return null;
    }

    // Step 2: Extract — thorough Opus call
    const extraction = await this.claude.extractKnowledge(
      event.commit_message,
      event.diff,
      classification.category
    );

    // Step 3: Build candidate entry
    const now = Date.now();
    const entry: MemoryEntry = {
      id: randomUUID(),
      project_id: event.project_id,
      title: extraction.title,
      summary: extraction.summary,
      details: extraction.details,
      category: classification.category,
      related_files: extraction.relatedFiles,
      tags: extraction.tags,
      source: 'git_commit',
      confidence: classification.confidence,
      status: 'active',
      related_commits: [event.commit_sha],
      created_at: now,
      created_by: event.author_wallet ?? 'system',
      updated_at: now,
      updated_by: event.author_wallet ?? 'system',
    };

    // Step 4: Semantic search for potential conflicts
    const recallResult = await this.memoryStore.recall(
      `${extraction.title} ${extraction.summary}`,
      event.project_id,
      TOP_K_SEARCH
    );

    if (recallResult.results.length === 0) {
      return { entry };
    }

    const existingEntries: MemoryEntry[] = recallResult.results
      .map((r) => {
        try {
          return JSON.parse(r.text) as MemoryEntry;
        } catch {
          return null;
        }
      })
      .filter((e): e is MemoryEntry => e !== null);

    if (existingEntries.length === 0) {
      return { entry };
    }

    // Step 5: Detect conflict — Haiku call
    const conflict = await this.claude.detectConflict(entry, existingEntries);

    if (conflict.outcome === 'contradict') {
      this.logger.warn(
        { sha: event.commit_sha, reasoning: conflict.reasoning },
        'reasoner: contradiction detected, flagging for review'
      );
      return { entry: { ...entry, status: 'needs_review' } };
    }

    if (conflict.outcome === 'update' && conflict.supersededId) {
      return { entry, supersedes: conflict.supersededId };
    }

    return { entry };
  }

  /**
   * PR review pipeline: for each file in the diff, search for related conventions
   * and compare the diff against them. Returns a list of violations.
   * Reused by ReviewWorker to decouple review logic from Octokit concerns.
   */
  async processPrEvent(event: PrEvent, rawDiff: string): Promise<PrViolation[]> {
    // Extract changed filenames from the diff (simple regex — avoids circular dep on DiffAnalyzer)
    const filenames = this.extractFilenames(rawDiff);
    if (filenames.length === 0) return [];

    const violations: PrViolation[] = [];

    for (const filename of filenames) {
      const query = `conventions for ${filename}`;
      let recallResult: { results: Array<{ blobId: string; text: string; distance: number }>; total: number };
      try {
        recallResult = await this.memoryStore.recall(query, event.project_id, TOP_K_SEARCH);
      } catch {
        continue;
      }

      const conventions: MemoryEntry[] = recallResult.results
        .map((r) => { try { return JSON.parse(r.text) as MemoryEntry; } catch { return null; } })
        .filter((e): e is MemoryEntry => e !== null)
        .filter((e) => e.category === 'convention' || e.category === 'architectural_decision');

      if (conventions.length === 0) continue;

      // Extract per-file diff snippet
      const fileDiff = this.extractFileDiff(rawDiff, filename);

      let responses: Array<{ violates: boolean; severity: 'info' | 'warning' | 'error'; explanation: string; suggestion: string; conventionId: string }>;
      try {
        responses = await this.claude.compareWithConventions(fileDiff, conventions);
      } catch {
        continue;
      }

      for (const r of responses) {
        if (!r.violates) continue;
        const citation = conventions.find((e) => e.id === r.conventionId);
        if (!citation) continue;
        violations.push({ severity: r.severity, file: filename, explanation: r.explanation, suggestion: r.suggestion, citation });
      }
    }

    this.logger.info(
      { pr: event.pr_number, files: filenames.length, violations: violations.length },
      'reasoner: processPrEvent complete'
    );

    return violations;
  }

  /** Extract unique filenames changed in a unified diff. */
  private extractFilenames(rawDiff: string): string[] {
    const matches = [...rawDiff.matchAll(/^\+\+\+ b\/(.+)$/gm)];
    return [...new Set(matches.map((m) => m[1]).filter(Boolean))];
  }

  /** Extract the diff section for a single file. */
  private extractFileDiff(rawDiff: string, filename: string): string {
    const idx = rawDiff.indexOf(`+++ b/${filename}`);
    if (idx === -1) return '';
    const next = rawDiff.indexOf('\ndiff --git ', idx);
    return rawDiff.slice(idx, next === -1 ? undefined : next).slice(0, 4000);
  }
}
