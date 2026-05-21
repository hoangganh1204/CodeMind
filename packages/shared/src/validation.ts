import { z } from 'zod';
import {
  MAX_TITLE_LENGTH,
  MAX_SUMMARY_LENGTH,
  MAX_DETAILS_LENGTH,
  MEMORY_CATEGORIES,
  MEMORY_SOURCES,
  MEMORY_STATUSES,
  MEMBER_ROLES,
} from './constants';

const SUI_WALLET_REGEX = /^0x[0-9a-fA-F]{64}$/;
const KEBAB_TAG_REGEX = /^[a-z0-9-]+$/;

export const MemoryCategorySchema = z.enum(
  [...MEMORY_CATEGORIES] as [string, ...string[]]
);

export const MemorySourceSchema = z.enum(
  [...MEMORY_SOURCES] as [string, ...string[]]
);

export const MemoryStatusSchema = z.enum(
  [...MEMORY_STATUSES] as [string, ...string[]]
);

export const MemberRoleSchema = z.enum(
  [...MEMBER_ROLES] as [string, ...string[]]
);

/** Input validation for creating a memory entry (API boundary) */
export const CreateMemoryEntrySchema = z.object({
  project_id: z.string().uuid(),
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  summary: z.string().min(1).max(MAX_SUMMARY_LENGTH),
  category: MemoryCategorySchema,
  related_files: z.array(z.string()).default([]),
  tags: z.array(z.string().regex(KEBAB_TAG_REGEX, 'Tags must be lowercase kebab-case')).default([]),
  source: MemorySourceSchema,
  confidence: z.number().min(0).max(1),
  details: z.string().max(MAX_DETAILS_LENGTH).optional(),
  related_commits: z.array(z.string()).optional(),
  related_prs: z.array(z.number().int().positive()).optional(),
});

/** Input validation for creating a project */
export const CreateProjectSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).default(''),
  visibility: z.enum(['public', 'private']),
});

/** Input validation for updating a project */
export const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
});

/** Input validation for adding a member */
export const CreateMemberSchema = z.object({
  wallet_address: z
    .string()
    .regex(SUI_WALLET_REGEX, 'Must be a valid Sui wallet address (0x + 64 hex chars)'),
  role: z.enum(['editor', 'viewer']), // owner is auto-assigned at project creation
});

export type CreateMemoryEntryInput = z.infer<typeof CreateMemoryEntrySchema>;
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;
export type CreateMemberInput = z.infer<typeof CreateMemberSchema>;
