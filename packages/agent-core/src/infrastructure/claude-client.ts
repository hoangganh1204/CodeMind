import Anthropic from '@anthropic-ai/sdk';
import type { Logger } from '@codemind/shared';
import type { MemoryCategory, MemoryEntry } from '@codemind/shared';

const HAIKU_MODEL = 'claude-haiku-4-5';
const OPUS_MODEL = 'claude-opus-4-6';
const DIFF_MAX_CHARS = 8_000;

export interface ClassificationResult {
  isSignificant: boolean;
  category: MemoryCategory;
  confidence: number;
}

export interface ExtractionResult {
  title: string;
  summary: string;
  details: string;
  relatedFiles: string[];
  tags: string[];
}

export type ConflictOutcome = 'no_conflict' | 'update' | 'contradict';

export interface ConflictResult {
  outcome: ConflictOutcome;
  reasoning: string;
  supersededId?: string;
}

export interface StalenessResult {
  isStale: boolean;
  reasoning: string;
}

const CLASSIFY_SYSTEM = `You are a codebase knowledge classifier. Analyze a Git commit and determine if it contains knowledge worth storing permanently.

Return ONLY a JSON object (no markdown, no extra text) with this exact shape:
{"isSignificant":bool,"category":"category_value","confidence":0.0}

Categories: architectural_decision, convention, domain_knowledge, bug_fix, tech_debt, security_note, performance_note

Significant: design decisions, coding standards, domain rules, bug root causes, tech debt, security requirements, performance optimizations.
Not significant: merge commits, dependency updates, whitespace/typo fixes, CI/CD config, auto-generated code.

When isSignificant=false, set category="convention" and confidence<=0.3.`;

const EXTRACT_SYSTEM = `You are a codebase knowledge extractor. Extract structured information from a Git commit.

Return ONLY a JSON object (no markdown, no extra text) with this exact shape:
{"title":"...","summary":"...","details":"...","relatedFiles":[...],"tags":[...]}

Constraints:
- title: <=80 chars, concise and specific
- summary: <=280 chars, the key insight in plain language
- details: <=5000 chars, full explanation with context and rationale
- relatedFiles: file paths from the diff most relevant to the knowledge
- tags: 3-7 lowercase kebab-case tags`;

const CONFLICT_SYSTEM = `You are a memory conflict detector. Determine if a new memory entry conflicts with existing entries.

Return ONLY a JSON object (no markdown, no extra text) with this exact shape:
{"outcome":"no_conflict","reasoning":"...","supersededId":null}

Outcomes:
- "no_conflict": adds unique knowledge, no meaningful overlap
- "update": clearly supersedes exactly one existing entry (set supersededId to that entry's id)
- "contradict": conflicts with an existing entry, needs human review

Only use "update" when the new entry fully replaces one specific existing entry.`;

const STALENESS_SYSTEM = `You are a memory staleness checker. Determine if a memory entry is still accurate given current file content.

Return ONLY a JSON object (no markdown, no extra text) with this exact shape:
{"isStale":bool,"reasoning":"..."}

Stale: fundamental change in code described, pattern no longer exists, file content contradicts the entry's claims.
Not stale: code still follows the pattern, changes are unrelated, entry remains valid.`;

export interface ClaudeClientConfig {
  apiKey?: string;
  maxRetries?: number;
}

/** Wraps the Anthropic SDK for knowledge extraction and reasoning tasks. */
export class ClaudeClient {
  private readonly anthropic: Anthropic;
  private readonly logger: Logger;

  constructor(logger: Logger, config: ClaudeClientConfig = {}) {
    this.anthropic = new Anthropic({
      apiKey: config.apiKey,
      maxRetries: config.maxRetries ?? 3,
    });
    this.logger = logger;
  }

  /** Classify whether a commit contains significant knowledge (Haiku — fast/cheap). */
  async classify(commitMessage: string, diff: string): Promise<ClassificationResult> {
    const content = `Commit: ${commitMessage}\n\nDiff:\n${diff.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.anthropic.messages.create({
      model: HAIKU_MODEL,
      max_tokens: 256,
      system: CLASSIFY_SYSTEM,
      messages: [{ role: 'user', content }],
    });
    this.logUsage('classify', response.usage);
    return this.parseJson<ClassificationResult>(this.extractText(response));
  }

  /** Extract structured knowledge from a commit (Opus — thorough extraction). */
  async extractKnowledge(
    commitMessage: string,
    diff: string,
    category: MemoryCategory
  ): Promise<ExtractionResult> {
    const content = `Category: ${category}\nCommit: ${commitMessage}\n\nDiff:\n${diff.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.anthropic.messages.create({
      model: OPUS_MODEL,
      max_tokens: 1024,
      system: EXTRACT_SYSTEM,
      messages: [{ role: 'user', content }],
    });
    this.logUsage('extractKnowledge', response.usage);
    return this.parseJson<ExtractionResult>(this.extractText(response));
  }

  /** Detect if a new entry conflicts with existing entries (Haiku). */
  async detectConflict(
    newEntry: MemoryEntry,
    existingEntries: MemoryEntry[]
  ): Promise<ConflictResult> {
    const existing = existingEntries.map((e) => ({
      id: e.id,
      title: e.title,
      summary: e.summary,
      category: e.category,
    }));
    const content = `New entry:\n${JSON.stringify({ title: newEntry.title, summary: newEntry.summary, category: newEntry.category })}\n\nExisting entries:\n${JSON.stringify(existing)}`;
    const response = await this.anthropic.messages.create({
      model: HAIKU_MODEL,
      max_tokens: 512,
      system: CONFLICT_SYSTEM,
      messages: [{ role: 'user', content }],
    });
    this.logUsage('detectConflict', response.usage);
    const result = this.parseJson<ConflictResult & { supersededId: string | null }>(
      this.extractText(response)
    );
    return {
      outcome: result.outcome,
      reasoning: result.reasoning,
      ...(result.supersededId ? { supersededId: result.supersededId } : {}),
    };
  }

  /** Check if a memory entry has become stale given updated file content (Haiku). */
  async checkStaleness(
    entry: MemoryEntry,
    currentFileContent: string
  ): Promise<StalenessResult> {
    const content = `Memory entry:\n${JSON.stringify({ title: entry.title, summary: entry.summary, details: entry.details })}\n\nCurrent file content:\n${currentFileContent.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.anthropic.messages.create({
      model: HAIKU_MODEL,
      max_tokens: 256,
      system: STALENESS_SYSTEM,
      messages: [{ role: 'user', content }],
    });
    this.logUsage('checkStaleness', response.usage);
    return this.parseJson<StalenessResult>(this.extractText(response));
  }

  private extractText(response: Anthropic.Message): string {
    const block = response.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') throw new Error('No text block in Claude response');
    return block.text;
  }

  private parseJson<T>(text: string): T {
    const stripped = text.replace(/^```(?:json)?\s*/m, '').replace(/\s*```$/m, '').trim();
    return JSON.parse(stripped) as T;
  }

  private logUsage(method: string, usage: Anthropic.Usage): void {
    this.logger.info(
      { method, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens },
      'claude-client token usage'
    );
  }
}
