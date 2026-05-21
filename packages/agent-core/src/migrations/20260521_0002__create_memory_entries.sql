CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL CHECK(length(title) <= 80),
  summary TEXT NOT NULL CHECK(length(summary) <= 280),
  category TEXT NOT NULL CHECK(category IN (
    'architectural_decision', 'convention', 'domain_knowledge',
    'bug_fix', 'tech_debt', 'security_note', 'performance_note'
  )),
  related_files TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL CHECK(source IN (
    'git_commit', 'pull_request', 'conversation', 'manual', 'inferred'
  )),
  confidence REAL NOT NULL CHECK(confidence >= 0.0 AND confidence <= 1.0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN (
    'active', 'superseded', 'needs_review', 'deleted'
  )),
  details TEXT CHECK(details IS NULL OR length(details) <= 5000),
  related_commits TEXT DEFAULT '[]',
  related_prs TEXT DEFAULT '[]',
  superseded_by TEXT REFERENCES memory_entries(id),
  encryption_key_id TEXT,
  blob_id TEXT,
  checksum TEXT,
  last_verified_at INTEGER,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_project ON memory_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_memory_status ON memory_entries(status);
CREATE INDEX IF NOT EXISTS idx_memory_category ON memory_entries(category);
CREATE INDEX IF NOT EXISTS idx_memory_created ON memory_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_blob ON memory_entries(blob_id);
