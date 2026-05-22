import { randomUUID } from 'node:crypto';
import type { Logger } from '@codemind/shared';
import type { Project, VisibilityMode } from '@codemind/shared';
import type { Member, MemberRole } from '@codemind/shared';
import type { SqliteCache } from '../infrastructure/sqlite-cache.js';

// ── Error ────────────────────────────────────────────────────────────────────

export class ProjectServiceError extends Error {
  constructor(
    public readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_ERROR',
    message: string
  ) {
    super(message);
    this.name = 'ProjectServiceError';
  }
}

// ── Row types from SQLite ────────────────────────────────────────────────────

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  owner_wallet: string;
  visibility: string;
  memwal_namespace: string;
  status: string;
  created_at: number;
  created_by: string;
  updated_at: number;
  updated_by: string;
}

interface MemberRow {
  id: string;
  project_id: string;
  wallet_address: string;
  role: string;
  status: string;
  created_at: number;
  created_by: string;
  updated_at: number;
  updated_by: string;
}

function rowToProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    owner_wallet: r.owner_wallet,
    visibility: r.visibility as VisibilityMode,
    memwal_namespace: r.memwal_namespace,
    status: r.status as 'active' | 'deleted',
    created_at: r.created_at,
    created_by: r.created_by,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

function rowToMember(r: MemberRow): Member {
  return {
    id: r.id,
    project_id: r.project_id,
    wallet_address: r.wallet_address,
    role: r.role as MemberRole,
    status: r.status as 'active' | 'removed',
    created_at: r.created_at,
    created_by: r.created_by,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

// ── Service ──────────────────────────────────────────────────────────────────

export class ProjectService {
  constructor(
    private readonly db: SqliteCache,
    private readonly logger: Logger
  ) {}

  /** Create a new project and make the creator the Owner. */
  createProject(
    name: string,
    description: string,
    visibility: VisibilityMode,
    walletAddress: string
  ): Project {
    const id = randomUUID();
    const now = Date.now();

    this.db.database
      .prepare(
        `INSERT INTO projects
          (id, name, description, owner_wallet, visibility, memwal_namespace,
           status, created_at, created_by, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
      )
      .run(id, name, description, walletAddress, visibility, id, now, walletAddress, now, walletAddress);

    // Creator becomes owner member
    this.db.database
      .prepare(
        `INSERT INTO members
          (id, project_id, wallet_address, role, status, created_at, created_by, updated_at, updated_by)
         VALUES (?, ?, ?, 'owner', 'active', ?, ?, ?, ?)`
      )
      .run(randomUUID(), id, walletAddress, now, walletAddress, now, walletAddress);

    this.db.logAction({
      id: randomUUID(),
      project_id: id,
      action: 'project.create',
      actor_wallet: walletAddress,
      target_type: 'project',
      target_id: id,
      after_state: JSON.stringify({ name, visibility }),
      timestamp: now,
    });

    this.logger.info({ id, name }, 'project-service: project created');
    return this.getProject(id)!;
  }

  getProject(id: string): Project | undefined {
    const row = this.db.database
      .prepare("SELECT * FROM projects WHERE id = ? AND status = 'active'")
      .get(id) as ProjectRow | undefined;
    return row ? rowToProject(row) : undefined;
  }

  /** List all active projects where the wallet is an active member. */
  getProjectsForWallet(wallet: string): Project[] {
    const rows = this.db.database
      .prepare(
        `SELECT p.* FROM projects p
         JOIN members m ON m.project_id = p.id
         WHERE m.wallet_address = ? AND m.status = 'active' AND p.status = 'active'
         ORDER BY p.created_at DESC`
      )
      .all(wallet) as ProjectRow[];
    return rows.map(rowToProject);
  }

  /** Update project name/description/visibility (Owner only). */
  updateProject(
    id: string,
    updates: { name?: string; description?: string; visibility?: VisibilityMode },
    callerWallet: string
  ): Project {
    this.requireOwner(id, callerWallet);
    const project = this.getProject(id);
    if (!project) throw new ProjectServiceError('NOT_FOUND', 'Project not found');

    const now = Date.now();
    const name = updates.name ?? project.name;
    const description = updates.description ?? project.description;
    const visibility = updates.visibility ?? project.visibility;

    this.db.database
      .prepare(
        'UPDATE projects SET name = ?, description = ?, visibility = ?, updated_at = ?, updated_by = ? WHERE id = ?'
      )
      .run(name, description, visibility, now, callerWallet, id);

    this.db.logAction({
      id: randomUUID(),
      project_id: id,
      action: 'project.update',
      actor_wallet: callerWallet,
      target_type: 'project',
      target_id: id,
      before_state: JSON.stringify({ name: project.name, description: project.description, visibility: project.visibility }),
      after_state: JSON.stringify({ name, description, visibility }),
      timestamp: now,
    });

    return this.getProject(id)!;
  }

  /** Add a member (Owner only). */
  addMember(
    projectId: string,
    targetWallet: string,
    role: MemberRole,
    callerWallet: string
  ): Member {
    this.requireOwner(projectId, callerWallet);

    // Check if already an active member
    const existing = this.db.database
      .prepare(
        "SELECT id, status FROM members WHERE project_id = ? AND wallet_address = ?"
      )
      .get(projectId, targetWallet) as { id: string; status: string } | undefined;

    const now = Date.now();

    if (existing) {
      if (existing.status === 'active') {
        throw new ProjectServiceError('CONFLICT', 'Wallet is already an active member');
      }
      // Re-activate removed member
      this.db.database
        .prepare(
          "UPDATE members SET role = ?, status = 'active', updated_at = ?, updated_by = ? WHERE id = ?"
        )
        .run(role, now, callerWallet, existing.id);
    } else {
      this.db.database
        .prepare(
          `INSERT INTO members
            (id, project_id, wallet_address, role, status, created_at, created_by, updated_at, updated_by)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`
        )
        .run(randomUUID(), projectId, targetWallet, role, now, callerWallet, now, callerWallet);
    }

    this.db.logAction({
      id: randomUUID(),
      project_id: projectId,
      action: 'member.add',
      actor_wallet: callerWallet,
      target_type: 'member',
      target_id: targetWallet,
      after_state: JSON.stringify({ role }),
      timestamp: now,
    });

    return this.getMemberByWallet(projectId, targetWallet)!;
  }

  /** Remove a member (Owner only). Cannot remove the last owner. */
  removeMember(projectId: string, targetWallet: string, callerWallet: string): void {
    this.requireOwner(projectId, callerWallet);

    const member = this.getMemberByWallet(projectId, targetWallet);
    if (!member) throw new ProjectServiceError('NOT_FOUND', 'Member not found');

    // Cannot remove last owner
    if (member.role === 'owner') {
      const ownerCount = (
        this.db.database
          .prepare(
            "SELECT COUNT(*) as cnt FROM members WHERE project_id = ? AND role = 'owner' AND status = 'active'"
          )
          .get(projectId) as { cnt: number }
      ).cnt;
      if (ownerCount <= 1) {
        throw new ProjectServiceError('FORBIDDEN', 'Cannot remove the last owner');
      }
    }

    const now = Date.now();
    this.db.database
      .prepare(
        "UPDATE members SET status = 'removed', updated_at = ?, updated_by = ? WHERE project_id = ? AND wallet_address = ?"
      )
      .run(now, callerWallet, projectId, targetWallet);

    this.db.logAction({
      id: randomUUID(),
      project_id: projectId,
      action: 'member.remove',
      actor_wallet: callerWallet,
      target_type: 'member',
      target_id: targetWallet,
      before_state: JSON.stringify({ role: member.role }),
      timestamp: now,
    });
  }

  /** Change a member's role (Owner only). */
  changeRole(
    projectId: string,
    targetWallet: string,
    newRole: MemberRole,
    callerWallet: string
  ): Member {
    this.requireOwner(projectId, callerWallet);

    const member = this.getMemberByWallet(projectId, targetWallet);
    if (!member) throw new ProjectServiceError('NOT_FOUND', 'Member not found');

    // Prevent downgrading last owner
    if (member.role === 'owner' && newRole !== 'owner') {
      const ownerCount = (
        this.db.database
          .prepare(
            "SELECT COUNT(*) as cnt FROM members WHERE project_id = ? AND role = 'owner' AND status = 'active'"
          )
          .get(projectId) as { cnt: number }
      ).cnt;
      if (ownerCount <= 1) {
        throw new ProjectServiceError('FORBIDDEN', 'Cannot downgrade the last owner');
      }
    }

    const now = Date.now();
    this.db.database
      .prepare(
        'UPDATE members SET role = ?, updated_at = ?, updated_by = ? WHERE project_id = ? AND wallet_address = ?'
      )
      .run(newRole, now, callerWallet, projectId, targetWallet);

    this.db.logAction({
      id: randomUUID(),
      project_id: projectId,
      action: 'member.role_change',
      actor_wallet: callerWallet,
      target_type: 'member',
      target_id: targetWallet,
      before_state: JSON.stringify({ role: member.role }),
      after_state: JSON.stringify({ role: newRole }),
      timestamp: now,
    });

    return this.getMemberByWallet(projectId, targetWallet)!;
  }

  /** List all active members of a project. */
  getProjectMembers(projectId: string): Member[] {
    const rows = this.db.database
      .prepare(
        "SELECT * FROM members WHERE project_id = ? AND status = 'active' ORDER BY created_at ASC"
      )
      .all(projectId) as MemberRow[];
    return rows.map(rowToMember);
  }

  getMemberByWallet(projectId: string, wallet: string): Member | undefined {
    const row = this.db.database
      .prepare(
        "SELECT * FROM members WHERE project_id = ? AND wallet_address = ? AND status = 'active'"
      )
      .get(projectId, wallet) as MemberRow | undefined;
    return row ? rowToMember(row) : undefined;
  }

  private requireOwner(projectId: string, wallet: string): void {
    const member = this.db.database
      .prepare(
        "SELECT role FROM members WHERE project_id = ? AND wallet_address = ? AND status = 'active'"
      )
      .get(projectId, wallet) as { role: string } | undefined;

    if (!member) {
      throw new ProjectServiceError('FORBIDDEN', 'Not a member of this project');
    }
    if (member.role !== 'owner') {
      throw new ProjectServiceError('FORBIDDEN', 'Only owners can perform this action');
    }
  }
}
