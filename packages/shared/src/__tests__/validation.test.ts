import { describe, it, expect } from 'vitest';
import {
  CreateMemoryEntrySchema,
  CreateProjectSchema,
  CreateMemberSchema,
} from '../validation';

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';
const VALID_WALLET = '0x' + 'a'.repeat(64);

describe('CreateMemoryEntrySchema', () => {
  const BASE = {
    project_id: VALID_UUID,
    title: 'Use BPS scaling for smart contracts',
    summary: 'lr_bps must always be multiplied by 1e4 for precision.',
    category: 'convention',
    source: 'manual',
    confidence: 0.9,
  };

  it('accepts a valid minimal entry', () => {
    expect(CreateMemoryEntrySchema.safeParse(BASE).success).toBe(true);
  });

  it('defaults related_files and tags to empty arrays', () => {
    const result = CreateMemoryEntrySchema.safeParse(BASE);
    expect(result.success && result.data.related_files).toEqual([]);
    expect(result.success && result.data.tags).toEqual([]);
  });

  it('rejects title over 80 chars', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, title: 'x'.repeat(81) });
    expect(result.success).toBe(false);
  });

  it('rejects summary over 280 chars', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, summary: 'x'.repeat(281) });
    expect(result.success).toBe(false);
  });

  it('rejects invalid category', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, category: 'not_a_category' });
    expect(result.success).toBe(false);
  });

  it('rejects confidence outside [0, 1]', () => {
    expect(CreateMemoryEntrySchema.safeParse({ ...BASE, confidence: -0.1 }).success).toBe(false);
    expect(CreateMemoryEntrySchema.safeParse({ ...BASE, confidence: 1.1 }).success).toBe(false);
  });

  it('rejects tags with invalid format', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, tags: ['Invalid Tag'] });
    expect(result.success).toBe(false);
  });

  it('accepts valid kebab-case tags', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, tags: ['bps-scaling', 'sui'] });
    expect(result.success).toBe(true);
  });

  it('rejects details over 5000 chars', () => {
    const result = CreateMemoryEntrySchema.safeParse({ ...BASE, details: 'x'.repeat(5001) });
    expect(result.success).toBe(false);
  });
});

describe('CreateProjectSchema', () => {
  it('accepts a valid public project', () => {
    const result = CreateProjectSchema.safeParse({ name: 'My Project', visibility: 'public' });
    expect(result.success).toBe(true);
  });

  it('defaults description to empty string', () => {
    const result = CreateProjectSchema.safeParse({ name: 'Proj', visibility: 'private' });
    expect(result.success && result.data.description).toBe('');
  });

  it('rejects empty name', () => {
    const result = CreateProjectSchema.safeParse({ name: '', visibility: 'public' });
    expect(result.success).toBe(false);
  });

  it('rejects invalid visibility', () => {
    const result = CreateProjectSchema.safeParse({ name: 'Proj', visibility: 'secret' });
    expect(result.success).toBe(false);
  });
});

describe('CreateMemberSchema', () => {
  it('accepts a valid editor wallet', () => {
    const result = CreateMemberSchema.safeParse({ wallet_address: VALID_WALLET, role: 'editor' });
    expect(result.success).toBe(true);
  });

  it('accepts viewer role', () => {
    const result = CreateMemberSchema.safeParse({ wallet_address: VALID_WALLET, role: 'viewer' });
    expect(result.success).toBe(true);
  });

  it('rejects owner role (auto-assigned at project creation)', () => {
    const result = CreateMemberSchema.safeParse({ wallet_address: VALID_WALLET, role: 'owner' });
    expect(result.success).toBe(false);
  });

  it('rejects malformed wallet address', () => {
    const cases = ['0xinvalid', '0x123', 'not-a-wallet', '0x' + 'g'.repeat(64)];
    for (const addr of cases) {
      expect(CreateMemberSchema.safeParse({ wallet_address: addr, role: 'editor' }).success).toBe(
        false
      );
    }
  });
});
