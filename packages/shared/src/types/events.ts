export interface CommitEvent {
  type: 'commit';
  project_id: string;
  repo: string; // "owner/repo"
  commit_sha: string;
  commit_message: string;
  author_name: string;
  author_wallet?: string; // Sui wallet if known
  diff: string; // Git unified diff
  files_changed: string[];
  timestamp: number; // Unix ms
}

export interface PrEvent {
  type: 'pull_request';
  project_id: string;
  repo: string; // "owner/repo"
  pr_number: number;
  pr_title: string;
  pr_body: string;
  author: string; // GitHub login
  base_branch: string;
  head_branch: string;
  action: 'opened' | 'synchronize' | 'closed';
  timestamp: number; // Unix ms
}

export type AgentEvent = CommitEvent | PrEvent;
