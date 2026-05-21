export type AuditAction =
  | 'memory_created'
  | 'memory_updated'
  | 'memory_deleted'
  | 'memory_superseded'
  | 'memory_status_changed'
  | 'member_added'
  | 'member_removed'
  | 'member_role_changed'
  | 'agent_started'
  | 'agent_stopped'
  | 'project_created'
  | 'project_updated'
  | 'project_deleted';

export interface AuditLogEntry {
  id: string;
  project_id: string;
  action: AuditAction;
  actor_wallet: string;
  target_type: 'memory' | 'member' | 'project' | 'agent';
  target_id: string;
  before_state?: Record<string, unknown>;
  after_state?: Record<string, unknown>;
  timestamp: number; // Unix ms
}
