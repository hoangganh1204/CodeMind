CREATE TABLE IF NOT EXISTS agent_configs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id),
  confidence_threshold REAL NOT NULL DEFAULT 0.7
    CHECK(confidence_threshold >= 0.0 AND confidence_threshold <= 1.0),
  observation_status TEXT NOT NULL DEFAULT 'stopped'
    CHECK(observation_status IN ('running', 'stopped')),
  event_sources TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_configs_project ON agent_configs(project_id);
