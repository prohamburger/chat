/** Calls to the account API (worker/api.ts) with this device's session token. */
import { SERVER_URL } from '@/config';

export const TOKEN_KEY = 'cn_token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) { super(message); }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(f: () => void) { onUnauthorized = f; }

export async function api<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(SERVER_URL + '/api' + path, {
    method,
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && token && path !== '/auth/logout') onUnauthorized?.();
    throw new ApiError(res.status, String(data.error || 'Lỗi máy chủ (' + res.status + ')'), data);
  }
  return data as T;
}

export const avatarUrl = (id: string, v: number) => SERVER_URL + '/api/users/' + id + '/avatar?v=' + v;
