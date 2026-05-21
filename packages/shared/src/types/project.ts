export type VisibilityMode = 'public' | 'private';

export interface EventSourceConfig {
  type: 'github_webhook' | 'manual' | 'conversation';
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  owner_wallet: string;
  visibility: VisibilityMode;
  memwal_namespace: string; // = project ID
  status: 'active' | 'deleted';
  created_at: number;
  created_by: string;
  updated_at: number;
  updated_by: string;
}

export interface AgentConfig {
  id: string;
  project_id: string;
  confidence_threshold: number; // default 0.7
  observation_status: 'running' | 'stopped';
  event_sources: EventSourceConfig[];
  created_at: number;
  updated_at: number;
}
