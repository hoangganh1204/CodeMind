import type { MemoryEntry } from '@codemind/shared';

export interface ApiClientConfig {
  baseUrl: string;
  token: string;
}

/**
 * Typed HTTP client for the agent-core REST API.
 * All methods include JWT Bearer auth header.
 */
export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.config.baseUrl}${path}`;
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error((err['title'] as string | undefined) ?? `HTTP ${res.status} ${res.statusText}`);
    }

    return res.json() as Promise<T>;
  }

  async searchMemory(
    projectId: string,
    query: string,
    limit = 5
  ): Promise<MemoryEntry[]> {
    const result = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory/search`,
      { method: 'POST', body: JSON.stringify({ query, limit }) }
    );
    return result.data;
  }

  async saveMemory(
    projectId: string,
    entry: Partial<MemoryEntry>
  ): Promise<MemoryEntry> {
    return this.request<MemoryEntry>(`/api/v1/projects/${projectId}/memory`, {
      method: 'POST',
      body: JSON.stringify(entry),
    });
  }

  async listMemory(
    projectId: string,
    opts: { limit?: number; category?: string; offset?: number } = {}
  ): Promise<MemoryEntry[]> {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.category) params.set('category', opts.category);
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const result = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory${qs}`
    );
    return result.data;
  }

  async getOverview(projectId: string): Promise<MemoryEntry[]> {
    const result = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory/overview`
    );
    return result.data;
  }
}
