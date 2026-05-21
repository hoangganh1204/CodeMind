import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FallbackWalrusAdapter } from '../fallback-http.js';
import { MemwalAdapter } from '../memwal-adapter.js';
import { createMemoryStore } from '../index.js';

// Mock @mysten-incubation/memwal
vi.mock('@mysten-incubation/memwal', () => ({
  MemWal: {
    create: vi.fn(),
  },
}));

import { MemWal } from '@mysten-incubation/memwal';

const mockMemwalInstance = {
  rememberAndWait: vi.fn(),
  recall: vi.fn(),
  restore: vi.fn(),
  health: vi.fn(),
};

describe('FallbackWalrusAdapter', () => {
  const config = {
    publisherUrl: 'https://publisher.example.com',
    aggregatorUrl: 'https://aggregator.example.com',
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('save() calls PUT /v1/blobs and returns blobId from newlyCreated', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ newlyCreated: { blobObject: { id: 'blob-123' } } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new FallbackWalrusAdapter(config);
    const result = await adapter.save('hello world', 'proj-abc');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://publisher.example.com/v1/blobs',
      expect.objectContaining({ method: 'PUT' })
    );
    expect(result).toEqual({ blobId: 'blob-123', id: 'blob-123', namespace: 'proj-abc' });
  });

  it('save() returns blobId from alreadyCertified if newlyCreated is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ alreadyCertified: { blobId: 'blob-456' } }),
    }));

    const adapter = new FallbackWalrusAdapter(config);
    const result = await adapter.save('test', 'ns');
    expect(result.blobId).toBe('blob-456');
  });

  it('save() throws when PUT response is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    }));

    const adapter = new FallbackWalrusAdapter(config);
    await expect(adapter.save('text', 'ns')).rejects.toThrow('Walrus PUT failed: 500');
  });

  it('recall() always returns empty results (no semantic search in fallback)', async () => {
    const adapter = new FallbackWalrusAdapter(config);
    const result = await adapter.recall('query', 'ns');
    expect(result).toEqual({ results: [], total: 0 });
  });

  it('restore() always returns zeros', async () => {
    const adapter = new FallbackWalrusAdapter(config);
    const result = await adapter.restore('ns');
    expect(result).toEqual({ restored: 0, skipped: 0, total: 0 });
  });

  it('health() returns ok when aggregator responds with 200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    const adapter = new FallbackWalrusAdapter(config);
    expect(await adapter.health()).toEqual({ status: 'ok' });
  });

  it('health() returns down when fetch throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    const adapter = new FallbackWalrusAdapter(config);
    expect(await adapter.health()).toEqual({ status: 'down' });
  });
});

describe('MemwalAdapter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(MemWal.create).mockResolvedValue(mockMemwalInstance as unknown as MemWal);
  });

  it('create() calls MemWal.create with correct config', async () => {
    await MemwalAdapter.create({ key: 'test-key', accountId: 'acc-1' });
    expect(MemWal.create).toHaveBeenCalledWith({ key: 'test-key', accountId: 'acc-1', serverUrl: undefined });
  });

  it('save() calls rememberAndWait and maps result', async () => {
    mockMemwalInstance.rememberAndWait.mockResolvedValue({
      id: 'mem-1',
      blob_id: 'blob-1',
      owner: '0xabc',
      namespace: 'proj-1',
    });

    const adapter = await MemwalAdapter.create({ key: 'k', accountId: 'a' });
    const result = await adapter.save('content', 'proj-1');

    expect(mockMemwalInstance.rememberAndWait).toHaveBeenCalledWith('content', 'proj-1');
    expect(result).toEqual({ blobId: 'blob-1', id: 'mem-1', namespace: 'proj-1' });
  });

  it('recall() calls recall and maps result', async () => {
    mockMemwalInstance.recall.mockResolvedValue({
      results: [{ blob_id: 'b1', text: 'hello', distance: 0.1 }],
      total: 1,
    });

    const adapter = await MemwalAdapter.create({ key: 'k', accountId: 'a' });
    const result = await adapter.recall('search query', 'proj-1', 3);

    expect(mockMemwalInstance.recall).toHaveBeenCalledWith('search query', 3, 'proj-1');
    expect(result).toEqual({
      results: [{ blobId: 'b1', text: 'hello', distance: 0.1 }],
      total: 1,
    });
  });

  it('recall() uses default limit of 5', async () => {
    mockMemwalInstance.recall.mockResolvedValue({ results: [], total: 0 });
    const adapter = await MemwalAdapter.create({ key: 'k', accountId: 'a' });
    await adapter.recall('q', 'ns');
    expect(mockMemwalInstance.recall).toHaveBeenCalledWith('q', 5, 'ns');
  });

  it('restore() calls restore and maps result', async () => {
    mockMemwalInstance.restore.mockResolvedValue({ restored: 3, skipped: 1, total: 4, namespace: 'proj-1', owner: '0x' });
    const adapter = await MemwalAdapter.create({ key: 'k', accountId: 'a' });
    const result = await adapter.restore('proj-1');
    expect(result).toEqual({ restored: 3, skipped: 1, total: 4 });
  });

  it('health() calls health and maps status', async () => {
    mockMemwalInstance.health.mockResolvedValue({ status: 'ok', version: '1.0.0' });
    const adapter = await MemwalAdapter.create({ key: 'k', accountId: 'a' });
    expect(await adapter.health()).toEqual({ status: 'ok' });
  });
});

describe('createMemoryStore', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('returns MemwalAdapter when MemWal.create succeeds', async () => {
    vi.mocked(MemWal.create).mockResolvedValue(mockMemwalInstance as unknown as MemWal);
    const store = await createMemoryStore({
      memwal: { key: 'k', accountId: 'a' },
    });
    expect(store).toBeInstanceOf(MemwalAdapter);
  });

  it('returns FallbackWalrusAdapter when MemWal.create fails and fallback is configured', async () => {
    vi.mocked(MemWal.create).mockRejectedValue(new Error('MemWal unavailable'));
    const store = await createMemoryStore({
      memwal: { key: 'k', accountId: 'a' },
      fallback: { publisherUrl: 'https://pub', aggregatorUrl: 'https://agg' },
    });
    expect(store).toBeInstanceOf(FallbackWalrusAdapter);
  });

  it('rethrows when MemWal.create fails and no fallback is configured', async () => {
    vi.mocked(MemWal.create).mockRejectedValue(new Error('MemWal unavailable'));
    await expect(createMemoryStore({ memwal: { key: 'k', accountId: 'a' } })).rejects.toThrow(
      'MemWal unavailable'
    );
  });
});
