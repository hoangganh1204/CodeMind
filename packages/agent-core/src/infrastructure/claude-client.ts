import OpenAI from 'openai';
import type { Logger } from '@codemind/shared';
import type { MemoryCategory, MemoryEntry } from '@codemind/shared';

const CHEAP_MODEL = 'deepseek-chat';   // DeepSeek V3 — classify, conflict, staleness
const SMART_MODEL = 'deepseek-chat';   // DeepSeek V3 — extraction (deepseek-reasoner for higher quality)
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

Return ONLY a JSON object (no markdown wrapper, no extra text) with this exact shape:
{"title":"...","summary":"...","details":"...","relatedFiles":[...],"tags":[...]}

Constraints:
- title: <=80 chars, concise and specific
- summary: <=280 chars, the key insight in one plain sentence
- details: <=5000 chars, written in markdown with bullet points and **bold keywords**. Structure: 2-4 bullets covering (1) what changed and why, (2) the key technical decision or root cause, (3) impact or trade-off. Each bullet is one focused sentence. Bold the most important nouns/concepts.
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

const VIOLATION_SYSTEM = `You are a code review assistant. Given a unified diff and a list of project conventions/architectural decisions, identify which conventions (if any) are violated.

Return ONLY a JSON array (no markdown, no extra text) with this exact shape:
[{"violates":bool,"severity":"info|warning|error","explanation":"...","suggestion":"...","conventionId":"..."}]

One object per convention entry provided. severity: error=must fix, warning=should fix, info=suggestion.
Only set violates=true when there is a clear, specific violation in the diff — not hypothetical or minor style issues.`;

export interface ClaudeClientConfig {
  apiKey?: string;
  maxRetries?: number;
}

/** Wraps the DeepSeek API (OpenAI-compatible) for knowledge extraction and reasoning tasks. */
export class ClaudeClient {
  private readonly client: OpenAI;
  private readonly logger: Logger;

  constructor(logger: Logger, config: ClaudeClientConfig = {}) {
    this.client = new OpenAI({
      apiKey: config.apiKey ?? process.env.DEEPSEEK_API_KEY,
      baseURL: 'https://api.deepseek.com',
      maxRetries: config.maxRetries ?? 3,
    });
    this.logger = logger;
  }

  /** Classify whether a commit contains significant knowledge (cheap model). */
  async classify(commitMessage: string, diff: string): Promise<ClassificationResult> {
    const content = `Commit: ${commitMessage}\n\nDiff:\n${diff.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.chat(CHEAP_MODEL, CLASSIFY_SYSTEM, content, 256);
    return this.parseJson<ClassificationResult>(response.text);
  }

  /** Extract structured knowledge from a commit (smart model — thorough extraction). */
  async extractKnowledge(
    commitMessage: string,
    diff: string,
    category: MemoryCategory
  ): Promise<ExtractionResult> {
    const content = `Category: ${category}\nCommit: ${commitMessage}\n\nDiff:\n${diff.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.chat(SMART_MODEL, EXTRACT_SYSTEM, content, 1024);
    return this.parseJson<ExtractionResult>(response.text);
  }

  /** Detect if a new entry conflicts with existing entries (cheap model). */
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
    const response = await this.chat(CHEAP_MODEL, CONFLICT_SYSTEM, content, 512);
    const result = this.parseJson<ConflictResult & { supersededId: string | null }>(response.text);
    return {
      outcome: result.outcome,
      reasoning: result.reasoning,
      ...(result.supersededId ? { supersededId: result.supersededId } : {}),
    };
  }

  /** Compare a diff against project conventions, returning per-convention violation results. */
  async compareWithConventions(
    diff: string,
    conventions: MemoryEntry[]
  ): Promise<Array<{
    violates: boolean;
    severity: 'info' | 'warning' | 'error';
    explanation: string;
    suggestion: string;
    conventionId: string;
  }>> {
    const conventionList = conventions.map((e) => ({
      id: e.id,
      title: e.title,
      summary: e.summary,
      details: e.details?.slice(0, 500),
    }));
    const content = `Diff:\n${diff.slice(0, DIFF_MAX_CHARS)}\n\nConventions:\n${JSON.stringify(conventionList)}`;
    const response = await this.chat(CHEAP_MODEL, VIOLATION_SYSTEM, content, 1024);
    return this.parseJson(response.text);
  }

  /** Check if a memory entry has become stale given updated file content. */
  async checkStaleness(
    entry: MemoryEntry,
    currentFileContent: string
  ): Promise<StalenessResult> {
    const content = `Memory entry:\n${JSON.stringify({ title: entry.title, summary: entry.summary, details: entry.details })}\n\nCurrent file content:\n${currentFileContent.slice(0, DIFF_MAX_CHARS)}`;
    const response = await this.chat(CHEAP_MODEL, STALENESS_SYSTEM, content, 256);
    return this.parseJson<StalenessResult>(response.text);
  }

  private async chat(
    model: string,
    system: string,
    userContent: string,
    maxTokens: number
  ): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
    const completion = await this.client.chat.completions.create({
      model,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
    });
    const text = completion.choices[0]?.message?.content ?? '';
    const inputTokens = completion.usage?.prompt_tokens ?? 0;
    const outputTokens = completion.usage?.completion_tokens ?? 0;
    this.logger.info(
      { model, method: 'chat', inputTokens, outputTokens },
      'deepseek token usage'
    );
    return { text, inputTokens, outputTokens };
  }

  private parseJson<T>(text: string): T {
    const stripped = text.replace(/^```(?:json)?\s*/m, '').replace(/\s*```$/m, '').trim();
    return JSON.parse(stripped) as T;
  }
}
