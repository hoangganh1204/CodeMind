// T067: Typed fetch wrapper with JWT auth + RFC 7807 error handling

export interface ApiError {
  type: string;
  title: string;
  detail?: string;
  status?: number;
}

export class ApiClientError extends Error {
  constructor(
    public readonly error: ApiError,
    public readonly status: number
  ) {
    super(error.title);
    this.name = 'ApiClientError';
  }
}

export interface Project {
  id: string;
  name: string;
  description: string;
  owner_wallet: string;
  visibility: 'public' | 'private';
  memwal_namespace: string;
  status: 'active' | 'deleted';
  created_at: number;
  updated_at: number;
}

export interface Member {
  id: string;
  project_id: string;
  wallet_address: string;
  role: 'owner' | 'editor' | 'viewer';
  status: 'active' | 'removed';
  created_at: number;
}

export interface AgentConfig {
  project_id: string;
  confidence_threshold: number;
  observation_status: 'running' | 'stopped';
  event_sources: unknown[];
}

export interface AuditLogEntry {
  id: string;
  project_id: string;
  action: string;
  actor_wallet: string;
  target_type: string;
  target_id: string;
  before_state?: string;
  after_state?: string;
  timestamp: number;
}

export interface MemoryEntry {
  id: string;
  project_id: string;
  title: string;
  summary: string;
  category: string;
  related_files: string[];
  tags: string[];
  confidence: number;
  status: string;
  details?: string;
  blob_id?: string;
  last_verified_at?: number;
  created_at: number;
  created_by: string;
}

const TOKEN_KEY = 'codemind_jwt';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = getStoredToken();
    const hasBody = init.body !== undefined;
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({
        type: 'UNKNOWN_ERROR',
        title: `HTTP ${res.status}`,
      })) as ApiError;
      // JWT expired or invalid — clear token and redirect to login
      if ((res.status === 401 || res.status === 403) && typeof window !== 'undefined' && !path.includes('/auth/')) {
        clearStoredToken();
        window.location.href = '/auth';
        return undefined as unknown as T;
      }
      throw new ApiClientError(err, res.status);
    }

    if (res.status === 204) return undefined as unknown as T;
    return res.json() as Promise<T>;
  }

  // ── Auth ───────────────────────────────────────────────────────────────────

  async getNonce(wallet: string): Promise<{ nonce: string; message: string }> {
    return this.request('/api/v1/auth/nonce', {
      method: 'POST',
      body: JSON.stringify({ wallet }),
    });
  }

  async verify(wallet: string, signature: string): Promise<{ token: string }> {
    return this.request('/api/v1/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ wallet, signature }),
    });
  }

  // ── Projects ───────────────────────────────────────────────────────────────

  async listProjects(): Promise<Project[]> {
    const res = await this.request<{ data: Project[] }>('/api/v1/projects');
    return res.data;
  }

  async getProject(id: string): Promise<Project> {
    return this.request<Project>(`/api/v1/projects/${id}`);
  }

  async createProject(body: {
    name: string;
    description?: string;
    visibility?: 'public' | 'private';
  }): Promise<Project> {
    return this.request<Project>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async updateProject(
    id: string,
    body: { name?: string; description?: string; visibility?: 'public' | 'private' }
  ): Promise<Project> {
    return this.request<Project>(`/api/v1/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  // ── Members ────────────────────────────────────────────────────────────────

  async listMembers(projectId: string): Promise<Member[]> {
    const res = await this.request<{ data: Member[] }>(`/api/v1/projects/${projectId}/members`);
    return res.data;
  }

  async addMember(
    projectId: string,
    body: { wallet_address: string; role: 'owner' | 'editor' | 'viewer' }
  ): Promise<Member> {
    return this.request<Member>(`/api/v1/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async changeRole(
    projectId: string,
    wallet: string,
    role: 'owner' | 'editor' | 'viewer'
  ): Promise<Member> {
    return this.request<Member>(`/api/v1/projects/${projectId}/members/${wallet}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  }

  async removeMember(projectId: string, wallet: string): Promise<void> {
    return this.request<void>(`/api/v1/projects/${projectId}/members/${wallet}`, {
      method: 'DELETE',
    });
  }

  // ── Memory ─────────────────────────────────────────────────────────────────

  async listMemory(
    projectId: string,
    opts: { status?: string; category?: string; limit?: number; offset?: number } = {}
  ): Promise<MemoryEntry[]> {
    const params = new URLSearchParams();
    if (opts.status) params.set('status', opts.status);
    if (opts.category) params.set('category', opts.category);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory${qs}`
    );
    return res.data;
  }

  async searchMemory(projectId: string, query: string, limit = 5): Promise<MemoryEntry[]> {
    const res = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory/search`,
      { method: 'POST', body: JSON.stringify({ query, limit }) }
    );
    return res.data;
  }

  async getOverview(projectId: string): Promise<MemoryEntry[]> {
    const res = await this.request<{ data: MemoryEntry[] }>(
      `/api/v1/projects/${projectId}/memory/overview`
    );
    return res.data;
  }

  async verifyMemory(projectId: string, entryId: string): Promise<MemoryEntry> {
    return this.request<MemoryEntry>(
      `/api/v1/projects/${projectId}/memory/${entryId}/verify`,
      { method: 'POST', body: '{}' }
    );
  }

  async patchMemory(
    projectId: string,
    entryId: string,
    body: { status?: string; last_verified_at?: number }
  ): Promise<MemoryEntry> {
    return this.request<MemoryEntry>(`/api/v1/projects/${projectId}/memory/${entryId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  // ── Agent Config ────────────────────────────────────────────────────────────

  async getAgentConfig(projectId: string): Promise<AgentConfig> {
    return this.request<AgentConfig>(`/api/v1/projects/${projectId}/config`);
  }

  async updateAgentConfig(
    projectId: string,
    body: { confidence_threshold?: number; observation_status?: 'running' | 'stopped' }
  ): Promise<AgentConfig> {
    return this.request<AgentConfig>(`/api/v1/projects/${projectId}/config`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async deleteProject(projectId: string): Promise<void> {
    return this.request<void>(`/api/v1/projects/${projectId}`, { method: 'DELETE' });
  }

  // ── Audit ───────────────────────────────────────────────────────────────────

  async getAuditLog(projectId: string, limit = 50): Promise<AuditLogEntry[]> {
    const res = await this.request<{ data: AuditLogEntry[] }>(
      `/api/v1/projects/${projectId}/audit?limit=${limit}`
    );
    return res.data;
  }
}

export const apiClient = new ApiClient();
