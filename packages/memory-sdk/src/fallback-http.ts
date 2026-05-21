import type {
  MemoryStore,
  StoredMemory,
  RecallResult,
  RestoreResult,
  HealthResult,
  FallbackAdapterConfig,
} from './types.js';

interface WalrusPutResponse {
  newlyCreated?: { blobObject: { id: string } };
  alreadyCertified?: { blobId: string };
}

/** Direct Walrus HTTP API fallback when MemWal SDK is unavailable.
 * Note: recall() and restore() are no-ops — semantic search requires MemWal. */
export class FallbackWalrusAdapter implements MemoryStore {
  constructor(private readonly config: FallbackAdapterConfig) {}

  async save(text: string, namespace: string): Promise<StoredMemory> {
    const body = Buffer.from(text, 'utf-8');
    const response = await fetch(`${this.config.publisherUrl}/v1/blobs`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body,
    });
    if (!response.ok) {
      throw new Error(`Walrus PUT failed: ${response.status} ${response.statusText}`);
    }
    const json = (await response.json()) as WalrusPutResponse;
    const blobId =
      json.newlyCreated?.blobObject?.id ?? json.alreadyCertified?.blobId ?? '';
    return { blobId, id: blobId, namespace };
  }

  async recall(_query: string, _namespace: string, _limit?: number): Promise<RecallResult> {
    return { results: [], total: 0 };
  }

  async restore(_namespace: string): Promise<RestoreResult> {
    return { restored: 0, skipped: 0, total: 0 };
  }

  async health(): Promise<HealthResult> {
    try {
      const response = await fetch(`${this.config.aggregatorUrl}/v1/health`);
      return { status: response.ok ? 'ok' : 'degraded' };
    } catch {
      return { status: 'down' };
    }
  }
}
