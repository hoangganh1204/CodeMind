import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

export interface CachedMemoryEntry {
  id: string;
  project_id: string;
  title: string;
  summary: string;
  category: string;
  related_files: string;  // JSON
  tags: string;           // JSON
  source: string;
  confidence: number;
  status: string;
  details?: string;
  related_commits?: string;  // JSON
  related_prs?: string;      // JSON
  superseded_by?: string;
  encryption_key_id?: string;
  blob_id?: string;
  checksum?: string;
  last_verified_at?: number;
  created_at: number;
  created_by: string;
  updated_at: number;
  updated_by: string;
}

export interface AuditLogRow {
  id: string;
  project_id: string;
  action: string;
  actor_wallet: string;
  target_type: string;
  target_id: string;
  before_state?: string;  // JSON
  after_state?: string;   // JSON
  timestamp: number;
}

export interface ListEntriesOptions {
  status?: string;
  category?: string;
  limit?: number;
  offset?: number;
}

/** Synchronous SQLite cache (better-sqlite3) for structured local queries.
 * Walrus/MemWal is the canonical store — this is a query-optimised cache. */
export class SqliteCache {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
  }

  /** Runs all pending .sql migrations in filename order. Idempotent. */
  runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        name TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      )
    `);

    const applied = new Set(
      (this.db.prepare('SELECT name FROM _migrations').all() as { name: string }[]).map(
        (r) => r.name
      )
    );

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8');
      this.db.exec(sql);
      this.db
        .prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)')
        .run(file, Date.now());
    }
  }

  /** Upsert a memory entry into the local cache */
  cacheEntry(entry: CachedMemoryEntry): void {
    // Spread defaults first so all named params are present (better-sqlite3 requirement)
    const row = {
      details: null,
      related_commits: null,
      related_prs: null,
      superseded_by: null,
      encryption_key_id: null,
      blob_id: null,
      checksum: null,
      last_verified_at: null,
      ...entry,
    };
    this.db
      .prepare(
        `INSERT OR REPLACE INTO memory_entries (
          id, project_id, title, summary, category, related_files, tags,
          source, confidence, status, details, related_commits, related_prs,
          superseded_by, encryption_key_id, blob_id, checksum, last_verified_at,
          created_at, created_by, updated_at, updated_by
        ) VALUES (
          @id, @project_id, @title, @summary, @category, @related_files, @tags,
          @source, @confidence, @status, @details, @related_commits, @related_prs,
          @superseded_by, @encryption_key_id, @blob_id, @checksum, @last_verified_at,
          @created_at, @created_by, @updated_at, @updated_by
        )`
      )
      .run(row);
  }

  /** Fetch a single entry by id */
  getEntry(id: string): CachedMemoryEntry | undefined {
    return this.db
      .prepare('SELECT * FROM memory_entries WHERE id = ?')
      .get(id) as CachedMemoryEntry | undefined;
  }

  /** List entries for a project with optional filters and pagination */
  listEntries(projectId: string, opts: ListEntriesOptions = {}): CachedMemoryEntry[] {
    const { status, category, limit = 20, offset = 0 } = opts;
    const conditions = ['project_id = @projectId'];
    const params: Record<string, unknown> = { projectId, limit, offset };

    if (status) { conditions.push('status = @status'); params.status = status; }
    if (category) { conditions.push('category = @category'); params.category = category; }

    const sql = `
      SELECT * FROM memory_entries
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT @limit OFFSET @offset
    `;
    return this.db.prepare(sql).all(params) as CachedMemoryEntry[];
  }

  /** Search entries whose tags JSON array contains any of the given tags */
  searchByTags(projectId: string, tags: string[]): CachedMemoryEntry[] {
    if (tags.length === 0) return [];
    const rows = this.db
      .prepare("SELECT * FROM memory_entries WHERE project_id = ? AND status = 'active'")
      .all(projectId) as CachedMemoryEntry[];

    return rows.filter((row) => {
      const rowTags: string[] = JSON.parse(row.tags);
      return tags.some((t) => rowTags.includes(t));
    });
  }

  /** Update status (soft actions: active → needs_review → superseded → deleted) */
  updateStatus(id: string, status: string, updatedBy: string): void {
    this.db
      .prepare(
        'UPDATE memory_entries SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?'
      )
      .run(status, updatedBy, Date.now(), id);
  }

  /** Fetch audit log entries for a project, newest first */
  getAuditLog(projectId: string, limit = 100): AuditLogRow[] {
    return this.db
      .prepare(
        'SELECT * FROM audit_logs WHERE project_id = ? ORDER BY timestamp DESC LIMIT ?'
      )
      .all(projectId, limit) as AuditLogRow[];
  }

  /** Append an audit log entry (no UPDATE/DELETE — append-only) */
  logAction(entry: AuditLogRow): void {
    const row = { before_state: null, after_state: null, ...entry };
    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, project_id, action, actor_wallet, target_type, target_id,
          before_state, after_state, timestamp
        ) VALUES (
          @id, @project_id, @action, @actor_wallet, @target_type, @target_id,
          @before_state, @after_state, @timestamp
        )`
      )
      .run(row);
  }

  /** Close the database connection */
  close(): void {
    this.db.close();
  }

  /** Expose underlying DB for power users (e.g., test seeding, raw queries) */
  get database(): Database.Database {
    return this.db;
  }
}
