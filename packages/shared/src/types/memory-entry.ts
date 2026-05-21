export type MemoryCategory =
  | 'architectural_decision'
  | 'convention'
  | 'domain_knowledge'
  | 'bug_fix'
  | 'tech_debt'
  | 'security_note'
  | 'performance_note';

export type MemoryStatus = 'active' | 'superseded' | 'needs_review' | 'deleted';

export type MemorySource = 'git_commit' | 'pull_request' | 'conversation' | 'manual' | 'inferred';

export interface MemoryEntry {
  // Required fields (FR-001)
  id: string;
  project_id: string;
  title: string; // <= 80 chars
  summary: string; // <= 280 chars
  category: MemoryCategory;
  related_files: string[];
  tags: string[]; // lowercase, kebab-case
  source: MemorySource;
  confidence: number; // 0.0-1.0
  status: MemoryStatus;
  created_at: number; // Unix ms
  created_by: string; // Sui wallet address

  // Optional fields (FR-002)
  details?: string; // <= 5000 chars
  related_commits?: string[];
  related_prs?: number[];
  superseded_by?: string; // ID of newer entry
  encryption_key_id?: string;

  // Storage metadata (FR-010)
  blob_id?: string; // Walrus blob ID
  checksum?: string; // SHA-256 of content
  last_verified_at?: number; // Unix ms

  updated_at: number;
  updated_by: string;
}
