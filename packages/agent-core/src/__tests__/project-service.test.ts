import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProjectService, ProjectServiceError } from '../application/project-service.js';
import { SqliteCache } from '../infrastructure/sqlite-cache.js';
import type { Logger } from '@codemind/shared';

const OWNER = '0x' + 'a'.repeat(64);
const EDITOR = '0x' + 'b'.repeat(64);
const VIEWER = '0x' + 'c'.repeat(64);

function makeLogger(): Logger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
}

describe('ProjectService', () => {
  let db: SqliteCache;
  let service: ProjectService;

  beforeEach(() => {
    db = new SqliteCache(':memory:');
    db.runMigrations();
    service = new ProjectService(db, makeLogger());
  });

  // ── createProject ──────────────────────────────────────────────────────────

  describe('createProject', () => {
    it('creates a project and returns it', () => {
      const project = service.createProject('My Project', 'desc', 'private', OWNER);
      expect(project.name).toBe('My Project');
      expect(project.description).toBe('desc');
      expect(project.visibility).toBe('private');
      expect(project.owner_wallet).toBe(OWNER);
      expect(project.status).toBe('active');
    });

    it('adds creator as owner member', () => {
      const project = service.createProject('P', '', 'private', OWNER);
      const members = service.getProjectMembers(project.id);
      expect(members.length).toBe(1);
      expect(members[0].wallet_address).toBe(OWNER);
      expect(members[0].role).toBe('owner');
    });

    it('writes audit log on creation', () => {
      const project = service.createProject('P', '', 'private', OWNER);
      const log = db.getAuditLog(project.id);
      expect(log.some((e) => e.action === 'project.create')).toBe(true);
    });

    it('uses project id as memwal_namespace', () => {
      const project = service.createProject('P', '', 'private', OWNER);
      expect(project.memwal_namespace).toBe(project.id);
    });
  });

  // ── addMember ──────────────────────────────────────────────────────────────

  describe('addMember', () => {
    let projectId: string;

    beforeEach(() => {
      projectId = service.createProject('P', '', 'private', OWNER).id;
    });

    it('allows owner to add an editor', () => {
      const member = service.addMember(projectId, EDITOR, 'editor', OWNER);
      expect(member.wallet_address).toBe(EDITOR);
      expect(member.role).toBe('editor');
      expect(member.status).toBe('active');
    });

    it('rejects non-owner adding a member', () => {
      service.addMember(projectId, EDITOR, 'editor', OWNER);
      expect(() => service.addMember(projectId, VIEWER, 'viewer', EDITOR)).toThrow(
        ProjectServiceError
      );
    });

    it('throws CONFLICT when wallet is already an active member', () => {
      service.addMember(projectId, EDITOR, 'editor', OWNER);
      expect(() => service.addMember(projectId, EDITOR, 'viewer', OWNER)).toThrow(
        ProjectServiceError
      );
    });

    it('re-activates a removed member', () => {
      service.addMember(projectId, EDITOR, 'editor', OWNER);
      service.removeMember(projectId, EDITOR, OWNER);
      const member = service.addMember(projectId, EDITOR, 'viewer', OWNER);
      expect(member.role).toBe('viewer');
      expect(member.status).toBe('active');
    });

    it('writes audit log', () => {
      service.addMember(projectId, EDITOR, 'editor', OWNER);
      const log = db.getAuditLog(projectId);
      expect(log.some((e) => e.action === 'member.add')).toBe(true);
    });
  });

  // ── removeMember ──────────────────────────────────────────────────────────

  describe('removeMember', () => {
    let projectId: string;

    beforeEach(() => {
      projectId = service.createProject('P', '', 'private', OWNER).id;
      service.addMember(projectId, EDITOR, 'editor', OWNER);
    });

    it('allows owner to remove an editor', () => {
      service.removeMember(projectId, EDITOR, OWNER);
      const member = service.getMemberByWallet(projectId, EDITOR);
      expect(member).toBeUndefined();
    });

    it('throws FORBIDDEN if caller is not owner', () => {
      expect(() => service.removeMember(projectId, OWNER, EDITOR)).toThrow(ProjectServiceError);
    });

    it('throws FORBIDDEN when trying to remove the last owner', () => {
      expect(() => service.removeMember(projectId, OWNER, OWNER)).toThrow(ProjectServiceError);
    });

    it('allows removing an owner when another owner exists', () => {
      const owner2 = '0x' + 'd'.repeat(64);
      service.addMember(projectId, owner2, 'owner', OWNER);
      expect(() => service.removeMember(projectId, OWNER, owner2)).not.toThrow();
    });

    it('writes audit log', () => {
      service.removeMember(projectId, EDITOR, OWNER);
      const log = db.getAuditLog(projectId);
      expect(log.some((e) => e.action === 'member.remove')).toBe(true);
    });
  });

  // ── changeRole ────────────────────────────────────────────────────────────

  describe('changeRole', () => {
    let projectId: string;

    beforeEach(() => {
      projectId = service.createProject('P', '', 'private', OWNER).id;
      service.addMember(projectId, EDITOR, 'editor', OWNER);
    });

    it('allows owner to promote editor to owner', () => {
      const member = service.changeRole(projectId, EDITOR, 'owner', OWNER);
      expect(member.role).toBe('owner');
    });

    it('allows owner to demote editor to viewer', () => {
      const member = service.changeRole(projectId, EDITOR, 'viewer', OWNER);
      expect(member.role).toBe('viewer');
    });

    it('throws FORBIDDEN if caller is not owner', () => {
      expect(() => service.changeRole(projectId, OWNER, 'viewer', EDITOR)).toThrow(
        ProjectServiceError
      );
    });

    it('throws FORBIDDEN when downgrading last owner', () => {
      expect(() => service.changeRole(projectId, OWNER, 'editor', OWNER)).toThrow(
        ProjectServiceError
      );
    });

    it('allows downgrading owner when another owner exists', () => {
      service.changeRole(projectId, EDITOR, 'owner', OWNER);
      const member = service.changeRole(projectId, OWNER, 'editor', EDITOR);
      expect(member.role).toBe('editor');
    });

    it('writes audit log', () => {
      service.changeRole(projectId, EDITOR, 'owner', OWNER);
      const log = db.getAuditLog(projectId);
      expect(log.some((e) => e.action === 'member.role_change')).toBe(true);
    });
  });

  // ── getProjectsForWallet ──────────────────────────────────────────────────

  describe('getProjectsForWallet', () => {
    it('returns projects where wallet is an active member', () => {
      service.createProject('P1', '', 'private', OWNER);
      service.createProject('P2', '', 'private', OWNER);
      const projects = service.getProjectsForWallet(OWNER);
      expect(projects.length).toBe(2);
    });

    it('does not return projects the wallet is not a member of', () => {
      service.createProject('P1', '', 'private', OWNER);
      const projects = service.getProjectsForWallet(EDITOR);
      expect(projects.length).toBe(0);
    });

    it('includes shared projects after addMember', () => {
      const p = service.createProject('P1', '', 'private', OWNER);
      service.addMember(p.id, EDITOR, 'editor', OWNER);
      const projects = service.getProjectsForWallet(EDITOR);
      expect(projects.length).toBe(1);
      expect(projects[0].id).toBe(p.id);
    });
  });

  // ── updateProject ────────────────────────────────────────────────────────

  describe('updateProject', () => {
    let projectId: string;

    beforeEach(() => {
      projectId = service.createProject('Original', 'desc', 'private', OWNER).id;
    });

    it('allows owner to update name', () => {
      const updated = service.updateProject(projectId, { name: 'Renamed' }, OWNER);
      expect(updated.name).toBe('Renamed');
      expect(updated.description).toBe('desc'); // unchanged
    });

    it('allows owner to change visibility', () => {
      const updated = service.updateProject(projectId, { visibility: 'public' }, OWNER);
      expect(updated.visibility).toBe('public');
    });

    it('throws FORBIDDEN if caller is not owner', () => {
      service.addMember(projectId, EDITOR, 'editor', OWNER);
      expect(() => service.updateProject(projectId, { name: 'Hack' }, EDITOR)).toThrow(
        ProjectServiceError
      );
    });

    it('writes audit log', () => {
      service.updateProject(projectId, { name: 'Updated' }, OWNER);
      const log = db.getAuditLog(projectId);
      expect(log.some((e) => e.action === 'project.update')).toBe(true);
    });
  });
});
