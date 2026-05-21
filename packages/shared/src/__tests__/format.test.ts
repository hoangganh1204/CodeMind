import { describe, it, expect } from 'vitest';
import { truncateAddress, humanReadableBytes } from '../format';

describe('truncateAddress', () => {
  const FULL_ADDR = '0x' + 'a'.repeat(64);

  it('truncates a full Sui wallet address', () => {
    expect(truncateAddress(FULL_ADDR)).toBe('0xaaaa...aaaa');
  });

  it('returns short address unchanged', () => {
    expect(truncateAddress('0x123')).toBe('0x123');
  });

  it('returns address at exact min length unchanged', () => {
    const exact = '0xaaaa...aaaa'; // length = 13 = 6 + 3 + 4
    expect(truncateAddress(exact)).toBe(exact);
  });

  it('preserves the 0x prefix in truncated output', () => {
    const result = truncateAddress(FULL_ADDR);
    expect(result.startsWith('0x')).toBe(true);
    expect(result).toContain('...');
  });
});

describe('humanReadableBytes', () => {
  it('formats bytes (< 1 KB)', () => {
    expect(humanReadableBytes(0)).toBe('0 B');
    expect(humanReadableBytes(512)).toBe('512 B');
    expect(humanReadableBytes(1023)).toBe('1023 B');
  });

  it('formats kilobytes', () => {
    expect(humanReadableBytes(1024)).toBe('1.0 KB');
    expect(humanReadableBytes(1536)).toBe('1.5 KB');
    expect(humanReadableBytes(10 * 1024)).toBe('10.0 KB');
  });

  it('formats megabytes', () => {
    expect(humanReadableBytes(1024 * 1024)).toBe('1.0 MB');
    expect(humanReadableBytes(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('formats gigabytes', () => {
    expect(humanReadableBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
    expect(humanReadableBytes(3 * 1024 * 1024 * 1024)).toBe('3.0 GB');
  });
});
