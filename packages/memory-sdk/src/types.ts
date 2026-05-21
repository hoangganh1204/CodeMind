/** Input and output types for the memory-sdk public API */

export interface StoredMemory {
  blobId: string;
  id: string;
  namespace: string;
}

export interface RecallMemoryItem {
  blobId: string;
  text: string;
  distance: number;
}

export interface RecallResult {
  results: RecallMemoryItem[];
  total: number;
}

export interface RestoreResult {
  restored: number;
  skipped: number;
  total: number;
}

export interface HealthResult {
  status: string;
}

/** Core storage abstraction — primary (MemWal) and fallback (Walrus HTTP) both implement this */
export interface MemoryStore {
  save(text: string, namespace: string): Promise<StoredMemory>;
  recall(query: string, namespace: string, limit?: number): Promise<RecallResult>;
  restore(namespace: string): Promise<RestoreResult>;
  health(): Promise<HealthResult>;
}

export interface MemwalAdapterConfig {
  key: string;
  accountId: string;
  serverUrl?: string;
}

export interface FallbackAdapterConfig {
  publisherUrl: string;
  aggregatorUrl: string;
}

export interface MemoryStoreConfig {
  memwal: MemwalAdapterConfig;
  fallback?: FallbackAdapterConfig;
}
