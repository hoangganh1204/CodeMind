export const MAX_TITLE_LENGTH = 80;
export const MAX_SUMMARY_LENGTH = 280;
export const MAX_DETAILS_LENGTH = 5000;
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
export const MAX_RETRIES = 3;
export const BACKOFF_BASE_MS = 1000;
export const STALE_THRESHOLD_DAYS = 30;
export const TOP_K_SEARCH = 5;
export const TOP_K_OVERVIEW = 20;
export const MAX_QUEUE_SIZE = 1000;
export const AGENT_POLL_INTERVAL_MS = 1000;

export const MEMORY_CATEGORIES = [
  'architectural_decision',
  'convention',
  'domain_knowledge',
  'bug_fix',
  'tech_debt',
  'security_note',
  'performance_note',
] as const;

export const MEMORY_SOURCES = [
  'git_commit',
  'pull_request',
  'conversation',
  'manual',
  'inferred',
] as const;

export const MEMORY_STATUSES = ['active', 'superseded', 'needs_review', 'deleted'] as const;

export const MEMBER_ROLES = ['owner', 'editor', 'viewer'] as const;
