export type {
  MemoryStore,
  StoredMemory,
  RecallMemoryItem,
  RecallResult,
  RestoreResult,
  HealthResult,
  MemwalAdapterConfig,
  FallbackAdapterConfig,
  MemoryStoreConfig,
} from './types.js';

export { MemwalAdapter } from './memwal-adapter.js';
export { FallbackWalrusAdapter } from './fallback-http.js';

import { MemwalAdapter } from './memwal-adapter.js';
import { FallbackWalrusAdapter } from './fallback-http.js';
import type { MemoryStore, MemoryStoreConfig } from './types.js';

/** Creates a MemoryStore backed by MemWal SDK, with optional Walrus HTTP fallback.
 * The fallback is returned automatically if MemWal.create() throws. */
export async function createMemoryStore(config: MemoryStoreConfig): Promise<MemoryStore> {
  try {
    return await MemwalAdapter.create(config.memwal);
  } catch (err) {
    if (!config.fallback) throw err;
    return new FallbackWalrusAdapter(config.fallback);
  }
}
