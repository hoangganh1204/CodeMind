// HTTP client for CLI — reads JWT from .codemind/config.json

import { loadConfig } from './config';

export interface ApiError {
  type: string;
  title: string;
}

export class CliApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiError
  ) {
    super(`API ${status}: ${body.title}`);
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  overrideToken?: string
): Promise<T> {
  const config = loadConfig();
  const token = overrideToken ?? config.jwt_token;
  const url = `${config.api_url}${path}`;

  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  if (!res.ok) {
    const body = await res
      .json()
      .catch(() => ({ type: 'UNKNOWN', title: `HTTP ${res.status}` })) as ApiError;
    throw new CliApiError(res.status, body);
  }

  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}
