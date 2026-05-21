export interface ApiResponseMeta {
  total?: number;
  page?: number;
  limit?: number;
}

export interface ApiResponse<T> {
  data: T;
  meta?: ApiResponseMeta;
}

/** RFC 7807 Problem Details */
export interface ApiError {
  type: string; // URI: https://codemind.dev/errors/{CODE}
  title: string;
  status: number;
  detail: string;
  instance?: string; // Request URI
}

export type ReviewSeverity = 'info' | 'warning' | 'error';

export interface ReviewComment {
  id: string;
  project_id: string;
  pr_number: number;
  repo: string; // "owner/repo"
  memory_entry_id: string;
  severity: ReviewSeverity;
  explanation: string;
  file_path: string;
  line_number?: number;
  github_comment_id?: number;
  developer_response?: 'agreed' | 'disagreed' | 'resolved_without_change';
  created_at: number;
  updated_at: number;
}
