CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  action TEXT NOT NULL,
  actor_wallet TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('memory', 'member', 'project', 'agent')),
  target_id TEXT NOT NULL,
  before_state TEXT,
  after_state TEXT,
  timestamp INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_wallet);
