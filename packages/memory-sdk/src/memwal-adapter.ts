import { MemWal } from '@mysten-incubation/memwal';
import type {
  MemoryStore,
  StoredMemory,
  RecallResult,
  RestoreResult,
  HealthResult,
  MemwalAdapterConfig,
} from './types.js';

/** Wraps @mysten-incubation/memwal SDK for semantic memory storage */
export class MemwalAdapter implements MemoryStore {
  private constructor(private readonly memwal: MemWal) {}

  static async create(config: MemwalAdapterConfig): Promise<MemwalAdapter> {
    const memwal = await MemWal.create({
      key: config.key,
      accountId: config.accountId,
      serverUrl: config.serverUrl,
    });
    return new MemwalAdapter(memwal);
  }

  async save(text: string, namespace: string): Promise<StoredMemory> {
    const result = await this.memwal.rememberAndWait(text, namespace);
    return { blobId: result.blob_id, id: result.id, namespace: result.namespace };
  }

  async recall(query: string, namespace: string, limit = 5): Promise<RecallResult> {
    const result = await this.memwal.recall(query, limit, namespace);
    return {
      results: result.results.map((r) => ({
        blobId: r.blob_id,
        text: r.text,
        distance: r.distance,
      })),
      total: result.total,
    };
  }

  async restore(namespace: string): Promise<RestoreResult> {
    const result = await this.memwal.restore(namespace);
    return { restored: result.restored, skipped: result.skipped, total: result.total };
  }

  async health(): Promise<HealthResult> {
    const result = await this.memwal.health();
    return { status: result.status };
  }
}
